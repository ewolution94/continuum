<script lang="ts">
  // A show's poster: TMDB's picture through our cache, or one drawn from its art (the demo shows, a
  // show without a poster, a picture that wouldn't load). While the picture is on its way the frame
  // shimmers like the page's skeletons, or shows a smaller copy that is already in (`under`: the poster
  // a show page grows out of); never the drawn one, which then turned into the photo like a second
  // poster.
  import { img } from '../lib/api.ts';
  import { poster } from '../lib/poster.ts';
  import type { Art } from '../lib/library.svelte.ts';

  let {
    show,
    size = 'w342',
    titled = true,
    eager = false,
    under = null,
    class: cls = '',
  }: {
    show: { id: number; title: string; poster: string | null; art?: Art | null };
    size?: 'w92' | 'w185' | 'w342' | 'w500' | 'w780';
    titled?: boolean;
    eager?: boolean;
    /** A picture of the same poster that is already loaded, shown until this one is. */
    under?: string | null;
    class?: string;
  } = $props();

  // What loaded and what failed is kept by address, never reset by an effect: a fresher copy of the
  // same show (the show page's, a sync) reset it while the picture was already in, no load came
  // again, and the drawn poster stayed for good (the user's "images sometimes don't load", 2026-11-30).
  let loadedSrc = $state<string | null>(null);
  let failedSrc = $state<string | null>(null);
  let retried = $state<string | null>(null);
  const want = $derived(img(show.poster, size));
  // A second try goes past every cache on the way (a dropped or slow first fetch); then the drawn one.
  const src = $derived(!want || want === failedSrc ? null : retried === want ? `${want}?r=1` : want);
  const loaded = $derived(!!src && loadedSrc === src);
  // Already in the browser's memory when it was drawn (back on a list, the same poster again): no fade.
  let instant = $state(false);

  function ready(el: HTMLImageElement) {
    if (el.complete && el.naturalWidth) {
      instant = true;
      loadedSrc = el.getAttribute('src');
    }
  }
  function onload(e: Event) {
    loadedSrc = (e.currentTarget as HTMLImageElement).getAttribute('src');
  }
  function onerror() {
    const w = want;
    if (!w) return;
    if (retried !== w) setTimeout(() => (retried = w), 1500);
    else failedSrc = w;
  }
</script>

<span class="poster {cls}" class:loading={!!src && !loaded && !under}>
  {#if !src && !under}<span class="fallback">{@html poster(show, { titled })}</span>{/if}
  {#if under}<img class="under" src={under} alt="" decoding="sync" />{/if}
  {#if src}
    <img {src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" class:shown={loaded} class:instant {onload} {onerror} use:ready />
  {/if}
</span>
