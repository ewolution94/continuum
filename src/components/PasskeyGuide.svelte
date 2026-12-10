<script lang="ts">
  // How signing in works, in five short steps: what a passkey is, getting an account (an invite),
  // the same phone, another device, and the way back with nothing left (the user, 2026-12-10: they
  // tried to sign in and didn't know how). A quiet link that opens it in a sheet: on You's guest card,
  // the Passkeys panel and the invite page.
  import { t } from '../lib/i18n.svelte.ts';

  let { label }: { label?: string } = $props();
  let open = $state(false);

  const STEPS = ['what', 'join', 'same', 'other', 'lost'] as const;
</script>

<button type="button" class="pg-link" aria-haspopup="dialog" onclick={() => (open = true)}>{label ?? t('guide.link')}</button>

<ewo-sheet class="pg-sheet" {open} label={t('guide.title')} oncancel={() => (open = false)} onclose={() => (open = false)}>
  <span slot="heading" class="sheet-h"><b>{t('guide.title')}</b><small>{t('guide.sub')}</small></span>
  <ol class="pg">
    {#each STEPS as step, i (step)}
      <li>
        <span class="n" aria-hidden="true">{i + 1}</span>
        <div>
          <h3>{t(`guide.${step}`)}</h3>
          <p>{t(`guide.${step}.body`)}</p>
        </div>
      </li>
    {/each}
  </ol>
  <ewo-button slot="footer" variant="primary" stretch onclick={() => (open = false)}>{t('guide.ok')}</ewo-button>
</ewo-sheet>

<style>
  /* The sheet's content inherits through the link's line, which may be centred. */
  .pg-sheet {
    text-align: start;
  }
  .pg-link {
    display: inline;
    border: 0;
    padding: 4px 0;
    background: none;
    color: var(--ink2);
    font: inherit;
    font-size: 13.5px;
    text-decoration: underline;
    text-decoration-color: rgb(255 255 255 / 0.3);
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .pg-link:hover {
    color: var(--ink);
  }
  .pg {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 18px;
  }
  li {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    gap: 12px;
    align-items: start;
  }
  .n {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: rgb(255 255 255 / 0.08);
    color: var(--ink);
    font-size: 13px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  h3 {
    margin: 3px 0 4px;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.3;
  }
  p {
    margin: 0;
    color: var(--ink2);
    font-size: 14px;
    line-height: 1.5;
  }
</style>
