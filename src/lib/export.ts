// Her data to take along (You → Your data), built here from the library on this device, so it works
// for a guest too and needs no request: a spreadsheet of every ticked episode, or everything as JSON.

import { lib, libraryShows } from './library.svelte.ts';
import { csv } from '../../shared/diary.mjs';
import { key } from '../../shared/progress.mjs';

const stamp = () => lib.day;
const iso = (ms: number) => (ms ? new Date(ms).toISOString() : null);

function save(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Every episode title of a show, by "s:e". */
function titles(id: number) {
  const out = new Map<string, string>();
  for (const season of lib.shows[id]?.seasons ?? []) for (const ep of season.eps) out.set(key(season.n, ep[0]), ep[1]);
  return out;
}

/** One line per ticked episode, oldest first; a byte-order mark so Excel reads the umlauts. */
export function downloadCsv() {
  const rows: (string | number | null)[][] = [['show', 'original title', 'year', 'tmdb id', 'season', 'episode', 'episode title', 'watched on', 'watch-through']];
  const lines: (string | number | null)[][] = [];
  for (const [show] of libraryShows()) {
    const names = titles(show.id);
    for (const [run, days] of Object.entries(lib.ticks[show.id] ?? {})) {
      for (const [k, day] of Object.entries(days)) {
        const [s, e] = k.split(':').map(Number);
        lines.push([show.title, show.original ?? show.title, show.year, show.id > 0 ? show.id : null, s, e, names.get(k) ?? '', day, Number(run) + 1]);
      }
    }
  }
  lines.sort((a, b) => String(a[7]).localeCompare(String(b[7])) || String(a[0]).localeCompare(String(b[0])) || Number(a[4]) - Number(b[4]) || Number(a[5]) - Number(b[5]));
  save(`continuum-${stamp()}.csv`, 'text/csv;charset=utf-8', '﻿' + csv([...rows, ...lines]));
}

/** Everything: each show with its list, state, rating and every watch-through's ticks; her settings. */
export function downloadJson() {
  const shows = libraryShows().map(([show, entry]) => {
    const names = titles(show.id);
    return {
      tmdb: show.id > 0 ? show.id : null,
      title: show.title,
      original: show.original ?? show.title,
      year: show.year,
      list: lib.progress(show.id).list,
      state: entry.state,
      rating: entry.rating,
      added: iso(entry.added),
      watchThroughs: Object.entries(lib.ticks[show.id] ?? {}).map(([run, days]) => ({
        n: Number(run) + 1,
        episodes: Object.entries(days)
          .map(([k, day]) => {
            const [s, e] = k.split(':').map(Number);
            return { season: s, episode: e, title: names.get(k) ?? null, watched: day };
          })
          .sort((a, b) => a.season - b.season || a.episode - b.episode),
      })),
    };
  });
  const out = { app: 'Continuum', exported: new Date().toISOString(), name: lib.me?.name ?? null, settings: lib.settings, shows };
  save(`continuum-${stamp()}.json`, 'application/json', JSON.stringify(out, null, 2));
}
