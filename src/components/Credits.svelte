<script lang="ts">
  // Where the data comes from, as TMDB's terms ask: their logo (the approved "Primary short" one from
  // themoviedb.org/about/logos-attribution, unaltered, quieter than our own mark) and their notice;
  // under it JustWatch the same way, for where a show streams (their logo from their widget's
  // attribution assets, widget.justwatch.com/assets/JW_logo_color_10px.svg: only its viewBox lost its
  // "px" units, which browsers don't read). On the You tab and the privacy page.
  import { t } from '../lib/i18n.svelte.ts';
  import tmdb from '../assets/tmdb.svg';
  import justwatch from '../assets/justwatch.svg';
</script>

<div class="credits">
  <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer"><img src={tmdb} alt="TMDB" width="92" height="12" /></a>
  <p class="fine">{t('me.credits')}</p>
  <a class="jw" href="https://www.justwatch.com/de" target="_blank" rel="noopener noreferrer"><img src={justwatch} alt="JustWatch" width="79" height="12" /></a>
  <p class="fine">{t('me.credits.where')}</p>
</div>

<style>
  .credits {
    margin-top: 20px;
  }
  a {
    display: inline-flex;
    padding: 4px 0;
  }
  .jw {
    margin-top: 12px;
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
