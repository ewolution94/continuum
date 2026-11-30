<script lang="ts">
  // Library: every show of hers on one page, in sections by list (Watching, Waiting, Want, Paused,
  // then Done and Dropped folded to a row), as posters or as one index. Lists with nothing in them
  // don't show. Her services filter and the view are two small buttons in the header (the user,
  // 2026-11-30: two rows of pills with counts of 0 were "confusing and overloaded", and the first
  // pill opened on an empty list while she had a show). On a wide screen a row of chips shows one
  // list alone.
  import { lib, libraryShows, type Card } from '../lib/library.svelte.ts';
  import { hm, t } from '../lib/i18n.svelte.ts';
  import { minutesSeen, subLine } from '../lib/shows.ts';
  import { openShow, ui } from '../lib/ui.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { I, slot } from '../lib/icons.ts';
  import { LISTS } from '../../shared/progress.mjs';
  import Poster from './Poster.svelte';
  import Logos from './Logos.svelte';
  import IndexList from './IndexList.svelte';
  import ViewToggle from './ViewToggle.svelte';

  let { active }: { active: boolean } = $props();
  type List = (typeof LISTS)[number];
  type Filter = 'all' | 'mine' | 'none';

  // Paused comes before the finished lists: it's a show she means to go back to.
  const ORDER: List[] = ['watching', 'waiting', 'want', 'paused', 'finished', 'dropped'];
  const FOLDED: List[] = ['finished', 'dropped'];

  let only = $state<List | null>(null);
  let filter = $state<Filter>('all');
  let filterOpen = $state(false);
  let unfolded = $state<Partial<Record<List, boolean>>>({});

  const shows = $derived(libraryShows().map(([show, entry]) => ({ show, entry, p: lib.progress(show.id) })));
  const counts = $derived(Object.fromEntries(LISTS.map((l) => [l, shows.filter((x) => x.p.list === l).length])) as Record<List, number>);
  const watched = $derived(shows.reduce((m, x) => m + minutesSeen(x.show.id), 0));
  const hasServices = $derived(lib.settings.services.length > 0);
  // A filter set before her services were cleared would hide everything without a button to undo it.
  const shown = $derived<Filter>(hasServices ? filter : 'all');

  function itemsOf(l: List) {
    let out = shows.filter((x) => x.p.list === l);
    if (shown !== 'all') out = out.filter((x) => (lib.onHers(x.show.providers).length > 0) === (shown === 'mine'));
    const airOf = (x: (typeof out)[number]) => x.p.upcoming?.air ?? '9999';
    if (l === 'waiting') out.sort((a, b) => airOf(a).localeCompare(airOf(b)));
    else if (l === 'want') out.sort((a, b) => b.entry.added - a.entry.added);
    else out.sort((a, b) => b.entry.touched - a.entry.touched);
    return out;
  }
  const sections = $derived((ui.wide && only ? [only] : ORDER).map((l) => ({ l, items: itemsOf(l) })).filter((x) => x.items.length));
  const lists = $derived(ORDER.filter((l) => counts[l] > 0));
  const toCard = (x: (typeof shows)[number]) => ({ ...x.show, providers: x.show.providers ?? undefined }) as Card;
  const cards = $derived(sections.flatMap((x) => x.items.map(toCard)));
  const view = $derived(lib.settings.view);

  // A folded list shows one row of posters: as many as fit across.
  let gridWidth = $state(360);
  const perRow = $derived(Math.max(1, Math.floor((gridWidth + 10) / ((ui.wide ? 148 : gridWidth >= 590 ? 140 : 104) + 10))));

  const FILTERS: [Filter, string][] = [
    ['all', 'lib.filter.all'],
    ['mine', 'lib.filter.on'],
    ['none', 'lib.filter.off'],
  ];
  function pick(f: Filter) {
    filter = f;
    filterOpen = false;
  }
</script>

