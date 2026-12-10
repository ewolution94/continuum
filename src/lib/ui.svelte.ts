// What the screens share that isn't her library: the glow's colours, and the poster a show page
// grows out of.

import { go } from './router.svelte.ts';
import type { Glow } from './colour.ts';

// From 960 px (an iPad on its side and up) the rail stands at the left and the screens spread out;
// below that, the phone's layout and tab bar. The same breakpoint as `--rail` in app.css.
const WIDE = matchMedia('(min-width: 960px)');

// `pick`: a sheet on You that another screen asked for (the rail's services open their picker).
export const ui = $state<{ glow: Glow; from: HTMLElement | null; wide: boolean; pick: 'services' | null }>({
  glow: { a1: '#333338', a2: '#111114' },
  from: null,
  wide: WIDE.matches,
  pick: null,
});
WIDE.addEventListener('change', (e) => (ui.wide = e.matches));

/** Not while she types: a key that belongs to a field, or one with a modifier. */
export function typing(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return true;
  const el = (e.composedPath()[0] ?? e.target) as Element | null;
  return !!el?.closest?.('input, textarea, select, [contenteditable], ewo-field, ewo-segmented, ewo-sheet[open]');
}

export const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Opens a show's page, growing out of the poster that was tapped. */
export function openShow(id: number, from?: Element | null) {
  ui.from = (from as HTMLElement) ?? null;
  go(`/show/${id}`);
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * A copy of a poster (or a deck card's face) to fly: the element itself, so its own rules draw it (a
 * drawn or loading one too; copying only its inside left a drawn poster unsized), its picture only
 * if it is in, and that decoded at once (an async decode showed an empty frame for a moment).
 */
export function posterCopy(poster: Element) {
  const copy = poster.cloneNode(true) as HTMLElement;
  copy.removeAttribute('style');
  copy.style.cssText = 'position:absolute;inset:0;width:auto;height:auto;margin:0;border-radius:0;visibility:visible';
  const live = [...poster.querySelectorAll('img')];
  copy.querySelectorAll('img').forEach((el, i) => {
    const from = live[i];
    if (!from?.complete || !from.naturalWidth || !(from.classList.contains('shown') || from.classList.contains('under'))) return void el.remove();
    el.decoding = 'sync';
    el.loading = 'eager';
  });
  return copy;
}

/** The corners of what a poster sits in (the deck's card rounds its face, not the poster). */
export function cornerOf(poster: Element) {
  for (let el: Element | null = poster, i = 0; el && i < 3; el = el.parentElement, i++) {
    const r = getComputedStyle(el).borderTopLeftRadius;
    if (parseFloat(r) > 0) return r;
  }
  return '12px';
}

/** A poster flies into the Library tab (a show just added). */
export function flyToLibrary(from: Element | null) {
  const target = document.querySelector('.tabs a[href="/library"] svg');
  const poster = from?.closest('.gi')?.querySelector('.poster') ?? (from?.matches('.poster') ? from : null);
  const tab = target?.closest('a');
  if (!target || !tab) return;
  const bounce = () => tab.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' });
  if (!poster || RM()) return void bounce();
  const r0 = poster.getBoundingClientRect();
  const rt = target.getBoundingClientRect();
  const clone = document.createElement('div');
  clone.className = 'clone';
  clone.append(posterCopy(poster));
  document.body.append(clone);
  clone
    .animate(
      [
        { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, height: `${r0.height}px`, borderRadius: '12px', opacity: 1 },
        { left: `${rt.left + rt.width / 2 - 24}px`, top: `${rt.top - 110}px`, width: '48px', height: '72px', borderRadius: '8px', opacity: 1, offset: 0.62 },
        { left: `${rt.left + rt.width / 2 - 6}px`, top: `${rt.top + rt.height / 2 - 9}px`, width: '12px', height: '18px', borderRadius: '3px', opacity: 0.2 },
      ],
      { duration: 760, easing: 'cubic-bezier(.45,0,.3,1)' },
    )
    .finished.then(() => {
      clone.remove();
      bounce();
    });
}
