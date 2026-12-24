<script lang="ts">
  // Up next: the deck of poster cards (look A). Swipe right or Watched: the card flies off to the
  // right and the show's next episode is dealt onto the deck in its place; at a season's end a card
  // with the credits comes first. Swipe left or Later: the show goes to the back. A tap opens the
  // show. Until she has used it a few times, a line under the deck says how, and the first time the
  // top card shows the two ways once. Under it, what's coming up. Nothing turns in 3D: WebKit drew
  // the turned card's front through its back, mirrored (the user, 2026-11-30).
  import { tick as settle, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { lib } from '../lib/library.svelte.ts';
  import { code, fmtAgenda, fmtWhen, hm, t } from '../lib/i18n.svelte.ts';
  import { comingUp, deckOrder, minutesLeft, stalled, subLine, wantList } from '../lib/shows.ts';
  import { artOf } from '../lib/poster.ts';
  import { FONTS } from '../lib/poster.ts';
  import { glow, glowNow } from '../lib/colour.ts';
  import { I, slot } from '../lib/icons.ts';
  import { go } from '../lib/router.svelte.ts';
  import { say } from '../lib/toast.ts';
  import { ui, openShow, RM, wait, clamp, typing } from '../lib/ui.svelte.ts';
  import { episodes, key, today } from '../../shared/progress.mjs';
  import Poster from './Poster.svelte';
  import Logos from './Logos.svelte';

  let { active }: { active: boolean } = $props();

  type EpFace = { kind: 'ep'; s: number; e: number; title: string; rt: number; left: number; prog: string[]; fresh: boolean };
  type CredFace = { kind: 'cred'; season: number; count: number; minutes: number; next: string };
  type Face = EpFace | CredFace;

  let busy = $state(false);
  let frozen = $state<number[] | null>(null);
  let fronts = $state<Record<number, Face>>({});
  const els: Record<number, HTMLElement> = {};

  // How often she has swiped or pressed Watched/Later: the hint goes after three.
  const USES = 'continuum:deck-uses';
  let uses = $state(untrack(() => {
    try {
      return Number(localStorage.getItem(USES)) || 0;
    } catch {
      return 0;
    }
  }));
  function used() {
    uses += 1;
    try {
      localStorage.setItem(USES, String(uses));
    } catch {}
  }

  const order = $derived(frozen ?? deckOrder());
  const top = $derived(order.slice(0, 4));
  const total = $derived(order.length);
  const catchUp = $derived(order.reduce((m, id) => m + minutesLeft(id), 0));
  const soon = $derived(comingUp(10));
  // On a wide screen: the rest of the queue beside the deck, and Coming up as an agenda by day.
  const rest = $derived(ui.wide ? order.slice(1) : []);
  const agenda = $derived.by(() => {
    if (!ui.wide) return [];
    const out: { day: string; items: typeof soon }[] = [];
    for (const item of comingUp(8)) {
      if (out.at(-1)?.day !== item.air) out.push({ day: item.air, items: [] });
      out.at(-1)!.items.push(item);
    }
    return out;
  });
  const empty = $derived(Object.keys(lib.entries).length === 0);
  // Shows on her list she hasn't started: Up next waits for their first tick.
  const unstarted = $derived(Object.keys(lib.entries).filter((id) => lib.progress(Number(id)).list === 'want').length);

  function seasonEps(id: number, s: number) {
    return episodes(lib.shows[id], { specials: true }).filter((ep) => ep.s === s);
  }

  function faceFor(id: number): EpFace | null {
    const show = lib.shows[id];
    const p = lib.progress(id);
    const ep = p.next;
    if (!show || !ep) return null;
    const seen = lib.seen(id);
    const season = seasonEps(id, ep.s);
    const left = season.filter((x) => x.air && x.air <= lib.day && !seen.has(key(x.s, x.e))).length;
    const touched = lib.entry(id)?.touched ?? 0;
    return {
      kind: 'ep',
      s: ep.s,
      e: ep.e,
      title: ep.title,
      rt: ep.runtime ?? show.runtime ?? 45,
      left,
      prog: season.slice(0, 60).map((x) => (seen.has(key(x.s, x.e)) ? 'on' : x.air && x.air <= lib.day ? '' : 'fut') + (x === ep || (x.s === ep.s && x.e === ep.e) ? ' cur' : '')),
      // New: out in the last week, and out since she last ticked something of this show.
      fresh: !!ep.air && ep.air <= lib.day && daysAgo(ep.air) <= 7 && (!touched || ep.air >= today(touched)),
    };
  }

  function daysAgo(day: string) {
    return Math.round((new Date(`${lib.day}T12:00:00`).getTime() - new Date(`${day}T12:00:00`).getTime()) / 864e5);
  }

  function credits(id: number, s: number): CredFace {
    const show = lib.shows[id];
    const season = seasonEps(id, s);
    const p = lib.progress(id);
    let next = t('cred.next.none');
    if (p.next) next = t('cred.next.season', { s: p.next.s });
    else if (p.upcoming?.air) next = p.upcoming.e === 1 ? t('cred.next.newseason', { s: p.upcoming.s, day: fmtWhen(p.upcoming.air, lib.day) }) : t('cred.next.ep', { e: p.upcoming.e, day: fmtWhen(p.upcoming.air, lib.day) });
    return { kind: 'cred', season: s, count: season.length, minutes: season.reduce((m, x) => m + (x.runtime ?? show.runtime ?? 45), 0), next };
  }

  // The glow follows the top card (or her most recent show).
  $effect(() => {
    if (!active) return;
    const id = top[0] ?? Object.values(lib.entries).sort((a, b) => b.touched - a.touched)[0]?.show;
    const show = id !== undefined ? lib.shows[id] : undefined;
    if (!show) return;
    ui.glow = glowNow(show);
    let gone = false;
    glow(show).then((g) => !gone && (ui.glow = g));
    return () => (gone = true);
  });

  // The card leaves to one side; a card is dealt onto the deck from just below, where the next one
  // waits; a card with the credits lifts away.
  const fly = (card: HTMLElement, dir: number) =>
    card.animate(
      [
        { transform: card.style.transform || 'none', opacity: 1 },
        { transform: `translate(${dir * 520}px, -50px) rotate(${dir * 26}deg)`, opacity: 0 },
      ],
      { duration: RM() ? 1 : 420, easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' },
    ).finished;
  const lift = (card: HTMLElement) =>
    card.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-36px) scale(1.04)', opacity: 0 }], { duration: RM() ? 1 : 340, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).finished;
  /** Deals the card's new face in; whatever held it off the deck (the flight) stops underneath. */
  async function deal(card: HTMLElement) {
    const held = card.getAnimations();
    card.style.transform = '';
    card.style.setProperty('--ok-o', '0');
    card.style.setProperty('--no-o', '0');
    // Opaque within the first quarter, so the card under it never shows through its text for long.
    const a = card.animate(
      [
        { transform: 'translateY(22px) scale(0.95)', opacity: 0, easing: 'cubic-bezier(.2,.9,.25,1.08)' },
        { opacity: 1, offset: 0.22 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: RM() ? 1 : 440, fill: 'backwards' },
    );
    held.forEach((x) => x.cancel());
    await a.finished.catch(() => undefined);
  }

  /** While a credits card stands on the deck: the tap that moves on. */
  let skipCredits: (() => void) | null = null;

  async function watched(id: number) {
    const card = els[id];
    const show = lib.shows[id];
    const p = lib.progress(id);
    const ep = p.next;
    if (!card || !show || !ep || busy) return;
    busy = true;
    used();
    frozen = order.slice();
    fronts[id] = faceFor(id)!;
    const run = lib.entry(id)?.run ?? 0;
    lib.apply({ t: 'tick', show: id, run, eps: [[ep.s, ep.e]], day: lib.day, at: Date.now() });
    const after = lib.progress(id);
    const seen = lib.seen(id);
    const done = seasonEps(id, ep.s).every((x) => seen.has(key(x.s, x.e)) || !x.air || x.air > lib.day) && !seasonEps(id, ep.s).some((x) => !x.air || x.air > lib.day);
    card.style.transition = 'none';
    card.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    card.style.setProperty('--ok-o', '1');
    card.style.setProperty('--no-o', '0');
    let gone = false;
    try {
      await fly(card, 1);
      if (done) {
        fronts[id] = credits(id, ep.s);
        await settle();
        await deal(card);
        // A tap on the credits moves on (a friend, 2026-12-04: she didn't want to wait them out).
        await Promise.race([wait(RM() ? 900 : 2800), new Promise<void>((r) => (skipCredits = r))]);
        skipCredits = null;
        await lift(card);
      }
      if (after.next) {
        fronts[id] = faceFor(id)!;
        await settle();
        await deal(card);
      } else gone = true;
    } finally {
      // A card that left the deck stays off it until the deck lets it go (cancelling its flight
      // here would show it for a frame).
      if (!gone) card.getAnimations().forEach((a) => a.cancel());
      card.style.transform = '';
      card.style.transition = '';
      card.style.setProperty('--ok-o', '0');
      delete fronts[id];
      skipCredits = null;
      frozen = null;
      busy = false;
    }
    const message = done
      ? t('toast.season', { n: ep.s, title: show.title })
      : after.next
        ? t('toast.watched', { code: code(ep.s, ep.e), title: show.title })
        : after.upcoming?.air
          ? t('toast.caught.next', { title: show.title, day: fmtWhen(after.upcoming.air, lib.day) })
          : t('toast.caught', { title: show.title });
    say(message, () => lib.apply({ t: 'untick', show: id, run, eps: [[ep.s, ep.e]] }));
  }

  async function later(id: number) {
    const card = els[id];
    if (!card || busy) return;
    busy = true;
    used();
    frozen = order.slice();
    card.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    card.style.setProperty('--no-o', '1');
    try {
      await fly(card, -1);
    } finally {
      lib.sendBack(id);
      card.getAnimations().forEach((a) => a.cancel());
      card.style.transform = '';
      card.style.setProperty('--no-o', '0');
      frozen = null;
      busy = false;
    }
    if (order.length > 1) say(t('toast.back', { title: lib.shows[id]?.title ?? '' }));
  }

  // ----- dragging the top card -----
  let drag: { card: HTMLElement; id: number; x0: number; y0: number; dx: number; moved: boolean; pointer: number; hist: [number, number][] } | null = null;

  function down(e: PointerEvent) {
    if (skipCredits && (e.target as Element).closest('.card')) return skipCredits();
    const card = (e.target as Element).closest<HTMLElement>('.card[data-top]');
    if (!card || busy || e.button > 0) return;
    // Android's back gesture starts at the screen's edge: leave it alone.
    if (e.clientX < 24 || e.clientX > innerWidth - 24) return;
    drag = { card, id: Number(card.dataset.id), x0: e.clientX, y0: e.clientY, dx: 0, moved: false, pointer: e.pointerId, hist: [[performance.now(), 0]] };
    // Her finger takes over from the hint's little show.
    card.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    card.setPointerCapture(e.pointerId);
    card.style.transition = 'none';
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      // A mostly vertical move is the page scrolling.
      if (Math.abs(dy) > Math.abs(dx)) {
        drag.card.style.transition = '';
        drag = null;
        return;
      }
      drag.moved = true;
    }
    if (!drag.moved) return;
    drag.dx = dx;
    drag.hist.push([performance.now(), dx]);
    if (drag.hist.length > 6) drag.hist.shift();
    drag.card.style.transform = `translate(${dx}px, ${dy * 0.25}px) rotate(${dx * 0.06}deg)`;
    drag.card.style.setProperty('--ok-o', String(clamp(dx / 110, 0, 1)));
    drag.card.style.setProperty('--no-o', String(clamp(-dx / 110, 0, 1)));
  }
  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    drag = null;
    const [t0, x0] = d.hist[0];
    const v = (d.dx - x0) / Math.max(16, performance.now() - t0);
    if (!d.moved) {
      d.card.style.transition = '';
      if (e.type === 'pointerup') openShow(d.id, d.card.querySelector('.face'));
      return;
    }
    if (d.dx > 100 || (v > 0.55 && d.dx > 30)) return void watched(d.id);
    if (d.dx < -100 || (v < -0.55 && d.dx < -30)) return void later(d.id);
    d.card.style.transition = '';
    d.card.style.transform = '';
    d.card.style.setProperty('--ok-o', '0');
    d.card.style.setProperty('--no-o', '0');
  }

  function act(kind: 'watch' | 'later') {
    const id = top[0];
    const card = els[id];
    if (!card || busy) return;
    card.style.transition = 'none';
    if (kind === 'watch') {
      card.style.transform = 'translate(26px, -4px) rotate(2deg)';
      void watched(id);
    } else {
      card.style.transform = 'translate(-20px, -4px) rotate(-2deg)';
      void later(id);
    }
  }

  // ← Later, → Watched, Enter opens the top card (when nothing else has the focus).
  function onWindowKey(e: KeyboardEvent) {
    if (!active || !top.length || typing(e) || e.defaultPrevented) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      act(e.key === 'ArrowLeft' ? 'later' : 'watch');
    } else if (e.key === 'Enter' && (document.activeElement === document.body || !document.activeElement)) {
      e.preventDefault();
      openShow(top[0], els[top[0]]?.querySelector('.face'));
    }
  }

  function front(id: number) {
    if (busy) return;
    lib.toFront(id);
  }

  function onKey(e: KeyboardEvent, id: number) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openShow(id, els[id]?.querySelector('.face'));
    }
  }

  // The first time: the top card leans right with its Watched stamp, then left with Later.
  let nudged = false;
  $effect(() => {
    if (!active || nudged || uses > 0 || !top.length || RM()) return;
    nudged = true;
    const timer = setTimeout(() => {
      const card = els[top[0]];
      if (!card || busy || drag) return;
      const o = { duration: 1900, easing: 'cubic-bezier(.45,0,.55,1)' };
      card.animate(
        [
          { transform: 'none' },
          { transform: 'translate(38px, -4px) rotate(3.5deg)', offset: 0.25 },
          { transform: 'none', offset: 0.5 },
          { transform: 'translate(-38px, -4px) rotate(-3.5deg)', offset: 0.75 },
          { transform: 'none' },
        ],
        o,
      );
      card.querySelector('.stamp.ok')?.animate([{ opacity: 0 }, { opacity: 0.9, offset: 0.25 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }], o);
      card.querySelector('.stamp.no')?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 0.9, offset: 0.75 }, { opacity: 0 }], o);
    }, 1100);
    return () => clearTimeout(timer);
  });

  // Caught up: a few shows from her list to start, the ones on her services first.
  const picks = $derived(top.length ? [] : wantList().slice(0, 3));

  // A show nothing has happened in for weeks: an offer to pause it, one at a time. "Keep it" holds
  // until she ticks it again (the offer remembers when she last had).
  const KEPT = 'continuum:stall-kept';
  let kept = $state<Record<number, number>>(readKept());
  function readKept(): Record<number, number> {
    try {
      return JSON.parse(localStorage.getItem(KEPT) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }
  const stall = $derived(active && !busy && top.length ? (stalled(order).find((x) => kept[x.id] !== lib.entry(x.id)?.touched) ?? null) : null);
  function keepIt(id: number) {
    kept = { ...kept, [id]: lib.entry(id)?.touched ?? 0 };
    try {
      localStorage.setItem(KEPT, JSON.stringify(kept));
    } catch {}
  }
  function pauseIt(id: number) {
    const title = lib.shows[id]?.title ?? '';
    lib.apply({ t: 'state', show: id, state: 'paused' });
    say(t('toast.paused', { title }), () => lib.apply({ t: 'state', show: id, state: null }));
  }

  const back = $derived.by(() => {
    if (order.length) return null;
    const next = soon[0];
    return next ? { title: lib.shows[next.id]?.title ?? '', day: fmtWhen(next.air, lib.day) } : null;
  });
</script>

{#snippet epFace(id: number, f: EpFace)}
  {@const show = lib.shows[id]}
  {@const art = artOf(show)}
  {@const mine = lib.onHers(show.providers)}
  <Poster {show} titled={false} size="w500" eager />
  <div class="stamp ok">{t('home.watched')}</div>
  <div class="stamp no">{t('home.later')}</div>
  <div class="meta">
    <span class="prov">
      {#if f.fresh}<span class="pill new">{t('card.new')}</span>{/if}
      {#if mine.length}<Logos providers={mine} max={2} />{:else if show.providers?.flat?.length}<span class="pill">{show.providers.flat[0].name}</span>{/if}
    </span>
    <b class="st" class:up={art.font === 'archivo'} style={FONTS[art.font]}>{show.title}</b>
    <span class="et"><b class="code">{code(f.s, f.e)}</b> {f.title}</span>
    <span class="sm">{t('card.min', { m: f.rt })} · {f.left <= 1 ? t('card.last') : t('card.left', { n: f.left })}</span>
    <span class="prog">{#each f.prog as c, i (i)}<i class={c}></i>{/each}</span>
  </div>
{/snippet}

{#snippet credFace(id: number, f: CredFace)}
  {@const show = lib.shows[id]}
  <Poster {show} titled={false} size="w500" class="dim" />
  <div class="cred">
    <div class="roll">
      <small>{show.title}</small>
      <b>{t('cred.season', { n: f.season })}</b>
      <b>{t('cred.complete')}</b>
      <span>{t('cred.episodes', { n: f.count })}</span>
      {#if lib.settings.watchTime}<span>{hm(f.minutes)}</span>{/if}
      <small>{t('cred.next')}</small>
      <span>{f.next}</span>
    </div>
  </div>
{/snippet}

<svelte:window onkeydown={onWindowKey} />

<section class="view" aria-labelledby="home-h">
  <div class="topbar" aria-hidden="true"><span>{t('home.title')}</span></div>
  <header class="head">
    <div>
      <h1 id="home-h">{t('home.title')}</h1>
      <p class="sub">{total ? t('home.sub', { n: total, time: hm(catchUp) }) : t('home.none')}</p>
    </div>
  </header>

  {#if empty}
    <ewo-empty heading={t('home.first')} rings>
      {t('home.first.body')}
      <ewo-button slot="actions" variant="primary" onclick={() => go('/search')}>{@html slot(I.search)}{t('home.first.find')}</ewo-button>
    </ewo-empty>
  {:else}
    <div class="up"><div class="up-deck">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="deck" class:idle={!top.length} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
      {#each top as id, i (id)}
        {@const show = lib.shows[id]}
        {@const front = fronts[id] ?? faceFor(id)}
        {#if show && front}
          <div
            class="card"
            class:gone={i > 2}
            data-id={id}
            data-top={i === 0 ? '' : undefined}
            style:--i={i}
            style:--acc={artOf(show).ui}
            style:z-index={10 - i}
            aria-hidden={i ? 'true' : 'false'}
            role="button"
            tabindex={i === 0 ? 0 : -1}
            aria-label={front.kind === 'ep' ? `${show.title}, ${code(front.s, front.e)} ${front.title}` : show.title}
            onkeydown={(e) => onKey(e, id)}
            bind:this={els[id]}
            in:fade={{ duration: RM() ? 0 : 420 }}
          >
            <div class="face">{#if front.kind === 'ep'}{@render epFace(id, front)}{:else}{@render credFace(id, front)}{/if}</div>
          </div>
        {/if}
      {/each}
      {#if !top.length}
        <div class="deck-empty">
          {#if unstarted && !Object.keys(lib.entries).some((id) => lib.progress(Number(id)).watched > 0)}
            <ewo-empty compact={picks.length > 0} heading={t('home.start')}>
              {t('home.start.body')}
              {#if !picks.length}<ewo-button slot="actions" onclick={() => go('/library')}>{@html slot(I.grid)}{t('home.start.list')}</ewo-button>{/if}
            </ewo-empty>
          {:else}
            <ewo-empty compact={picks.length > 0} heading={t('home.caught')}>{back ? t('home.caught.back', back) : t('home.caught.find')}</ewo-empty>
          {/if}
          {#if picks.length}
            <div class="picks">
              <h2 class="group">{t('home.picks')}</h2>
              <div class="picks-r">
                {#each picks as id (id)}
                  {@const show = lib.shows[id]}
                  <a class="tile" href="/show/{id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(id, e.currentTarget.querySelector('.poster')); }}>
                    <Poster {show} size="w185" />
                    <small>{subLine(id)}</small>
                  </a>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      {/if}
    </div>
    {#if top.length && uses < 3 && !ui.wide}
      <p class="howto" transition:fade={{ duration: 200 }}><span>{t('home.swipe')}</span><i>{@html I.left}{t('home.later')}</i><span class="sep" aria-hidden="true"></span><i class="ok">{t('home.watched')}{@html I.right}</i></p>
    {/if}
    {#if top.length}
      <div class="acts">
        <ewo-button size="lg" onclick={() => act('later')}>{@html slot(I.clock)}{t('home.later')}{#if ui.wide}<kbd class="kbd" aria-hidden="true">←</kbd>{/if}</ewo-button>
        <ewo-button size="lg" variant="primary" onclick={() => act('watch')}>{@html slot(I.check)}{t('home.watched')}{#if ui.wide}<kbd class="kbd" aria-hidden="true">→</kbd>{/if}</ewo-button>
      </div>
    {/if}
    {#if stall}
      {@const id = stall.id}
      <div class="stall" transition:fade={{ duration: RM() ? 0 : 200 }}>
        <p>{t('home.stall', { title: lib.shows[id]?.title ?? '', n: stall.weeks })}</p>
        <div class="stall-a">
          <ewo-button size="sm" variant="quiet" onclick={() => keepIt(id)}>{t('home.stall.keep')}</ewo-button>
          <ewo-button size="sm" onclick={() => pauseIt(id)}>{@html slot(I.pause)}{t('home.stall.pause')}</ewo-button>
        </div>
      </div>
    {/if}
    </div>
    {#if ui.wide}
      <div class="up-side">
        {#if rest.length}
          <div>
            <h2 class="h4">{t('home.then')} <small>{t('home.then.hint')}</small></h2>
            <div class="qlist">
              {#each rest as id (id)}
                {@const show = lib.shows[id]}
                {@const next = lib.progress(id).next}
                {#if show && next}
                  <button class="qrow" onclick={() => front(id)}>
                    <Poster {show} titled={false} size="w185" class="th" />
                    <span class="qt">
                      <b>{show.title}</b>
                      <span><b class="code">{code(next.s, next.e)}</b> {next.title}</span>
                      <small>{t('home.then.left', { time: hm(minutesLeft(id)) })}</small>
                    </span>
                  </button>
                {/if}
              {/each}
            </div>
          </div>
        {/if}
        <div>
          <h2 class="h4">{t('home.coming')}</h2>
          {#if agenda.length}
            {#each agenda as g (g.day)}
              {@const [big, small] = fmtAgenda(g.day, lib.day)}
              <div class="ag">
                <div class="ag-d"><b>{big}</b><span>{small}</span></div>
                <div class="ag-r">
                  {#each g.items as item (item.id + ':' + item.s + ':' + item.e)}
                    {@const show = lib.shows[item.id]}
                    <a class="ar" href="/show/{item.id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(item.id, e.currentTarget.querySelector('.poster')); }}>
                      <Poster {show} titled={false} size="w185" class="th" />
                      <span><b>{show.title}</b><small>{item.e === 1 ? t('card.season.starts', { s: item.s }) : code(item.s, item.e)}</small></span>
                    </a>
                  {/each}
                </div>
              </div>
            {/each}
          {:else}
            <p class="none">{t('home.coming.none')}</p>
          {/if}
        </div>
      </div>
    {/if}
    </div>

    {#if !ui.wide}
    <h2 class="h4">{t('home.coming')}</h2>
    {#if soon.length}
      <div class="strip">
        {#each soon as item (item.id + ':' + item.s + ':' + item.e)}
          {@const show = lib.shows[item.id]}
          <a class="tile" href="/show/{item.id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(item.id, e.currentTarget.querySelector('.poster')); }}>
            <Poster {show} size="w185" />
            <b>{fmtWhen(item.air, lib.day)}</b>
            <small>{show.title}</small>
            <small>{item.e === 1 ? t('card.season.starts', { s: item.s }) : code(item.s, item.e)}</small>
          </a>
        {/each}
      </div>
    {:else}
      <p class="none">{t('home.coming.none')}</p>
    {/if}
    {/if}
  {/if}
</section>
