// Shows from the catalogue (the whole show, summaries and stills too, for its page), adding one to
// the library, and the lines the lists say about a show.

import { get, inLang } from './api.ts';
import { code, fmtWhen, hm, locale, t } from './i18n.svelte.ts';
import { lib, libraryShows, type Card, type Providers, type Show } from './library.svelte.ts';
import { episodes } from '../../shared/progress.mjs';

const full = new Map<string, Promise<Show>>();

/** The whole show from the server, once per page visit (a refetch after an hour). */
export function loadShow(id: number, { fresh = false } = {}): Promise<Show> {
  const key = `${locale()}:${id}`;
  let p = full.get(key);
  if (!p || fresh) {
    p = get<{ show: Show; providers: Providers }>(inLang(`/api/show/${id}`)).then(({ show, providers }) => {
      const out = { ...show, providers };
      if (lib.has(id)) lib.remember(out);
      return out;
    });
    full.set(key, p);
    p.catch(() => full.delete(key));
    setTimeout(() => full.get(key) === p && full.delete(key), 3_600_000);
  }
  return p;
}

/**
 * Her shows' titles and summaries follow the language she reads in: an account's library comes again
 * in it; a guest's copies are fetched again, one at a time (a newer call stops an older one).
 */
let relocalizing = 0;
export async function relocalize(lang: string) {
  const mine = ++relocalizing;
  const stale = Object.values(lib.shows).filter((s) => !s.demo && s.id > 0 && (s.lang ?? 'de') !== lang);
  if (!stale.length) return;
  if (lib.me) return void lib.sync();
  for (const show of stale) {
    if (mine !== relocalizing) return;
    await loadShow(show.id, { fresh: true }).catch(() => undefined);
  }
}

/** Adds a show to her library (Want to watch, until she ticks something). */
export async function addShow(id: number) {
  const show = await loadShow(id);
  lib.remember(show);
  lib.apply({ t: 'add', show: id, at: Date.now() });
  return show;
}

/** What a card in Library or the index says under the title. */
export function subLine(id: number): string {
  const show = lib.shows[id];
  if (!show) return '';
  const p = lib.progress(id);
  const entry = lib.entry(id);
  switch (p.list) {
    case 'watching':
      return t('sub.next', { code: code(p.next!.s, p.next!.e) });
    case 'waiting':
      if (!p.upcoming?.air) return t('sub.soon');
      return p.upcoming.e === 1 ? t('sub.starts', { s: p.upcoming.s, day: fmtWhen(p.upcoming.air, lib.day) }) : t('sub.ep', { e: p.upcoming.e, day: fmtWhen(p.upcoming.air, lib.day) });
    case 'want':
      return t('sub.want', { n: p.aired, time: hm(minutesLeft(id)) });
    case 'finished': {
      const times = lib.timesWatched(id);
      if (times > 1) return t('sub.times', { n: times });
      return lib.settings.watchTime ? t('sub.finished', { time: hm(minutesSeen(id)) }) : t('sub.finished.plain');
    }
    case 'paused':
      return p.next ? t('sub.paused', { code: code(p.next.s, p.next.e) }) : t('list.paused');
    case 'dropped':
      return t('sub.dropped');
  }
  void entry;
  return '';
}

const runtimeOf = (show: Show, rt: number | null) => rt ?? show.runtime ?? 45;

/** Minutes of aired episodes she hasn't seen in this watch-through. */
export function minutesLeft(id: number) {
  const show = lib.shows[id];
  if (!show) return 0;
  const seen = lib.seen(id);
  let m = 0;
  for (const ep of episodes(show, { specials: lib.settings.specials })) {
    if (ep.air && ep.air <= lib.day && !seen.has(`${ep.s}:${ep.e}`)) m += runtimeOf(show, ep.runtime);
  }
  return m;
}

/** Minutes she's watched of a show, every watch-through. */
export function minutesSeen(id: number) {
  const show = lib.shows[id];
  const runs = lib.ticks[id];
  if (!show || !runs) return 0;
  const rt = new Map<string, number>();
  for (const season of show.seasons) for (const ep of season.eps) rt.set(`${season.n}:${ep[0]}`, runtimeOf(show, ep[3]));
  let m = 0;
  for (const days of Object.values(runs)) for (const k of Object.keys(days)) m += rt.get(k) ?? runtimeOf(show, null);
  return m;
}

/**
 * Up next, in order: the shows she's watching, the most recently watched first, a show with an
 * episode newer than her last tick at the front of it, the ones she sent back at the end. One she
 * brought to the front (from the queue beside the deck on a wide screen) goes first.
 */
export function deckOrder(): number[] {
  const watching = libraryShows()
    .filter(([s]) => lib.progress(s.id).list === 'watching')
    .map(([s, e]) => {
      const p = lib.progress(s.id);
      const fresh = p.next?.air ? new Date(`${p.next.air}T08:00:00`).getTime() : 0;
      return { id: s.id, at: Math.max(e.touched, fresh > e.touched ? fresh : 0) };
    })
    .sort((a, b) => b.at - a.at)
    .map((x) => x.id);
  const back = lib.later.filter((id) => watching.includes(id));
  const out = [...watching.filter((id) => !back.includes(id)), ...back];
  const i = lib.front === null ? -1 : out.indexOf(lib.front);
  if (i > 0) out.unshift(...out.splice(i, 1));
  return out;
}

/** Shows a stretch of quiet makes a show stalled: no tick and no new episode for this many days. */
export const STALL_DAYS = 30;

/**
 * Up next's shows nothing has happened in for a while (no tick, no new episode since), the quietest
 * first, with the weeks: Up next offers to pause one, so the deck holds what she's really watching.
 */
export function stalled(order: number[], now = Date.now()) {
  const out: { id: number; weeks: number }[] = [];
  for (const id of order) {
    const next = lib.progress(id).next;
    const fresh = next?.air ? new Date(`${next.air}T08:00:00`).getTime() : 0;
    const days = Math.floor((now - Math.max(lib.entry(id)?.touched ?? now, fresh)) / 864e5);
    if (days >= STALL_DAYS) out.push({ id, weeks: Math.floor(days / 7) });
  }
  return out.sort((a, b) => b.weeks - a.weeks);
}

/** Shows on her list she hasn't started, the ones on her services first, then the newest. */
export function wantList() {
  return libraryShows()
    .filter(([s]) => lib.progress(s.id).list === 'want')
    .sort(([a, ea], [b, eb]) => Number(lib.onHers(b.providers).length > 0) - Number(lib.onHers(a.providers).length > 0) || eb.added - ea.added)
    .map(([s]) => s.id);
}

/** The next few episodes to come out of her shows, soonest first. */
export function comingUp(limit = 10) {
  const out: { id: number; s: number; e: number; air: string }[] = [];
  for (const [show, entry] of libraryShows()) {
    if (entry.state === 'dropped') continue;
    let n = 0;
    for (const ep of episodes(show, { specials: false })) {
      if (!ep.air || ep.air <= lib.day) continue;
      out.push({ id: show.id, s: ep.s, e: ep.e, air: ep.air });
      if (++n >= 2) break;
    }
  }
  return out.sort((a, b) => a.air.localeCompare(b.air)).slice(0, limit);
}

/** A title for sorting: without a leading article. */
export const sortKey = (title: string) => title.replace(/^(the|a|an|der|die|das|ein|eine)\s+/i, '');

/** Case and accents folded, ß as ss: for matching what she types. */
export const fold = (s: string) =>
  String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss');

export type { Card };
