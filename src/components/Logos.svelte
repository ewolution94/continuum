<script lang="ts">
  // Streaming services as their logos (TMDB's, from JustWatch), or their initials without one.
  import { img } from '../lib/api.ts';
  import type { Provider } from '../lib/library.svelte.ts';

  let { providers, max = 3, large = false }: { providers: Provider[]; max?: number; large?: boolean } = $props();
  const initials = (name: string) => name.replace(/[^A-Za-z0-9+ ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2) || '?';
</script>

{#each providers.slice(0, max) as p (p.id)}
  <span class="logo" class:lg={large} title={p.name}>
    {#if p.logo}<img src={img(p.logo, 'w92')} alt={p.name} loading="lazy" decoding="async" />{:else}<span aria-label={p.name}>{initials(p.name)}</span>{/if}
  </span>
{/each}
