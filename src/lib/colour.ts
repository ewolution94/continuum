// The glow behind the deck and the show page: two colours from the poster. A drawn poster has them
// in its art; a TMDB poster gives them up through a canvas (its own origin, /img/, so the canvas
// isn't tainted): the most vivid tone, and the ground. Kept per poster on this device.

import { img } from './api.ts';
import { artOf } from './poster.ts';
import type { Art } from './library.svelte.ts';

export type Glow = { a1: string; a2: string };
const KEY = 'continuum:glow';
let cache: Record<string, Glow> = {};
try {
  cache = JSON.parse(localStorage.getItem(KEY) ?? '{}');
} catch {}
const pending = new Map<string, Promise<Glow | null>>();

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

function measure(src: string): Promise<Glow | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      try {
        const w = 24;
        const h = 36;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(image, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        let best = { score: -1, r: 0, g: 0, b: 0 };
        let dark = [0, 0, 0, 0];
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max ? (max - min) / max : 0;
          const score = sat * (max / 255) * (max > 60 ? 1 : 0.2);
          if (score > best.score) best = { score, r, g, b };
          if (max < 110) dark = [dark[0] + r, dark[1] + g, dark[2] + b, dark[3] + 1];
        }
        const a2 = dark[3] ? hex(dark[0] / dark[3], dark[1] / dark[3], dark[2] / dark[3]) : '#141418';
        resolve({ a1: hex(best.r, best.g, best.b), a2 });
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** The glow for a show, at once when it's known, else after the poster has been read. */
export function glowNow(show: { id: number; poster: string | null; art?: Art | null }): Glow {
  if (show.poster && cache[show.poster]) return cache[show.poster];
  const art = artOf(show);
  return { a1: art.ui, a2: art.pal[0] };
}

export async function glow(show: { id: number; poster: string | null; art?: Art | null }): Promise<Glow> {
  const fallback = glowNow(show);
  if (!show.poster || cache[show.poster]) return fallback;
  const file = show.poster;
  let p = pending.get(file);
  if (!p) {
    p = measure(img(file, 'w92')!);
    pending.set(file, p);
  }
  const found = await p;
  if (!found) return fallback;
  cache[file] = found;
  const keys = Object.keys(cache);
  if (keys.length > 400) delete cache[keys[0]];
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {}
  return found;
}
