<script lang="ts">
  // A show's page: the poster grows into it out of the card or tile that was tapped. Where she is (the
  // ring), what she can do with the show (pause, drop, watch again, its alerts: on the page, not in
  // a menu; the user, 2026-11-30), where it streams (her services first), the seasons, and a tick
  // for every episode: a tap ticks it today; hold it for another day, or to tick everything up to
  // it; hold and drag to tick several. At a season's end the credits roll over the poster. What
  // hasn't loaded yet shows as skeletons; the page slides away when she goes back.
  import { onMount, untrack } from 'svelte';
  import { slide } from 'svelte/transition';
  import { lib, type Show, type Provider } from '../lib/library.svelte.ts';
  import { loadShow, addShow } from '../lib/shows.ts';
  import { code, fmtDate, fmtDay, fmtWhen, hm, t } from '../lib/i18n.svelte.ts';
  import { artOf, FONTS } from '../lib/poster.ts';
  import { glow, glowNow } from '../lib/colour.ts';
  import { CK, I, slot } from '../lib/icons.ts';
  import { back, route, showOf } from '../lib/router.svelte.ts';
  import { img, get, inLang } from '../lib/api.ts';
  import { say, oops } from '../lib/toast.ts';
  import { ui, openShow, RM, posterCopy, cornerOf } from '../lib/ui.svelte.ts';
  import { dayBefore, episodes, key, upTo } from '../../shared/progress.mjs';
  import Poster from './Poster.svelte';
  import Logos from './Logos.svelte';
  import SeasonBar from './SeasonBar.svelte';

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
  // A show she hasn't started opens on its first season, or on its latest one if she'd rather (You →
  // Settings; the user, 2026-12-04: a show like Bauer sucht Frau is watched from the newest season).
  const started = $derived(Object.values(lib.ticks[id] ?? {}).some((days) => Object.keys(days).length > 0));
  const opening = $derived.by(() => {
    const real = seasons.filter((s) => s.n > 0);
    if (lib.settings.startAt === 'latest' && !started) {
      const aired = real.filter((s) => s.eps.some((ep) => ep[2] && ep[2] <= lib.day));
      return (aired.at(-1) ?? real.at(-1))?.n;
    }
    return undefined;
  });
  const current = $derived(season ?? opening ?? p?.next?.s ?? p?.upcoming?.s ?? seasons.find((s) => s.n > 0)?.n ?? seasons[0]?.n ?? 1);
  const eps = $derived(seasons.find((s) => s.n === current)?.eps ?? []);
  // A season with pictures gives every episode a frame: sealed until it's watched (no spoilers), then
  // its still develops in it. Developing: the ones ticked on this visit, with their place in the batch.
  const framed = $derived(eps.some((ep) => ep[5]));
  let developing = $state(new Map<string, number>());
  // What the hold menu does, offered where it's needed: a tick past episodes not yet ticked offers to
  // tick those too, for a few seconds; a watched episode's date opens the menu (another day, untick).
  let gap = $state<{ k: string; list: [number, number][] } | null>(null);
  let gapTimer = 0;
  // Short enough for the row: the numbers when they're a run in this season ("Tick 3–4 too").
  const gapLabel = $derived.by(() => {
    if (!gap) return '';
    const nums = gap.list.map(([, e]) => e);
    const run = gap.list.every(([s]) => s === current) && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
    if (!run) return t('show.gap', { n: nums.length });
    return t('show.gap.range', { range: nums.length === 1 ? `${nums[0]}` : `${nums[0]}–${nums.at(-1)}` });
  });
  const all = $derived(show ? episodes(show, { specials }) : []);
  const seenCount = $derived(all.filter((ep) => seen.has(key(ep.s, ep.e))).length);

  let similar = $state<{ id: number; title: string; poster: string | null; art: null; year: number | null }[]>([]);
  let similarLoading = $state(true);
  // A tap on a row (its tick aside) unfolds it: the summary, the day, Everything up to here. Folding it
  // hides a summary she opened again; an unseen episode's stays behind a button (it would spoil it).
  let unfolded = $state(new Set<string>());
  let revealed = $state(new Set<string>());
  function fold(k: string) {
    const next = new Set(unfolded);
    if (next.delete(k)) {
      const shut = new Set(revealed);
      if (shut.delete(k)) revealed = shut;
    } else next.add(k);
    unfolded = next;
  }
  // The summaries, stills and services come with the full copy; until then (or offline) the slim one.
  const ready = $derived(!!full || failed);
  let hold = $state<{ s: number; e: number; title: string; on: boolean } | null>(null);
  // The menu's episode, kept while the sheet slides away (as `asked` below).
  let held = $state<{ s: number; e: number; title: string; on: boolean } | null>(null);
  $effect.pre(() => {
    if (hold) held = hold;
  });
  let picking = $state(false);
  let pickDay = $state('');
  // The credits: two big lines ("Season 2" "complete", or "Everything" "caught up"), then the count.
  let credits = $state<{ lines: [string, string]; count: number; minutes: number } | null>(null);
  let credTimer = 0;

  // Bound in whichever layout is showing (the phone's, or the wide one beside the rail).
  let scroller = $state<HTMLElement>(null!);
  let heroEl = $state<HTMLElement>(null!);
  let heroIn = $state<HTMLElement>(null!);

  // Wide: the poster column stays put while the episodes scroll, so on a short window the poster
  // narrows until the whole column (its actions and where it streams too) fits between 24 px margins.
  // Measured below the poster only: what's there doesn't change with the poster's size.
  let winH = $state(900);
  let restH = $state(0);
  // The page's own height (under the top bar from 1440 px), else the window's.
  let boxH = $state(0);
  // Where the column starts before she scrolls (under the back button), so it fits from the first
  // look, not only once it sticks 24 px from the top (the user, 2026-12-10: Remove from library, now
  // at its foot, sat below the window).
  let grid = $state<HTMLElement>();
  let sideTop = $state(24);
  $effect(() => {
    void boxH;
    void winH;
    if (!grid || !scroller) return;
    sideTop = Math.max(24, grid.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop);
  });
  const posterW = $derived(restH ? Math.max(150, Math.floor((((boxH || winH) - sideTop - 24 - 18 - restH) * 2) / 3)) : 0);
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
      // On the phone the header's picture fades into the page at its foot (a mask). The copy flies
      // with that mask, under a plain copy that fades away as it lands, so the fade comes up on the way.
      // Never a dark layer over the picture: Safari clips stacked layers one at a time at an edge
      // between pixels, and a bright poster's foot lit up as a flickering line (The Office, 2026-12-01).
      const plain = ui.wide ? null : posterCopy(from);
      if (plain) {
        clone.classList.add('fades');
        clone.append(plain);
      }
      Object.assign(clone.style, { left: `${r0.left}px`, top: `${r0.top}px`, width: `${r0.width}px`, height: `${r0.height}px`, borderRadius: radius });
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
        // The header's fade comes up as it lands, so the copy and the header match at the swap.
        plain?.animate([{ opacity: 1 }, { opacity: 0 }], o);
        // A deck card flies whole: its writing (title, episode, progress) fades off the poster as it
        // lifts, instead of vanishing the moment it's tapped. Only a card's: a plain poster's parts are
        // its picture, which faded too and left an empty frame flying (2026-11-30).
        // From where each part is (the swipe stamps are hidden: from 1 they lit up mid-flight).
        for (const c of [copy, plain]) {
          if (!c || c.matches('.poster')) continue;
          for (const part of c.children) {
            const o = Number(getComputedStyle(part).opacity);
            if (!part.matches('.poster') && o > 0) part.animate([{ opacity: o }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
          }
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
    if (!RM() && !route.ua) {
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
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !hold && !removing && !asking && back('/');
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
    if (RM() || route.ua) return { duration: 0 };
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
    get<{ results: typeof similar }>(inLang(`/api/similar/${id}`))
      .then((r) => (similar = r.results))
      .catch(() => (similar = []))
      .finally(() => (similarLoading = false));
  });

  /** What a sealed frame shows: a spark, for the picture waiting in it. */
  const SPARK = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.5c.5 4.6 2.9 7 7.5 7.5-4.6.5-7 2.9-7.5 7.5-.5-4.6-2.9-7-7.5-7.5 4.6-.5 7-2.9 7.5-7.5z"/><path fill="currentColor" opacity=".6" d="M19 15.5c.2 1.6 1 2.4 2.5 2.5-1.6.2-2.3 1-2.5 2.5-.2-1.6-1-2.3-2.5-2.5 1.6-.2 2.3-1 2.5-2.5z"/></svg>';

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
    if (!scroller) return; // a scroll as the page leaves, after it let go of its element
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

  // Where she is: no scroll back up to the poster, so the next season is still under her thumb (a
  // friend, 2026-12-01: after Mark season she had to scroll down again for the next one).
  function roll(lines: [string, string], count: number, minutes: number) {
    clearTimeout(credTimer);
    credOut = false;
    credits = { lines, count, minutes };
    credTimer = window.setTimeout(() => (credits = null), RM() ? 1200 : 3200);
  }
  // A tap on the credits (or Escape) sends them off at once (a friend, 2026-12-04: after Mark season
  // or Mark all she wanted to tap the text away instead of waiting for it).
  let credOut = $state(false);
  function skipCredits() {
    if (!credits || credOut) return;
    clearTimeout(credTimer);
    credOut = true;
    credTimer = window.setTimeout(() => ((credits = null), (credOut = false)), RM() ? 0 : 180);
  }

  function rollCredits(s: { n: number; eps: unknown[][] }) {
    const minutes = (s.eps as [number, string, string | null, number | null][]).reduce((m, ep) => m + (ep[3] ?? show?.runtime ?? 45), 0);
    roll([t('cred.season', { n: s.n }), t('cred.complete')], s.eps.length, minutes);
  }

  // The season on screen stays there once she ticks in it, even when that finishes it: she sees it
  // filled before she moves on herself (the user, 2026-12-04: after Mark season the list jumped to
  // the next one). Unticking keeps it too.
  const stay = () => (season ??= current);

  function tick(list: [number, number][], day = lib.day, message?: string, everything = false) {
    if (!list.length || !show) return;
    stay();
    // A show she hasn't added yet goes on her list with its first tick (the server does the same).
    const added = !inLib;
    if (added) {
      lib.remember(show);
      lib.apply({ t: 'add', show: id, at: Date.now() });
    }
    const before = new Set(seen);
    // Already watched, now on another day: Undo gives each one its own day back.
    const days = new Map(list.map(([s, e]) => [key(s, e), lib.dayOf(id, s, e, run)]));
    if (!lib.settings.stills) {
      const next = new Map(developing);
      list.forEach(([s, e], i) => next.set(key(s, e), Math.min(i, 12)));
      developing = next;
    }
    lib.apply({ t: 'tick', show: id, run, eps: list, day, at: Date.now() });
    clearTimeout(gapTimer);
    gap = null;
    if (list.length === 1 && !message) {
      const [s, e] = list[0];
      const missing = upTo(show, seen, s, e, { specials }) as [number, number][];
      if (missing.length) {
        gap = { k: key(s, e), list: missing };
        gapTimer = window.setTimeout(() => (gap = null), 9000);
      }
    }
    if (everything) {
      const out = all.filter((ep) => isAired(ep.air));
      roll([t('cred.all'), t('cred.all.done')], out.length, out.reduce((m, ep) => m + (ep.runtime ?? show.runtime ?? 45), 0));
    } else {
      const done = finishes(before);
      if (done) rollCredits(done);
    }
    const title = show.title;
    const msg = added
      ? list.length === 1
        ? t('toast.added.ep', { title, code: code(list[0][0], list[0][1]) })
        : t('toast.added.marked', { title, n: list.length })
      : (message ??
        (list.length === 1
          ? day === lib.day
            ? t('toast.ep', { code: code(list[0][0], list[0][1]) })
            : t('toast.ep.day', { code: code(list[0][0], list[0][1]), day: fmtDay(day) })
          : t('toast.marked', { n: list.length })));
    say(msg, () => {
      const fresh = list.filter(([s, e]) => !days.get(key(s, e)));
      if (fresh.length) lib.apply({ t: 'untick', show: id, run, eps: fresh });
      backOn(list.filter(([s, e]) => days.get(key(s, e))), (s, e) => days.get(key(s, e))!);
      if (added) lib.apply({ t: 'remove', show: id });
    });
  }

  function untick(list: [number, number][]) {
    if (!list.length) return;
    stay();
    const days = list.map(([s, e]) => lib.dayOf(id, s, e, run) ?? lib.day);
    lib.apply({ t: 'untick', show: id, run, eps: list });
    say(list.length === 1 ? t('toast.ep.off', { code: code(list[0][0], list[0][1]) }) : t('toast.unmarked', { n: list.length }), () => {
      const day = new Map(list.map(([s, e], i) => [key(s, e), days[i]]));
      backOn(list, (s, e) => day.get(key(s, e))!);
    });
  }

  /** Ticks each episode on a day of its own. */
  function backOn(list: [number, number][], dayOf: (s: number, e: number) => string) {
    const byDay = new Map<string, [number, number][]>();
    for (const [s, e] of list) {
      const day = dayOf(s, e);
      const eps = byDay.get(day);
      if (eps) eps.push([s, e]);
      else byDay.set(day, [[s, e]]);
    }
    for (const [day, eps] of byDay) lib.apply({ t: 'tick', show: id, run, eps, day, at: Date.now() });
  }

  const isAired = (air: string | null | undefined) => !!air && air <= lib.day;

  function markSeason() {
    const aired = eps.filter((ep) => isAired(ep[2]));
    const allSeen = aired.length > 0 && aired.every((ep) => seen.has(key(current, ep[0])));
    if (allSeen) untick(aired.map((ep) => [current, ep[0]]));
    else tick(aired.filter((ep) => !seen.has(key(current, ep[0]))).map((ep) => [current, ep[0]]));
  }

  const airedHere = $derived(eps.filter((ep) => isAired(ep[2])));

  // Every aired episode of every season, for a show she's caught up on (a friend, 2026-12-01).
  const behind = $derived(all.filter((ep) => isAired(ep.air) && !seen.has(key(ep.s, ep.e))));
  function markAll() {
    tick(behind.map((ep) => [ep.s, ep.e]), lib.day, t('toast.all', { n: behind.length }), true);
  }

  // Tap: tick or untick. Hold: the menu (another day, everything up to here). Hold and drag: paint.
  let press: { s: number; e: number; x: number; y: number; timer: number } | null = null;
  let paint: { on: boolean; keys: Map<string, [number, number]> } | null = $state(null);
  let list = $state<HTMLElement>();

  function pdown(e: PointerEvent) {
    const ck = (e.target as Element).closest<HTMLButtonElement>('.ck');
    if (!ck || ck.disabled) return;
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
      if (keys.length === 1) return openHold(st.s, st.e); // held, not dragged: the menu
      if (pt.on) tick(keys.filter(([s, ep]) => !seen.has(key(s, ep))));
      else untick(keys.filter(([s, ep]) => seen.has(key(s, ep))));
      return;
    }
    if (e.type === 'pointerup' && Math.hypot(e.clientX - st.x, e.clientY - st.y) < 10) {
      if (seen.has(key(st.s, st.e))) untick([[st.s, st.e]]);
      else tick([[st.s, st.e]]);
    }
  }
  function openHold(s: number, e: number) {
    const ep = eps.find((x) => x[0] === e);
    hold = { s, e, title: ep?.[1] ?? '', on: seen.has(key(s, e)) };
    pickDay = dayBefore(lib.day);
    picking = false;
  }
  function fillGap() {
    const g = gap;
    if (!g) return;
    gap = null;
    clearTimeout(gapTimer);
    tick(g.list, lib.day, g.list.length > 1 ? t('toast.marked', { n: g.list.length }) : undefined);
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
    if (kind === 'upto') return upToHere(h.s, h.e);
    tick([[h.s, h.e]], kind === 'today' ? lib.day : dayBefore(lib.day));
  }
  const behindHere = (s: number, e: number) => upTo(show!, seen, s, e, { specials }) as [number, number][];
  function upToHere(s: number, e: number) {
    const list = behindHere(s, e);
    tick(list, lib.day, list.length > 1 ? t('toast.upto', { n: list.length, code: code(s, e) }) : undefined);
  }
  // From an unfolded row: straight to the day, the one she watched it on or yesterday.
  function pickFor(s: number, e: number, day: string | null) {
    openHold(s, e);
    pickDay = day ?? dayBefore(lib.day);
    picking = true;
  }
  function saveDay() {
    const h = hold;
    if (!h || !/^\d{4}-\d{2}-\d{2}$/.test(pickDay) || pickDay > lib.day) return;
    hold = null;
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
  // Drop and Again change the most at a tap, so they ask once first (Pause and Alerts just switch).
  let asking = $state<null | 'drop' | 'again'>(null);
  // What a sheet shows stays while it slides away: emptied at once, it left an empty sheet sliding
  // down (2026-11-30).
  let asked = $state<'drop' | 'again'>('drop');
  $effect.pre(() => {
    if (asking) asked = asking;
  });
  function confirmAsk() {
    const kind = asking;
    asking = null;
    if (kind === 'drop') setState('dropped');
    else if (kind === 'again') again();
  }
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
      // Rent and Buy only for whoever wants them (You → Settings; off by default).
      ...(lib.settings.buy ? ([['show.where.rent', pr.rent], ['show.where.buy', pr.buy]] as [string, Provider[]][]) : []),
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
      <button class="tool" aria-pressed={entry?.state === 'dropped'} onclick={() => (entry?.state === 'dropped' ? setState(null) : (asking = 'drop'))}>{@html I.x}<span>{t(entry?.state === 'dropped' ? 'show.tool.dropped' : 'show.tool.drop')}</span></button>
      <button class="tool" disabled={seenCount === 0} title={t('show.tool.again.hint')} onclick={() => (asking = 'again')}>{@html I.again}<span>{t('show.tool.again')}</span></button>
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
    {:else if show.providers}
      <p class="credit">{t('show.where.none')}</p>
    {/if}
  </div>
{/snippet}

{#snippet episodeList(show: Show)}
  {#if seasons.length > 1}
    <SeasonBar {seasons} {current} onpick={(n) => (season = n)} />
  {/if}

  <div class="sh">
    <span>{t('show.count', { n: eps.length, m: eps.filter((ep) => seen.has(key(current, ep[0]))).length })}</span>
    <!-- Before she has added the show too: a tick adds it (tick()), and Mark all is how a show she has
         caught up on elsewhere comes in. -->
    <span class="sh-acts">
      <ewo-button size="sm" variant="quiet" disabled={!airedHere.length} onclick={markSeason}>
        {airedHere.length && airedHere.every((ep) => seen.has(key(current, ep[0]))) ? t('show.unmark') : t('show.mark')}
      </ewo-button>
      {#if seasons.filter((s) => s.n > 0).length > 1 && behind.length}
        <ewo-button size="sm" variant="quiet" onclick={markAll}>{t('show.markall')}</ewo-button>
      {/if}
    </span>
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
      {@const still = ep[5] && (lib.settings.stills || seen.has(k)) ? ep[5] : null}
      {@const title = ep[1] || code(current, ep[0])}
      <!-- An episode to come unfolds only for a summary kept behind its button. -->
      {@const foldable = !fut || (!!ep[4] && !lib.settings.summaries)}
      {@const open = foldable && unfolded.has(k)}
      <li class="ep" class:on class:fut class:open class:held={paint?.keys.has(k)} class:pop={paint?.keys.has(k)} class:has-still={framed}>
        <span class="en">{ep[0]}</span>
        {#if framed}
          <span class="still" class:develop={still && developing.has(k)} style:--d={developing.has(k) ? `${developing.get(k)! * 70}ms` : null}>
            <span class="seal" aria-hidden="true">{@html SPARK}</span>
            {#if still}<img src={img(still, 'w185')} alt="" loading="lazy" decoding="async" use:fadeIn />{/if}
          </span>
        {/if}
        <span class="ett">
          <b><span>{title}</span>{#if foldable}{@html I.chevron}{/if}</b>
          <small>
            {#if day}{t('show.ep.watched', { day: fmtDate(day) })}{:else if fut}{ep[2] ? t('show.airs', { day: fmtWhen(ep[2], lib.day, true) }) : t('show.tba')}{:else}{t('show.ep.meta', { m: ep[3] ?? show.runtime ?? 45, day: fmtDate(ep[2]!) })}{/if}
          </small>
          {#if ep[4] && lib.settings.summaries}<p>{ep[4]}</p>{/if}
          {#if gap?.k === k}
            <button class="gap" onclick={fillGap}>{@html I.stack}{gapLabel}</button>
          {/if}
        </span>
        {#if foldable}
          <!-- The whole row but its tick, over the rest (the buttons inside sit above it). -->
          <button class="ep-tap" aria-expanded={open} aria-label={t('show.ep.more', { title })} onclick={() => fold(k)}></button>
        {/if}
        <button
          class="ck"
          data-press="own"
          data-s={current}
          data-e={ep[0]}
          aria-label={t('show.ep.tick', { title })}
          aria-pressed={on}
          disabled={fut}
          onclick={(e) => keyTick(e, current, ep[0])}>{@html CK}</button
        >
        {#if open}
          {@const earlier = fut ? 0 : behindHere(current, ep[0]).filter(([s, e]) => s !== current || e !== ep[0]).length}
          <div class="fold" transition:slide={{ duration: RM() ? 0 : 220 }}>
            {#if ep[4] && !lib.settings.summaries}
              {#if seen.has(k) || revealed.has(k)}<p>{ep[4]}</p>{:else}<button class="spoil" onclick={() => (revealed = new Set(revealed).add(k))}>{t('show.summary.show')}</button>{/if}
            {/if}
            {#if !fut}
              <div class="fold-acts">
                <button onclick={() => pickFor(current, ep[0], day)}>{@html I.cal}{seen.has(k) ? t('show.ep.day') : t('show.ep.another')}</button>
                {#if earlier}<button onclick={() => upToHere(current, ep[0])}>{@html I.stack}{t('hold.upto')}</button>{/if}
              </div>
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ol>
  {/if}
  <p class="tip">{t('show.tip')}</p>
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

  <!-- On a wide screen it stands with the show's other controls in the left column instead (the user,
       2026-12-10: at the foot of the episodes it was far from them). -->
  {#if inLib && !ui.wide}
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

{#snippet creditRoll(over = false)}
  {#if credits}
    <!-- Keyed: a second season marked while the first one's credits still roll starts them again. -->
    {#key credits}
      <!-- Escape does it too; hidden from screen readers like the rest of the roll. -->
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="credov" class:over class:out={credOut} aria-hidden="true" onclick={skipCredits}>
        {#if over}<i class="credhit"></i>{/if}
        <div class="roll">
          <small>{show?.title}</small>
          <b>{credits.lines[0]}</b>
          <b>{credits.lines[1]}</b>
          <span>{t('cred.episodes', { n: credits.count })}</span>
          {#if lib.settings.watchTime}<span>{hm(credits.minutes)}</span>{/if}
        </div>
      </div>
    {/key}
  {/if}
{/snippet}

<svelte:window bind:innerHeight={winH} onkeydown={(e) => { if (e.key === 'Escape' && credits && !hold) skipCredits(); }} />

{#if ui.wide}
  <!-- A wide screen: the page opens beside the rail; the poster, where she is and where it streams
       stay put on the left while the episodes scroll on the right. -->
  <div class="show wide" bind:this={scroller} bind:clientHeight={boxH} style:--acc={acc} role="dialog" aria-modal="true" aria-label={show?.title ?? t('show.loading')} out:leave|global>
    <div class="sp">
      <div class="sp-bar">
        <button class="round" aria-label={t('back')} onclick={() => back('/')}>{@html I.back}</button>
      </div>
      <div class="sp-grid" bind:this={grid}>
        <aside class="sp-side">
          <div class="sp-poster" style:width={posterW ? `min(100%, ${posterW}px)` : null}>
            <div class="hero-in" bind:this={heroIn}>{#if show}<Poster {show} size="w780" eager {under} />{/if}</div>
            {@render creditRoll()}
          </div>
          {#if show}<div class="sp-rest" bind:offsetHeight={restH}>{@render status()}{@render whereTo(show)}{#if inLib}<button class="linkish sp-rm" onclick={() => (removing = true)}>{@html I.trash}{t('show.remove')}</button>{/if}</div>{/if}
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
  <!-- On the phone over the screen where she is; on a wide screen over the poster, which stays in view. -->
  {@render creditRoll(true)}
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

<ewo-sheet open={!!asking} label={t(`show.${asked}.title`, { title: show?.title ?? '' })} oncancel={() => (asking = null)} onclose={() => (asking = null)}>
  <span slot="heading" class="sheet-h"><b>{t(`show.${asked}.title`, { title: show?.title ?? '' })}</b></span>
  <div class="menu">
    <p>{t(`show.${asked}.body`)}</p>
    <div class="pair">
      <ewo-button variant={asked === 'drop' ? 'danger' : 'primary'} stretch onclick={confirmAsk}>{@html slot(asked === 'drop' ? I.x : I.again)}{t(asked === 'drop' ? 'show.tool.drop' : 'show.again.go')}</ewo-button>
      <ewo-button stretch onclick={() => (asking = null)}>{t('cancel')}</ewo-button>
    </div>
  </div>
</ewo-sheet>

<ewo-sheet open={!!hold} label={held ? `${code(held.s, held.e)} · ${held.title}` : ''} oncancel={() => (hold = null)} onclose={() => (hold = null)}>
  <span slot="heading" class="sheet-h"><b>{held ? `${code(held.s, held.e)}${held.title ? ` · ${held.title}` : ''}` : ''}</b><small>{t('hold.sub')}</small></span>
  {#if held}
    <div class="menu">
      {#if picking}
        <ewo-field type="date" label={t('hold.date.label')} value={pickDay} max={lib.day} onchange={(e) => (pickDay = e.detail.value)} oninput={(e) => (pickDay = e.detail.value)}></ewo-field>
        <ewo-button variant="primary" stretch style="margin-top:14px" onclick={saveDay}>{t('hold.save')}</ewo-button>
      {:else}
        <button onclick={() => holdPick('today')}>{@html I.check}{t('hold.today')}</button>
        <button onclick={() => holdPick('yesterday')}>{@html I.clock}{t('hold.yesterday')}</button>
        <button onclick={() => holdPick('date')}>{@html I.cal}{t('hold.date')}</button>
        <button onclick={() => holdPick('upto')}>{@html I.stack}{t('hold.upto')}</button>
        {#if held.on}<button class="danger" onclick={() => holdPick('off')}>{@html I.x}{t('hold.off')}</button>{/if}
      {/if}
    </div>
  {/if}
</ewo-sheet>
