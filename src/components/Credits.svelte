<script lang="ts">
  // Where the data comes from, as TMDB's terms ask: their logo (the approved "Primary short" one from
  // themoviedb.org/about/logos-attribution, unaltered, quieter than our own mark) and their notice,
  // with JustWatch for where it streams. On the You tab and the privacy page.
  import { t } from '../lib/i18n.svelte.ts';
  import tmdb from '../assets/tmdb.svg';
</script>

<div class="credits">
  <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer"><img src={tmdb} alt="TMDB" width="92" height="12" /></a>
  <p class="fine">{t('me.credits')}</p>
</div>

<style>
  .credits {
    margin-top: 20px;
  }
  a {
    display: inline-flex;
    padding: 4px 0;
  }
  img {
    display: block;
    height: 12px;
    width: auto;
  }
  .fine {
    margin-top: 6px;
  }
</style>
