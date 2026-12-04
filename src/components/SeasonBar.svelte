<script lang="ts">
  // The seasons as a row of pills that scrolls sideways once they don't fit (Clinch's nav bar; the
  // user, 2026-12-04: a show with 22 seasons broke the segmented control). The pills share the width
  // while they fit; past that the row scrolls, a fade and a chevron mark each side with more behind it,
  // and the chosen season is brought into view.
  import { t } from '../lib/i18n.svelte.ts';

  let { seasons, current, onpick }: { seasons: { n: number }[]; current: number; onpick: (n: number) => void } = $props();

  const SLACK = 2;
  const FADE = 28;
  let row: HTMLDivElement | undefined = $state();
  let start = $state(false);
  let end = $state(false);

  function edges() {
    if (!row) return;
    const hidden = row.scrollWidth - row.clientWidth;
    start = row.scrollLeft > SLACK;
    end = hidden > SLACK && row.scrollLeft < hidden - SLACK;
  }

  $effect(() => {
    if (!row) return;
    const ro = new ResizeObserver(edges);
    ro.observe(row);
    edges();
    return () => ro.disconnect();
  });

  // The chosen season in the middle of the row: at once the first time, smoothly after that (and the
  // edges again when the seasons change: the show's full copy can bring more than the stored one).
  let placed = false;
  $effect(() => {
    void current;
    void seasons.length;
    const el = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !el) return;
    const left = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2;
    const smooth = placed && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'instant' });
    placed = true;
    edges();
  });

  const mask = $derived(
    start || end
      ? `linear-gradient(to right, ${start ? `transparent 0, #000 ${FADE}px` : '#000 0'}, ${end ? `#000 calc(100% - ${FADE}px), transparent 100%` : '#000 100%'})`
      : 'none',
  );

  function scrollBy(dir: number) {
    row?.scrollBy({ left: dir * row.clientWidth * 0.7, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  const label = (n: number) => (n === 0 ? t('show.specials') : seasons.length > 3 ? t('show.season.short', { n }) : t('show.season.n', { n }));
</script>

<div class="sb">
  <div class="sb-row" bind:this={row} onscroll={edges} role="group" aria-label={t('show.season')} style:mask-image={mask} style:-webkit-mask-image={mask}>
    {#each seasons as s (s.n)}
      <button type="button" aria-current={s.n === current ? 'true' : undefined} onclick={() => onpick(s.n)}>{label(s.n)}</button>
    {/each}
  </div>
  <button type="button" class="cue" class:on={start} tabindex="-1" aria-hidden="true" onclick={() => scrollBy(-1)}>
    <svg viewBox="0 0 7 12"><path d="M6 1 1 6l5 5" /></svg>
  </button>
  <button type="button" class="cue end" class:on={end} tabindex="-1" aria-hidden="true" onclick={() => scrollBy(1)}>
    <svg viewBox="0 0 7 12"><path d="M1 1l5 5-5 5" /></svg>
  </button>
</div>

<style>
  .sb {
    position: relative;
    min-width: 0;
    border-radius: 999px;
    border: 1px solid var(--line2);
    background: rgb(255 255 255 / 0.04);
    padding: 2px;
  }
  .sb-row {
    display: flex;
    gap: 2px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    border-radius: 999px;
    contain: paint;
    scrollbar-width: none;
  }
  .sb-row::-webkit-scrollbar {
    display: none;
  }
  .sb-row button {
    flex: 1 0 auto;
    min-width: 44px;
    border: 0;
    border-radius: 999px;
    padding: 7px 14px;
    background: none;
    color: var(--ink2);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition:
      background-color 0.2s,
      color 0.2s;
  }
  .sb-row button:hover {
    color: var(--ink);
  }
  .sb-row button[aria-current='true'] {
    background: var(--ink);
    color: var(--bg);
  }
  .sb-row button:focus-visible {
    outline: 2px solid var(--acc, var(--amber));
    outline-offset: -2px;
  }
  .cue {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 28px;
    display: grid;
    place-items: center;
    border: 0;
    padding: 0;
    background: none;
    color: var(--ink);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.3s;
    cursor: pointer;
  }
  .cue.end {
    left: auto;
    right: 0;
  }
  .cue.on {
    opacity: 0.8;
    pointer-events: auto;
  }
  .cue svg {
    width: 7px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
