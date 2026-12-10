<script lang="ts">
  import { untrack } from 'svelte';
  import { route, nav, go, tabOf, showOf, type Tab } from './lib/router.svelte.ts';
  import { lib, libraryShows, type Provider } from './lib/library.svelte.ts';
  import { get } from './lib/api.ts';
  import { deckOrder, relocalize } from './lib/shows.ts';
  import { t, locale } from './lib/i18n.svelte.ts';
  import { I } from './lib/icons.ts';
  import { ui, typing, RM } from './lib/ui.svelte.ts';
  import { lockScroll } from '../vendor/ewo/elements/scroll-lock.js';
  import Home from './components/Home.svelte';
  import Library from './components/Library.svelte';
  import Search from './components/Search.svelte';
  import Me from './components/Me.svelte';
  import ShowPage from './components/ShowPage.svelte';
  import Join from './components/Join.svelte';
  import Owner from './components/Owner.svelte';
  import Privacy from './components/Privacy.svelte';
  import Logos from './components/Logos.svelte';

  const tab = $derived(tabOf(route.path));
  const showId = $derived(showOf(route.path));
  const invite = $derived(/^\/i\/([A-Za-z0-9_-]{16,64})\/?$/.exec(route.path)?.[1] ?? null);
  const reset = $derived(/^\/reset\/([A-Za-z0-9_-]{16,64})\/?$/.exec(route.path)?.[1] ?? null);
  const page = $derived(invite ? 'join' : reset ? 'reset' : route.path === '/owner' ? 'owner' : route.path === '/privacy' ? 'privacy' : null);

  // The language she reads in goes to the account too: the morning notification is written in it.
  $effect(() => {
    const lang = locale();
    if (lib.me && lib.settings.lang !== lang) untrack(() => lib.setSettings({ lang }));
  });

  // Titles and summaries in her language too (TMDB's English where it has one).
  $effect(() => {
    const lang = locale();
    untrack(() => void relocalize(lang));
  });

  // Under a show page the tab it came from stays; an address the app doesn't know opens Up next.
  let current = $state<Tab>(untrack(() => tabOf(route.path)) ?? 'home');
  const scrolls: Partial<Record<Tab, number>> = {};
  const views: Partial<Record<Tab, HTMLElement>> = {};
  $effect.pre(() => {
    const next = tab;
    if (!next || next === untrack(() => current)) return;
    scrolls[untrack(() => current)] = scrollY;
    current = next;
    requestAnimationFrame(() => {
      scrollTo({ top: scrolls[next] ?? 0 });
      // The top bar starts as the new tab's scroll has it, without fading out the old tab's title.
      switching = true;
      scrolled = (scrolls[next] ?? 0) > 46;
      requestAnimationFrame(() => (switching = false));
      // The tab comes in with a short fade, so the switch reads as one move rather than a cut.
      if (!RM()) views[next]?.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  });

  // A guest with a few shows gets a dot on You (they live on this device only until she has an
  // account), until she has opened You once: then it's said, and a dot that never left only
  // distracted (the user, 2026-12-10).
  const SEEN_ME = 'continuum:seen-me';
  let seenMe = $state(untrack(() => {
    try {
      return localStorage.getItem(SEEN_ME) === '1';
    } catch {
      return false;
    }
  }));
  $effect(() => {
    if (current !== 'me' || seenMe) return;
    seenMe = true;
    try {
      localStorage.setItem(SEEN_ME, '1');
    } catch {
      /* private mode: the dot simply stays off for this visit */
    }
  });
  const nudge = $derived(!seenMe && !lib.me && Object.keys(lib.entries).length > 2);

  // Past the big title, the small one shows in the top bar.
  let scrolled = $state(false);
  let switching = $state(false);
  const onScroll = () => (scrolled = scrollY > 46);

  // The page under a show stays where it was; the show scrolls on its own.
  $effect(() => {
    if (showId === null) return;
    return lockScroll();
  });

  // On a wide screen the tab bar stands up as a rail: the mark, the sections with their counts, her
  // services, and her name at the foot.
  const counts = $derived<Partial<Record<Tab, number>>>(ui.wide ? { home: deckOrder().length, library: libraryShows().length } : {});
  let providers = $state<Provider[]>([]);
  $effect(() => {
    if (!ui.wide || !lib.settings.services.length || providers.length) return;
    get<{ providers: Provider[] }>('/api/providers').then((r) => (providers = r.providers)).catch(() => undefined);
  });
  const services = $derived(providers.filter((p) => lib.settings.services.includes(p.id)));
  // A click on them opens their picker on You (the user, 2026-12-10). The sheet lives on You, so the
  // page goes there first: open in a hidden tab, it would hold the page as an unseen modal.
  function pickServices() {
    go('/me');
    ui.pick = 'services';
  }

  // `/` jumps to Search from anywhere.
  function onKey(e: KeyboardEvent) {
    if (e.key !== '/' || typing(e) || page) return;
    e.preventDefault();
    go('/search');
  }

  const TABS: [Tab, string, string, keyof typeof I][] = [
    ['home', '/', 'tab.home', 'stack'],
    ['library', '/library', 'tab.library', 'grid'],
    ['search', '/search', 'tab.search', 'search'],
    ['me', '/me', 'tab.me', 'me'],
  ];
</script>

<svelte:window onkeydown={onKey} onscroll={onScroll} />
<div class="amb" style:--a1={ui.glow.a1} style:--a2={ui.glow.a2}></div>

{#if page === 'join' && invite}
  <Join code={invite} />
{:else if page === 'reset' && reset}
  <Join reset={reset} />
{:else if page === 'owner'}
  <Owner />
{:else if page === 'privacy'}
  <Privacy />
{:else}
  <main inert={showId !== null} class:scrolled class:switching>
    <div hidden={current !== 'home'} bind:this={views.home}><Home active={current === 'home' && showId === null} /></div>
    <div hidden={current !== 'library'} bind:this={views.library}><Library active={current === 'library'} /></div>
    <div hidden={current !== 'search'} bind:this={views.search}><Search active={current === 'search'} /></div>
    <div hidden={current !== 'me'} bind:this={views.me}><Me active={current === 'me'} /></div>
  </main>
  <nav class="tabs" aria-label={t('nav.sections')}>
    {#if ui.wide}<div class="brand"><img src="/icon.svg" alt="" width="30" height="30" /><b>Continuum</b></div>{/if}
    {#each TABS as [id, href, label, icon] (id)}
      <a {href} onclick={nav} aria-current={current === id && (showId === null || ui.wide) ? 'page' : undefined}>
        {@html I[icon]}<span>{t(label as never)}</span>
        {#if counts[id]}<em>{counts[id]}</em>{/if}
        {#if id === 'me' && nudge}<i class="dot" aria-hidden="true"></i>{/if}
      </a>
    {/each}
    {#if ui.wide}
      {#if services.length}
        <button type="button" class="rsvc" title={t('nav.services.edit')} aria-label={t('nav.services.edit')} onclick={pickServices}>
          <small>{t('nav.services')}</small><span class="tray"><Logos providers={services} max={8} /></span>
        </button>
      {/if}
      {#if lib.me}<a class="racc" href="/me/account" onclick={nav} aria-current={route.path === '/me/account' ? 'page' : undefined}><span class="av" aria-hidden="true">{lib.me.name.slice(0, 1).toUpperCase()}</span><span>{lib.me.name}</span></a>{/if}
    {/if}
  </nav>
  {#if showId !== null}
    {#key showId}<ShowPage id={showId} />{/key}
  {/if}
{/if}
