// Everything Continuum keeps: one SQLite file on the stack's /data volume (node:sqlite).
//
//  - shows      the catalogue: every show someone tracks, as the page gets it (titles, seasons,
//               episodes), with where it streams in Germany. Shows nobody tracks aren't kept.
//  - users      one row per account: a name, the WebAuthn user handle, the recovery code's hash,
//               their settings, and a version that goes up with every change to their library.
//  - passkeys   the public half of each passkey; the private half never leaves the person's device.
//  - sessions   the hash of each sign-in cookie, never the cookie itself.
//  - invites, resets, device_codes   one-time codes, stored as hashes, each with an expiry.
//  - library    which shows a person follows, paused or dropped, which watch-through they're on.
//  - ticks      one row per episode watched, per watch-through, with the day.
//  - pushes     Web Push subscriptions.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS shows (
    id INTEGER PRIMARY KEY,
    data TEXT NOT NULL,
    providers TEXT,
    fetched INTEGER NOT NULL,
    providers_fetched INTEGER
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    handle TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created INTEGER NOT NULL,
    seen INTEGER NOT NULL,
    invited_by INTEGER,
    invites INTEGER NOT NULL DEFAULT 0,
    recovery TEXT,
    recovery_next TEXT,
    settings TEXT NOT NULL DEFAULT '{}',
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS passkeys (
    id TEXT PRIMARY KEY,
    user INTEGER NOT NULL,
    key BLOB NOT NULL,
    counter INTEGER NOT NULL DEFAULT 0,
    transports TEXT,
    label TEXT,
    created INTEGER NOT NULL,
    used INTEGER
  );
  CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys (user);
  CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY,
    user INTEGER NOT NULL,
    created INTEGER NOT NULL,
    seen INTEGER NOT NULL,
    agent TEXT
  );
  CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user);
  CREATE TABLE IF NOT EXISTS invites (
    hash TEXT PRIMARY KEY,
    by INTEGER,
    created INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    used_by INTEGER,
    used INTEGER,
    revoked INTEGER
  );
  CREATE TABLE IF NOT EXISTS resets (
    hash TEXT PRIMARY KEY,
    user INTEGER NOT NULL,
    created INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    used INTEGER
  );
  CREATE TABLE IF NOT EXISTS device_codes (
    hash TEXT PRIMARY KEY,
    user INTEGER NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS library (
    user INTEGER NOT NULL,
    show INTEGER NOT NULL,
    added INTEGER NOT NULL,
    touched INTEGER NOT NULL,
    state TEXT,
    run INTEGER NOT NULL DEFAULT 0,
    rating INTEGER,
    quiet INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user, show)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS library_show ON library (show);
  CREATE TABLE IF NOT EXISTS ticks (
    user INTEGER NOT NULL,
    show INTEGER NOT NULL,
    season INTEGER NOT NULL,
    episode INTEGER NOT NULL,
    run INTEGER NOT NULL,
    day TEXT NOT NULL,
    PRIMARY KEY (user, show, season, episode, run)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS pushes (
    endpoint TEXT PRIMARY KEY,
    user INTEGER NOT NULL,
    keys TEXT NOT NULL,
    created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

const plain = (row) => (row ? { ...row } : undefined);
const json = (text, fallback) => {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};

export function openStore(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = OFF;');
  db.exec(SCHEMA);
  // Databases from before 2026-12-26 have no room for a recovery code that waits to be confirmed.
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'recovery_next')) db.exec('ALTER TABLE users ADD COLUMN recovery_next TEXT');

  const q = Object.fromEntries(
    Object.entries({
      show: 'SELECT id, data, providers, fetched, providers_fetched FROM shows WHERE id = ?',
      putShow: `INSERT INTO shows (id, data, fetched) VALUES (?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET data = excluded.data, fetched = excluded.fetched`,
      putProviders: 'UPDATE shows SET providers = ?, providers_fetched = ? WHERE id = ?',
      trackedShows: 'SELECT DISTINCT show AS id FROM library',
      staleShows: `SELECT s.id FROM shows s WHERE EXISTS (SELECT 1 FROM library l WHERE l.show = s.id)
                   ORDER BY s.fetched LIMIT ?`,
      staleProviders: `SELECT s.id FROM shows s WHERE EXISTS (SELECT 1 FROM library l WHERE l.show = s.id)
                       AND (s.providers_fetched IS NULL OR s.providers_fetched < ?) ORDER BY s.providers_fetched LIMIT ?`,
      dropUntracked: `DELETE FROM shows WHERE id NOT IN (SELECT DISTINCT show FROM library) AND fetched < ?`,

      user: 'SELECT * FROM users WHERE id = ?',
      userByHandle: 'SELECT * FROM users WHERE handle = ?',
      userByRecovery: 'SELECT * FROM users WHERE recovery = ?1 OR recovery_next = ?1',
      users: 'SELECT * FROM users ORDER BY created',
      addUser: 'INSERT INTO users (handle, name, created, seen, invited_by, invites, recovery) VALUES (?, ?, ?, ?, ?, ?, ?)',
      rename: 'UPDATE users SET name = ? WHERE id = ?',
      seen: 'UPDATE users SET seen = ? WHERE id = ?',
      setRecovery: 'UPDATE users SET recovery = ?, recovery_next = NULL WHERE id = ?',
      nextRecovery: 'UPDATE users SET recovery_next = ? WHERE id = ?',
      confirmRecovery: 'UPDATE users SET recovery = recovery_next, recovery_next = NULL WHERE id = ? AND recovery_next = ?',
      setInvites: 'UPDATE users SET invites = ? WHERE id = ?',
      settings: 'UPDATE users SET settings = ?, version = version + 1 WHERE id = ?',
      bump: 'UPDATE users SET version = version + 1 WHERE id = ?',
      dropUser: 'DELETE FROM users WHERE id = ?',

      passkey: 'SELECT * FROM passkeys WHERE id = ?',
      passkeys: 'SELECT * FROM passkeys WHERE user = ? ORDER BY created',
      addPasskey: 'INSERT INTO passkeys (id, user, key, counter, transports, label, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
      usePasskey: 'UPDATE passkeys SET counter = ?, used = ? WHERE id = ?',
      dropPasskey: 'DELETE FROM passkeys WHERE id = ? AND user = ?',
      dropPasskeys: 'DELETE FROM passkeys WHERE user = ?',

      session: 'SELECT * FROM sessions WHERE hash = ?',
      sessions: 'SELECT * FROM sessions WHERE user = ? ORDER BY seen DESC',
      addSession: 'INSERT INTO sessions (hash, user, created, seen, agent) VALUES (?, ?, ?, ?, ?)',
      touchSession: 'UPDATE sessions SET seen = ? WHERE hash = ?',
      dropSession: 'DELETE FROM sessions WHERE hash = ?',
      dropSessions: 'DELETE FROM sessions WHERE user = ?',
      dropOldSessions: 'DELETE FROM sessions WHERE seen < ?',

      invite: 'SELECT * FROM invites WHERE hash = ?',
      invitesBy: 'SELECT * FROM invites WHERE by IS ? ORDER BY created DESC',
      allInvites: 'SELECT * FROM invites ORDER BY created DESC',
      addInvite: 'INSERT INTO invites (hash, by, created, expires) VALUES (?, ?, ?, ?)',
      useInvite: 'UPDATE invites SET used_by = ?, used = ? WHERE hash = ? AND used IS NULL AND revoked IS NULL',
      revokeInvite: 'UPDATE invites SET revoked = ? WHERE hash = ? AND used IS NULL',

      reset: 'SELECT * FROM resets WHERE hash = ?',
      addReset: 'INSERT INTO resets (hash, user, created, expires) VALUES (?, ?, ?, ?)',
      useReset: 'UPDATE resets SET used = ? WHERE hash = ? AND used IS NULL',
      openResets: 'SELECT * FROM resets WHERE used IS NULL AND expires > ? ORDER BY created DESC',

      deviceCode: 'SELECT * FROM device_codes WHERE hash = ?',
      addDeviceCode: 'INSERT INTO device_codes (hash, user, expires) VALUES (?, ?, ?)',
      dropDeviceCode: 'DELETE FROM device_codes WHERE hash = ?',
      dropOldCodes: 'DELETE FROM device_codes WHERE expires < ?',

      entries: 'SELECT show, added, touched, state, run, rating, quiet FROM library WHERE user = ? ORDER BY touched DESC',
      entry: 'SELECT * FROM library WHERE user = ? AND show = ?',
      addEntry: `INSERT INTO library (user, show, added, touched) VALUES (?, ?, ?, ?)
                 ON CONFLICT (user, show) DO NOTHING`,
      touch: 'UPDATE library SET touched = MAX(touched, ?) WHERE user = ? AND show = ?',
      setState: 'UPDATE library SET state = ? WHERE user = ? AND show = ?',
      setRun: 'UPDATE library SET run = ? WHERE user = ? AND show = ?',
      setRating: 'UPDATE library SET rating = ? WHERE user = ? AND show = ?',
      setQuiet: 'UPDATE library SET quiet = ? WHERE user = ? AND show = ?',
      dropEntry: 'DELETE FROM library WHERE user = ? AND show = ?',
      followers: `SELECT l.user, l.show, l.run, l.state, l.quiet FROM library l WHERE l.show = ?`,

      ticks: 'SELECT show, season, episode, run, day FROM ticks WHERE user = ?',
      tick: `INSERT INTO ticks (user, show, season, episode, run, day) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (user, show, season, episode, run) DO UPDATE SET day = excluded.day`,
      untick: 'DELETE FROM ticks WHERE user = ? AND show = ? AND season = ? AND episode = ? AND run = ?',
      dropTicks: 'DELETE FROM ticks WHERE user = ? AND show = ?',
      seenAll: 'SELECT season, episode FROM ticks WHERE user = ? AND show = ? AND run = ?',

      pushes: 'SELECT * FROM pushes WHERE user = ?',
      allPushUsers: 'SELECT DISTINCT user FROM pushes',
      addPush: `INSERT INTO pushes (endpoint, user, keys, created) VALUES (?, ?, ?, ?)
                ON CONFLICT (endpoint) DO UPDATE SET user = excluded.user, keys = excluded.keys`,
      dropPush: 'DELETE FROM pushes WHERE endpoint = ?',
      dropPushes: 'DELETE FROM pushes WHERE user = ?',

      getMeta: 'SELECT value FROM meta WHERE key = ?',
      setMeta: 'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
    }).map(([name, sql]) => [name, db.prepare(sql)]),
  );

  const tx = (fn) => {
    db.exec('BEGIN');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const userOut = (row) => row && { ...row, settings: json(row.settings, {}) };

  return {
    tx,
    close: () => db.close(),
    /** A consistent copy of the whole file, for the nightly backup (the target must not exist). */
    backup: (file) => db.prepare('VACUUM INTO ?').run(file),

    // ----- the catalogue -----
    show(id) {
      const row = q.show.get(id);
      if (!row) return undefined;
      return { id: row.id, data: json(row.data, null), providers: json(row.providers ?? 'null', null), fetched: row.fetched, providersFetched: row.providers_fetched };
    },
    putShow(id, data, now = Date.now()) {
      q.putShow.run(id, JSON.stringify(data), now);
    },
    putProviders(id, providers, now = Date.now()) {
      q.putProviders.run(JSON.stringify(providers), now, id);
    },
    trackedShows: () => q.trackedShows.all().map((r) => r.id),
    staleShows: (limit) => q.staleShows.all(limit).map((r) => r.id),
    staleProviders: (before, limit) => q.staleProviders.all(before, limit).map((r) => r.id),
    dropUntracked: (before) => q.dropUntracked.run(before).changes,

    // ----- accounts -----
    user: (id) => userOut(plain(q.user.get(id))),
    userByHandle: (handle) => userOut(plain(q.userByHandle.get(handle))),
    userByRecovery: (hash) => userOut(plain(q.userByRecovery.get(hash))),
    users: () => q.users.all().map((r) => userOut(plain(r))),
    addUser({ handle, name, invitedBy = null, invites = 0, recovery = null, now = Date.now() }) {
      return Number(q.addUser.run(handle, name, now, now, invitedBy, invites, recovery).lastInsertRowid);
    },
    rename: (id, name) => q.rename.run(name, id),
    seen: (id, now = Date.now()) => q.seen.run(now, id),
    setRecovery: (id, hash) => q.setRecovery.run(hash, id),
    /** A new recovery code beside the one she has: that one works until she says she keeps the new one. */
    nextRecovery: (id, hash) => q.nextRecovery.run(hash, id),
    confirmRecovery: (id, hash) => q.confirmRecovery.run(id, hash).changes > 0,
    setInvites: (id, n) => q.setInvites.run(n, id),
    setSettings: (id, settings) => q.settings.run(JSON.stringify(settings), id),
    bump: (id) => q.bump.run(id),
    dropUser(id) {
      tx(() => {
        db.prepare('DELETE FROM ticks WHERE user = ?').run(id);
        db.prepare('DELETE FROM library WHERE user = ?').run(id);
        q.dropPasskeys.run(id);
        q.dropSessions.run(id);
        q.dropPushes.run(id);
        db.prepare('DELETE FROM resets WHERE user = ?').run(id);
        db.prepare('DELETE FROM device_codes WHERE user = ?').run(id);
        db.prepare('UPDATE invites SET revoked = ? WHERE by = ? AND used IS NULL').run(Date.now(), id);
        q.dropUser.run(id);
      });
    },

    passkey: (id) => plain(q.passkey.get(id)),
    passkeys: (user) => q.passkeys.all(user).map(plain),
    addPasskey({ id, user, key, counter = 0, transports = [], label = null, now = Date.now() }) {
      q.addPasskey.run(id, user, key, counter, JSON.stringify(transports), label, now);
    },
    usePasskey: (id, counter, now = Date.now()) => q.usePasskey.run(counter, now, id),
    dropPasskey: (id, user) => q.dropPasskey.run(id, user).changes,
    dropPasskeys: (user) => q.dropPasskeys.run(user),

    session: (hash) => plain(q.session.get(hash)),
    sessions: (user) => q.sessions.all(user).map(plain),
    addSession: (hash, user, agent, now = Date.now()) => q.addSession.run(hash, user, now, now, agent),
    touchSession: (hash, now = Date.now()) => q.touchSession.run(now, hash),
    dropSession: (hash) => q.dropSession.run(hash),
    dropSessions: (user) => q.dropSessions.run(user),
    dropOldSessions: (before) => q.dropOldSessions.run(before).changes,

    invite: (hash) => plain(q.invite.get(hash)),
    invitesBy: (user) => q.invitesBy.all(user).map(plain),
    allInvites: () => q.allInvites.all().map(plain),
    addInvite: (hash, by, expires, now = Date.now()) => q.addInvite.run(hash, by, now, expires),
    useInvite: (hash, user, now = Date.now()) => q.useInvite.run(user, now, hash).changes === 1,
    revokeInvite: (hash, now = Date.now()) => q.revokeInvite.run(now, hash).changes === 1,

    reset: (hash) => plain(q.reset.get(hash)),
    addReset: (hash, user, expires, now = Date.now()) => q.addReset.run(hash, user, now, expires),
    useReset: (hash, now = Date.now()) => q.useReset.run(now, hash).changes === 1,
    openResets: (now = Date.now()) => q.openResets.all(now).map(plain),

    deviceCode: (hash) => plain(q.deviceCode.get(hash)),
    addDeviceCode: (hash, user, expires) => q.addDeviceCode.run(hash, user, expires),
    dropDeviceCode: (hash) => q.dropDeviceCode.run(hash),
    dropOldCodes: (now = Date.now()) => q.dropOldCodes.run(now),

    // ----- libraries -----
    entries: (user) => q.entries.all(user).map(plain),
    entry: (user, show) => plain(q.entry.get(user, show)),
    addEntry: (user, show, now = Date.now()) => q.addEntry.run(user, show, now, now).changes === 1,
    touch: (user, show, at) => q.touch.run(at, user, show),
    setState: (user, show, state) => q.setState.run(state, user, show),
    setRun: (user, show, run) => q.setRun.run(run, user, show),
    setRating: (user, show, rating) => q.setRating.run(rating, user, show),
    setQuiet: (user, show, quiet) => q.setQuiet.run(quiet ? 1 : 0, user, show),
    dropEntry(user, show) {
      q.dropTicks.run(user, show);
      q.dropEntry.run(user, show);
    },
    followers: (show) => q.followers.all(show).map(plain),
    ticks: (user) => q.ticks.all(user).map((r) => [r.show, r.season, r.episode, r.run, r.day]),
    tick: (user, show, season, episode, run, day) => q.tick.run(user, show, season, episode, run, day),
    untick: (user, show, season, episode, run) => q.untick.run(user, show, season, episode, run),
    seenIn: (user, show, run) => new Set(q.seenAll.all(user, show, run).map((r) => `${r.season}:${r.episode}`)),

    pushes: (user) => q.pushes.all(user).map((r) => ({ endpoint: r.endpoint, keys: json(r.keys, {}) })),
    pushUsers: () => q.allPushUsers.all().map((r) => r.user),
    addPush: (endpoint, user, keys, now = Date.now()) => q.addPush.run(endpoint, user, JSON.stringify(keys), now),
    dropPush: (endpoint) => q.dropPush.run(endpoint),

    meta: (key) => q.getMeta.get(key)?.value,
    setMeta: (key, value) => q.setMeta.run(key, String(value)),
  };
}
