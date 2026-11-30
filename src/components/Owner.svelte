<script lang="ts">
  // The owner page (/owner), behind Cloudflare Access: accounts and invites, a reset link for someone
  // who lost everything, deleting an account. Nobody's library is here.
  import { onMount } from 'svelte';
  import { t, fmtDay } from '../lib/i18n.svelte.ts';
  import { get, post } from '../lib/api.ts';
  import { say, oops } from '../lib/toast.ts';

  type Data = {
    email: string;
    users: { id: number; name: string; created: number; seen: number; invitedBy: string | null; invites: number; passkeys: number; devices: number }[];
    invites: { id: string; by: string | null; created: number; expires: number; state: string; usedBy: string | null }[];
    resets: { user: string; expires: number }[];
    invitesPerPerson: number;
  };

  let data = $state<Data | null>(null);
  let closed = $state(false);
  let link = $state<string | null>(null);
  const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

  async function load() {
    try {
      data = await get<Data>('/api/owner');
    } catch {
      closed = true;
    }
  }
  onMount(load);

  async function act(path: string, body: object, after?: (r: { link?: string }) => void) {
    try {
      const r = await post<{ link?: string }>(path, body);
      after?.(r);
      await load();
    } catch {
      oops();
    }
  }
</script>

<main class="page wide">
  <h1>{t('owner.title')}</h1>
  {#if closed}
    <p>{t('owner.closed')}</p>
  {:else if !data}
    <ewo-skeleton lines={4}></ewo-skeleton>
  {:else}
    <p class="lead">{t('owner.sub')} · {data.email}</p>
    {#if link}
      <div class="panel stack">
        <div class="code-box" style="font-size:14px">{link}</div>
        <ewo-button onclick={() => navigator.clipboard?.writeText(link!).then(() => say(t('copied')))}>{t('copy')}</ewo-button>
      </div>
    {/if}

    <div class="panel">
      <div class="kv"><h2>{t('owner.accounts')}</h2><ewo-button variant="primary" onclick={() => act('/api/owner/invite', {}, (r) => (link = r.link ?? null))}>{t('owner.invite.new')}</ewo-button></div>
      {#if !data.users.length}<p>{t('owner.none')}</p>{/if}
      <div class="rows">
        {#each data.users as u (u.id)}
          <div class="stack" style="gap:6px">
            <div class="kv"><b>{u.name}</b><small>{t('owner.passkeys', { n: u.passkeys })}</small></div>
            <small class="note" style="padding:0">{t('owner.joined', { day: fmtDay(ymd(u.created)) })} · {t('owner.seen', { day: fmtDay(ymd(u.seen)) })}{#if u.invitedBy} · {t('owner.invitedby', { name: u.invitedBy })}{/if}</small>
            <div class="kv">
              <ewo-field size="sm" type="number" label={t('owner.invites.of')} value={String(u.invites)} min="0" max="50" onchange={(e) => act('/api/owner/invites', { user: u.id, n: Number(e.detail.value) })}></ewo-field>
              <span style="display:flex;gap:6px">
                <ewo-button size="sm" onclick={() => act('/api/owner/reset', { user: u.id }, (r) => (link = r.link ?? null))}>{t('owner.reset')}</ewo-button>
                <ewo-button size="sm" variant="danger" onclick={() => confirm(t('owner.delete.confirm', { name: u.name })) && act('/api/owner/delete', { user: u.id })}>{t('owner.delete')}</ewo-button>
              </span>
            </div>
          </div>
        {/each}
      </div>
      <p class="fine">{t('owner.reset.hint')}</p>
    </div>

    <div class="panel">
      <h2>{t('owner.invites')}</h2>
      <ewo-field size="sm" type="number" label={t('owner.invites.each')} value={String(data.invitesPerPerson)} min="0" max="50" onchange={(e) => act('/api/owner/per-person', { n: Number(e.detail.value) })}></ewo-field>
      <div class="rows" style="margin-top:8px">
        {#each data.invites as inv (inv.id)}
          <div class="kv">
            <small>{inv.by ?? t('owner.by.owner')} · {fmtDay(ymd(inv.created))} · {inv.state}{#if inv.usedBy} · {inv.usedBy}{/if}</small>
            {#if inv.state === 'open'}<ewo-button size="sm" variant="quiet" onclick={() => act('/api/owner/invite/revoke', { id: inv.id })}>{t('me.invite.revoke')}</ewo-button>{/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}
</main>
