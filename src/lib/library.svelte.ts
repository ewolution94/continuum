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

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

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
  queue = $state.raw<Op[]>([]);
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
  #seen = new WeakMap<object, Map<number, Set<string>>>();

  constructor() {
    const saved = read<Saved>(KEY);
    if (saved?.v === 1) {
      this.me = saved.me;
      this.#etag = saved.etag;
      this.shows = saved.shows ?? {};
      this.entries = saved.entries ?? {};
      this.ticks = saved.ticks ?? {};
      this.settings = cleanSettings(saved.settings);
      this.later = saved.later ?? [];
      this.front = saved.front ?? null;
    }
    this.queue = read<Op[]>(QUEUE) ?? [];
    addEventListener('online', () => {
      this.online = true;
      this.sync();
    });
    addEventListener('offline', () => (this.online = false));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      this.day = today();
      this.sync();
    });
    setInterval(() => {
      if (this.day !== today()) this.day = today();
    }, 60_000);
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
    this.#local(op);
    this.queue = [...this.queue, op];
    this.#persist();
    this.#scheduleSync(400);
  }

  /** Keeps a show's copy (before adding it, or when the show page has a fresher one). */
  remember(show: Show) {
    const next = slim(show);
    const have = this.shows[show.id];
    if (have && JSON.stringify(have) === JSON.stringify(next)) return;
    this.shows = { ...this.shows, [show.id]: next };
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
    this.#persist();
  }

  /** Brings a show to the front of the deck; the rest keep their order. */
  toFront(id: number) {
    this.later = this.later.filter((x) => x !== id);
    this.front = id;
    this.#persist();
  }

  #persist() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = window.setTimeout(() => this.save(), 250);
  }

  save() {
    clearTimeout(this.#saveTimer);
    const saved: Saved = { v: 1, me: this.me, etag: this.#etag, shows: this.shows, entries: this.entries, ticks: this.ticks, settings: this.settings, later: this.later, front: this.front };
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
      localStorage.setItem(QUEUE, JSON.stringify(this.queue));
    } catch {
      // Full: an account's library is on the server anyway; a guest's stays in memory until it fits.
    }
  }

  // ----- the server -----

  /** Hello: who's signed in, whether the catalogue is TMDB's, the push key. Then the library. */
  async start() {
    try {
      const hello = await get<{ me: Me | null; live: boolean; vapid: string | null }>('/api/hello');
      this.live = hello.live;
      this.vapid = hello.vapid;
      if (!hello.me && this.me) this.#signedOut();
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
    if (!this.me || this.syncing || !navigator.onLine) return;
    this.syncing = true;
    try {
      while (this.queue.length) {
        const batch = this.queue.slice(0, 400);
        try {
          await post('/api/ops', { ops: batch });
        } catch (error) {
          if (error instanceof ApiError && error.status === 400) {
            // One the server can't take (a show it doesn't know): dropped, not retried forever.
            this.queue = this.queue.slice(batch.length);
            continue;
          }
          throw error;
        }
        this.queue = this.queue.slice(batch.length);
        this.save();
      }
      await this.#pull();
      this.#retry = 0;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) this.#signedOut();
      else this.#scheduleSync(Math.min(60_000, 2000 * 2 ** this.#retry++));
    } finally {
      this.syncing = false;
    }
  }

  async #pull() {
    const res = await fetch(inLang('/api/library'), { credentials: 'same-origin', headers: this.#etag ? { 'if-none-match': this.#etag } : {} });
    if (res.status === 304) return;
    if (res.status === 401) throw new ApiError(401, 'sign in');
    if (!res.ok) throw new ApiError(res.status, res.statusText);
    const data = (await res.json()) as {
      me: Me;
      shows: Record<number, Show>;
      entries: Entry[];
      ticks: [number, number, number, number, string][];
    };
    this.#etag = res.headers.get('etag');
    this.me = data.me;
    this.settings = cleanSettings(data.me.settings);
    this.shows = { ...data.shows };
    this.entries = Object.fromEntries(data.entries.map((e) => [e.show, e]));
    this.ticks = ticksFromRows(data.ticks);
    // Whatever was changed here since (and isn't on the server yet) goes back on top.
    for (const op of this.queue) this.#local(op);
    this.later = this.later.filter((id) => id in this.entries);
    if (this.front !== null && !(this.front in this.entries)) this.front = null;
    this.save();
  }

  /** After signing in or creating an account: this device's guest library joins hers. */
  async signedIn(me: Me) {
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
      if (ops.length || JSON.stringify(this.settings) !== JSON.stringify(DEFAULTS)) ops.push({ t: 'settings', settings: this.settings });
      this.queue = [...ops, ...this.queue];
    }
    this.#etag = null;
    this.save();
    await this.sync();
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
    this.save();
  }

  async signOut() {
    await post('/api/auth/logout').catch(() => undefined);
    this.#signedOut();
  }

  forget() {
    this.#signedOut();
  }

  setSettings(patch: Partial<Settings>) {
    this.apply({ t: 'settings', settings: { ...this.settings, ...patch } });
  }
}

export const lib = new Library();

/** All shows in her library, as [show, entry] pairs. */
export function libraryShows() {
  return Object.values(lib.entries)
    .map((e) => [lib.shows[e.show], e] as const)
    .filter(([s]) => !!s);
}
