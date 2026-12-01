/**
 * The language: the one picked in Settings on this device, else the family's key `ewo:lang`, else
 * Dashboard's default, else the phone's. German and English; English is the reference in
 * strings.ts and German may leave a key out.
 */

import { readConfig } from '../../vendor/ewo/elements/config-client.js';
import { STRINGS } from './strings.ts';

export type Locale = 'en' | 'de';
export type Pick = Locale | 'system';

const KEY = 'continuum:lang';

function detect(): Locale {
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const base = tag?.toLowerCase().split('-')[0];
    if (base === 'de' || base === 'en') return base;
  }
  return 'en';
}

const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const ownPick = stored(KEY);
const lang = $state({
  pick: (ownPick === 'de' || ownPick === 'en' ? ownPick : 'system') as Pick,
  system: detect(),
});
addEventListener('languagechange', () => (lang.system = detect()));

export function locale(): Locale {
  if (lang.pick !== 'system') return lang.pick;
  const family = stored('ewo:lang');
  if (family === 'de' || family === 'en') return family;
  const dashboard = readConfig().lang;
  if (dashboard === 'de' || dashboard === 'en') return dashboard;
  return lang.system;
}

export const languagePick = () => lang.pick;

export function setLanguage(pick: Pick) {
  lang.pick = pick;
  try {
    if (pick === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pick);
  } catch {}
}

$effect.root(() => {
  $effect(() => {
    document.documentElement.lang = locale();
  });
});

type Params = Record<string, string | number>;

export function fill(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

type Dict = typeof STRINGS.en;
type PluralBase = { [K in keyof Dict]: K extends `${infer B}.other` ? B : never }[keyof Dict];
export type Key = (keyof Dict & string) | PluralBase;

/** A string by key; a key ending in `.one`/`.other` is a plural pair: pass `n` and the base. */
export function t(key: Key, params?: Params): string {
  const l = locale();
  let k = key as string;
  if (params && 'n' in params && !(k in STRINGS.en)) {
    k = `${k}.${new Intl.PluralRules(l).select(Number(params.n)) === 'one' ? 'one' : 'other'}`;
  }
  const template = (STRINGS[l] as Record<string, string | undefined>)[k] ?? (STRINGS.en as Record<string, string>)[k] ?? k;
  return fill(template, params);
}

// ----- formats -----

const dayOf = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** A day in a year other than this one: its year goes with it, or 2017's episodes read as this year's. */
const otherYear = (d: Date) => d.getFullYear() !== new Date().getFullYear();

/** "Mon 3 Dec" / "Mo., 3. Dez."; from another year "Fri 1 Dec 2017". With `year`, always the year:
 *  a show's episode list, where "Mon 5 Jan" beside "Fri 1 Dec 2017" left her guessing (a friend, 2026-12-01). */
export const fmtDay = (day: string, year = false) => {
  const d = dayOf(day);
  // The year appended, not Intl's year option: en-GB would also put a comma after the weekday.
  const out = d.toLocaleDateString(locale() === 'de' ? 'de-DE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return year || otherYear(d) ? `${out} ${d.getFullYear()}` : out;
};

/** "3 Dec 2026": a show's episode list, where the year matters and the weekday doesn't (it wrapped the line). */
export const fmtDate = (day: string) => dayOf(day).toLocaleDateString(locale() === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const fmtMonth = (day: string) => dayOf(day).toLocaleDateString(locale() === 'de' ? 'de-DE' : 'en-GB', { month: 'short' });

/** A day relative to today when it's close: Today, Tomorrow, in 3 days; else the date (`year` as in fmtDay). */
export function fmtWhen(day: string, today: string, year = false) {
  const diff = Math.round((dayOf(day).getTime() - dayOf(today).getTime()) / 864e5);
  if (diff === 0) return t('when.today');
  if (diff === 1) return t('when.tomorrow');
  if (diff === -1) return t('when.yesterday');
  if (diff > 1 && diff < 7) return dayOf(day).toLocaleDateString(locale() === 'de' ? 'de-DE' : 'en-GB', { weekday: 'long' });
  return fmtDay(day, year);
}

/** The agenda's day: "Fri" over "4 Dec" this week, "11 Dec" over "Fri" further out; the year under it when it's another. */
export function fmtAgenda(day: string, today: string): [string, string] {
  const d = dayOf(day);
  const diff = Math.round((d.getTime() - dayOf(today).getTime()) / 864e5);
  const loc = locale() === 'de' ? 'de-DE' : 'en-GB';
  const wd = d.toLocaleDateString(loc, { weekday: 'short' });
  const dm = d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
  const yr = otherYear(d) ? ` ${d.getFullYear()}` : '';
  if (diff === 0) return [t('when.today'), dm];
  if (diff === 1) return [t('when.tomorrow'), dm + yr];
  return diff < 7 ? [wd, dm + yr] : [dm, wd + yr];
}

/** Minutes as "2 h 10 min". */
export function hm(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (!h) return t('time.m', { m });
  return m ? t('time.hm', { h, m }) : t('time.h', { h });
}

/** "S2 · E4", or "Special 3" for season 0. */
export const code = (s: number, e: number) => (s === 0 ? t('ep.special', { e }) : `S${s} · E${e}`);

export const num = (n: number) => n.toLocaleString(locale() === 'de' ? 'de-DE' : 'en-GB');
