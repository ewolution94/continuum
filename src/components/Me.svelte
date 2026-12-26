<script lang="ts">
  // You: her numbers and what she watched lately; a guest sees how to sign in above them. Signed in, the
  // account has a page of its own at /me/account: passkeys, a code for another device, the recovery
  // code, where she's signed in, invites, her name, her data.
  // The settings live in a sheet of their own, behind the button in the header (the user, 2026-12-04:
  // You had grown too long with them on it), services first, then Feedback.
  import { untrack } from 'svelte';
  import { lib, type Provider } from '../lib/library.svelte.ts';
  import { code, fmtDay, fmtMonth, fmtWhen, hm, languagePick, locale, num, setLanguage, t, type Pick } from '../lib/i18n.svelte.ts';
  import Credits from './Credits.svelte';
  import PasskeyGuide from './PasskeyGuide.svelte';
  import { get, post, ApiError } from '../lib/api.ts';
  import { stats } from '../lib/stats.ts';
  import { downloadCsv, downloadJson } from '../lib/export.ts';
  import { diary, ranges } from '../../shared/diary.mjs';
  import { register, signIn, supported, Cancelled } from '../lib/passkeys.ts';
  import { pushState, subscribe, unsubscribe, type PushState } from '../lib/push.ts';
  import { say, oops, bad } from '../lib/toast.ts';
  import { I, slot } from '../lib/icons.ts';
  import { back, nav, route } from '../lib/router.svelte.ts';
  import { openShow, ui } from '../lib/ui.svelte.ts';
  import Logos from './Logos.svelte';
  import Poster from './Poster.svelte';

  let { active }: { active: boolean } = $props();

  type Account = {
    passkeys: { id: string; label: string | null; created: number; used: number | null }[];
    sessions: { agent: string; seen: number; here: boolean }[];
    invites: { id: string; created: number; expires: number; state: 'open' | 'used' | 'expired' | 'revoked'; usedBy: string | null }[];
    invitesLeft: number;
  };

  let account = $state<Account | null>(null);
  let providers = $state<Provider[]>([]);
  let servicesOpen = $state(false);
  let settingsOpen = $state(false);
  let filter = $state('');
  let push = $state<PushState>('off');
  let busy = $state('');
  let way = $state<'code' | 'recovery' | null>(null);
  let typed = $state('');
  let wrong = $state('');
  let device = $state<{ code: string; expires: number } | null>(null);
  let recovery = $state<string | null>(null);
  let invite = $state<string | null>(null);
  let deleting = $state(false);
  let confirm = $state('');
  let name = $state('');

  const s = $derived(active ? stats() : null);
  // The account is a page of its own under You; signed out (or a guest at its address) it's You.
  const acct = $derived(route.path === '/me/account');
  $effect(() => {
    if (acct && lib.ready && !lib.me) back('/me');
  });
  // Between You and the account the page starts at the top, like any page.
  let wasAcct = untrack(() => acct);
  $effect(() => {
    if (acct === wasAcct) return;
    wasAcct = acct;
    if (active) scrollTo({ top: 0 });
  });
  function toYou(e: MouseEvent) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    back('/me');
  }
  const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

  async function loadAccount() {
    if (!lib.me) return (account = null);
    try {
      account = await get<Account>('/api/me');
    } catch {}
  }

  $effect(() => {
    if (!active) return;
    void lib.me?.id;
    loadAccount();
    pushState().then((p) => (push = p));
    if (!providers.length) get<{ providers: Provider[] }>('/api/providers').then((r) => (providers = r.providers)).catch(() => undefined);
  });
  $effect(() => {
    name = lib.me?.name ?? '';
  });
  // Signed out, nothing of the account stays on screen: a recovery code, a device code, an invite.
  $effect(() => {
    if (lib.me) return;
    recovery = device = invite = null;
  });

  const mine = $derived(providers.filter((p) => lib.settings.services.includes(p.id)));
  // Her services first, in the order they had when the sheet opened: a tap marks one where it is
  // instead of moving it (the user, 2026-11-30: the list re-sorting under her finger felt wrong).
  let firsts = $state<number[]>([]);
  function openServices() {
    firsts = [...lib.settings.services];
    filter = '';
    servicesOpen = true;
  }
  // Asked for from the rail: the picker alone; Done leaves her on You.
  $effect(() => {
    if (!active || ui.pick !== 'services') return;
    ui.pick = null;
    openServices();
  });
  const listed = $derived.by(() => {
    const f = filter.trim().toLowerCase();
    const all = f ? providers.filter((p) => p.name.toLowerCase().includes(f)) : providers;
    const first = new Set(firsts);
    return [...all.filter((p) => first.has(p.id)), ...all.filter((p) => !first.has(p.id))];
  });

  function toggleService(id: number) {
    const set = new Set(lib.settings.services);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    lib.setSettings({ services: [...set] });
  }

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    busy = label;
    try {
      await work();
    } catch (error) {
      if (!(error instanceof Cancelled)) oops();
    } finally {
      busy = '';
    }
  }

  /** The code on the page is the one from now on, unless another device has made a newer one since. */
  async function saved() {
    try {
      await post('/api/me/recovery/saved', { code: recovery });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409)) throw error;
      bad(t('rec.replaced'));
    }
    recovery = null;
  }

  const passkeyIn = () =>
    run('signin', async () => {
      try {
        const me = await signIn();
        await lib.signedIn(me);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          wrong = t('me.nopasskey');
          return;
        }
        throw error;
      }
    });

  const codeIn = () =>
    run('code', async () => {
      wrong = '';
      try {
        const out = await post<{ me: typeof lib.me; recovery?: string }>(way === 'code' ? '/api/auth/device' : '/api/auth/recover', { code: typed });
        await lib.signedIn(out.me!);
        if (out.recovery) recovery = out.recovery;
        typed = '';
        way = null;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 429)) wrong = t('me.wrong');
        else throw error;
      }
    });

  async function togglePush(on: boolean) {
    if (on && lib.vapid) push = await subscribe(lib.vapid).catch(() => 'off' as PushState);
    else if (!on) push = await unsubscribe().catch(() => 'off' as PushState);
    lib.setSettings({ push: on });
  }

  async function share(link: string) {
    const text = t('me.invite.share');
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Continuum', text, url: link });
        return;
      } catch {}
    }
    await navigator.clipboard?.writeText(link).catch(() => undefined);
    say(t('copied'));
  }

  function agentName(agent: string) {
    if (/Android/i.test(agent)) return 'Android';
    if (/iPhone|iPad/i.test(agent)) return 'iPhone';
    if (/Macintosh/i.test(agent)) return 'Mac';
    if (/Windows/i.test(agent)) return 'Windows';
    if (/Linux/i.test(agent)) return 'Linux';
    return '—';
  }

  // Recently watched: her ticks by day, one line per show, the most recent first. A line can be taken
  // back (Undo puts it back on its day), for the tick that went to the wrong show or a Mark all too many.
  type Line = { day: string; show: number; run: number; eps: [number, number][] };
  let shown = $state(12);
  const lines = $derived(active ? (diary(lib.ticks, (id: number) => lib.entry(id)?.touched ?? 0) as Line[]).filter((l) => lib.shows[l.show]) : []);
  const byDay = $derived.by(() => {
    const out: { day: string; lines: Line[] }[] = [];
    for (const line of lines.slice(0, shown)) {
      if (out.at(-1)?.day !== line.day) out.push({ day: line.day, lines: [] });
      out.at(-1)!.lines.push(line);
    }
    return out;
  });
  const span = ([a, b]: [number, number]) => (a === b ? `${a}` : `${a}–${b}`);
  /** "S1 · E2–5", "S1 · E7–8, S2 · E1", or a count when that would run long. */
  function epsOf(line: Line) {
    const r = ranges(line.eps) as [number, [number, number][]][];
    if (r.length > 2 || r.some(([, rs]) => rs.length > 2)) return t('cred.episodes', { n: line.eps.length });
    return r.map(([s, rs]) => (s === 0 ? t('ep.special', { e: rs.map(span).join(', ') }) : `S${s} · ${rs.map((x) => `E${span(x)}`).join(', ')}`)).join(', ');
  }
  const epTitle = (id: number, s: number, e: number) => lib.shows[id]?.seasons.find((x) => x.n === s)?.eps.find((x) => x[0] === e)?.[1] ?? '';
  // A line of more than a few episodes asks first (the user, 2026-12-04): one tap shouldn't take back
  // a whole season. `askedLine` keeps the sheet's text while it slides away.
  const BIG = 4;
  let asking = $state<Line | null>(null);
  let askedLine = $state<Line | null>(null);
  $effect(() => {
    if (asking) askedLine = asking;
  });
  function offerTakeBack(line: Line) {
    if (line.eps.length >= BIG) asking = line;
    else takeBack(line);
  }
  function confirmTakeBack() {
    const line = asking;
    asking = null;
    if (line) takeBack(line);
  }
  function takeBack(line: Line) {
    lib.apply({ t: 'untick', show: line.show, run: line.run, eps: line.eps });
    const [s, e] = line.eps[0];
    say(line.eps.length === 1 ? t('toast.ep.off', { code: code(s, e) }) : t('toast.unmarked', { n: line.eps.length }), () =>
      lib.apply({ t: 'tick', show: line.show, run: line.run, eps: line.eps, day: line.day, at: lib.entry(line.show)?.touched ?? Date.now() }),
    );
  }

  // With the time hidden, the months count episodes.
  const tm = $derived(lib.settings.watchTime);
  const barOf = (b: { minutes: number; episodes: number }) => (tm ? b.minutes : b.episodes);
  const max = $derived(Math.max(1, ...(s?.bars.map(barOf) ?? [1])));
  const langs: [Pick, string][] = $derived([
    ['system', t('me.language.system')],
    ['de', 'Deutsch'],
    ['en', 'English'],
  ]);
