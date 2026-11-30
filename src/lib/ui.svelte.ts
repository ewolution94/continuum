// What the screens share that isn't her library: the glow's colours, and the poster a show page
// grows out of.

import { go } from './router.svelte.ts';
import type { Glow } from './colour.ts';

export const ui = $state<{ glow: Glow; from: HTMLElement | null }>({
  glow: { a1: '#333338', a2: '#111114' },
  from: null,
});

export const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Opens a show's page, growing out of the poster that was tapped. */
export function openShow(id: number, from?: Element | null) {
  ui.from = (from as HTMLElement) ?? null;
  go(`/show/${id}`);
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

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
  clone.innerHTML = poster.innerHTML;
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
