// The catalogue: TMDB, read through our own server, and the demo shows until TMDB's token is set.
//
//  - Search goes through here (the key stays off the page); results are kept a day.
//  - A show is fetched once, when the first person adds or opens it, and kept while anyone follows
//    it. The nightly refresh re-reads the shows TMDB's change feed names, and the stalest few every
//    night, so nothing is older than TMDB's six months. Watch providers are read again weekly.
//  - Posters, stills and logos are fetched once and kept on the volume (/img/<size>/<file>):
//    TMDB's file names change when the picture does, so they're cached for a year.
//
// TMDB's terms: non-commercial use, the TMDB logo and its notice in the app, JustWatch credited for
// the watch providers (src/components/Credits.svelte).

import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { withDeadline } from './deadline.mjs';
import { DEMO_IDS, demoCard, demoProviderList, demoSearch, demoShow, demoSimilar } from './demo.mjs';

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
// Shows are kept in German, the friends' language, with the English texts beside them (`en`): the
// page asks for its own language and gets the German one wherever TMDB has no English.
const LANG = 'de-DE';
const LANGS = { de: 'de-DE', en: 'en-US' };
const REGION = 'DE';
const DAY = 86_400_000;
export const IMAGE_SIZES = new Set(['w92', 'w185', 'w342', 'w500', 'w780']);
const FILE = /^[A-Za-z0-9_-]{4,64}\.(jpg|png|svg)$/;

/** At most this many requests to TMDB at once (its limit is about 50 a second). */
const PARALLEL = 4;

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

/** TMDB's watch providers for Germany, in our shape. */
function providersOf(raw) {
  const de = raw?.results?.[REGION];
  const list = (xs) =>
    (xs ?? [])
      .slice()
      .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
      .map((p) => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path ?? null }));
  return { link: de?.link ?? null, flat: list(de?.flatrate), free: list(de?.free), ads: list(de?.ads), rent: list(de?.rent), buy: list(de?.buy) };
}

/** One episode, as an array to keep the library small: [number, title, air date, runtime, overview, still]. */
const episodeOf = (e) => [e.episode_number, e.name || '', e.air_date || null, e.runtime || null, e.overview || '', e.still_path || null];

/** TMDB's stand-in name for an episode it has no title for in a language ("Episode 3", "Folge 3"). */
const PLACEHOLDER = /^(episode|folge|episodio|épisode)\s*\d+$/i;

/** The English texts of a show and its episodes, from TMDB's English show and seasons. */
function englishOf(base, seasons) {
  return {
    title: base?.name || '',
    overview: base?.overview || '',
    genres: (base?.genres ?? []).map((g) => g.name),
    eps: Object.fromEntries(seasons.map(({ n, eps }) => [n, eps.map((e) => [PLACEHOLDER.test(e.name || '') ? '' : e.name || '', e.overview || ''])])),
  };
}

/**
 * A stored show in the page's language: German as stored, or with the English texts over it where
 * TMDB has them. Never carries `en` itself (the page gets one language).
 */
export function localize(data, lang) {
  if (!data) return data;
  const { en, ...de } = data;
  if (lang !== 'en' || !en) return { ...de, lang: 'de' };
  return {
    ...de,
    lang: 'en',
    title: en.title || de.title,
    overview: en.overview || de.overview,
    genres: en.genres?.length ? en.genres : de.genres,
    seasons: (de.seasons ?? []).map((s) => {
      const tr = en.eps?.[s.n] ?? [];
      return { n: s.n, eps: s.eps.map((e, i) => (tr[i] ? [e[0], tr[i][0] || e[1], e[2], e[3], tr[i][1] || e[4], e[5]] : e)) };
    }),
  };
}

/** A search result or a "more like this" card. */
const cardOf = (r, genres) => ({
  id: r.id,
  title: r.name,
  original: r.original_name,
  year: r.first_air_date ? Number(r.first_air_date.slice(0, 4)) : null,
  poster: r.poster_path ?? null,
  art: null,
  overview: r.overview ?? '',
  genres: (r.genre_ids ?? []).map((g) => genres.get(g)).filter(Boolean),
});

