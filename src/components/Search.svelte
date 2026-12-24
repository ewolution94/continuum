<script lang="ts">
  // Search: TMDB through our server (German and English titles both work), her services first. As
  // posters with + to add, or as the index. Until TMDB's token is set, the demo shows.
  import { onMount } from 'svelte';
  import { lib, type Card } from '../lib/library.svelte.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { get, inLang } from '../lib/api.ts';
  import { addShow } from '../lib/shows.ts';
  import { I } from '../lib/icons.ts';
  import { say, oops } from '../lib/toast.ts';
  import { openShow, flyToLibrary, RM, ui } from '../lib/ui.svelte.ts';
  import Poster from './Poster.svelte';
  import Logos from './Logos.svelte';
  import IndexList from './IndexList.svelte';
  import ViewToggle from './ViewToggle.svelte';

  let { active }: { active: boolean } = $props();

  let q = $state('');
  let results = $state<Card[] | null>(null);
  let loading = $state(false);
  let failed = $state(false);
  let suggestions = $state<Card[]>([]);
  let timer = 0;
  let seq = 0;
  let field: HTMLElement & { focus(): void };
  let grid = $state<HTMLElement>();

  onMount(() => {
    get<{ results: Card[] }>('/api/suggest')
      .then((r) => (suggestions = r.results))
      .catch(() => undefined);
  });

  // Focus the field when Search opens with nothing typed yet.
  $effect(() => {
    if (active && !q) requestAnimationFrame(() => field?.focus?.());
  });

  function input(value: string) {
    q = value;
    clearTimeout(timer);
    const query = value.trim();
    // Whatever is still on its way was asked for something else.
    const mine = ++seq;
    failed = false;
    if (!query) {
      results = null;
      loading = false;
      return;
    }
    loading = true;
    timer = window.setTimeout(async () => {
      try {
        const r = await get<{ results: Card[] }>(inLang(`/api/search?q=${encodeURIComponent(query)}`));
        if (mine !== seq) return;
        results = r.results;
        failed = false;
        requestAnimationFrame(stagger);
      } catch {
        if (mine === seq) failed = true;
      } finally {
        if (mine === seq) loading = false;
      }
    }, 320);
  }

  function stagger() {
    if (RM() || !grid) return;
    grid.querySelectorAll('.gi').forEach((el, i) =>
      el.animate([{ opacity: 0, transform: 'translateY(16px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: Math.min(i, 12) * 45, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }),
    );
  }

  const shown = $derived(results ?? (q.trim() ? [] : suggestions));
  const hasServices = $derived(lib.settings.services.length > 0);
  const mineFirst = $derived(hasServices ? shown.filter((c) => lib.onHers(c.providers).length) : []);
  const rest = $derived(hasServices ? shown.filter((c) => !lib.onHers(c.providers).length) : shown);

  async function add(id: number, from: Element | null) {
    flyToLibrary(from);
    try {
      const show = await addShow(id);
      say(t('toast.added', { title: show.title }), () => lib.apply({ t: 'remove', show: id }));
    } catch {
      oops();
    }
  }
</script>

{#snippet cardsGrid(list: Card[])}
  <div class="grid">
    {#each list as c (c.id)}
      {@const mine = lib.onHers(c.providers)}
      <div class="gi">
        <a href="/show/{c.id}" aria-label={c.title} style="display:block;position:relative" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(c.id, e.currentTarget.querySelector('.poster')); }}>
          <Poster show={c} size="w342" />
          {#if mine.length}<span class="logos"><Logos providers={mine} max={2} /></span>{/if}
        </a>
        {#if lib.has(c.id)}
          <span class="in" role="img" aria-label={t('search.in')}>{@html I.check}</span>
        {:else}
          <button class="add" aria-label={t('search.add', { title: c.title })} onclick={(e) => add(c.id, e.currentTarget)}>{@html I.plus}</button>
        {/if}
        <b>{c.title}</b>
        {#if c.original && c.original !== c.title}<span class="orig">{c.original}</span>{/if}
        <small>{[mine[0]?.name ?? c.providers?.flat?.[0]?.name, c.year].filter(Boolean).join(' · ')}</small>
      </div>
    {/each}
  </div>
{/snippet}

<section class="view" aria-labelledby="search-h">
  <div class="topbar" aria-hidden="true"><span>{t('search.title')}</span></div>
  <header class="head">
    <div>
      <h1 id="search-h">{t('search.title')}</h1>
      <p class="sub">{t('search.sub')}</p>
    </div>
    <div class="head-acts"><ViewToggle /></div>
  </header>
  <div class="q">
    <!-- Text with the search keyboard, not type="search": its own clear button stood beside ours. -->
    <ewo-field bind:this={field} label={t('search.label')} nolabel inputmode="search" placeholder={t('search.placeholder')} value={q} oninput={(e) => input(e.detail.value)} autocomplete="off">
      <span slot="start" class="q-icon" aria-hidden="true">{@html I.search}</span>
      {#if q}<button slot="end" class="clear" aria-label={t('search.clear')} onclick={() => (input(''), (field as HTMLElement | undefined)?.focus())}>{@html I.x}</button>{/if}
    </ewo-field>
  </div>

  <div bind:this={grid}>
    {#if loading && !results}
      <div class="grid">
        {#each Array(6) as _, i (i)}<span class="gi"><ewo-skeleton height="150px" radius="md"></ewo-skeleton><ewo-skeleton width="70%" height="12px"></ewo-skeleton></span>{/each}
      </div>
    {:else if failed && q.trim()}
      <ewo-empty compact tone="bad" heading={t('search.failed')}></ewo-empty>
    {:else if q.trim() && results && !results.length}
      <ewo-empty compact heading={t('search.none', { q: q.trim() })}>{t('search.none.body')}</ewo-empty>
    {:else if shown.length}
      {#if !q.trim()}
        <h2 class="group">{t('search.popular')}</h2>
        {#if !lib.live}<p class="note" style="margin-bottom:12px">{t('home.demo')}</p>{/if}
      {/if}
      {#if lib.settings.view === 'index'}
        <IndexList items={[...mineFirst, ...rest]} query={q} onadd={add} cols={ui.wide} />
      {:else}
        {#if mineFirst.length}
          <h2 class="group">{t('search.mine')}</h2>
          {@render cardsGrid(mineFirst)}
          {#if rest.length}<h2 class="group" style="margin-top:24px">{t('search.other')}</h2>{/if}
        {/if}
        {@render cardsGrid(rest)}
      {/if}
      {#if !hasServices && q.trim()}<p class="note" style="margin-top:18px">{t('search.services.hint')}</p>{/if}
    {/if}
  </div>
</section>
