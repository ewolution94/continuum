<script lang="ts">
  import { untrack } from 'svelte';
  import { route, nav, tabOf, showOf, type Tab } from './lib/router.svelte.ts';
  import { lib } from './lib/library.svelte.ts';
  import { t, locale } from './lib/i18n.svelte.ts';
  import { I } from './lib/icons.ts';
  import { ui } from './lib/ui.svelte.ts';
  import { lockScroll } from '../vendor/ewo/elements/scroll-lock.js';
  import Home from './components/Home.svelte';
  import Library from './components/Library.svelte';
  import Search from './components/Search.svelte';
  import Me from './components/Me.svelte';
  import ShowPage from './components/ShowPage.svelte';
  import Join from './components/Join.svelte';
  import Owner from './components/Owner.svelte';
  import Privacy from './components/Privacy.svelte';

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

  // Under a show page the tab it came from stays; an address the app doesn't know opens Up next.
  let current = $state<Tab>(untrack(() => tabOf(route.path)) ?? 'home');
  const scrolls: Partial<Record<Tab, number>> = {};
  $effect.pre(() => {
    const next = tab;
    if (!next || next === untrack(() => current)) return;
    scrolls[untrack(() => current)] = scrollY;
    current = next;
    requestAnimationFrame(() => scrollTo({ top: scrolls[next] ?? 0 }));
  });

  // The page under a show stays where it was; the show scrolls on its own.
  $effect(() => {
    if (showId === null) return;
    return lockScroll();
  });

  const TABS: [Tab, string, string, keyof typeof I][] = [
    ['home', '/', 'tab.home', 'stack'],
    ['library', '/library', 'tab.library', 'grid'],
    ['search', '/search', 'tab.search', 'search'],
    ['me', '/me', 'tab.me', 'me'],
  ];
</script>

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
  <main inert={showId !== null}>
    <div hidden={current !== 'home'}><Home active={current === 'home' && showId === null} /></div>
    <div hidden={current !== 'library'}><Library active={current === 'library'} /></div>
    <div hidden={current !== 'search'}><Search active={current === 'search'} /></div>
    <div hidden={current !== 'me'}><Me active={current === 'me'} /></div>
  </main>
  <nav class="tabs" aria-label={t('nav.sections')}>
    {#each TABS as [id, href, label, icon] (id)}
      <a {href} onclick={nav} aria-current={current === id && showId === null ? 'page' : undefined}>
        {@html I[icon]}<span>{t(label as never)}</span>
        {#if id === 'me' && !lib.me && Object.keys(lib.entries).length > 2}<i class="dot" aria-hidden="true"></i>{/if}
      </a>
    {/each}
  </nav>
  {#if showId !== null}
    {#key showId}<ShowPage id={showId} />{/key}
  {/if}
{/if}
