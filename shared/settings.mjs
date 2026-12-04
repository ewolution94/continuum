// A person's settings: the same defaults and the same cleaning on the page (a guest keeps them on
// the device) and on the server (an account keeps them with the library, so every device agrees).

/** @typedef {{ services: number[], summaries: boolean, stills: boolean, specials: boolean,
 *   ratings: boolean, similar: boolean, watchTime: boolean, buy: boolean, view: 'posters' | 'index',
 *   startAt: 'first' | 'latest', push: boolean, lang: 'de' | 'en' }} Settings */

/** @type {Settings} */
export const DEFAULTS = Object.freeze({
  /** Her streaming services (TMDB provider ids): they mark, sort and filter everything. */
  services: [],
  /** Episode summaries, hidden until she asks (spoilers). */
  summaries: false,
  /** Episode pictures, hidden the same way. */
  stills: false,
  /** Specials (season 0), left out of progress and "up next". */
  specials: false,
  /** Her own stars on a show. */
  ratings: false,
  /** "More like this" on a show's page. */
  similar: true,
  /** The time she has spent watching: hours in You, the library and the credits. Off for whoever would
   *  rather not know (a friend, 2026-12-01); the time still to go shows either way. */
  watchTime: true,
  /** Where to rent or buy a show, beside where it streams and where it's free (the user, 2026-12-04). */
  buy: false,
  /** Library and search: posters, or the index (C's list). */
  view: 'posters',
  /** A show she hasn't started opens on its first season, or on its latest (a show watched from the
   *  newest season on, like Bauer sucht Frau; the user, 2026-12-04). */
  startAt: 'first',
  /** The morning notification, for every show that isn't quiet. */
  push: true,
  /** The phone's language, kept so the morning notification speaks it too. */
  lang: 'de',
});

const BOOLEANS = ['summaries', 'stills', 'specials', 'ratings', 'similar', 'watchTime', 'buy', 'push'];

/**
 * The settings from `input` laid over `base`: known keys only, each of the right type.
 * @param {unknown} input
 * @param {Partial<Settings>} [base]
 * @returns {Settings}
 */
export function cleanSettings(input, base = DEFAULTS) {
  const out = { ...DEFAULTS, ...base };
  const src = input && typeof input === 'object' ? /** @type {Record<string, unknown>} */ (input) : {};
  for (const key of BOOLEANS) if (typeof src[key] === 'boolean') out[key] = src[key];
  if (src.view === 'posters' || src.view === 'index') out.view = src.view;
  if (src.startAt === 'first' || src.startAt === 'latest') out.startAt = src.startAt;
  if (src.lang === 'de' || src.lang === 'en') out.lang = src.lang;
  if (Array.isArray(src.services)) {
    out.services = [...new Set(src.services.filter((n) => Number.isInteger(n) && n > 0 && n < 1e7))].slice(0, 40);
  }
  return /** @type {Settings} */ (out);
}
