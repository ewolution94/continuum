<script lang="ts">
  // A show's page: the poster grows into it out of the card or tile that was tapped. Where she is (the
  // ring), where it streams (her services first), the seasons, and a tick for every episode: a tap
  // ticks it today; hold it for another day, or to tick everything up to it; hold and drag to tick
  // several. At a season's end the credits roll over the poster.
  import { onMount, untrack } from 'svelte';
  import { lib, type Show, type Provider } from '../lib/library.svelte.ts';
  import { loadShow, addShow } from '../lib/shows.ts';
  import { code, fmtDay, fmtWhen, hm, t } from '../lib/i18n.svelte.ts';
  import { artOf, FONTS } from '../lib/poster.ts';
  import { glow, glowNow } from '../lib/colour.ts';
  import { CK, I, slot } from '../lib/icons.ts';
  import { back } from '../lib/router.svelte.ts';
  import { img, get } from '../lib/api.ts';
  import { say, oops } from '../lib/toast.ts';
  import { ui, openShow, RM } from '../lib/ui.svelte.ts';
  import { dayBefore, episodes, key, upTo } from '../../shared/progress.mjs';
  import Poster from './Poster.svelte';
  import Logos from './Logos.svelte';

  let { id }: { id: number } = $props();

  let full = $state<Show | null>(null);
  let failed = $state(false);
  const show = $derived(full ?? lib.shows[id] ?? null);
  const inLib = $derived(lib.has(id));
  const entry = $derived(lib.entry(id));
  const run = $derived(entry?.run ?? 0);
  const seen = $derived(lib.seen(id, run));
  const art = $derived(show ? artOf(show) : null);
  const acc = $derived(art?.ui ?? '#f4a259');
  const specials = $derived(lib.settings.specials);
  const seasons = $derived((show?.seasons ?? []).filter((s) => s.n > 0 || specials).sort((a, b) => (a.n === 0 ? 1 : b.n === 0 ? -1 : a.n - b.n)));
  const p = $derived(show && inLib ? lib.progress(id) : null);
  let season = $state<number | null>(null);
  const current = $derived(season ?? p?.next?.s ?? p?.upcoming?.s ?? seasons.find((s) => s.n > 0)?.n ?? seasons[0]?.n ?? 1);
  const eps = $derived(seasons.find((s) => s.n === current)?.eps ?? []);
  const all = $derived(show ? episodes(show, { specials }) : []);
  const seenCount = $derived(all.filter((ep) => seen.has(key(ep.s, ep.e))).length);
  const times = $derived(inLib ? lib.timesWatched(id) : 0);

  let similar = $state<{ id: number; title: string; poster: string | null; art: null; year: number | null }[]>([]);
  let revealed = $state(new Set<string>());
  let menu = $state(false);
  let hold = $state<{ s: number; e: number; title: string } | null>(null);
  let picking = $state(false);
  let pickDay = $state('');
  let confirmRemove = $state(false);
  let credits = $state<{ s: number; count: number; minutes: number } | null>(null);

  // Bound in whichever layout is showing (the phone's, or the wide one beside the rail).
  let scroller = $state<HTMLElement>(null!);
  let heroEl = $state<HTMLElement>(null!);
  let heroIn = $state<HTMLElement>(null!);

  onMount(() => {
    loadShow(id)
      .then((s) => (full = s))
      .catch(() => (failed = !lib.shows[id]));
    // The poster grows out of the one that was tapped.
    const from = ui.from;
    ui.from = null;
    if (from?.isConnected && !RM() && heroIn) {
      const r0 = from.getBoundingClientRect();
      const r1 = heroIn.getBoundingClientRect();
      const clone = document.createElement('div');
      clone.className = 'clone';
      clone.innerHTML = from.innerHTML;
      document.body.append(clone);
      heroIn.style.visibility = 'hidden';
      clone
        .animate(
          [
            { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, height: `${r0.height}px`, borderRadius: '22px' },
            { left: `${r1.left}px`, top: `${r1.top}px`, width: `${r1.width}px`, height: `${r1.height}px`, borderRadius: ui.wide ? '18px' : '0px' },
          ],
          { duration: 560, easing: 'cubic-bezier(.2,.8,.2,1)' },
        )
        .finished.then(() => {
          heroIn.style.visibility = '';
          clone.remove();
        });
    }
    if (!RM()) {
      scroller.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
      scroller.querySelector('.body')?.animate([{ opacity: 0, transform: 'translateY(34px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: 180, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !menu && !hold && back('/');
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
    };
  });

  $effect(() => {
    if (!show) return;
    const s = untrack(() => show);
    ui.glow = glowNow(s);
    let gone = false;
    glow(s).then((g) => !gone && (ui.glow = g));
    return () => (gone = true);
  });

  $effect(() => {
    if (!lib.settings.similar || !show) return;
    get<{ results: typeof similar }>(`/api/similar/${id}`)
      .then((r) => (similar = r.results))
      .catch(() => (similar = []));
  });

  let scrolled = $state(false);
  function parallax() {
    if (heroEl) heroEl.style.transform = `translateY(${scroller.scrollTop * 0.35}px)`;
    // Past the poster, a band of the page's ground keeps text from running under the round buttons.
    scrolled = scroller.scrollTop > 300;
  }

  // ----- ticking -----

  /** Seasons that this change completes, for the credits. */
  function finishes(before: Set<string>) {
    for (const s of seasons) {
      const aired = s.eps.filter((ep) => ep[2] && ep[2] <= lib.day);
      if (!aired.length || aired.length < s.eps.length) continue;
      const now = lib.seen(id, run);
      if (s.eps.every((ep) => now.has(key(s.n, ep[0]))) && !s.eps.every((ep) => before.has(key(s.n, ep[0])))) return s;
    }
    return null;
  }

  function rollCredits(s: { n: number; eps: unknown[][] }) {
    const minutes = (s.eps as [number, string, string | null, number | null][]).reduce((m, ep) => m + (ep[3] ?? show?.runtime ?? 45), 0);
    credits = { s: s.n, count: s.eps.length, minutes };
    scroller.scrollTo({ top: 0, behavior: RM() ? 'auto' : 'smooth' });
    setTimeout(() => (credits = null), RM() ? 1200 : 3200);
  }

  function tick(list: [number, number][], day = lib.day, message?: string) {
    if (!list.length) return;
    const before = new Set(seen);
    lib.apply({ t: 'tick', show: id, run, eps: list, day, at: Date.now() });
    const done = finishes(before);
    if (done) rollCredits(done);
    const msg =
      message ??
      (list.length === 1
        ? day === lib.day
          ? t('toast.ep', { code: code(list[0][0], list[0][1]) })
          : t('toast.ep.day', { code: code(list[0][0], list[0][1]), day: fmtDay(day) })
        : t('toast.marked', { n: list.length }));
    say(msg, () => lib.apply({ t: 'untick', show: id, run, eps: list }));
  }

  function untick(list: [number, number][]) {
    if (!list.length) return;
    const days = list.map(([s, e]) => lib.dayOf(id, s, e, run) ?? lib.day);
    lib.apply({ t: 'untick', show: id, run, eps: list });
    say(list.length === 1 ? t('toast.ep.off', { code: code(list[0][0], list[0][1]) }) : t('toast.unmarked', { n: list.length }), () => {
      // Each one back on its own day.
      const byDay = new Map<string, [number, number][]>();
      list.forEach((ep, i) => byDay.set(days[i], [...(byDay.get(days[i]) ?? []), ep]));
      for (const [day, eps] of byDay) lib.apply({ t: 'tick', show: id, run, eps, day, at: Date.now() });
    });
  }

  const isAired = (air: string | null | undefined) => !!air && air <= lib.day;

  function markSeason() {
    const aired = eps.filter((ep) => isAired(ep[2]));
    const allSeen = aired.length > 0 && aired.every((ep) => seen.has(key(current, ep[0])));
    if (allSeen) untick(aired.map((ep) => [current, ep[0]]));
    else tick(aired.filter((ep) => !seen.has(key(current, ep[0]))).map((ep) => [current, ep[0]]));
  }

  // Tap: tick or untick. Hold: the menu (another day, everything up to here). Hold and drag: paint.
  let press: { s: number; e: number; x: number; y: number; timer: number } | null = null;
  let paint: { on: boolean; keys: Map<string, [number, number]> } | null = $state(null);
  let list = $state<HTMLElement>();

  function pdown(e: PointerEvent) {
    const ck = (e.target as Element).closest<HTMLButtonElement>('.ck');
    if (!ck || ck.disabled || !inLib) return;
    const s = Number(ck.dataset.s);
    const ep = Number(ck.dataset.e);
    clearTimeout(press?.timer);
    press = {
      s,
      e: ep,
      x: e.clientX,
      y: e.clientY,
      timer: window.setTimeout(() => {
        paint = { on: !seen.has(key(s, ep)), keys: new Map([[key(s, ep), [s, ep]]]) };
        navigator.vibrate?.(8);
      }, 380),
    };
  }
  function pmove(e: PointerEvent) {
    if (!press) return;
    if (!paint) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
        clearTimeout(press.timer);
        press = null;
      }
      return;
    }
    const li = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.ep');
    const ck = li?.querySelector<HTMLButtonElement>('.ck');
    if (!li || !ck || ck.disabled || !list?.contains(li)) return;
    const k = key(Number(ck.dataset.s), Number(ck.dataset.e));
    if (!paint.keys.has(k)) paint.keys = new Map(paint.keys).set(k, [Number(ck.dataset.s), Number(ck.dataset.e)]);
  }
  function pup(e: PointerEvent) {
    if (!press) return;
    clearTimeout(press.timer);
    const st = press;
    const pt = paint;
    press = null;
    paint = null;
    if (pt) {
      const keys = [...pt.keys.values()];
      if (keys.length === 1) {
        // Held, not dragged: the menu.
        const ep = eps.find((x) => x[0] === st.e);
        hold = { s: st.s, e: st.e, title: ep?.[1] ?? '' };
        pickDay = dayBefore(lib.day);
        picking = false;
        return;
      }
      if (pt.on) tick(keys.filter(([s, ep]) => !seen.has(key(s, ep))));
      else untick(keys.filter(([s, ep]) => seen.has(key(s, ep))));
      return;
    }
    if (e.type === 'pointerup' && Math.hypot(e.clientX - st.x, e.clientY - st.y) < 10) {
      if (seen.has(key(st.s, st.e))) untick([[st.s, st.e]]);
      else tick([[st.s, st.e]]);
    }
  }
  function keyTick(e: MouseEvent, s: number, ep: number) {
    // A keyboard's Enter or Space arrives as a click with no pointer.
    if ((e as PointerEvent).pointerType || e.detail) return;
    if (seen.has(key(s, ep))) untick([[s, ep]]);
    else tick([[s, ep]]);
  }

  function holdPick(kind: 'today' | 'yesterday' | 'upto' | 'off' | 'date') {
    const h = hold;
    if (!h) return;
    if (kind === 'date') {
      picking = true;
      return;
    }
    hold = null;
    if (kind === 'off') return untick([[h.s, h.e]]);
    if (kind === 'upto') {
      const list = upTo(show!, seen, h.s, h.e, { specials }) as [number, number][];
      return tick(list, lib.day, list.length > 1 ? t('toast.upto', { n: list.length, code: code(h.s, h.e) }) : undefined);
    }
    tick([[h.s, h.e]], kind === 'today' ? lib.day : dayBefore(lib.day));
  }
  function saveDay() {
    const h = hold;
    if (!h || !/^\d{4}-\d{2}-\d{2}$/.test(pickDay) || pickDay > lib.day) return;
    hold = null;
    picking = false;
    tick([[h.s, h.e]], pickDay);
  }

  // ----- the library -----

  async function add() {
    try {
      await addShow(id);
      say(t('toast.added', { title: show?.title ?? '' }), () => lib.apply({ t: 'remove', show: id }));
    } catch {
      oops();
    }
  }

  function setState(state: null | 'paused' | 'dropped') {
    menu = false;
    const before = entry?.state ?? null;
    lib.apply({ t: 'state', show: id, state });
    const title = show?.title ?? '';
    say(state === 'paused' ? t('toast.paused', { title }) : state === 'dropped' ? t('toast.dropped', { title }) : t('toast.resumed', { title }), () => lib.apply({ t: 'state', show: id, state: before }));
  }

  function again() {
    menu = false;
    const before = run;
    lib.apply({ t: 'run', show: id, run: run + 1 });
    if (entry?.state) lib.apply({ t: 'state', show: id, state: null });
    say(t('toast.rewatch', { title: show?.title ?? '' }), () => lib.apply({ t: 'run', show: id, run: before }));
  }

  function remove() {
    confirmRemove = false;
    menu = false;
    lib.apply({ t: 'remove', show: id });
    say(t('toast.removed', { title: show?.title ?? '' }));
  }

  // ----- where it streams -----
  const mine = $derived(new Set(lib.settings.services));
  const where = $derived.by(() => {
    const pr = show?.providers;
    if (!pr) return [];
    const groups: [string, Provider[]][] = [
      ['show.where.flat', pr.flat],
      ['show.where.free', pr.free],
      ['show.where.ads', pr.ads],
      ['show.where.rent', pr.rent],
      ['show.where.buy', pr.buy],
    ];
    return groups
      .map(([label, list]) => [label, [...list].sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)))] as const)
      .filter(([, list]) => list.length);
  });
  const onMine = $derived(lib.onHers(show?.providers));

  const RING = 157.08;
  const ringOffset = $derived(all.length ? (1 - seenCount / all.length) * RING : RING);
  let ringIn = $state(false);
  onMount(() => requestAnimationFrame(() => (ringIn = true)));

  const statLine = $derived.by(() => {
    if (!p) return '';
    if (!p.aired) return p.upcoming?.air ? t('show.next', { day: fmtWhen(p.upcoming.air, lib.day) }) : t('show.nothing');
    const left = all.filter((ep) => isAired(ep.air) && !seen.has(key(ep.s, ep.e))).reduce((m, ep) => m + (ep.runtime ?? show?.runtime ?? 45), 0);
    if (left) return t('show.left', { time: hm(left) });
    return p.upcoming?.air ? t('show.next', { day: fmtWhen(p.upcoming.air, lib.day) }) : t('show.all');
  });
