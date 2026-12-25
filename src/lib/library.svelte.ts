/**
 * Her library, on this device: which shows she follows, every tick with its day, her settings. The
 * page works on this copy alone; every change is also an operation in a queue that goes to the
 * server in the background (server/api.mjs, POST /api/ops) once she has an account, and waits while
 * she's offline. A guest's library stays here until she creates an account, then goes up in one go.
 *
 * Kept in localStorage. The objects are replaced, never changed in place ($state.raw), so a page
 * with 10,000 episodes doesn't become 10,000 proxies.
 */

import { ApiError, get, inLang, post } from './api.ts';
import { cleanSettings, DEFAULTS, type Settings } from '../../shared/settings.mjs';
import { key as epKey, progress, today } from '../../shared/progress.mjs';

export type Ep = [number, string, string | null, number | null, string?, string?];
export type Season = { n: number; eps: Ep[] };
export type Provider = { id: number; name: string; logo: string | null };
export type Providers = { link: string | null; flat: Provider[]; free: Provider[]; ads: Provider[]; rent: Provider[]; buy: Provider[] } | null;
export type Art = { motif: string; pal: [string, string, string]; ui: string; font: string } | null;
export type Show = {
  id: number;
  title: string;
  original?: string;
  year: number | null;
  ended: boolean;
  genres: string[];
  overview?: string;
  poster: string | null;
  backdrop: string | null;
  art: Art;
  runtime: number | null;
  network?: string | null;
  seasons: Season[];
  providers?: Providers;
  demo?: boolean;
  /** The language its texts are in (the server's choice of what she reads). */
  lang?: 'de' | 'en';
};
export type Card = { id: number; title: string; original?: string; year: number | null; poster: string | null; art: Art; overview?: string; genres: string[]; providers?: Providers };
export type State = null | 'paused' | 'dropped';
export type Entry = { show: number; added: number; touched: number; state: State; run: number; rating: number | null; quiet: number | boolean };
export type Me = { id: number; name: string; settings: Settings; created: number };
export type Op =
  | { t: 'add'; show: number; at: number }
  | { t: 'remove'; show: number }
  | { t: 'state'; show: number; state: State }
  | { t: 'tick'; show: number; run: number; eps: [number, number][]; day: string; at: number }
  | { t: 'untick'; show: number; run: number; eps: [number, number][] }
  | { t: 'run'; show: number; run: number }
  | { t: 'rate'; show: number; rating: number | null }
  | { t: 'quiet'; show: number; quiet: boolean }
  | { t: 'settings'; settings: Partial<Settings> };

/** ticks[show][run]["s:e"] = the day it was watched. */
export type Ticks = Record<number, Record<number, Record<string, string>>>;

const KEY = 'continuum:library';
const QUEUE = 'continuum:queue';

type Saved = {
  v: 1;
  me: Me | null;
  etag: string | null;
  shows: Record<number, Show>;
  entries: Record<number, Entry>;
  ticks: Ticks;
  settings: Settings;
  later: number[];
  front?: number | null;
};

/** Changes of an account whose session ran out before they went up; they go up when she signs in again. */
const UNSENT = 'continuum:unsent';
/** Somebody who hasn't signed in here for this long won't miss them. */
const UNSENT_MS = 30 * 86_400_000;

/** Changes nobody came back for go after a month; ones from before they carried a date start counting now. */
function tidyUnsent() {
  const kept = parse<{ at?: number }>(raw(UNSENT));
  if (!kept || typeof kept !== 'object') return;
  try {
    if (!Number.isFinite(kept.at)) localStorage.setItem(UNSENT, JSON.stringify({ ...kept, at: Date.now() }));
    else if (Date.now() - kept.at! > UNSENT_MS) localStorage.removeItem(UNSENT);
  } catch {}
}

const raw = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
function parse<T>(text: string | null): T | null {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
}

