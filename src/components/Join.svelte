<script lang="ts">
  // An invite link (/i/<code>): a name, then a passkey; the recovery code once. A reset link from the
  // owner (/reset/<token>): a new passkey for someone who lost every device and the code.
  import { onMount } from 'svelte';
  import { lib } from '../lib/library.svelte.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { post, ApiError } from '../lib/api.ts';
  import { register, supported, Cancelled } from '../lib/passkeys.ts';
  import { go } from '../lib/router.svelte.ts';
  import { say } from '../lib/toast.ts';
  import { I, slot } from '../lib/icons.ts';
  import PasskeyGuide from './PasskeyGuide.svelte';

  let { code, reset }: { code?: string; reset?: string } = $props();

  let stage = $state<'loading' | 'ready' | 'gone' | 'recovery'>('loading');
  let from = $state<string | null>(null);
  let who = $state('');
  let name = $state('');
  let error = $state('');
  let busy = $state(false);
  let recovery = $state('');
  const guestShows = Object.keys(lib.entries).length;

  onMount(async () => {
    try {
      if (code) from = (await post<{ from: string | null }>('/api/auth/invite', { code })).from;
      else who = (await post<{ name: string }>('/api/auth/reset', { token: reset })).name;
      stage = 'ready';
    } catch {
      stage = 'gone';
    }
  });

  async function create() {
    if (busy) return;
    error = '';
    if (code && !name.trim()) return;
    busy = true;
    try {
      const out = await register(code ? { invite: code, name: name.trim() } : { reset });
      if (reset) lib.forget();
      await lib.signedIn(out.me);
      recovery = out.recovery ?? '';
      stage = recovery ? 'recovery' : stage;
      if (!recovery) go('/', { replace: true });
    } catch (e) {
      if (e instanceof Cancelled) error = t('join.cancelled');
      else if (e instanceof ApiError && e.status === 404) stage = 'gone';
      else error = t('join.failed');
    } finally {
      busy = false;
    }
  }
</script>

<main class="page">
  <img class="mark" src="/icon.svg" alt="" />
  {#if stage === 'loading'}
    <ewo-skeleton height="34px" width="70%"></ewo-skeleton>
  {:else if stage === 'gone'}
    <h1>{code ? t('join.used') : t('reset.used')}</h1>
    <p>{t('join.used.body')}</p>
    <ewo-button onclick={() => go('/', { replace: true })}>{t('tab.home')}</ewo-button>
  {:else if stage === 'recovery'}
    <h1>{t('rec.title')}</h1>
    <p>{t('rec.body')}</p>
    <div class="stack">
      <div class="code-box">{recovery}</div>
      <ewo-button stretch onclick={() => navigator.clipboard?.writeText(recovery).then(() => say(t('copied')))}>{t('copy')}</ewo-button>
      <ewo-button variant="primary" stretch onclick={() => go('/', { replace: true })}>{t('rec.saved')}</ewo-button>
    </div>
  {:else if code && lib.me}
    <h1>{t('join.signedin')}</h1>
    <ewo-button variant="primary" onclick={() => go('/', { replace: true })}>{t('tab.home')}</ewo-button>
  {:else if code}
    <h1>{from ? t('join.from', { name: from }) : t('join.owner')}</h1>
    <p class="lead">{t('join.body')}</p>
    <div class="stack">
      <ewo-field label={t('join.name')} hint={t('join.name.hint')} value={name} maxlength={40} autocomplete="given-name" oninput={(e) => (name = e.detail.value)}></ewo-field>
      <div class="panel" style="margin:4px 0 0">
        <h2>{t('join.passkey')}</h2>
        <p style="margin:0">{t('join.passkey.body')}</p>
        <PasskeyGuide />
      </div>
      {#if guestShows}<p class="note" style="padding:0">{t('join.guest')}</p>{/if}
      {#if error}<p class="err">{error}</p>{/if}
      <ewo-button variant="primary" size="lg" stretch disabled={!name.trim() || busy || !supported()} onclick={create}>{@html slot(I.key)}{t('join.passkey')}</ewo-button>
    </div>
  {:else}
    <h1>{t('reset.title', { name: who })}</h1>
    <p class="lead">{t('reset.body')}</p>
    <div class="stack">
      {#if error}<p class="err">{error}</p>{/if}
      <ewo-button variant="primary" size="lg" stretch disabled={busy || !supported()} onclick={create}>{@html slot(I.key)}{t('reset.go')}</ewo-button>
    </div>
  {/if}
</main>
