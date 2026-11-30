// Her numbers, from the dated ticks: time watched, episodes, shows finished, the last twelve months,
// the shows she spent most time with, and the days in a row. Episodes beside every time, for when she
// keeps the time hidden (settings.watchTime).

import { lib } from './library.svelte.ts';
import { dayBefore } from '../../shared/progress.mjs';

export function stats() {
  const year = lib.day.slice(0, 4);
  const months = new Map<string, number>();
  const monthEps = new Map<string, number>();
  const perShow = new Map<number, number>();
  const showEps = new Map<number, number>();
  const days = new Set<string>();
  let minutes = 0;
  let episodes = 0;
  let thisYear = 0;
  let yearEps = 0;
  for (const [idText, runs] of Object.entries(lib.ticks)) {
    const id = Number(idText);
    const show = lib.shows[id];
    if (!show) continue;
    const rt = new Map<string, number>();
    for (const s of show.seasons) for (const ep of s.eps) rt.set(`${s.n}:${ep[0]}`, ep[3] ?? show.runtime ?? 45);
    for (const ticks of Object.values(runs)) {
      for (const [k, day] of Object.entries(ticks)) {
        const m = rt.get(k) ?? show.runtime ?? 45;
        minutes += m;
        episodes++;
        days.add(day);
        if (day.startsWith(year)) {
          thisYear += m;
          yearEps++;
        }
        months.set(day.slice(0, 7), (months.get(day.slice(0, 7)) ?? 0) + m);
        monthEps.set(day.slice(0, 7), (monthEps.get(day.slice(0, 7)) ?? 0) + 1);
        perShow.set(id, (perShow.get(id) ?? 0) + m);
        showEps.set(id, (showEps.get(id) ?? 0) + 1);
      }
    }
  }
  // The last twelve months, oldest first.
  const bars: { month: string; minutes: number; episodes: number }[] = [];
  const [y, mo] = lib.day.split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(y, mo - 1 - i, 1);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    bars.push({ month: `${k}-01`, minutes: months.get(k) ?? 0, episodes: monthEps.get(k) ?? 0 });
  }
  let streak = 0;
  let day = days.has(lib.day) ? lib.day : dayBefore(lib.day);
  while (days.has(day)) {
    streak++;
    day = dayBefore(day);
  }
  const finished = Object.keys(lib.entries).filter((id) => lib.timesWatched(Number(id)) > 0).length;
  const top = [...perShow.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, m]) => ({ id, minutes: m, episodes: showEps.get(id) ?? 0 }));
  return { minutes, episodes, thisYear, yearEps, year, bars, streak, finished, top };
}