</script>

<!-- She shows up here as two pages (the user, 2026-12-10: You and the account mixed together, and
     signed in You carried what she rarely needs). You: her numbers and what she watched lately, with
     Settings and the way to the account in the header. Account (/me/account): signing in, invites, her
     name, her data, signing out. A recovery code to note down shows at the top of whichever is open. -->
{#snippet recoveryCard()}
  {#if recovery}
    <div class="panel">
      <h2>{t('rec.title')}</h2>
      <p>{t('rec.body')} {t('rec.old')}</p>
      <div class="stack">
        <div class="code-box">{recovery}</div>
        <ewo-button stretch onclick={() => navigator.clipboard?.writeText(recovery!).then(() => say(t('copied')))}>{t('copy')}</ewo-button>
        <ewo-button variant="primary" stretch disabled={busy === 'saved'} onclick={() => run('saved', saved)}>{t('rec.saved')}</ewo-button>
      </div>
    </div>
  {/if}
{/snippet}

<section class="view" aria-labelledby="me-h">
{#if acct && lib.me}
  <div class="topbar" aria-hidden="true"><span>{t('me.account')}</span></div>
  <header class="head">
    <div>
      <a class="crumb" href="/me" onclick={toYou}>{@html I.back}{t('tab.me')}</a>
      <h1 id="me-h">{t('me.account')}</h1>
    </div>
  </header>

  {#if recovery}<div class="acct-rec">{@render recoveryCard()}</div>{/if}
  <div class="acct">
    <div class="acct-a">
      <h2 class="h4">{t('me.acct.signin')}</h2>
      <div class="panel">
        <h2>{t('me.passkeys')}</h2>
        <p>{t('me.passkeys.hint')} <PasskeyGuide label={t('guide.link.short')} /></p>
        <div class="rows">
          {#each account?.passkeys ?? [] as pk, i (pk.id)}
            <div class="kv">
              <span>{pk.label || t('me.passkey.name', { n: i + 1 })}<br /><small>{pk.used ? t('me.passkey.used', { day: fmtDay(ymd(pk.used)) }) : t('me.passkey.unused')}</small></span>
              {#if (account?.passkeys.length ?? 0) > 1}<ewo-button size="sm" variant="quiet" onclick={() => run('rm', async () => { await post('/api/me/passkey/remove', { id: pk.id }); await loadAccount(); })}>{t('me.passkey.remove')}</ewo-button>{/if}
            </div>
          {/each}
        </div>
        <ewo-button style="margin-top:10px" disabled={!!busy || !supported()} onclick={() => run('add', async () => { await register({}); await loadAccount(); say(t('me.passkey.added')); })}>{@html slot(I.plus)}{t('me.passkey.add')}</ewo-button>
      </div>

      <div class="panel">
        <h2>{t('me.device')}</h2>
        <p>{t('me.device.hint')}</p>
        {#if device}<div class="code-box">{device.code}</div>{:else}<ewo-button onclick={() => run('device', async () => { device = await post('/api/me/device-code'); setTimeout(() => (device = null), 10 * 60_000); })}>{t('me.device')}</ewo-button>{/if}
      </div>

      <div class="panel">
        <h2>{t('me.recovery')}</h2>
        <p>{t('me.recovery.hint')}</p>
        <ewo-button onclick={() => run('rec', async () => { recovery = (await post<{ recovery: string }>('/api/me/recovery')).recovery; scrollTo({ top: 0, behavior: 'smooth' }); })}>{t('me.recovery.new')}</ewo-button>
      </div>

      <div class="panel">
        <h2>{t('me.sessions')}</h2>
        <div class="rows">
          {#each account?.sessions ?? [] as se, i (i)}
            <div class="kv"><span>{agentName(se.agent)}{#if se.here} · {t('me.sessions.here')}{/if}</span><small>{fmtDay(ymd(se.seen))}</small></div>
          {/each}
        </div>
        {#if (account?.sessions.length ?? 0) > 1}<ewo-button style="margin-top:10px" variant="quiet" onclick={() => run('others', async () => { await post('/api/me/sign-out-others'); await loadAccount(); })}>{t('me.sessions.others')}</ewo-button>{/if}
      </div>
    </div>
    <div class="acct-b">
      <h2 class="h4">{t('me.acct.profile')}</h2>
      <div class="panel stack">
        <ewo-field label={t('me.name')} value={name} maxlength={40} onchange={(e) => { const v = e.detail.value.trim(); if (v && v !== lib.me?.name) post<{ me: typeof lib.me }>('/api/me/name', { name: v }).then((r) => ((lib.me = r.me), say(t('me.name.saved')))).catch(oops); }}></ewo-field>
      </div>
      <h2 class="h4">{t('me.invite')}</h2>
      <div class="panel">
        <p>{account ? (account.invitesLeft ? t('me.invite.left', { n: account.invitesLeft }) : t('me.invite.none')) : ''} · {t('me.invite.hint')}</p>
        {#if invite}
          <div class="stack">
            <div class="code-box" style="font-size:14px">{invite}</div>
            <ewo-button variant="primary" stretch onclick={() => share(invite!)}>{@html slot(I.link)}{t('share')}</ewo-button>
          </div>
        {:else}
          <ewo-button disabled={!account?.invitesLeft || !!busy} onclick={() => run('inv', async () => { invite = (await post<{ link: string }>('/api/me/invite')).link; await loadAccount(); })}>{@html slot(I.link)}{t('me.invite.new')}</ewo-button>
        {/if}
        {#if account?.invites.length}
          <div class="rows" style="margin-top:10px">
            {#each account.invites as inv (inv.id)}
              <div class="kv">
                <small>{inv.state === 'used' ? t('me.invite.used', { name: inv.usedBy ?? '—' }) : inv.state === 'open' ? t('me.invite.open', { day: fmtDay(ymd(inv.expires)) }) : inv.state === 'expired' ? t('me.invite.expired') : t('me.invite.revoked')}</small>
                {#if inv.state === 'open'}<ewo-button size="sm" variant="quiet" onclick={() => run('rev', async () => { await post('/api/me/invite/revoke', { id: inv.id }); invite = null; await loadAccount(); })}>{t('me.invite.revoke')}</ewo-button>{/if}
              </div>
            {/each}
          </div>
        {/if}
      </div>
      <h2 class="h4">{t('me.data')}</h2>
      <div class="panel">
        <p>{t('me.data.hint')}</p>
        <div class="data-a">
          <ewo-button onclick={downloadCsv}>{t('me.data.csv')}</ewo-button>
          <ewo-button variant="quiet" onclick={downloadJson}>{t('me.data.json')}</ewo-button>
        </div>
      </div>

      <div class="panel stack">
        <p class="note" style="padding:0">{t('me.signout.body')}</p>
        <ewo-button stretch disabled={!!busy} onclick={() => run('signout', async () => { await lib.signOut(); push = await unsubscribe().catch(() => push); })}>{t('me.signout')}</ewo-button>
        {#if deleting}
          <p class="note" style="padding:0">{t('me.delete.body')}</p>
          <ewo-field label={t('me.delete.label')} value={confirm} oninput={(e) => (confirm = e.detail.value)}></ewo-field>
          <ewo-button variant="danger" stretch disabled={confirm.trim() !== lib.me.name} onclick={() => run('del', async () => { await post('/api/me/delete', { confirm }); lib.forget(); deleting = false; })}>{t('me.delete.go')}</ewo-button>
        {:else}
          <ewo-button variant="quiet" stretch onclick={() => (deleting = true)}>{t('me.delete')}</ewo-button>
        {/if}
      </div>
    </div>
  </div>
{:else}
  <div class="topbar" aria-hidden="true"><span>{t('tab.me')}</span></div>
  <header class="head">
    <div>
      <h1 id="me-h">{lib.me ? t('me.hi', { name: lib.me.name }) : t('me.title')}</h1>
    </div>
    <div class="head-acts">
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <ewo-settings-button label={t('me.settings')} show-label onclick={() => (settingsOpen = true)}></ewo-settings-button>
      {#if lib.me}<a class="iconbtn me-acct" href="/me/account" onclick={nav} aria-label={t('me.account')} title={t('me.account')}>{lib.me.name.slice(0, 1).toUpperCase()}</a>{/if}
    </div>
  </header>

  <!-- On a wide screen her numbers take the main column and what she watched lately the narrow one,
       under the guest or recovery card. On the phone they stack: card, numbers, diary. -->
  <div class="me2" class:one={!s?.episodes && !byDay.length}>
  {#if !lib.me || recovery}<div class="me-c">
  {#if !lib.me}
    <div class="panel">
      <h2>{t('me.guest')}</h2>
      <p>{t('me.guest.body')}</p>
      <div class="stack">
        {#if supported()}
          <ewo-button variant="primary" stretch disabled={!!busy} onclick={passkeyIn}>{@html slot(I.key)}{t('me.signin')}</ewo-button>
        {/if}
        {#if way}
          <ewo-field label={way === 'code' ? t('me.code.label') : t('me.recovery.label')} hint={way === 'code' ? t('me.code.hint') : ''} error={wrong} value={typed} autocomplete="off" oninput={(e) => (typed = e.detail.value)}></ewo-field>
          <ewo-button stretch disabled={!typed.trim() || !!busy} onclick={codeIn}>{t('me.go')}</ewo-button>
        {:else}
          <ewo-button stretch onclick={() => ((way = 'code'), (wrong = ''))}>{t('me.signin.code')}</ewo-button>
          <ewo-button variant="quiet" stretch onclick={() => ((way = 'recovery'), (wrong = ''))}>{t('me.signin.recovery')}</ewo-button>
        {/if}
        {#if wrong && !way}<p class="err">{wrong}</p>{/if}
        <p class="pg-at"><PasskeyGuide /></p>
      </div>
    </div>
  {/if}
  {#if recovery}{@render recoveryCard()}{/if}
  </div>{/if}
  <div class="me-a">
  {#if s && s.episodes}
    <h2 class="h4">{t('me.stats')}</h2>
    <div class="stats">
    <div class="nums">
      {#if tm}<div class="num"><b>{s.minutes < 60 ? hm(s.minutes) : `${num(Math.floor(s.minutes / 60))} h`}</b><small>{t('stats.hours')}</small></div>{/if}
      <div class="num"><b>{num(s.episodes)}</b><small>{t('stats.episodes')}</small></div>
      <div class="num"><b>{num(s.finished)}</b><small>{t('stats.finished')}</small></div>
    </div>
    <div class="panel">
      <div class="kv"><b>{t('stats.year', { year: s.year })}</b><small>{tm ? hm(s.thisYear) : t('cred.episodes', { n: s.yearEps })}{#if s.streak > 1} · {t('stats.streak', { n: s.streak })}{/if}</small></div>
      <div class="bars" aria-label={t('stats.month')}>
        {#each s.bars as b (b.month)}<i style:height="{(barOf(b) / max) * 100}%" title="{fmtMonth(b.month)}: {tm ? hm(b.minutes) : t('cred.episodes', { n: b.episodes })}"></i>{/each}
      </div>
      <div class="bars-l" aria-hidden="true">{#each s.bars as b (b.month)}<span>{fmtMonth(b.month).slice(0, 1)}</span>{/each}</div>
    </div>
    </div>
    {#if s.top.length}
      <h3 class="group">{t('stats.top')}</h3>
      <div class="strip">
        {#each s.top as x (x.id)}
          {@const show = lib.shows[x.id]}
          {#if show}
            <a class="tile" href="/show/{x.id}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(x.id, e.currentTarget.querySelector('.poster')); }}>
              <Poster {show} size="w185" />
              <b>{tm ? hm(x.minutes) : t('cred.episodes', { n: x.episodes })}</b>
              <small>{show.title}</small>
            </a>
          {/if}
        {/each}
      </div>
    {/if}
  {/if}
  </div><div class="me-b">
  {#if byDay.length}
    <h2 class="h4">{t('me.diary')}</h2>
    <div class="panel diary">
      {#each byDay as g (g.day)}
        <h3 class="dd">{fmtWhen(g.day, lib.day)}</h3>
        {#each g.lines as line (`${line.show}:${line.run}`)}
          {@const show = lib.shows[line.show]}
          {@const one = line.eps.length === 1}
          <div class="dl">
            <a href="/show/{line.show}" onclick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); openShow(line.show, e.currentTarget.querySelector('.poster')); }}>
              <Poster {show} titled={false} size="w92" class="dp" />
              <span>
                <b>{show.title}</b>
                <small>{#if one}<b class="code">{code(line.eps[0][0], line.eps[0][1])}</b> {epTitle(line.show, line.eps[0][0], line.eps[0][1])}{:else}{epsOf(line)}{/if}{#if line.run} · {t('me.diary.run', { n: line.run + 1 })}{/if}</small>
              </span>
            </a>
            <button class="dx" aria-label={t('me.diary.off', { title: show.title, eps: one ? code(line.eps[0][0], line.eps[0][1]) : epsOf(line) })} onclick={() => offerTakeBack(line)}>{@html I.x}</button>
          </div>
        {/each}
      {/each}
      {#if lines.length > shown}<ewo-button class="dmore" size="sm" variant="quiet" onclick={() => (shown += 20)}>{t('me.diary.more')}</ewo-button>{/if}
    </div>
  {/if}
  {#if !lib.me && Object.keys(lib.entries).length}
    <h2 class="h4">{t('me.data')}</h2>
    <div class="panel">
      <p>{t('me.data.hint')}</p>
      <div class="data-a">
        <ewo-button onclick={downloadCsv}>{t('me.data.csv')}</ewo-button>
        <ewo-button variant="quiet" onclick={downloadJson}>{t('me.data.json')}</ewo-button>
      </div>
    </div>
  {/if}
  </div></div>
  <Credits />
  <div class="links"><a href="/privacy" onclick={nav}>{t('me.privacy')}</a><span>{locale() === 'de' ? 'Sprache' : 'Language'}: {locale().toUpperCase()}</span></div>
{/if}
</section>

<ewo-sheet open={settingsOpen} label={t('me.settings')} oncancel={() => (settingsOpen = false)} onclose={() => (settingsOpen = false)}>
  <span slot="heading" class="sheet-h"><b>{t('me.settings')}</b><small>{t(lib.me ? 'me.settings.synced' : 'me.settings.device')}</small></span>
  <div class="sets">
    <div class="panel">
      <h2>{t('me.services')}</h2>
      <p>{t('me.services.hint')}</p>
      <div class="mine-logos">
        {#if mine.length}<Logos providers={mine} max={20} large />{:else}<span class="note" style="padding:0">{t('me.services.none')}</span>{/if}
      </div>
      <ewo-button onclick={openServices}>{@html slot(I.tv)}{t('me.services.edit')}</ewo-button>
    </div>

    <h3 class="group">{t('me.set.general')}</h3>
    <div class="panel rows">
      <div class="kv"><span>{t('me.language')}</span>
        <ewo-segmented size="sm" value={languagePick()} label={t('me.language')} onchange={(e) => setLanguage(e.detail.value as Pick)}>
          {#each langs as [v, l] (v)}<option value={v}>{l}</option>{/each}
        </ewo-segmented>
      </div>
      <div class="kv"><span>{t('me.view')}</span>
        <ewo-segmented size="sm" value={lib.settings.view} label={t('me.view')} onchange={(e) => lib.setSettings({ view: e.detail.value as 'posters' | 'index' })}>
          <option value="posters">{t('lib.view.posters')}</option>
          <option value="index">{t('lib.view.index')}</option>
        </ewo-segmented>
      </div>
      <div class="kv"><span>{t('me.startAt')}</span>
        <ewo-segmented size="sm" value={lib.settings.startAt} label={t('me.startAt')} onchange={(e) => lib.setSettings({ startAt: e.detail.value as 'first' | 'latest' })}>
          <option value="first">{t('me.startAt.first')}</option>
          <option value="latest">{t('me.startAt.latest')}</option>
        </ewo-segmented>
      </div>
      <ewo-switch row checked={lib.settings.watchTime} onchange={(e) => lib.setSettings({ watchTime: e.detail.checked })}>{t('me.watchTime')}</ewo-switch>
    </div>

    <h3 class="group">{t('me.set.shows')}</h3>
    <div class="panel rows">
      {#each [['summaries', 'me.summaries'], ['stills', 'me.stills'], ['specials', 'me.specials'], ['ratings', 'me.ratings'], ['similar', 'me.similar'], ['buy', 'me.buy']] as [k, label] (k)}
        <ewo-switch row checked={lib.settings[k as 'summaries']} onchange={(e) => lib.setSettings({ [k]: e.detail.checked })}>{t(label as never)}</ewo-switch>
      {/each}
    </div>

    <h3 class="group">{t('me.set.push')}</h3>
    <div class="panel rows">
      <ewo-switch row checked={!!lib.me && push === 'on' && lib.settings.push} disabled={!lib.me || !lib.vapid || push === 'unsupported' || push === 'blocked'} onchange={(e) => togglePush(e.detail.checked)}>
        {t('me.push')}
        <span slot="hint">{!lib.me ? t('me.push.needs') : push === 'blocked' ? t('me.push.blocked') : push === 'unsupported' ? t('me.push.unsupported') : t('me.push.hint')}</span>
      </ewo-switch>
    </div>

    <!-- Bugs and ideas, to Dashboard; shows nothing until /_f.js has defined it. -->
    <div class="panel feedback"><ewo-feedback></ewo-feedback></div>
  </div>
</ewo-sheet>

<ewo-sheet open={!!asking} label={askedLine ? t('me.diary.ask', { n: askedLine.eps.length, title: lib.shows[askedLine.show]?.title ?? '' }) : ''} oncancel={() => (asking = null)} onclose={() => (asking = null)}>
  {#if askedLine}
    <span slot="heading" class="sheet-h"><b>{t('me.diary.ask', { n: askedLine.eps.length, title: lib.shows[askedLine.show]?.title ?? '' })}</b><small>{epsOf(askedLine)} · {fmtWhen(askedLine.day, lib.day)}</small></span>
  {/if}
  <div class="menu">
    <p>{t('me.diary.ask.body')}</p>
    <div class="pair">
      <ewo-button variant="danger" stretch onclick={confirmTakeBack}>{@html slot(I.x)}{t('me.diary.ask.go')}</ewo-button>
      <ewo-button stretch onclick={() => (asking = null)}>{t('cancel')}</ewo-button>
    </div>
  </div>
</ewo-sheet>

<ewo-sheet open={servicesOpen} label={t('me.services.title')} oncancel={() => (servicesOpen = false)} onclose={() => (servicesOpen = false)}>
  <span slot="heading" class="sheet-h"><b>{t('me.services.title')}</b><small>{lib.settings.services.length ? t('me.services.count', { n: lib.settings.services.length }) : t('me.services.none.yet')}</small></span>
  <div class="stack">
    <ewo-field label={t('me.services.filter')} nolabel inputmode="search" placeholder={t('me.services.filter')} value={filter} oninput={(e) => (filter = e.detail.value)}>
      {#if filter}<button slot="end" class="clear" aria-label={t('search.clear')} onclick={() => (filter = '')}>{@html I.x}</button>{/if}
    </ewo-field>
    <div class="svc">
      {#each listed.slice(0, 120) as p (p.id)}
        {@const on = lib.settings.services.includes(p.id)}
        <button aria-pressed={on} onclick={() => toggleService(p.id)}><Logos providers={[p]} large />{p.name}<i class="svc-tick" aria-hidden="true">{@html I.check}</i></button>
      {/each}
    </div>
  </div>
  <ewo-button slot="footer" variant="primary" stretch onclick={() => (servicesOpen = false)}>{t('done')}</ewo-button>
</ewo-sheet>