// What a device kept may be damaged, or an older version's: only what the pages can draw is taken.
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const pick = <T>(v: unknown, ok: (value: any, key: string) => boolean): Record<string, T> => (isObj(v) ? (Object.fromEntries(Object.entries(v).filter(([k, x]) => ok(x, k))) as Record<string, T>) : {});
const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : []);
const okEp = (e: unknown) => Array.isArray(e) && Number.isInteger(e[0]) && typeof (e[1] ?? '') === 'string' && typeof (e[2] ?? '') === 'string' && typeof (e[3] ?? 0) === 'number';
const okProviders = (p: any) => p == null || (isObj(p) && ['flat', 'free', 'ads', 'rent', 'buy'].every((k) => (p[k] === undefined && (k === 'rent' || k === 'buy')) || (Array.isArray(p[k]) && p[k].every((x: unknown) => isObj(x) && typeof x.name === 'string'))));
const okArt = (a: any) => a == null || (isObj(a) && Array.isArray(a.pal) && a.pal.length === 3 && ['motif', 'ui', 'font'].every((k) => typeof a[k] === 'string'));
const okShow = (s: any, id: string) =>
  isObj(s) && s.id === Number(id) && typeof s.title === 'string' && Array.isArray(s.genres) && /^(\/|$)/.test(s.poster ?? '') && okArt(s.art) && okProviders(s.providers) &&
  Array.isArray(s.seasons) && s.seasons.every((x: any) => isObj(x) && Number.isInteger(x.n) && Array.isArray(x.eps) && x.eps.every(okEp));
const okEntry = (e: any, id: string) => isObj(e) && e.show === Number(id) && [e.added, e.touched, e.run].every(Number.isFinite) && [null, 'paused', 'dropped'].includes(e.state ?? null);
const okMe = (m: any) => isObj(m) && Number.isInteger(m.id) && typeof m.name === 'string';

/** An operation in the queue, with a name of its own: another tab may be sending the same queue. */
type Queued = Op & { id: string };
const named = (op: Op): Queued => ({ ...op, id: Math.random().toString(36).slice(2, 12) });
const queued = (v: unknown): Queued[] => (Array.isArray(v) ? v.filter((op) => isObj(op) && typeof op.t === 'string').map((op) => (typeof op.id === 'string' ? op : named(op as Op)) as Queued) : []);

/** The server takes 2,000 episodes in one operation; a daily soap has more. */
const MOST = 1000;
function parts(op: Op): Op[] {
  if ((op.t !== 'tick' && op.t !== 'untick') || op.eps.length <= MOST) return [op];
  return Array.from({ length: Math.ceil(op.eps.length / MOST) }, (_, i) => ({ ...op, eps: op.eps.slice(i * MOST, (i + 1) * MOST) }));
}
/** On our own clock: a request that never answers must not hold every later change back. */
const soon = () => ({ signal: AbortSignal.timeout(30_000) });

/** The library's copy of a show: no summaries or stills (the show page fetches those). */
export function slim(show: Show): Show {
  const { overview: _o, ...rest } = show;
  return { ...rest, seasons: show.seasons.map((s) => ({ n: s.n, eps: s.eps.map((e) => e.slice(0, 4) as Ep) })) };
}

const ticksFromRows = (rows: [number, number, number, number, string][]) => {
  const out: Ticks = {};
  for (const [show, s, e, run, day] of rows) ((out[show] ??= {})[run] ??= {})[epKey(s, e)] = day;
  return out;
};

class Library {
  me = $state.raw<Me | null>(null);
  shows = $state.raw<Record<number, Show>>({});
  entries = $state.raw<Record<number, Entry>>({});
  ticks = $state.raw<Ticks>({});
  settings = $state.raw<Settings>({ ...DEFAULTS });
  /** Shows she sent to the back of the deck, oldest first (until she ticks them again). */
  later = $state.raw<number[]>([]);
  /** A show she brought to the front of the deck on a wide screen (until she ticks something). */
  front = $state.raw<number | null>(null);
  queue = $state.raw<Queued[]>([]);
  /** Today on this device, YYYY-MM-DD; moves on at midnight. */
  day = $state(today());
  online = $state(navigator.onLine);
  syncing = $state(false);
  /** Whether the first answer from the server is in (an account's library), or there's none to wait for. */
  ready = $state(false);
  /** The server's catalogue: TMDB, or the demo shows until its token is set. */
  live = $state(true);
  vapid = $state<string | null>(null);

