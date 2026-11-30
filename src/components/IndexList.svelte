<script lang="ts">
  // Look C's index in A's night: letter heads, one line per show in condensed caps with dot leaders
  // to its services, the match highlighted, a letter rail to drag along, + to add and a tick once
  // it's hers. In Library a line also says where she is.
  import { lib, type Card } from '../lib/library.svelte.ts';
  import { fold, sortKey } from '../lib/shows.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { I } from '../lib/icons.ts';
  import { openShow, clamp } from '../lib/ui.svelte.ts';
  import Logos from './Logos.svelte';

  let {
    items,
    query = '',
    sub,
    onadd,
    cols = false,
  }: {
    items: Card[];
    query?: string;
    sub?: (id: number) => string;
    onadd?: (id: number, from: Element | null) => void;
    /** Two columns, on a wide screen (without the letter rail). */
    cols?: boolean;
  } = $props();

  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('');
  const letterOf = (title: string) => {
    const c = fold(sortKey(title))[0]?.toUpperCase() ?? '#';
    return c >= 'A' && c <= 'Z' ? c : '#';
  };
  const sorted = $derived(
    [...items].sort((a, b) => {
      const la = letterOf(a.title);
      const lb = letterOf(b.title);
      if (la !== lb) return la === '#' ? 1 : lb === '#' ? -1 : la.localeCompare(lb);
      return fold(sortKey(a.title)).localeCompare(fold(sortKey(b.title)));
    }),
  );
  const groups = $derived.by(() => {
    const out: { letter: string; items: Card[] }[] = [];
    for (const c of sorted) {
      const l = letterOf(c.title);
      if (out.at(-1)?.letter !== l) out.push({ letter: l, items: [] });
      out.at(-1)!.items.push(c);
    }
    return out;
  });
  const have = $derived(new Set(groups.map((g) => g.letter)));
  // The letter rail only for a list worth jumping through; a short one takes the whole width.
  const railed = $derived(sorted.length > 12 && !cols);

  function parts(title: string) {
    const q = query.trim();
    if (!q) return [title];
    const i = fold(title).indexOf(fold(q));
    if (i < 0) return [title];
    return [title.slice(0, i), title.slice(i, i + q.length), title.slice(i + q.length)];
  }

  let box: HTMLElement;
  let bubble = $state<string | null>(null);
  function pick(e: PointerEvent) {
    const rail = e.currentTarget as HTMLElement;
    const r = rail.getBoundingClientRect();
    const i = clamp(Math.floor(((e.clientY - r.top) / r.height) * LETTERS.length), 0, LETTERS.length - 1);
    const l = LETTERS[i];
    bubble = l;
    const heads = [...box.querySelectorAll<HTMLElement>('.L')];
    const head = heads.find((h) => (h.dataset.l === '#' ? 'ZZ' : h.dataset.l!) >= l) ?? heads.at(-1);
    if (head) scrollTo({ top: head.getBoundingClientRect().top + scrollY - 140 });
  }
</script>

<div class="idx" class:cols class:railed bind:this={box}>
  {#each groups as g (g.letter)}
    <h3 class="L" data-l={g.letter}>{g.letter}</h3>
    {#each g.items as c (c.id)}
      {@const mine = lib.onHers(c.providers ?? lib.shows[c.id]?.providers)}
      {@const shown = mine.length ? mine : (c.providers ?? lib.shows[c.id]?.providers)?.flat ?? []}
      {@const p = parts(c.title)}
      <div class="ie">
        <a class="in-t" href="/show/{c.id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(c.id); }}>
          <b>{#if p.length === 3}{p[0]}<mark>{p[1]}</mark>{p[2]}{:else}{c.title}{/if}</b>
          {#if sub}<small>{sub(c.id)}</small>{:else if c.original && c.original !== c.title}<small>{c.original}</small>{/if}
        </a>
        <span class="dots"></span>
        <span class="ip"><Logos providers={shown} max={2} /></span>
        {#if lib.has(c.id)}
          <span class="own" role="img" aria-label={t('search.in')}>{@html I.check}</span>
        {:else if onadd}
          <button class="ia" aria-label={t('search.add', { title: c.title })} onclick={(e) => onadd(c.id, e.currentTarget)}>{@html I.plus}</button>
        {/if}
      </div>
    {/each}
  {/each}
</div>
{#if railed}
  <div class="rail" aria-hidden="true" onpointerdown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); pick(e); }} onpointermove={(e) => (e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId) && pick(e)} onpointerup={() => (bubble = null)} onpointercancel={() => (bubble = null)}>
    {#each LETTERS as l (l)}<span class:off={!have.has(l)}>{l}</span>{/each}
  </div>
{/if}
{#if bubble}<div class="bub" aria-hidden="true">{bubble}</div>{/if}
