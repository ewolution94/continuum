// Accounts: passkeys (WebAuthn, the open standard) checked by @simplewebauthn/server, and the
// one-time codes around them. Nothing secret is stored: a passkey's public key, and hashes of the
// cookie, the recovery code, invites, reset links and device codes.
//
//  - Joining: an invite link (/i/<code>, a week, once) → a name → the device makes a passkey.
//  - Signing in: the device's passkey (fingerprint, face or screen lock), or a phone's QR code,
//    which the browser offers by itself; or a code typed in from a signed-in device (ten minutes).
//  - Lost: the recovery code from sign-up (a new one comes back, and the old one works until she says she has saved it), or a reset link the owner makes
//    (/reset/<token>, a day): either one makes a new passkey, and a reset drops the old ones.
//
// The challenge of a ceremony waits here in memory for two minutes, under a random flow id the page
// sends back; a restart in between asks the person to try again.

import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';

export const COOKIE = 'continuum';
const YEAR = 365 * 86_400_000;
const FLOW_MS = 2 * 60_000;
export const INVITE_MS = 7 * 86_400_000;
export const RESET_MS = 86_400_000;
const DEVICE_MS = 10 * 60_000;
/** Letters a person can type from another screen without confusing them (no 0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
export const token = (bytes = 24) => randomBytes(bytes).toString('base64url');
const typed = (n) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
/** A recovery code: 4 groups of 5, typed or pasted. */
export const recoveryCode = () => [typed(5), typed(5), typed(5), typed(5)].join('-');
/** Typed codes are matched without dashes, spaces or case. */
export const squash = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

/** A guard for repeated attempts: `limit` per `windowMs` for each key (an IP address). */
export function limiter(limit, windowMs, now = Date.now) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const list = (hits.get(key) ?? []).filter((at) => at > t - windowMs);
    if (list.length >= limit) {
      hits.set(key, list);
      return false;
    }
    list.push(t);
    hits.set(key, list);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return true;
  };
}

/** The cookie's value from a request, if any. */
export function readCookie(req, name = COOKIE) {
  for (const part of String(req.headers.cookie ?? '').split(/;\s*/)) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at) === name) {
      try {
        return decodeURIComponent(part.slice(at + 1));
      } catch {
        return undefined; // damaged on the device: signed out, not an error on every request
      }
    }
  }
  return undefined;
}

/**
 * @param {{ store: ReturnType<import('./store.mjs').openStore>, origin: string,
 *   now?: () => number, invitesPerPerson?: () => number }} options
 */
