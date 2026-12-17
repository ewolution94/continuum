<script lang="ts">
  // What Continuum keeps, in plain words, in both languages (short enough to sit in the component).
  import { locale, t } from '../lib/i18n.svelte.ts';
  import Credits from './Credits.svelte';
  import { back } from '../lib/router.svelte.ts';
  import { I } from '../lib/icons.ts';

  const de = $derived(locale() === 'de');
</script>

<main class="page prose">
  <button class="round" aria-label={t('back')} onclick={() => back('/me')}>{@html I.back}</button>
  <h1>{t('privacy.title')}</h1>
  {#if de}
    <p class="lead">Continuum merkt sich, was du schaust, damit du es nicht musst. Mehr nicht.</p>
    <h2>Ohne Konto</h2>
    <p>Deine Serien, Häkchen und Einstellungen liegen nur auf diesem Gerät, im Speicher des Browsers. Der Server sieht sie nicht.</p>
    <h2>Mit Konto</h2>
    <p>Ein Konto gibt es nur mit einer Einladung. Gespeichert werden: dein Vorname, die öffentlichen Schlüssel deiner Passkeys (der private Teil verlässt dein Gerät nie), deine Serien mit Häkchen, Datum und Sternen, deine Einstellungen, für jede Anmeldung das Gerät (Browser und System) und wann es zuletzt da war, und ein Fingerabdruck deines Wiederherstellungscodes, nicht der Code selbst. Kein Passwort, keine E-Mail-Adresse, keine Telefonnummer.</p>
    <p>Nur du siehst, was du schaust. Wer dich eingeladen hat, sieht es nicht, und die Verwaltung sieht nur Namen, Einladungen und wie viele Geräte ein Konto hat.</p>
    <h2>Mitteilungen</h2>
    <p>Wenn du Mitteilungen einschaltest, speichert der Server die Adresse, die dein Browser dafür vergibt. Die Nachricht geht über den Push-Dienst deines Browsers (bei Chrome und Android Google, bei Safari Apple, bei Firefox Mozilla) und enthält nur Serie und Folge.</p>
    <h2>Serien und Bilder</h2>
    <p>Titel, Folgen, Bilder und wo es läuft kommen von TMDB (The Movie Database) und JustWatch. Dein Browser fragt nie direkt dort an: Unser Server holt alles und hebt die Bilder auf, also erfährt TMDB nichts über dich.</p>
    <h2>Besuche</h2>
    <p>Census zählt Seitenaufrufe ohne Cookies, ohne gespeicherte Kennung und ohne IP-Adresse. Es weiß, dass jemand die Seite geöffnet hat, nicht wer.</p>
    <h2>Feedback</h2>
    <p>Wenn du unter Du Feedback schickst, gehen dein Text, ein Kontakt, falls du einen angibst, die Adresse der Seite, Bildschirmgröße, Sprache, Farbschema, Browser und die letzten Fehler auf der Seite an den Betreiber von Continuum. Bevor du auf Senden tippst, geht nichts raus.</p>
    <h2>Fehler</h2>
    <p>Wenn auf einer Seite etwas schiefgeht, gehen die Fehlermeldung, die Adresse der Seite, dein Browser und die Bildschirmgröße von sich aus an den Betreiber, damit es behoben werden kann. Deine IP-Adresse wird nicht gespeichert.</p>
    <h2>Löschen</h2>
    <p>Unter Du › Konto löschst du dein Konto mit allem darin, sofort. Abgemeldete Geräte werden nach einem Jahr ohne Besuch vergessen. Sicherungen des Servers werden nach einer Woche überschrieben.</p>
  {:else}
    <p class="lead">Continuum remembers what you watch so you don't have to. That's all.</p>
    <h2>Without an account</h2>
    <p>Your shows, ticks and settings stay on this device, in the browser's storage. The server never sees them.</p>
    <h2>With an account</h2>
    <p>Accounts come by invite only. Stored are: your first name, the public keys of your passkeys (the private half never leaves your device), your shows with ticks, dates and stars, your settings, for each sign-in the device (browser and system) and when it was last here, and a fingerprint of your recovery code, not the code itself. No password, no email address, no phone number.</p>
    <p>Only you see what you watch. Whoever invited you doesn't, and the owner's page shows only names, invites and how many devices an account has.</p>
    <h2>Notifications</h2>
    <p>If you switch notifications on, the server keeps the address your browser hands out for them. The message goes through your browser's push service (Google for Chrome and Android, Apple for Safari, Mozilla for Firefox) and holds only the show and the episode.</p>
    <h2>Shows and pictures</h2>
    <p>Titles, episodes, pictures and where it streams come from TMDB (The Movie Database) and JustWatch. Your browser never asks them directly: our server fetches everything and keeps the pictures, so TMDB learns nothing about you.</p>
    <h2>Visits</h2>
    <p>Census counts page views without cookies, stored identifiers or IP addresses. It knows someone opened the page, not who.</p>
    <h2>Feedback</h2>
    <p>If you send feedback from You, your text, a contact if you add one, the page's address, the screen size, language, theme, browser and recent errors on the page go to the person who runs Continuum. Nothing is sent until you press Send.</p>
    <h2>Errors</h2>
    <p>If something breaks on a page, the error, the page's address, your browser and screen size go to the owner on their own, so it can be fixed. Your IP address isn't stored.</p>
    <h2>Deleting</h2>
    <p>Under You › Account you delete your account and everything in it, at once. Devices that don't come back for a year are forgotten. The server's backups are overwritten after a week.</p>
  {/if}
  <Credits />
</main>
