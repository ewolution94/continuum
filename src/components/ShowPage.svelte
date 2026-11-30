<script lang="ts">
  // A show's page: the poster grows into it out of the card or tile that was tapped. Where she is (the
  // ring), what she can do with the show (pause, drop, watch again, its alerts: on the page, not in
  // a menu; the user, 2026-11-30), where it streams (her services first), the seasons, and a tick
  // for every episode: a tap ticks it today; hold it for another day, or to tick everything up to
  // it; hold and drag to tick several. At a season's end the credits roll over the poster. What
  // hasn't loaded yet shows as skeletons; the page slides away when she goes back.
  import { onMount, untrack } from 'svelte';
  import { lib, type Show, type Provider } from '../lib/library.svelte.ts';
  import { loadShow, addShow } from '../lib/shows.ts';
  import { code, fmtDay, fmtWhen, hm, t } from '../lib/i18n.svelte.ts';
  import { artOf, FONTS } from '../lib/poster.ts';
  import { glow, glowNow } from '../lib/colour.ts';
  import { CK, I, slot } from '../lib/icons.ts';
  import { back, route, showOf } from '../lib/router.svelte.ts';
  import { img, get } from '../lib/api.ts';
  import { say, oops } from '../lib/toast.ts';
  import { ui, openShow, RM, posterCopy, cornerOf } from '../lib/ui.svelte.ts';
  import { dayBefore, episodes, key, upTo } from '../../shared/progress.mjs';
  import Poster from './Poster.svelte';
  import Logos from './Logos.svelte';

  let { id }: { id: number } = $props();

  // The poster she tapped. Its picture, if it is in, stands in the header until the header's larger
  // one is: the flight hands over picture to picture, never to an empty or drawn frame.
  const from = untrack(() => ui.from);
  const fromImg = from?.querySelector<HTMLImageElement>('img.shown, img.under');
  const under = fromImg?.complete && fromImg.naturalWidth ? fromImg.currentSrc || fromImg.src : null;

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

  let similar = $state<{ id: number; title: string; poster: string | null; art: null; year: number | null }[]>([]);
  let similarLoading = $state(true);
  let revealed = $state(new Set<string>());
  // The summaries, stills and services come with the full copy; until then (or offline) the slim one.
  const ready = $derived(!!full || failed);
  let hold = $state<{ s: number; e: number; title: string } | null>(null);
  let picking = $state(false);
  let pickDay = $state('');
  let credits = $state<{ s: number; count: number; minutes: number } | null>(null);

  // Bound in whichever layout is showing (the phone's, or the wide one beside the rail).
  let scroller = $state<HTMLElement>(null!);
  let heroEl = $state<HTMLElement>(null!);
  let heroIn = $state<HTMLElement>(null!);

  // Wide: the poster column stays put while the episodes scroll, so on a short window the poster
  // narrows until the whole column (its actions and where it streams too) fits between 24 px margins.
  // Measured below the poster only: what's there doesn't change with the poster's size.
  let winH = $state(900);
  let restH = $state(0);
  const posterW = $derived(restH ? Math.max(150, Math.floor(((winH - 48 - 18 - restH) * 2) / 3)) : 0);
  // That column can still grow as the whole show loads, narrowing the poster: a flight under way
  // then heads for where the poster is now.
  let retarget: (() => void) | null = null;
  $effect(() => {
    void posterW;
    untrack(() => retarget?.());
  });

  onMount(() => {
    loadShow(id)
      .then((s) => (full = s))
      .catch(() => (failed = true));
    // The poster grows out of the one that was tapped: a copy flies from there to the header, inside
    // the page (under its title, over its ground), then hands over to the real poster with a short
    // fade. It is measured after the page's first layout, and it can't outlive the flight (a copy
    // once stayed on the user's iPhone as a hard-edged block over the title). The tapped one is
    // hidden meanwhile, so it doesn't show twice while the page's ground comes up.
    ui.from = null;
    let clone: HTMLElement | null = null;
    let flying = false;
    // Where it lands, hidden until it has: on a wide screen the poster's whole frame, whose ground and
    // shadow otherwise stood empty beside the flying copy.
    let land: HTMLElement | null = null;
    const done = () => {
      if (land) land.style.visibility = '';
      if (flying && from) from.style.visibility = '';
      flying = false;
      clone?.remove();
      clone = null;
      retarget = null;
    };
    if (from?.isConnected && !RM() && heroIn) {
      const r0 = from.getBoundingClientRect();
      const radius = cornerOf(from);
      clone = document.createElement('div');
      clone.className = 'clone in-page';
      const copy = posterCopy(from);
      clone.append(copy);
      Object.assign(clone.style, { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, height: `${r0.height}px`, borderRadius: radius });
      const shade = document.createElement('i');
      shade.className = 'clone-shade';
      clone.append(shade);
      scroller.append(clone);
      land = ui.wide ? (heroIn.parentElement ?? heroIn) : heroIn;
      land.style.visibility = 'hidden';
      from.style.visibility = 'hidden';
      flying = true;
      requestAnimationFrame(() => {
        if (!clone) return;
        const r1 = heroIn.getBoundingClientRect();
        // On a wide screen the copy takes on the frame's shadow as it lands, so nothing pops at the swap.
        const shadow = (a: number) => `0 30px 60px -30px rgb(0 0 0 / ${a}), 0 0 0 1px rgb(255 255 255 / ${0.07 * a})`;
        const end = { left: `${r1.left}px`, top: `${r1.top}px`, width: `${r1.width}px`, height: `${r1.height}px`, borderRadius: ui.wide ? '18px' : '0px', ...(ui.wide && { boxShadow: shadow(1) }) };
        const o = { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' as const };
        const start = { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, height: `${r0.height}px`, borderRadius: radius, ...(ui.wide && { boxShadow: shadow(0) }) };
        const fly = clone.animate([start, end], o);
        retarget = () => {
          const r = heroIn.getBoundingClientRect();
          (fly.effect as KeyframeEffect).setKeyframes([start, { ...end, left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }]);
        };
        // The header's shade comes up as it lands, so the copy and the header match at the swap.
        if (!ui.wide) shade.animate([{ opacity: 0 }, { opacity: 1 }], o);
        // A deck card flies whole: its writing (title, episode, progress) fades off the poster as it
        // lifts, instead of vanishing the moment it's tapped. Only a card's: a plain poster's parts are
        // its picture, which faded too and left an empty frame flying (2026-11-30).
        // From where each part is (the swipe stamps are hidden: from 1 they lit up mid-flight).
        if (!copy.matches('.poster'))
          for (const part of copy.children) {
            const o = Number(getComputedStyle(part).opacity);
            if (!part.matches('.poster') && o > 0) part.animate([{ opacity: o }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
          }
        fly.finished
          .then(() => {
            if (land) land.style.visibility = '';
            return clone?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'forwards' }).finished;
          })
          .catch(() => undefined)
          .finally(done);
      });
      setTimeout(done, 1500);
    }
    if (!RM()) {
      // The page's ground fades in under the flying poster (on a wide screen it has none: the glow
      // shows through, and the screen under it fades out instead); its text rises after it.
      if (!ui.wide) {
        scroller.animate([{ backgroundColor: 'rgb(10 10 12 / 0)' }, { backgroundColor: 'rgb(10 10 12 / 1)' }], { duration: 300, easing: 'ease-out' });
        // The back button comes up with the ground, not over the screen it leaves.
        scroller.querySelector('.show-top')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
      }
      const rise = [{ opacity: 0, transform: 'translateY(34px)' }, { opacity: 1, transform: 'none' }];
      const risen = { duration: 480, delay: 200, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' as const };
      scroller.querySelector('.body')?.animate(rise, risen);
      if (ui.wide) {
        // What stands beside the poster comes up once the screen under it has gone, not over it.
        scroller.querySelector('.sp-bar')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 160, easing: 'ease-out', fill: 'backwards' });
        scroller.querySelector('.sp-rest')?.animate(rise, risen);
      }
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !hold && !removing && back('/');
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      done();
    };
  });

  /**
   * Back to where she came from, as a fade through: what's on the page goes first (sinking a little),
   * then its ground, so the screen under it never shows through its text. Fading the whole page at
   * once laid two screens of text over each other for a quarter of a second (the user: "an artifact
   * of the series page"), and a transform on the scroller made it the box its fixed top bar sits in,
   * so a scrolled page's bar jumped away the moment she went back.
   */
  const LEAVE = 280;
  function leave(node: Element) {
    if (RM()) return { duration: 0 };
    // Linear, so the page answers the tap at once (an ease-in barely moved for the first 100 ms).
    const out = { duration: LEAVE * 0.5, fill: 'forwards' as const };
    for (const part of node.children) {
      const el = part as HTMLElement;
      el.animate([{ opacity: 1 }, { opacity: 0 }], out);
      if (!el.matches('.show-top')) el.animate([{ translate: '0 0' }, { translate: '0 24px' }], { ...out, easing: 'cubic-bezier(.4,0,1,1)' });
    }
    // Its ground goes once all of that has (overlapping by 30 ms still laid a faint page of text over
    // the other), and stays when another show's page comes up over it (More like this): fading both
    // grounds at once let the screen under them show through.
    if (!ui.wide && showOf(route.path) === null) node.animate([{ backgroundColor: 'rgb(10 10 12 / 1)' }, { backgroundColor: 'rgb(10 10 12 / 0)' }], { duration: LEAVE * 0.5, delay: LEAVE * 0.5, easing: 'ease-out', fill: 'forwards' });
    // Svelte keeps the page this long; the animations above draw it.
    return { duration: LEAVE };
  }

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
    similarLoading = true;
    get<{ results: typeof similar }>(`/api/similar/${id}`)
      .then((r) => (similar = r.results))
      .catch(() => (similar = []))
      .finally(() => (similarLoading = false));
  });

  /** An episode's still comes in with a short fade instead of popping in (at once if it's in memory). */
  function fadeIn(el: HTMLImageElement) {
    const show = () => el.classList.add('shown');
    if (el.complete && el.naturalWidth) {
      el.style.transition = 'none';
      show();
    } else el.addEventListener('load', show, { once: true });
  }

  let scrolled = $state(false);
  function parallax() {
    if (heroEl) heroEl.style.transform = `translateY(${scroller.scrollTop * 0.35}px)`;
    // Past the poster, a solid bar with the show's name keeps text from running under the back
    // button (and iOS from blurring the top edge).
    scrolled = scroller.scrollTop > (heroEl?.offsetHeight ?? 400) - 120;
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
    const before = entry?.state ?? null;
    lib.apply({ t: 'state', show: id, state });
    const title = show?.title ?? '';
    say(state === 'paused' ? t('toast.paused', { title }) : state === 'dropped' ? t('toast.dropped', { title }) : t('toast.resumed', { title }), () => lib.apply({ t: 'state', show: id, state: before }));
  }
  const toggleState = (state: 'paused' | 'dropped') => setState(entry?.state === state ? null : state);

  function again() {
    const before = run;
    const was = entry?.state ?? null;
    lib.apply({ t: 'run', show: id, run: run + 1 });
    if (was) lib.apply({ t: 'state', show: id, state: null });
    scroller.scrollTo({ top: 0, behavior: RM() ? 'auto' : 'smooth' });
    say(t('toast.rewatch', { title: show?.title ?? '' }), () => {
      lib.apply({ t: 'run', show: id, run: before });
      if (was) lib.apply({ t: 'state', show: id, state: was });
    });
  }

  function alerts() {
    const quiet = !entry?.quiet;
    lib.apply({ t: 'quiet', show: id, quiet });
    say(t(quiet ? 'toast.quiet.on' : 'toast.quiet.off', { title: show?.title ?? '' }));
  }

  let removing = $state(false);
  function remove() {
    removing = false;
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
        <!-- A second watch-through says so on its own ("2. Durchgang"): beside "watched once" it read
             as if the first tick had counted the whole show (the user, 2026-11-30). -->
        <small>{statLine}{#if run > 0} · {t('show.run', { n: run + 1 })}{/if}</small>
      </div>
    </div>
    {#if entry?.state}
      <ewo-button class="addbtn" stretch onclick={() => setState(null)}>{@html slot(I.play)}{t('show.resume')}</ewo-button>
    {/if}
    <div class="tools" role="group" aria-label={t('show.tools')}>
      <button class="tool" aria-pressed={entry?.state === 'paused'} onclick={() => toggleState('paused')}>{@html I.pause}<span>{t(entry?.state === 'paused' ? 'show.tool.paused' : 'show.tool.pause')}</span></button>
      <button class="tool" aria-pressed={entry?.state === 'dropped'} onclick={() => toggleState('dropped')}>{@html I.x}<span>{t(entry?.state === 'dropped' ? 'show.tool.dropped' : 'show.tool.drop')}</span></button>
      <button class="tool" disabled={seenCount === 0} title={t('show.tool.again.hint')} onclick={again}>{@html I.again}<span>{t('show.tool.again')}</span></button>
      <!-- On is the default, so it isn't lit like a paused or dropped show: the bell and its word say it. -->
      <button class="tool plain" aria-pressed={!entry?.quiet} title={t('show.tool.alerts.hint')} onclick={alerts}>{@html entry?.quiet ? I.bellOff : I.bell}<span>{t(entry?.quiet ? 'show.tool.muted' : 'show.tool.alerts')}</span></button>
    </div>
  {:else}
    <ewo-button class="addbtn" variant="primary" size="lg" stretch onclick={add}>{@html slot(I.plus)}{t('show.add')}</ewo-button>
  {/if}
{/snippet}

{#snippet whereTo(show: Show)}
  <div class="where">
    {#if !ready}
      <div class="sk-where" aria-hidden="true"><ewo-skeleton width="34px" height="34px" radius="md"></ewo-skeleton><ewo-skeleton width="90px" height="14px"></ewo-skeleton><ewo-skeleton width="34px" height="34px" radius="md"></ewo-skeleton><ewo-skeleton width="70px" height="14px"></ewo-skeleton></div>
    {:else if where.length}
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

  {#if !ready}
    <div class="sk-eps" aria-hidden="true">
      {#each { length: Math.min(6, eps.length || 6) } as _, i (i)}
        <div class="sk-ep"><ewo-skeleton width="18px" height="14px"></ewo-skeleton><div><ewo-skeleton width="{60 - (i % 3) * 10}%" height="15px"></ewo-skeleton><ewo-skeleton width="38%" height="11px"></ewo-skeleton></div><ewo-skeleton width="30px" height="30px" radius="circle"></ewo-skeleton></div>
      {/each}
    </div>
  {:else}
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
        {#if still}<span class="still"><img src={img(still, 'w185')} alt="" loading="lazy" decoding="async" use:fadeIn /></span>{/if}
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
  {/if}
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

  {#if lib.settings.similar && similarLoading}
    <div class="sect" aria-hidden="true">
      <h2>{t('show.more')}</h2>
      <div class="strip">
        {#each { length: 4 } as _, i (i)}<span class="tile"><ewo-skeleton height="174px" radius="md"></ewo-skeleton><ewo-skeleton width="80%" height="13px"></ewo-skeleton></span>{/each}
      </div>
    </div>
  {:else if lib.settings.similar && similar.length}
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

  {#if inLib}
    <div class="foot-acts">
      <button class="linkish" onclick={() => (removing = true)}>{@html I.trash}{t('show.remove')}</button>
    </div>
  {/if}
{/snippet}

{#snippet skeleton()}
  <div class="sk-show" aria-hidden="true">
    <ewo-skeleton width="72%" height="38px" radius="sm"></ewo-skeleton>
    <ewo-skeleton width="46%" height="14px"></ewo-skeleton>
    <ewo-skeleton height="52px" radius="pill"></ewo-skeleton>
    <ewo-skeleton lines={3}></ewo-skeleton>
    <div class="sk-eps">
      {#each { length: 4 } as _, i (i)}
        <div class="sk-ep"><ewo-skeleton width="18px" height="14px"></ewo-skeleton><div><ewo-skeleton width="{60 - (i % 3) * 10}%" height="15px"></ewo-skeleton><ewo-skeleton width="38%" height="11px"></ewo-skeleton></div><ewo-skeleton width="30px" height="30px" radius="circle"></ewo-skeleton></div>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet blurb(show: Show)}
  {#if show.overview}<p class="blurb">{show.overview}</p>{:else if !ready}<div class="blurb" aria-hidden="true"><ewo-skeleton lines={3}></ewo-skeleton></div>{/if}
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

<svelte:window bind:innerHeight={winH} />

{#if ui.wide}
  <!-- A wide screen: the page opens beside the rail; the poster, where she is and where it streams
       stay put on the left while the episodes scroll on the right. -->
  <div class="show wide" bind:this={scroller} style:--acc={acc} role="dialog" aria-modal="true" aria-label={show?.title ?? t('show.loading')} out:leave|global>
    <div class="sp">
      <div class="sp-bar">
        <button class="round" aria-label={t('back')} onclick={() => back('/')}>{@html I.back}</button>
      </div>
      <div class="sp-grid">
        <aside class="sp-side">
          <div class="sp-poster" style:width={posterW ? `min(100%, ${posterW}px)` : null}>
            <div class="hero-in" bind:this={heroIn}>{#if show}<Poster {show} size="w780" eager {under} />{/if}</div>
            {@render creditRoll()}
          </div>
          {#if show}<div class="sp-rest" bind:offsetHeight={restH}>{@render status()}{@render whereTo(show)}</div>{/if}
        </aside>
        <div class="body">
          {#if !show}
            {#if failed}<ewo-empty heading={t('show.missing')}></ewo-empty>{:else}{@render skeleton()}{/if}
          {:else}
            {@render heading(show)}
            {@render blurb(show)}
            {@render episodeList(show)}
            {@render extras()}
          {/if}
        </div>
      </div>
    </div>
  </div>
{:else}
<div class="show" bind:this={scroller} onscroll={parallax} style:--acc={acc} role="dialog" aria-modal="true" aria-label={show?.title ?? t('show.loading')} out:leave|global>
  <div class="show-top" class:scrolled>
    <button class="round" aria-label={t('back')} onclick={() => back('/')}>{@html I.back}</button>
    <span class="show-top-t" aria-hidden="true">{show?.title ?? ''}</span>
  </div>

  <div class="hero" bind:this={heroEl}>
    <div class="hero-in" bind:this={heroIn}>
      <!-- Without its printed title: the page's own title sits where a poster has its name. -->
      {#if show}<Poster {show} size="w780" eager titled={false} {under} />{/if}
    </div>
    {@render creditRoll()}
  </div>

  <div class="body">
    {#if !show}
      {#if failed}<ewo-empty heading={t('show.missing')}></ewo-empty>{:else}{@render skeleton()}{/if}
    {:else}
      {@render heading(show)}
      {@render status()}
      {@render blurb(show)}

      {@render whereTo(show)}
      {@render episodeList(show)}
      {@render extras()}
    {/if}
  </div>
</div>
{/if}

<ewo-sheet open={removing} label={t('show.remove.title', { title: show?.title ?? '' })} oncancel={() => (removing = false)} onclose={() => (removing = false)}>
  <span slot="heading" class="sheet-h"><b>{t('show.remove.title', { title: show?.title ?? '' })}</b></span>
  <div class="menu">
    <p>{t('show.remove.body')}</p>
    <div class="pair">
      <ewo-button variant="danger" stretch onclick={remove}>{@html slot(I.trash)}{t('show.remove')}</ewo-button>
      <ewo-button stretch onclick={() => (removing = false)}>{t('cancel')}</ewo-button>
    </div>
  </div>
</ewo-sheet>

<ewo-sheet open={!!hold} label={hold ? `${code(hold.s, hold.e)} · ${hold.title}` : ''} oncancel={() => (hold = null)} onclose={() => (hold = null)}>
  <span slot="heading" class="sheet-h"><b>{hold ? `${code(hold.s, hold.e)}${hold.title ? ` · ${hold.title}` : ''}` : ''}</b><small>{t('hold.sub')}</small></span>
  {#if hold}
    <div class="menu">
      {#if picking}
        <ewo-field type="date" label={t('hold.date.label')} value={pickDay} max={lib.day} onchange={(e) => (pickDay = e.detail.value)} oninput={(e) => (pickDay = e.detail.value)}></ewo-field>
        <ewo-button variant="primary" stretch style="margin-top:14px" onclick={saveDay}>{t('hold.save')}</ewo-button>
      {:else}
        <button onclick={() => holdPick('today')}>{@html I.check}{t('hold.today')}</button>
        <button onclick={() => holdPick('yesterday')}>{@html I.clock}{t('hold.yesterday')}</button>
        <button onclick={() => holdPick('date')}>{@html I.cal}{t('hold.date')}</button>
        <button onclick={() => holdPick('upto')}>{@html I.stack}{t('hold.upto')}</button>
        {#if seen.has(key(hold.s, hold.e))}<button class="danger" onclick={() => holdPick('off')}>{@html I.x}{t('hold.off')}</button>{/if}
      {/if}
    </div>
  {/if}
</ewo-sheet>
