<script lang="ts">
  // Posters or the index, as one small button in a header (Library and Search): it shows the view it
  // switches to. The same setting as on the You tab.
  import { lib } from '../lib/library.svelte.ts';
  import { t } from '../lib/i18n.svelte.ts';
  import { I } from '../lib/icons.ts';

  const index = $derived(lib.settings.view === 'index');
  const label = $derived(index ? t('lib.view.toPosters') : t('lib.view.toIndex'));
</script>

<button class="iconbtn" aria-label={label} title={label} onclick={() => lib.setSettings({ view: index ? 'posters' : 'index' })}>{@html index ? I.view : I.rows}</button>