/**
 * @param {{ store: ReturnType<import('./store.mjs').openStore>, token?: string, dataDir: string,
 *   fetcher?: typeof fetch, now?: () => number, log?: Pick<Console, 'warn' | 'error'> }} options
 */
export function createCatalog({ store, token = '', dataDir, fetcher = fetch, now = Date.now, log = console }) {
  const live = !!token;
  const imgDir = path.join(dataDir, 'img');
  let inFlight = 0;
  const queue = [];
  const searches = new Map();
  const similars = new Map();
  const fetching = new Map();
  const translating = new Map();
  const images = new Map();
  /** Watch providers of shows nobody tracks (search results, "more like this"), kept a week. */
  const providerCache = new Map();
  const genreMaps = new Map();
  let providerList;

  async function slot() {
    if (inFlight < PARALLEL) return void inFlight++;
    await new Promise((resolve) => queue.push(resolve));
    inFlight++;
  }
  function release() {
    inFlight--;
    queue.shift()?.();
  }

  /** One TMDB request, on our own clock. */
  async function tmdb(pathname, params = {}) {
    const url = new URL(API + pathname);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    await slot();
    try {
      return await withDeadline(12_000, async (signal) => {
        const res = await fetcher(url, { signal, headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`TMDB ${res.status}`);
        return res.json();
      });
    } finally {
      release();
    }
  }

  async function genres(lang = 'de') {
    const have = genreMaps.get(lang);
    if (have) return have;
    const out = await tmdb('/genre/tv/list', { language: LANGS[lang] ?? LANG });
    const map = new Map((out?.genres ?? []).map((g) => [g.id, g.name]));
    genreMaps.set(lang, map);
    return map;
  }

  /** Every season of a show in one language, twenty to a request: [{ n, eps: [TMDB episode] }]. */
  async function seasonsOf(id, numbers, language) {
    const seasons = [];
    for (let i = 0; i < numbers.length; i += 20) {
      const chunk = numbers.slice(i, i + 20);
      const part = await tmdb(`/tv/${id}`, { language, append_to_response: chunk.map((n) => `season/${n}`).join(',') });
      for (const n of chunk) {
        const s = part?.[`season/${n}`];
        if (s) seasons.push({ n, eps: s.episodes ?? [] });
      }
    }
    return seasons;
  }

  /** Fetches a show and every season from TMDB, in German and English, and stores it. */
  async function fetchShow(id) {
    const base = await tmdb(`/tv/${id}`, { language: LANG, append_to_response: 'external_ids,watch/providers' });
    if (!base) return undefined;
    const numbers = (base.seasons ?? []).map((s) => s.season_number).sort((a, b) => a - b);
    const seasons = (await seasonsOf(id, numbers, LANG)).map(({ n, eps }) => ({ n, eps: eps.map(episodeOf) }));
    const en = await english(id, numbers).catch(() => undefined);
    const data = {
      id,
      title: base.name,
      original: base.original_name,
      year: base.first_air_date ? Number(base.first_air_date.slice(0, 4)) : null,
      ended: base.status === 'Ended' || base.status === 'Canceled',
      genres: (base.genres ?? []).map((g) => g.name),
      overview: base.overview ?? '',
      poster: base.poster_path ?? null,
      backdrop: base.backdrop_path ?? null,
      art: null,
      runtime: base.episode_run_time?.[0] ?? null,
      network: base.networks?.[0]?.name ?? null,
      seasons,
      ids: { tmdb: id, imdb: base.external_ids?.imdb_id ?? null, tvdb: base.external_ids?.tvdb_id ?? null },
      ...(en && { en }),
    };
    const at = now();
    store.putShow(id, data, at);
    store.putProviders(id, providersOf(base['watch/providers']), at);
    return store.show(id);
  }

  /**
   * Where a show streams, for a search result or a "more like this" card: from the store when
   * someone tracks it, else asked once a week. A failure is no providers, not a failed search.
   */
  async function providersFor(id) {
    const stored = store.show(id);
    if (stored?.providers) return stored.providers;
    const hit = providerCache.get(id);
    if (hit && hit.at > now() - 7 * DAY) return hit.value;
    try {
      const value = providersOf(await tmdb(`/tv/${id}/watch/providers`));
      providerCache.set(id, { at: now(), value });
      if (providerCache.size > 5000) providerCache.delete(providerCache.keys().next().value);
      return value;
    } catch {
      return null;
    }
  }
  const withProviders = (cards) => Promise.all(cards.map(async (c) => ({ ...c, providers: await providersFor(c.id) })));

  /** A show's English texts from TMDB. */
  async function english(id, numbers) {
    const base = await tmdb(`/tv/${id}`, { language: LANGS.en });
    return englishOf(base, await seasonsOf(id, numbers, LANGS.en));
  }

  /** Adds the English texts to a show stored before they were kept. Concurrent callers share one fetch. */
  function translate(row) {
    let pending = translating.get(row.id);
    if (!pending) {
      pending = (async () => {
        const en = await english(row.id, (row.data.seasons ?? []).map((s) => s.n));
        const fresh = store.show(row.id);
        if (!fresh?.data) return row;
        store.putShow(row.id, { ...fresh.data, en }, fresh.fetched ?? now());
        return store.show(row.id);
      })().finally(() => translating.delete(row.id));
      translating.set(row.id, pending);
    }
    return pending;
  }

  /**
   * A show from the store, fetched first if it isn't there; for English, with its English texts
   * (fetched now for a show stored before they were kept; German if that fails). Concurrent callers
   * share one fetch.
   */
  async function ensure(id, lang = 'de') {
    const row = await ensureStored(id);
    if (lang !== 'en' || !row || id < 0 || row.data?.en || !live) return row;
    return translate(row).catch(() => row);
  }

  async function ensureStored(id) {
    if (id < 0) {
      const demo = demoShow(id, now());
      return demo && { id, data: demo.data, providers: demo.providers };
    }
    const have = store.show(id);
    if (have) return have;
    if (!live) return undefined;
    let pending = fetching.get(id);
    if (!pending) {
      pending = fetchShow(id).finally(() => fetching.delete(id));
      fetching.set(id, pending);
    }
    return pending;
  }

  return {
    live,

    /** Search results for a query (cards), kept a day. */
    async search(query, lang = 'de') {
      const q = String(query ?? '').trim().slice(0, 80);
      if (!q) return [];
      if (!live) return demoSearch(q, now());
      const key = `${lang}:${q.toLowerCase()}`;
      const hit = searches.get(key);
      if (hit && hit.at > now() - DAY) return hit.promise;
      const promise = (async () => {
        const [out, g] = await Promise.all([tmdb('/search/tv', { query: q, language: LANGS[lang] ?? LANG, include_adult: 'false', page: 1 }), genres(lang)]);
        return withProviders((out?.results ?? []).slice(0, 20).map((r) => cardOf(r, g)));
      })();
      searches.set(key, { at: now(), promise });
      promise.catch(() => searches.delete(key));
      if (searches.size > 500) searches.delete(searches.keys().next().value);
      return promise;
    },

    ensure,
    /** Whether a stored show still lacks its English texts (the library fills them in the background). */
    untranslated: (row) => live && row?.id > 0 && !!row.data && !row.data.en,
    translate: (row) => translate(row).catch(() => row),

    /** Ids in the demo catalogue, for the empty state's suggestions. */
    demoIds: () => (live ? [] : DEMO_IDS.slice()),
    demoCard: (id) => demoCard(id, now()),
    /** A demo show as the store would hold it (they move with the calendar, so they're never stored). */
    demoShow(id) {
      const demo = demoShow(id, now());
      return demo && { id, data: demo.data, providers: demo.providers };
    },

    /** "More like this": TMDB's recommendations for a show, kept a day. */
    async similar(id, lang = 'de') {
      if (id < 0 || !live) return demoSimilar(id, now());
      const key = `${lang}:${id}`;
      const hit = similars.get(key);
      if (hit && hit.at > now() - DAY) return hit.promise;
      const promise = (async () => {
        const [out, g] = await Promise.all([tmdb(`/tv/${id}/recommendations`, { language: LANGS[lang] ?? LANG, page: 1 }), genres(lang)]);
        return withProviders((out?.results ?? []).slice(0, 12).map((r) => cardOf(r, g)));
      })();
      similars.set(key, { at: now(), promise });
      promise.catch(() => similars.delete(key));
      if (similars.size > 500) similars.delete(similars.keys().next().value);
      return promise;
    },

    /** Every streaming service in Germany, for the settings' picker, kept a week. */
    async providers() {
      if (!live) return demoProviderList();
      if (providerList && providerList.at > now() - 7 * DAY) return providerList.promise;
      const promise = (async () => {
        const out = await tmdb('/watch/providers/tv', { language: LANG, watch_region: REGION });
        return (out?.results ?? [])
          .slice()
          .sort((a, b) => (a.display_priorities?.[REGION] ?? a.display_priority ?? 99) - (b.display_priorities?.[REGION] ?? b.display_priority ?? 99))
          .map((p) => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path ?? null }));
      })();
      providerList = { at: now(), promise };
      promise.catch(() => (providerList = undefined));
      return promise;
    },

    /**
     * A picture from TMDB's image server, kept on the volume. Returns the file's path, or null for
     * a name or size we don't serve.
     */
    async image(size, file) {
      if (!IMAGE_SIZES.has(size) || !FILE.test(file)) return null;
      const target = path.join(imgDir, size, file);
      try {
        await stat(target);
        return target;
      } catch {}
      if (!live) return null;
      const key = `${size}/${file}`;
      let pending = images.get(key);
      if (!pending) {
        pending = (async () => {
          const body = await withDeadline(15_000, async (signal) => {
            const res = await fetcher(`${IMG}/${size}/${file}`, { signal });
            if (!res.ok) return null;
            return Buffer.from(await res.arrayBuffer());
          });
          if (!body || body.length > 8 * 1024 * 1024) return null;
          await mkdir(path.dirname(target), { recursive: true });
          const tmp = `${target}.${process.pid}.tmp`;
          await writeFile(tmp, body);
          await rename(tmp, target);
          return target;
        })().finally(() => images.delete(key));
        images.set(key, pending);
      }
      return pending;
    },

    readImage: (file) => readFile(file),

    /**
     * The nightly refresh: the shows TMDB changed since the last run, the stalest few, and watch
     * providers older than a week. Returns what it did, for the log and the tests.
     */
    async refresh() {
      if (!live) return { changed: 0, stale: 0, providers: 0, dropped: 0 };
      const tracked = new Set(store.trackedShows().filter((id) => id > 0));
      const last = Number(store.meta('refreshed') ?? 0) || now() - DAY;
      const from = ymd(Math.max(last - DAY, now() - 13 * DAY));
      const changed = new Set();
      for (let page = 1; page <= 100; page++) {
        const out = await tmdb('/tv/changes', { start_date: from, end_date: ymd(now()), page });
        for (const r of out?.results ?? []) if (tracked.has(r.id)) changed.add(r.id);
        if (!out || page >= (out.total_pages ?? 1)) break;
      }
      for (const id of store.staleShows(20)) if (id > 0) changed.add(id);
      for (const id of changed) {
        try {
          await fetchShow(id);
        } catch (error) {
          log.warn(`refresh ${id}: ${error.message}`);
        }
      }
      let providers = 0;
      for (const id of store.staleProviders(now() - 7 * DAY, 60)) {
        if (id < 0 || changed.has(id)) continue;
        try {
          const out = await tmdb(`/tv/${id}/watch/providers`);
          if (out) {
            store.putProviders(id, providersOf(out), now());
            providers++;
          }
        } catch (error) {
          log.warn(`providers ${id}: ${error.message}`);
        }
      }
      const dropped = store.dropUntracked(now() - DAY);
      store.setMeta('refreshed', now());
      store.setMeta('epoch', Number(store.meta('epoch') ?? 0) + 1);
      return { changed: changed.size, stale: 0, providers, dropped };
    },
  };
}
