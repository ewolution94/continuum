<script lang="ts">
  // Library: her shows by list (Watching, Waiting, Want, Done; Paused and Dropped when there are
  // any), filtered by her services, as posters or as the index.
  import { lib, libraryShows, type Card } from '../lib/library.svelte.ts';
  import { hm, t } from '../lib/i18n.svelte.ts';
  import { minutesSeen, subLine } from '../lib/shows.ts';
  import { openShow } from '../lib/ui.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { I, slot } from '../lib/icons.ts';
  import { LISTS } from '../../shared/progress.mjs';
  import Poster from './Poster.svelte';
  import Logos from './Logos.svelte';
  import IndexList from './IndexList.svelte';

  let { active }: { active: boolean } = $props();
  type List = (typeof LISTS)[number];

  let list = $state<List>('watching');
  let filter = $state<'all' | 'mine' | 'none'>('all');

  const shows = $derived(libraryShows().map(([show, entry]) => ({ show, entry, p: lib.progress(show.id) })));
  const counts = $derived(Object.fromEntries(LISTS.map((l) => [l, shows.filter((x) => x.p.list === l).length])) as Record<List, number>);
  const lists = $derived(LISTS.filter((l) => !['paused', 'dropped'].includes(l) || counts[l] > 0));
  const watched = $derived(shows.reduce((m, x) => m + minutesSeen(x.show.id), 0));

  // The first list with something in it, the first time Library opens.
  let picked = false;
  $effect(() => {
    if (picked || !shows.length) return;
    picked = true;
    list = lists.find((l) => counts[l] > 0) ?? 'watching';
  });

  const visible = $derived.by(() => {
    let out = shows.filter((x) => x.p.list === list);
    if (filter !== 'all') out = out.filter((x) => (lib.onHers(x.show.providers).length > 0) === (filter === 'mine'));
    const airOf = (x: (typeof out)[number]) => x.p.upcoming?.air ?? '9999';
    if (list === 'waiting') out.sort((a, b) => airOf(a).localeCompare(airOf(b)));
    else if (list === 'want') out.sort((a, b) => b.entry.added - a.entry.added);
    else out.sort((a, b) => b.entry.touched - a.entry.touched);
    return out;
  });
  const cards = $derived(visible.map((x) => ({ ...x.show, providers: x.show.providers ?? undefined }) as Card));
  const view = $derived(lib.settings.view);
</script>

<section class="view" aria-labelledby="lib-h">
  <header class="head">
    <div>
      <h1 id="lib-h">{t('lib.title')}</h1>
      <p class="sub">{t('lib.sub', { n: shows.length, time: hm(watched) })}</p>
    </div>
    <ewo-segmented size="sm" value={view} label={t('lib.view')} onchange={(e) => lib.setSettings({ view: e.detail.value as 'posters' | 'index' })}>
      <option value="posters">{t('lib.view.posters')}</option>
      <option value="index">{t('lib.view.index')}</option>
    </ewo-segmented>
  </header>

  {#if !shows.length}
    <ewo-empty heading={t('lib.empty.all')}>
      {t('lib.empty.all.body')}
      <ewo-button slot="actions" variant="primary" onclick={() => go('/search')}>{@html slot(I.search)}{t('home.first.find')}</ewo-button>
    </ewo-empty>
  {:else}
    <div class="bar">
      <div class="chips" role="group" aria-label={t('lib.shelf')}>
        {#each lists as l (l)}
          <button class="chip" aria-pressed={list === l} onclick={() => (list = l)}>{t(`list.${l}` as never)} <span class="n">{counts[l]}</span></button>
        {/each}
      </div>
      {#if lib.settings.services.length}
        <div class="chips" role="group" aria-label={t('lib.services')}>
          {#each [['all', 'lib.services.all'], ['mine', 'lib.services.mine'], ['none', 'lib.services.none']] as [f, label] (f)}
            <button class="chip" aria-pressed={filter === f} onclick={() => (filter = f as typeof filter)}>{t(label as never)}</button>
          {/each}
        </div>
      {/if}
    </div>

    {#if !visible.length}
      <ewo-empty compact heading={t(`lib.empty.${list}` as never)}></ewo-empty>
    {:else if view === 'index'}
      <IndexList items={cards} sub={subLine} />
    {:else}
      <div class="grid">
        {#each visible as x (x.show.id)}
          {@const mine = lib.onHers(x.show.providers)}
          {@const frac = x.p.aired ? Math.round((x.p.watched / x.p.aired) * 100) : 0}
          <a class="gi" href="/show/{x.show.id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(x.show.id, e.currentTarget.querySelector('.poster')); }}>
            <span style="position:relative;display:block">
              <Poster show={x.show} size="w342" />
              {#if mine.length}<span class="logos"><Logos providers={mine} max={2} /></span>{/if}
              {#if list === 'watching' || list === 'paused'}<i class="gbar" style:--p="{frac}%"></i>{/if}
            </span>
            <b>{x.show.title}</b>
            <small>{subLine(x.show.id)}</small>
          </a>
        {/each}
      </div>
    {/if}
  {/if}
</section>