export function createAuth({ store, origin, now = Date.now, invitesPerPerson = () => 3 }) {
  const url = new URL(origin);
  const rpID = url.hostname;
  const secure = url.protocol === 'https:';
  const flows = new Map();

  const sweep = () => {
    const t = now();
    for (const [id, f] of flows) if (f.expires < t) flows.delete(id);
  };

  function startFlow(data) {
    sweep();
    const id = token(16);
    flows.set(id, { ...data, expires: now() + FLOW_MS });
    return id;
  }
  function takeFlow(id, kind) {
    const f = flows.get(String(id ?? ''));
    flows.delete(String(id ?? ''));
    if (!f || f.kind !== kind || f.expires < now()) return undefined;
    return f;
  }

  function cookieFor(value, maxAgeMs) {
    const parts = [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
    if (secure) parts.push('Secure');
    return parts.join('; ');
  }

  /** Starts a session for a user; returns the Set-Cookie header. */
  function openSession(userId, agent) {
    const value = token(32);
    store.addSession(sha(value), userId, String(agent ?? '').slice(0, 160), now());
    store.seen(userId, now());
    return cookieFor(value, YEAR);
  }

  /** The signed-in user for a request, or undefined. Sessions last a year from their last use. */
  function who(req) {
    const value = readCookie(req);
    if (!value) return undefined;
    const hash = sha(value);
    const session = store.session(hash);
    if (!session || session.seen < now() - YEAR) return undefined;
    const user = store.user(session.user);
    if (!user) return undefined;
    // Touch at most every ten minutes, so reading the library doesn't write on every request.
    if (session.seen < now() - 600_000) {
      store.touchSession(hash, now());
      store.seen(user.id, now());
    }
    return { user, session: hash };
  }

  /** What a valid invite says about itself (for the page that opens it), or undefined. */
  function invite(code) {
    const row = store.invite(sha(code));
    if (!row || row.used || row.revoked || row.expires < now()) return undefined;
    const by = row.by == null ? null : store.user(row.by);
    return { row, from: by?.name ?? null };
  }

  function resetOf(tokenValue) {
    const row = store.reset(sha(tokenValue));
    if (!row || row.used || row.expires < now()) return undefined;
    const user = store.user(row.user);
    return user ? { row, user } : undefined;
  }

  const excludeFor = (userId) => store.passkeys(userId).map((p) => ({ id: p.id, transports: JSON.parse(p.transports ?? '[]') }));

  return {
    rpID,
    who,
    invite,
    resetOf,
    clearCookie: () => cookieFor('', 0),

    /**
     * Options for making a passkey: for a new account (an invite and a name), for a reset link, or
     * for one more passkey on a signed-in account.
     * @param {{ invite?: string, reset?: string, name?: string, me?: { id: number, name: string, handle: string } }} input
     */
    async registerOptions(input) {
      let handle;
      let userName;
      let data;
      if (input.me) {
        handle = input.me.handle;
        userName = input.me.name;
        data = { kind: 'register', mode: 'add', user: input.me.id };
      } else if (input.reset) {
        const r = resetOf(input.reset);
        if (!r) return { error: 'reset' };
        handle = r.user.handle;
        userName = r.user.name;
        data = { kind: 'register', mode: 'reset', user: r.user.id, reset: sha(input.reset) };
      } else {
        const inv = invite(input.invite ?? '');
        if (!inv) return { error: 'invite' };
        const name = cleanName(input.name);
        if (!name) return { error: 'name' };
        handle = token(16);
        userName = name;
        data = { kind: 'register', mode: 'new', handle, name, invite: sha(input.invite) };
      }
      const options = await generateRegistrationOptions({
        rpName: 'Continuum',
        rpID,
        userName,
        userDisplayName: userName,
        userID: Buffer.from(handle, 'base64url'),
        attestationType: 'none',
        excludeCredentials: data.user ? excludeFor(data.user) : [],
        authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      });
      const flow = startFlow({ ...data, challenge: options.challenge });
      return { flow, options };
    },

    /**
     * Checks a new passkey and does what its flow was for. Returns the user, a Set-Cookie header
     * for a new session (not when adding to a signed-in account) and a recovery code to show once
     * (a new account, a reset).
     */
    async registerVerify({ flow, response, label, agent }) {
      const f = takeFlow(flow, 'register');
      if (!f) return { error: 'flow' };
      let verification;
      try {
        verification = await verifyRegistrationResponse({
          response,
          expectedChallenge: f.challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: false,
        });
      } catch {
        return { error: 'passkey' };
      }
      if (!verification.verified) return { error: 'passkey' };
      const { credential } = verification.registrationInfo;
      if (store.passkey(credential.id)) return { error: 'passkey' };
      const keyLabel = String(label ?? '').slice(0, 60) || null;

      return store.tx(() => {
        let userId = f.user;
        let recovery;
        if (f.mode === 'new') {
          // The invite is spent here, inside the same transaction: two tabs can't both use it.
          const row = store.invite(f.invite);
          if (!row || row.used || row.revoked || row.expires < now()) return { error: 'invite' };
          recovery = recoveryCode();
          userId = store.addUser({ handle: f.handle, name: f.name, invitedBy: row.by, invites: invitesPerPerson(), recovery: sha(squash(recovery)), now: now() });
          if (!store.useInvite(f.invite, userId, now())) throw new Error('invite raced');
        } else if (f.mode === 'reset') {
          if (!store.useReset(f.reset, now())) return { error: 'reset' };
          // A reset is for a lost device: whatever was signed in or saved before stops working.
          store.dropPasskeys(userId);
          store.dropSessions(userId);
          recovery = recoveryCode();
          store.setRecovery(userId, sha(squash(recovery)));
        }
        store.addPasskey({ id: credential.id, user: userId, key: Buffer.from(credential.publicKey), counter: credential.counter, transports: credential.transports ?? [], label: keyLabel, now: now() });
        const cookie = f.mode === 'add' ? undefined : openSession(userId, agent);
        return { user: store.user(userId), cookie, recovery };
      });
    },

    /** Options for signing in with any passkey of this site (the device or a phone offers them). */
    async loginOptions() {
      const options = await generateAuthenticationOptions({ rpID, userVerification: 'preferred' });
      return { flow: startFlow({ kind: 'login', challenge: options.challenge }), options };
    },

    async loginVerify({ flow, response, agent }) {
      const f = takeFlow(flow, 'login');
      if (!f) return { error: 'flow' };
      const key = store.passkey(String(response?.id ?? ''));
      if (!key) return { error: 'unknown' };
      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response,
          expectedChallenge: f.challenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          credential: { id: key.id, publicKey: new Uint8Array(key.key), counter: key.counter, transports: JSON.parse(key.transports ?? '[]') },
          requireUserVerification: false,
        });
      } catch {
        return { error: 'passkey' };
      }
      if (!verification.verified) return { error: 'passkey' };
      // The handle the authenticator returned must be this passkey's owner.
      const user = store.user(key.user);
      const handle = response?.response?.userHandle;
      if (!user || (handle && handle !== user.handle)) return { error: 'passkey' };
      store.usePasskey(key.id, verification.authenticationInfo.newCounter, now());
      return { user, cookie: openSession(user.id, agent) };
    },

    /**
     * Signs in with the recovery code; a new one comes back to show. The one she typed works until she
     * confirms the new one: an answer that never arrives, or a page closed too soon, locks nobody out.
     */
    recover({ code, agent }) {
      // The code has 100 bits of chance in it, so looking its hash up directly gives nothing away.
      const user = squash(code).length === 20 ? store.userByRecovery(sha(squash(code))) : undefined;
      if (!user) return { error: 'code' };
      // Typed in, so she has it: a code still waiting to be confirmed counts now.
      store.confirmRecovery(user.id, sha(squash(code)));
      return { recovery: this.newRecovery(user.id), user: store.user(user.id), cookie: openSession(user.id, agent) };
    },

    /** A new recovery code for a signed-in person; the old one works until `keepRecovery`. */
    newRecovery(userId) {
      const recovery = recoveryCode();
      store.nextRecovery(userId, sha(squash(recovery)));
      return recovery;
    },

    /**
     * She has saved the new code: from now on it's the only one. True as well when it already is (her answer
     * got lost); false when another device has made a newer one since, so the code she saved is worth nothing.
     */
    keepRecovery(userId, code) {
      const hash = sha(squash(code));
      return store.confirmRecovery(userId, hash) || store.user(userId)?.recovery === hash;
    },

    /** A code to type into another device, for ten minutes, once. */
    deviceCode(userId) {
      store.dropOldCodes(now());
      const code = typed(8);
      store.addDeviceCode(sha(code), userId, now() + DEVICE_MS);
      return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expires: now() + DEVICE_MS };
    },

    useDeviceCode({ code, agent }) {
      const hash = sha(squash(code));
      const row = store.deviceCode(hash);
      store.dropDeviceCode(hash);
      if (!row || row.expires < now()) return { error: 'code' };
      const user = store.user(row.user);
      if (!user) return { error: 'code' };
      return { user, cookie: openSession(user.id, agent) };
    },

    /** A new invite link from someone (null: the owner). */
    makeInvite(by) {
      const code = token(16);
      store.addInvite(sha(code), by, now() + INVITE_MS, now());
      return { code, link: `${origin}/i/${code}`, expires: now() + INVITE_MS };
    },

    makeReset(userId) {
      const value = token(24);
      store.addReset(sha(value), userId, now() + RESET_MS, now());
      return { link: `${origin}/reset/${value}`, expires: now() + RESET_MS };
    },

    logout(hash) {
      if (hash) store.dropSession(hash);
      return cookieFor('', 0);
    },
  };
}
