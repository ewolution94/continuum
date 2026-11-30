// Where someone is in a show: the next episode, what's aired, which list it belongs in. The same code
// on the page (Up next, Library, the show page) and on the server (the morning notification).
//
// A show's episodes come as arrays to keep the library small: [number, title, air date, runtime]
// (the show page's copy adds the summary and the still).

/** @typedef {[number, string, string | null, number | null, string?, string?]} Episode */
/** @typedef {{ n: number, eps: Episode[] }} Season */
/** @typedef {{ s: number, e: number, title: string, air: string | null, runtime: number | null }} Ep */
/** @typedef {'want' | 'watching' | 'waiting' | 'finished' | 'paused' | 'dropped'} List */

export const LISTS = /** @type {const} */ (['watching', 'waiting', 'want', 'finished', 'paused', 'dropped']);

/** Today as YYYY-MM-DD on this clock (the device's own day, or the server's TZ). */
export function today(at = Date.now()) {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The day before a YYYY-MM-DD day. */
export function dayBefore(day) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export const key = (s, e) => `${s}:${e}`;

/**
 * The episodes in watching order: the seasons, and the specials after them when asked for.
 * @param {{ seasons?: Season[] }} show
 * @param {{ specials?: boolean }} [opts]
 * @returns {Ep[]}
 */
export function episodes(show, { specials = false } = {}) {
  const seasons = (show?.seasons ?? []).filter((s) => s.n > 0 || specials);
  seasons.sort((a, b) => (a.n === 0 ? 1 : b.n === 0 ? -1 : a.n - b.n));
  const out = [];
  for (const season of seasons) {
    for (const ep of season.eps) out.push({ s: season.n, e: ep[0], title: ep[1], air: ep[2], runtime: ep[3] });
  }
  return out;
}

/** Whether an episode is out by `day`: it has a date, and the date has come. */
export const aired = (ep, day) => !!ep.air && ep.air <= day;

/**
 * Everything the lists need about one show for one person.
 * @param {{ seasons?: Season[], ended?: boolean }} show
 * @param {Set<string>} seen the "s:e" keys ticked in the current watch-through
 * @param {string} day today, YYYY-MM-DD
 * @param {{ specials?: boolean, state?: string | null, run?: number }} [opts]
 */
export function progress(show, seen, day, { specials = false, state = null, run = 0 } = {}) {
  const all = episodes(show, { specials });
  const out = all.filter((ep) => aired(ep, day));
  let watched = 0;
  let next;
  for (const ep of out) {
    if (seen.has(key(ep.s, ep.e))) watched++;
    else next ??= ep;
  }
  // The next one to come out: the first after today, for "Coming up" and the Waiting list.
  const upcoming = all.find((ep) => ep.air && ep.air > day);
  /** @type {List} */
  let list;
  if (state === 'paused' || state === 'dropped') list = state;
  else if (!out.length) list = 'waiting';
  else if (watched === 0 && run === 0) list = 'want';
  else if (!next) list = show?.ended && !upcoming ? 'finished' : 'waiting';
  else list = 'watching';
  return { total: all.length, aired: out.length, watched, left: out.length - watched, next, upcoming, list };
}

/** The episodes up to and including one, in watching order, that aren't ticked yet ("Mark up to here"). */
export function upTo(show, seen, s, e, { specials = false } = {}) {
  const list = [];
  for (const ep of episodes(show, { specials: specials || s === 0 })) {
    if (!seen.has(key(ep.s, ep.e))) list.push([ep.s, ep.e]);
    if (ep.s === s && ep.e === e) return list;
  }
  return [];
}