  #etag: string | null = null;
  #saveTimer = 0;
  #syncTimer = 0;
  #retry = 0;
  #again = false;
  /** The storage as this tab last read or wrote it, and what it has changed since (see #adopt). */
  #raws: [string | null, string | null] = [null, null];
  #fresh: Queued[] = [];
  #kept = new Map<number, Show>();
  #deck = false;
  #seen = new WeakMap<object, Map<number, Set<string>>>();

  constructor() {
    this.#load();
    tidyUnsent();
    // Another tab of hers changed something, or signed in or out.
    addEventListener('storage', (e) => {
      if (e.key === KEY || e.key === QUEUE) this.#adopt();
    });
    // Closing or leaving the page doesn't wait for the save's timer.
    addEventListener('pagehide', () => this.save());
    addEventListener('online', () => {
      this.online = true;
      this.sync();
    });
    addEventListener('offline', () => (this.online = false));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return this.save();
      this.day = today();
      this.sync();
    });
    setInterval(() => {
      if (this.day !== today()) this.day = today();
    }, 60_000);
  }

  // ----- the copy on this device -----

  /** Takes the library as the storage has it. */
  #load() {
    this.#raws = [raw(KEY), raw(QUEUE)];
    const saved = parse<Saved>(this.#raws[0]);
    if (isObj(saved) && saved.v === 1) {
      this.me = okMe(saved.me) ? { ...saved.me!, settings: cleanSettings(saved.me!.settings) } : null;
      this.shows = pick<Show>(saved.shows, okShow);
      this.entries = pick<Entry>(saved.entries, okEntry);
      this.ticks = pick<Ticks[number]>(saved.ticks, isObj);
      for (const [id, runs] of Object.entries(this.ticks)) this.ticks[Number(id)] = Object.fromEntries(Object.entries(runs).map(([run, days]) => [run, pick<string>(days, (day, k) => /^\d+:\d+$/.test(k) && /^\d{4}-\d\d-\d\d$/.test(day))]));
      this.settings = cleanSettings(saved.settings);
      this.later = ids(saved.later);
      this.front = Number.isInteger(saved.front) ? saved.front! : null;
      // An account's copy that lost something is read again from the server.
      const whole = Object.keys(this.shows).length === Object.keys(saved.shows ?? {}).length && Object.keys(this.entries).length === Object.keys(saved.entries ?? {}).length;
      this.#etag = whole && typeof saved.etag === 'string' ? saved.etag : null;
    }
    // A guest has nothing to send: the library itself goes up when she signs in.
    this.queue = this.me ? queued(parse(this.#raws[1])) : [];
  }

  /**
   * Two tabs share one storage. What another tab wrote since this one last looked is taken over, and
   * this tab's own unsaved changes go back on top, so neither writes over the other's.
   */
  #adopt() {
    const [lib, queue] = [raw(KEY), raw(QUEUE)];
    if (lib === null || (lib === this.#raws[0] && queue === this.#raws[1])) return;
    const who = this.me?.id;
    const { later, front } = this;
    this.#load();
    if (this.me?.id !== who) {
      // Signed in or out over there: what was changed here belonged to the one before.
      this.#fresh = [];
      this.#kept.clear();
      this.#deck = false;
      return;
    }
    if (this.#kept.size) this.shows = { ...this.shows, ...Object.fromEntries(this.#kept) };
    for (const op of this.#fresh) this.#local(op);
    if (this.me) this.queue = [...this.queue, ...this.#fresh];
    if (this.#deck) [this.later, this.front] = [later, front];
  }

  // ----- reading -----

  has = (id: number) => id in this.entries;
  entry = (id: number): Entry | undefined => this.entries[id];

  /** The episodes ticked in a show's current watch-through ("s:e"). */
  seen(id: number, run = this.entries[id]?.run ?? 0): Set<string> {
    const perShow = this.ticks[id];
    if (!perShow) return new Set();
    let runs = this.#seen.get(perShow);
    if (!runs) this.#seen.set(perShow, (runs = new Map()));
    let set = runs.get(run);
    if (!set) runs.set(run, (set = new Set(Object.keys(perShow[run] ?? {}))));
    return set;
  }

  dayOf(id: number, s: number, e: number, run = this.entries[id]?.run ?? 0) {
    return this.ticks[id]?.[run]?.[epKey(s, e)];
  }

  progress(id: number) {
    const show = this.shows[id];
    const entry = this.entries[id];
    return progress(show, this.seen(id), this.day, { specials: this.settings.specials, state: entry?.state ?? null, run: entry?.run ?? 0 });
  }

  /** How many times she's been through a show: the watch-throughs that reached its last aired episode. */
  timesWatched(id: number) {
    const show = this.shows[id];
    const runs = this.ticks[id];
    if (!show || !runs) return 0;
    let n = 0;
    for (const run of Object.keys(runs)) {
      const p = progress(show, this.seen(id, Number(run)), this.day, { specials: false });
      if (p.aired && !p.next) n++;
    }
    return n;
  }

  /** Her services, and whether a show is on one of them (flatrate, free or with ads). */
  onHers(providers: Providers | undefined): Provider[] {
    if (!providers) return [];
    const mine = new Set(this.settings.services);
    return [...providers.flat, ...providers.free, ...providers.ads].filter((p, i, all) => mine.has(p.id) && all.findIndex((q) => q.id === p.id) === i);
  }

  // ----- changing -----

  /** Applies an operation here and queues it for the server. */
  apply(op: Op) {
    const ops = parts(op).map(named);
    for (const one of ops) this.#local(one);
    this.#fresh.push(...ops);
    if (this.me) this.queue = [...this.queue, ...ops];
    this.#persist();
    this.#scheduleSync(400);
  }

  /** Keeps a show's copy (before adding it, or when the show page has a fresher one). */
  remember(show: Show) {
    const next = slim(show);
    const have = this.shows[show.id];
    if (have && JSON.stringify(have) === JSON.stringify(next)) return;
    this.shows = { ...this.shows, [show.id]: next };
    this.#kept.set(show.id, next);
    this.#persist();
  }

  #local(op: Op) {
    const now = Date.now();
    const setEntry = (id: number, patch: Partial<Entry>) => {
      const e = this.entries[id];
      if (e) this.entries = { ...this.entries, [id]: { ...e, ...patch } };
    };
    switch (op.t) {
      case 'add':
        if (!this.entries[op.show]) this.entries = { ...this.entries, [op.show]: { show: op.show, added: op.at, touched: op.at, state: null, run: 0, rating: null, quiet: 0 } };
        break;
      case 'remove': {
        const { [op.show]: _e, ...entries } = this.entries;
        const { [op.show]: _t, ...ticks } = this.ticks;
        this.entries = entries;
        this.ticks = ticks;
        this.later = this.later.filter((id) => id !== op.show);
        if (this.front === op.show) this.front = null;
        break;
      }
      case 'state':
        setEntry(op.show, { state: op.state });
        break;
      case 'run':
        setEntry(op.show, { run: op.run });
        break;
      case 'rate':
        setEntry(op.show, { rating: op.rating });
        break;
      case 'quiet':
        setEntry(op.show, { quiet: op.quiet });
        break;
      case 'tick':
      case 'untick': {
        if (!this.entries[op.show]) {
          if (op.t === 'untick') break;
          this.#local({ t: 'add', show: op.show, at: op.at });
        }
        const runs = { ...(this.ticks[op.show] ?? {}) };
        const days = { ...(runs[op.run] ?? {}) };
        for (const [s, e] of op.eps) {
          if (op.t === 'tick') days[epKey(s, e)] = op.day;
          else delete days[epKey(s, e)];
        }
        runs[op.run] = days;
        this.ticks = { ...this.ticks, [op.show]: runs };
        if (op.t === 'tick') {
          setEntry(op.show, { touched: Math.max(this.entries[op.show]?.touched ?? 0, Math.min(op.at, now)) });
          this.later = this.later.filter((id) => id !== op.show);
          this.front = null;
        }
        break;
      }
      case 'settings':
        this.settings = cleanSettings(op.settings, this.settings);
        break;
    }
  }

  /** Sends a show to the back of the deck. */
  sendBack(id: number) {
    this.later = [...this.later.filter((x) => x !== id), id];
    if (this.front === id) this.front = null;
    this.#deck = true;
    this.#persist();
  }

  /** Brings a show to the front of the deck; the rest keep their order. */
  toFront(id: number) {
    this.later = this.later.filter((x) => x !== id);
    this.front = id;
    this.#deck = true;
    this.#persist();
  }

  #persist() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = window.setTimeout(() => this.save(), 250);
  }

  save() {
    this.#adopt();
    this.#write();
  }

  #write() {
    clearTimeout(this.#saveTimer);
    const saved: Saved = { v: 1, me: this.me, etag: this.#etag, shows: this.shows, entries: this.entries, ticks: this.ticks, settings: this.settings, later: this.later, front: this.front };
    const texts: [string, string] = [JSON.stringify(saved), JSON.stringify(this.queue)];
    try {
      // What the server hasn't got yet first: it's the part nobody else has.
      if (texts[1] !== this.#raws[1]) localStorage.setItem(QUEUE, texts[1]);
      this.#raws[1] = texts[1];
      if (texts[0] !== this.#raws[0]) localStorage.setItem(KEY, texts[0]);
      this.#raws[0] = texts[0];
      this.#fresh = [];
      this.#kept.clear();
      this.#deck = false;
    } catch {
      // Full: an account's library is on the server anyway; a guest's stays in memory until it fits.
    }
  }

  // ----- the server -----

  /** Hello: who's signed in, whether the catalogue is TMDB's, the push key. Then the library. */
  async start() {
    try {
      const hello = await get<{ me: Me | null; live: boolean; vapid: string | null }>('/api/hello', soon());
      this.live = hello.live;
      this.vapid = hello.vapid;
      if (!hello.me && this.me) this.#expired();
      // Signed in without this page hearing of it (the answer got lost): its library goes along.
      else if (hello.me && hello.me.id !== this.me?.id) await this.signedIn(hello.me);
      else if (hello.me) this.me = hello.me;
    } catch {
      // Offline: the copy here is all there is.
    }
    if (this.me) await this.sync();
    this.ready = true;
  }

  #scheduleSync(ms: number) {
    clearTimeout(this.#syncTimer);
    this.#syncTimer = window.setTimeout(() => this.sync(), ms);
  }

  /** Sends what's queued, then reads the server's copy if it changed. One at a time. */
  async sync() {
    if (!this.me || !navigator.onLine) return;
    if (this.syncing) return void (this.#again = true);
    this.syncing = true;
    try {
      this.save();
      let most = 400;
      while (this.me && this.queue.length) {
        const batch = this.queue.slice(0, most);
        try {
          await post('/api/ops', { ops: batch }, soon());
          most = Math.min(400, most * 2);
        } catch (error) {
          if (!(error instanceof ApiError && [400, 413, 422].includes(error.status))) throw error;
          // One the server can't take (a show it doesn't know) is dropped, not retried forever: that
          // one alone, found by sending ever fewer.
          if (batch.length > 1) {
            most = Math.ceil(batch.length / 2);
            continue;
          }
        }
        this.#adopt();
        const sent = new Set(batch.map((op) => op.id));
        this.queue = this.queue.filter((op) => !sent.has(op.id));
        this.#fresh = this.#fresh.filter((op) => !sent.has(op.id));
        this.#write();
      }
      await this.#pull();
      this.#retry = 0;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) this.#expired();
      else this.#scheduleSync(Math.min(60_000, 2000 * 2 ** this.#retry++));
    } finally {
      this.syncing = false;
    }
    // Changed while the library came down, or asked for meanwhile (another language).
    if ((this.#again || this.queue.length) && !this.#retry) this.#scheduleSync(400);
    this.#again = false;
  }

  async #pull() {
    const res = await fetch(inLang('/api/library'), { credentials: 'same-origin', ...soon(), headers: this.#etag ? { 'if-none-match': this.#etag } : {} });
    if (res.status === 304) return;
    if (res.status === 401) throw new ApiError(401, 'sign in');
    if (!res.ok) throw new ApiError(res.status, res.statusText);
    const data = (await res.json()) as {
      me: Me;
      shows: Record<number, Show>;
      entries: Entry[];
      ticks: [number, number, number, number, string][];
    };
    if (!this.me || data.me.id !== this.me.id) return; // signed out meanwhile
    this.#adopt();
    const mine = this.shows;
    this.#etag = res.headers.get('etag');
    this.me = data.me;
    this.settings = cleanSettings(data.me.settings);
    this.shows = { ...data.shows };
    this.entries = Object.fromEntries(data.entries.map((e) => [e.show, e]));
    this.ticks = ticksFromRows(data.ticks);
    // Whatever was changed here since (and isn't on the server yet) goes back on top.
    for (const op of this.queue) {
      this.#local(op);
      if (op.t === 'add' && !this.shows[op.show] && mine[op.show]) this.shows = { ...this.shows, [op.show]: mine[op.show] };
    }
    this.later = this.later.filter((id) => id in this.entries);
    if (this.front !== null && !(this.front in this.entries)) this.front = null;
    this.#write();
  }

  /** After signing in or creating an account: this device's guest library joins hers. */
  async signedIn(me: Me) {
    this.#adopt();
    // Somebody else's copy on this device stays out of hers.
    if (this.me && this.me.id !== me.id) this.#signedOut();
    const guest = !this.me;
    this.me = me;
    if (guest) {
      const ops: Op[] = [];
      for (const e of Object.values(this.entries)) {
        ops.push({ t: 'add', show: e.show, at: e.added });
        if (e.state) ops.push({ t: 'state', show: e.show, state: e.state });
        if (e.run) ops.push({ t: 'run', show: e.show, run: e.run });
        if (e.rating) ops.push({ t: 'rate', show: e.show, rating: e.rating });
        if (e.quiet) ops.push({ t: 'quiet', show: e.show, quiet: true });
        const byDay = new Map<string, [number, number][]>();
        for (const [run, days] of Object.entries(this.ticks[e.show] ?? {})) {
          byDay.clear();
          for (const [k, day] of Object.entries(days)) {
            const [s, ep] = k.split(':').map(Number);
            byDay.set(day, [...(byDay.get(day) ?? []), [s, ep]]);
          }
          for (const [day, eps] of byDay) ops.push({ t: 'tick', show: e.show, run: Number(run), eps, day, at: e.touched });
        }
      }
      // Only what she set on this device: the account's own services and switches stay.
      const set = Object.entries(this.settings).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULTS[k as keyof Settings]));
      if (set.length) ops.push({ t: 'settings', settings: Object.fromEntries(set) });
      tidyUnsent();
      const kept = parse<{ user: number; ops: unknown }>(raw(UNSENT));
      this.queue = [...(kept?.user === me.id ? queued(kept.ops) : []), ...ops.flatMap(parts).map(named)];
      this.#fresh = [];
      try {
        localStorage.removeItem(UNSENT);
      } catch {}
    }
    this.#etag = null;
    this.#write();
    await this.sync();
  }

  /** The session ran out (or was ended from another device): what never went up waits for her. */
  #expired() {
    this.#adopt();
    if (this.me && this.queue.length) {
      try {
        localStorage.setItem(UNSENT, JSON.stringify({ user: this.me.id, ops: this.queue, at: Date.now() }));
      } catch {}
    }
    this.#signedOut();
  }

  /** Signed out here (or the account is gone): nothing of hers stays on this device. */
  #signedOut() {
    this.me = null;
    this.#etag = null;
    this.shows = {};
    this.entries = {};
    this.ticks = {};
    this.queue = [];
    this.later = [];
    this.front = null;
    this.settings = { ...DEFAULTS };
    this.#fresh = [];
    this.#kept.clear();
    this.#deck = false;
    this.#write();
  }

  /**
   * Sends what's still waiting, then ends the session. It throws without a connection: gone from the
   * page alone, the ticks would be lost and the next visit would be signed in again.
   */
  async signOut() {
    clearTimeout(this.#syncTimer);
    for (let i = 0; this.syncing && i < 50; i++) await new Promise((r) => setTimeout(r, 100));
    await this.sync();
    if (this.me && this.queue.length) throw new Error('unsent');
    await post('/api/auth/logout', {}, soon());
    this.#signedOut();
  }

  forget() {
    this.#signedOut();
  }

  setSettings(patch: Partial<Settings>) {
    this.apply({ t: 'settings', settings: patch });
  }
}

export const lib = new Library();

/** All shows in her library, as [show, entry] pairs. */
export function libraryShows() {
  return Object.values(lib.entries)
    .map((e) => [lib.shows[e.show], e] as const)
    .filter(([s]) => !!s);
}
