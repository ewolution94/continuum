<script lang="ts">
  // A show's poster: TMDB's through our cache, or one drawn from its art (the demo shows, and any
  // show without a poster). The drawn one waits underneath until the picture is in.
  import { img } from '../lib/api.ts';
  import { poster } from '../lib/poster.ts';
  import type { Art } from '../lib/library.svelte.ts';

  let {
    show,
    size = 'w342',
    titled = true,
    eager = false,
    class: cls = '',
  }: {
    show: { id: number; title: string; poster: string | null; art?: Art | null };
    size?: 'w92' | 'w185' | 'w342' | 'w500' | 'w780';
    titled?: boolean;
    eager?: boolean;
    class?: string;
  } = $props();

  let loaded = $state(false);
  let failed = $state(false);
  const src = $derived(failed ? null : img(show.poster, size));
  const drawn = $derived(!src || !loaded ? poster(show, { titled }) : '');
  $effect(() => {
    void show.poster;
    loaded = false;
    failed = false;
  });
</script>

<span class="poster {cls}">
  {#if drawn}<span class="fallback">{@html drawn}</span>{/if}
  {#if src}
    <img
      {src}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      class:shown={loaded}
      onload={() => (loaded = true)}
      onerror={() => (failed = true)}
    />
  {/if}
</span>