{#snippet posters(items: ReturnType<typeof itemsOf>, l: List)}
  <div class="grid" bind:clientWidth={gridWidth}>
    {#each items as x (x.show.id)}
      {@const mine = lib.onHers(x.show.providers)}
      {@const frac = x.p.aired ? Math.round((x.p.watched / x.p.aired) * 100) : 0}
      <a class="gi" href="/show/{x.show.id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(x.show.id, e.currentTarget.querySelector('.poster')); }}>
        <span style="position:relative;display:block">
          <Poster show={x.show} size="w342" />
          {#if mine.length}<span class="logos"><Logos providers={mine} max={2} /></span>{/if}
          {#if l === 'watching' || l === 'paused'}<i class="gbar" style:--p="{frac}%"></i>{/if}
        </span>
        <b>{x.show.title}</b>
        <small>{subLine(x.show.id)}</small>
      </a>
    {/each}
  </div>
{/snippet}

<section class="view" aria-labelledby="lib-h">
  <div class="topbar" aria-hidden="true"><span>{t('lib.title')}</span></div>
  <header class="head">
    <div>
      <h1 id="lib-h">{t('lib.title')}</h1>
      <p class="sub">{lib.settings.watchTime ? t('lib.sub', { n: shows.length, time: hm(watched) }) : t('lib.sub.plain', { n: shows.length })}</p>
    </div>
    {#if shows.length}
      <div class="head-acts">
        {#if hasServices}
          <button class="iconbtn" class:on={shown !== 'all'} aria-label={t('lib.filter')} title={t('lib.filter')} aria-haspopup="dialog" onclick={() => (filterOpen = true)}>{@html I.filter}</button>
        {/if}
        <ViewToggle />
      </div>
    {/if}
  </header>

  {#if !shows.length}
    <ewo-empty heading={t('lib.empty.all')}>
      {t('lib.empty.all.body')}
      <ewo-button slot="actions" variant="primary" onclick={() => go('/search')}>{@html slot(I.search)}{t('home.first.find')}</ewo-button>
    </ewo-empty>
  {:else}
    {#if ui.wide && lists.length > 1}
      <div class="bar">
        <div class="chips" role="group" aria-label={t('lib.shelf')}>
          {#each lists as l (l)}
            <button class="chip" aria-pressed={only === l} onclick={() => (only = only === l ? null : l)}>{t(`list.${l}` as never)} <span class="n">{counts[l]}</span></button>
          {/each}
        </div>
      </div>
    {/if}
    {#if shown !== 'all'}
      <p class="filtered">
        <span>{t(shown === 'mine' ? 'lib.filter.on' : 'lib.filter.off')}</span>
        <button onclick={() => (filter = 'all')}>{t('lib.filter.clear')}</button>
      </p>
    {/if}

    {#if !sections.length}
      <ewo-empty compact heading={t('lib.filtered.empty')}></ewo-empty>
    {:else if view === 'index'}
      <IndexList items={cards} sub={subLine} cols={ui.wide} />
    {:else}
      {#each sections as x (x.l)}
        {@const folded = FOLDED.includes(x.l) && !unfolded[x.l] && x.items.length > perRow && !(ui.wide && only)}
        <section class="lsec" aria-labelledby="lsec-{x.l}">
          <h2 id="lsec-{x.l}">{t(`list.${x.l}` as never)} <span>{x.items.length}</span></h2>
          {@render posters(folded ? x.items.slice(0, perRow) : x.items, x.l)}
          {#if FOLDED.includes(x.l) && x.items.length > perRow && !(ui.wide && only)}
            <button class="more" aria-expanded={!folded} onclick={() => (unfolded = { ...unfolded, [x.l]: folded })}>
              {folded ? t('lib.fold.show', { n: x.items.length }) : t('lib.fold.hide')}{@html I.chevron}
            </button>
          {/if}
        </section>
      {/each}
    {/if}
  {/if}
</section>

<ewo-sheet open={filterOpen} label={t('lib.filter')} oncancel={() => (filterOpen = false)} onclose={() => (filterOpen = false)}>
  <span slot="heading" class="sheet-h"><b>{t('lib.filter')}</b><small>{t('lib.filter.hint')}</small></span>
  <div class="menu" role="radiogroup" aria-label={t('lib.filter')}>
    {#each FILTERS as [f, label] (f)}
      <button role="radio" aria-checked={shown === f} class="choice" onclick={() => pick(f)}>
        <span class="tick" aria-hidden="true">{#if shown === f}{@html I.check}{/if}</span>{t(label as never)}
      </button>
    {/each}
  </div>
</ewo-sheet>