</script>

{#snippet heading(show: Show)}
  <h1 class="title" class:up={art?.font === 'archivo'} style={FONTS[art?.font ?? 'geist']}>{show.title}</h1>
  {#if show.original && show.original !== show.title}<p class="orig">{show.original}</p>{/if}
  <p class="meta2">
    {[show.genres.slice(0, 2).join(', '), show.year, show.network, show.ended ? t('show.ended') : null].filter(Boolean).join(' · ')}
    {#if show.demo} · {t('show.demo')}{/if}
  </p>
{/snippet}

{#snippet status()}
  {#if inLib && p}
    <div class="stat">
      <svg class="ring" viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="25" class="t" /><circle cx="30" cy="30" r="25" class="v" style:stroke-dasharray={RING} style:stroke-dashoffset={ringIn ? ringOffset : RING} /></svg>
      <div>
        <b>{t('show.of', { w: seenCount, n: all.length })}</b>
        <small>{statLine}{#if times > 0} · {t('show.times', { n: times })}{/if}{#if run > 0} · {t('show.run', { n: run + 1 })}{/if}</small>
      </div>
    </div>
    {#if entry?.state}
      <ewo-button class="addbtn" stretch onclick={() => setState(null)}>{@html slot(I.play)}{t('show.resume')}</ewo-button>
    {/if}
  {:else}
    <ewo-button class="addbtn" variant="primary" size="lg" stretch onclick={add}>{@html slot(I.plus)}{t('show.add')}</ewo-button>
  {/if}
{/snippet}

{#snippet whereTo(show: Show)}
  <div class="where">
    {#if where.length}
      {#each where as [label, list] (label)}
        <div class="where-row">
          <small>{t(label as never)}</small>
          {#each list.slice(0, 8) as pr (pr.id)}
            <span class="where-p" class:mine={mine.has(pr.id)}><Logos providers={[pr]} large />{pr.name}</span>
          {/each}
        </div>
      {/each}
      {#if lib.settings.services.length && !onMine.length}<p class="credit">{t('show.where.notyours')}</p>{/if}
      <p class="credit">{#if show.providers?.link}<a href={show.providers.link} target="_blank" rel="noopener noreferrer">{t('show.where.credit')}</a>{:else}{t('show.where.credit')}{/if}</p>
    {:else if show.providers}
      <p class="credit">{t('show.where.none')}</p>
    {/if}
  </div>
{/snippet}

{#snippet episodeList(show: Show)}
  {#if seasons.length > 1}
    <ewo-segmented stretch size="sm" value={String(current)} label={t('show.season')} onchange={(e) => (season = Number(e.detail.value))}>
      {#each seasons as s (s.n)}<option value={String(s.n)}>{s.n === 0 ? t('show.specials') : seasons.length > 3 ? t('show.season.short', { n: s.n }) : t('show.season.n', { n: s.n })}</option>{/each}
    </ewo-segmented>
  {/if}

  <div class="sh">
    <span>{t('show.count', { n: eps.length, m: eps.filter((ep) => seen.has(key(current, ep[0]))).length })}</span>
    {#if inLib}
      {@const aired = eps.filter((ep) => isAired(ep[2]))}
      <ewo-button size="sm" variant="quiet" disabled={!aired.length} onclick={markSeason}>
        {aired.length && aired.every((ep) => seen.has(key(current, ep[0]))) ? t('show.unmark') : t('show.mark')}
      </ewo-button>
    {/if}
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <ol class="eps" bind:this={list} onpointerdown={pdown} onpointermove={pmove} onpointerup={pup} onpointercancel={pup} oncontextmenu={(e) => e.preventDefault()}>
    {#each eps as ep (ep[0])}
      {@const k = key(current, ep[0])}
      {@const on = paint?.keys.has(k) ? paint.on : seen.has(k)}
      {@const fut = !isAired(ep[2])}
      {@const day = lib.dayOf(id, current, ep[0], run)}
      {@const open = lib.settings.summaries || revealed.has(k)}
      {@const still = ep[5] && (lib.settings.stills || seen.has(k)) ? ep[5] : null}
      <li class="ep" class:on class:fut class:held={paint?.keys.has(k)} class:pop={paint?.keys.has(k)} class:has-still={!!still}>
        <span class="en">{ep[0]}</span>
        {#if still}<span class="still"><img src={img(still, 'w185')} alt="" loading="lazy" decoding="async" /></span>{/if}
        <span class="ett">
          <b>{ep[1] || code(current, ep[0])}</b>
          <small>
            {#if day}{t('show.ep.watched', { day: fmtDay(day) })}{:else if fut}{ep[2] ? t('show.airs', { day: fmtWhen(ep[2], lib.day) }) : t('show.tba')}{:else}{t('show.ep.meta', { m: ep[3] ?? show.runtime ?? 45, day: fmtDay(ep[2]!) })}{/if}
          </small>
          {#if ep[4]}
            {#if open}<p>{ep[4]}</p>{:else}<button class="reveal" onclick={() => (revealed = new Set(revealed).add(k))}>{seen.has(k) ? t('show.summary') : t('show.summary.hidden')}</button>{/if}
          {/if}
        </span>
        <button
          class="ck"
          data-press="own"
          data-s={current}
          data-e={ep[0]}
          aria-label={t('show.ep.tick', { title: ep[1] || code(current, ep[0]) })}
          aria-pressed={on}
          disabled={fut || !inLib}
          onclick={(e) => keyTick(e, current, ep[0])}>{@html CK}</button
        >
      </li>
    {/each}
  </ol>
  <p class="tip">{inLib ? t('show.tip') : t('show.tip.add')}</p>
{/snippet}

{#snippet extras()}
  {#if inLib && lib.settings.ratings}
    <div class="sect">
      <h2>{t('show.rating')}</h2>
      <div class="stars" role="radiogroup" aria-label={t('show.rating')}>
        {#each [1, 2, 3, 4, 5] as n (n)}
          <button role="radio" aria-checked={entry?.rating === n} aria-label={String(n)} class:on={(entry?.rating ?? 0) >= n} onclick={() => lib.apply({ t: 'rate', show: id, rating: entry?.rating === n ? null : n })}>{@html I.star}</button>
        {/each}
      </div>
    </div>
  {/if}

  {#if lib.settings.similar && similar.length}
    <div class="sect">
      <h2>{t('show.more')}</h2>
      <div class="strip">
        {#each similar as s (s.id)}
          <a class="tile" href="/show/{s.id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(s.id, e.currentTarget.querySelector('.poster')); }}>
            <Poster show={s} size="w185" />
            <b>{s.title}</b>
            <small>{lib.has(s.id) ? t('search.in') : s.year ?? ''}</small>
          </a>
        {/each}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet creditRoll()}
  {#if credits}
    <div class="credov">
      <div class="roll">
        <small>{show?.title}</small>
        <b>{t('cred.season', { n: credits.s })}</b>
        <b>{t('cred.complete')}</b>
        <span>{t('cred.episodes', { n: credits.count })}</span>
        <span>{hm(credits.minutes)}</span>
      </div>
    </div>
  {/if}
{/snippet}

{#if ui.wide}
  <!-- A wide screen: the page opens beside the rail; the poster, where she is and where it streams
       stay put on the left while the episodes scroll on the right. -->
  <div class="show wide" bind:this={scroller} style:--acc={acc} role="dialog" aria-modal="true" aria-label={show?.title ?? t('show.loading')}>
    <div class="sp">
      <div class="sp-bar">
        <button class="round" aria-label={t('back')} onclick={() => back('/')}>{@html I.back}</button>
        {#if inLib}<button class="round" aria-label={t('show.menu')} aria-haspopup="dialog" onclick={() => (menu = true)}>{@html I.more}</button>{/if}
      </div>
      <div class="sp-grid">
        <aside class="sp-side">
          <div class="sp-poster">
            <div class="hero-in" bind:this={heroIn}>{#if show}<Poster {show} size="w780" eager />{/if}</div>
            {@render creditRoll()}
          </div>
          {#if show}{@render status()}{@render whereTo(show)}{/if}
        </aside>
        <div class="body">
          {#if !show}
            {#if failed}<ewo-empty heading={t('show.missing')}></ewo-empty>{:else}<ewo-skeleton height="40px" width="70%"></ewo-skeleton>{/if}
          {:else}
            {@render heading(show)}
            {#if show.overview}<p class="blurb">{show.overview}</p>{/if}
            {@render episodeList(show)}
            {@render extras()}
          {/if}
        </div>
      </div>
    </div>
  </div>
{:else}
<div class="show" bind:this={scroller} onscroll={parallax} style:--acc={acc} role="dialog" aria-modal="true" aria-label={show?.title ?? t('show.loading')}>
  <div class="show-top" class:scrolled>
    <button class="round" aria-label={t('back')} onclick={() => back('/')}>{@html I.back}</button>
    {#if inLib}<button class="round" aria-label={t('show.menu')} aria-haspopup="dialog" onclick={() => (menu = true)}>{@html I.more}</button>{/if}
  </div>

  <div class="hero" bind:this={heroEl}>
    <div class="hero-in" bind:this={heroIn}>
      {#if show}<Poster {show} size="w780" eager />{/if}
    </div>
    {@render creditRoll()}
  </div>

  <div class="body">
    {#if !show}
      {#if failed}<ewo-empty heading={t('show.missing')}></ewo-empty>{:else}<ewo-skeleton height="40px" width="70%"></ewo-skeleton>{/if}
    {:else}
      {@render heading(show)}
      {@render status()}

      {#if show.overview}<p class="blurb">{show.overview}</p>{/if}

      {@render whereTo(show)}
      {@render episodeList(show)}
      {@render extras()}
    {/if}
  </div>
</div>
{/if}

<ewo-sheet open={menu} label={show?.title ?? ''} oncancel={() => (menu = false)} onclose={() => ((menu = false), (confirmRemove = false))}>
  <div class="menu">
    {#if confirmRemove}
      <p>{t('show.remove.confirm', { title: show?.title ?? '' })}</p>
      <ewo-button variant="danger" stretch onclick={remove}>{t('show.remove')}</ewo-button>
      <ewo-button stretch onclick={() => (confirmRemove = false)}>{t('cancel')}</ewo-button>
    {:else}
      {#if entry?.state === 'paused' || entry?.state === 'dropped'}
        <button onclick={() => setState(null)}>{@html I.play}{t('show.resume')}</button>
      {:else}
        <button onclick={() => setState('paused')}>{@html I.pause}{t('show.pause')}</button>
        <button onclick={() => setState('dropped')}>{@html I.x}{t('show.drop')}</button>
      {/if}
      {#if seenCount > 0}<button onclick={again}>{@html I.again}{t('show.again')}</button>{/if}
      <ewo-switch class="row" checked={!entry?.quiet} onchange={(e) => lib.apply({ t: 'quiet', show: id, quiet: !e.detail.checked })}>{t('show.quiet')}</ewo-switch>
      <hr />
      <button class="danger" onclick={() => (confirmRemove = true)}>{@html I.trash}{t('show.remove')}</button>
    {/if}
  </div>
</ewo-sheet>

<ewo-sheet open={!!hold} label={hold ? `${code(hold.s, hold.e)} · ${hold.title}` : ''} oncancel={() => (hold = null)} onclose={() => (hold = null)}>
  {#if hold}
    <div class="menu">
      {#if picking}
        <ewo-field type="date" label={t('hold.date.label')} value={pickDay} max={lib.day} onchange={(e) => (pickDay = e.detail.value)} oninput={(e) => (pickDay = e.detail.value)}></ewo-field>
        <ewo-button variant="primary" stretch onclick={saveDay}>{t('hold.save')}</ewo-button>
      {:else}
        <button onclick={() => holdPick('today')}>{@html I.check}{t('hold.today')}</button>
        <button onclick={() => holdPick('yesterday')}>{@html I.clock}{t('hold.yesterday')}</button>
        <button onclick={() => holdPick('date')}>{@html I.cal}{t('hold.date')}</button>
        <button onclick={() => holdPick('upto')}>{@html I.stack}{t('hold.upto')}</button>
        {#if seen.has(key(hold.s, hold.e))}<hr /><button onclick={() => holdPick('off')}>{@html I.x}{t('hold.off')}</button>{/if}
      {/if}
    </div>
  {/if}
</ewo-sheet>
