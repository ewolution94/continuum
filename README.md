# Continuum

The series you watch, one tick at a time. Phone first (Android and the iPhone alike), by invite.
Live at [continuum.ewolution.cloud](https://continuum.ewolution.cloud).

- **Up next as a deck of posters** (look A, "Marquee", dark only). The top card is the next
  episode of the show watched last, with its time and the season's ticks. Watched (or a swipe to the
  right) turns the card over to the next one, with Undo; Later (or a swipe to the left) sends the
  show to the back. The swipe stays clear of Android's edge-swipe back gesture. Coming up shows what airs next.
- **Every episode is a tick with its date.** Tap a tick for today; hold it for yesterday, another
  day, "everything up to here" or "not watched"; hold and drag to tick several. Rewatches are a
  second run of ticks on top of the first ("watched 3 times").
- **Lists that follow from the ticks:** Watching, Waiting for episodes, Want to watch and Finished;
  Paused and Dropped she sets herself. Posters or the Index (a list with a letter rail), in Library
  and Search alike.
- **Her streaming services.** She ticks the ones she has; every show carries its services' logos
  (TMDB's watch providers for Germany, from JustWatch), Search puts hers first, Library filters by
  them.
- **A wide screen of its own** (from 960 px; look "Rail"). The tab bar stands up as a rail at the
  left (icons with labels, from 1200 px with counts, her services and her name). Up next puts the
  rest of the queue beside the deck (a click brings one to the front) and Coming up as a dated
  agenda; a show opens beside the rail, its poster, progress and services staying put while the
  episodes scroll; Library shows every list at once, a chip one alone, the Index in two columns.
  Keys: ← Later, → Watched, Enter opens the top card, / Search, Esc closes a show. Below 960 px,
  the phone's layout.
- **Spoiler-free by default.** Summaries and stills of episodes she hasn't seen stay hidden until a
  tap; specials (season 0) are hidden until she switches them on.
- **Stars and numbers.** One to five stars per show; time watched, episodes, a year in months, the
  longest streak.
- **Accounts by invite, with passkeys.** No passwords and no email: an invite link, a first name and
  a passkey (the WebAuthn standard, so Google Password Manager, iCloud Keychain, 1Password and
  security keys all work). A recovery code is shown once; a new one replaces it only after she says
  she has saved it (`recovery_next` in the store). A code typed on another device signs that
  one in, and each person hands out a few invites. Until then the library lives on the device and
  moves into the account on sign-up.
- **The morning notification.** Web Push with our own VAPID keys (no Firebase): one message in the
  morning for episodes that came out the day before, never for quiet, paused or dropped shows.
- **The family's shell.** English and German (Dashboard's default), installs to the home screen with
  a splash, offline from the device's copy, Census counts visits without cookies (invite and reset
  secrets and show ids are stripped from the paths it sees).

## How it works

`shared/progress.mjs` is the one set of rules for where someone is in a show, used by the page (Up
next, Library, the show page) and the server (the morning notification): the next episode, what's
aired, which list it's in. `shared/settings.mjs` checks the settings on both sides.

The page keeps the library in `localStorage` (`src/lib/library.svelte.ts`): every change is an op
(`add`, `remove`, `state`, `tick`, `untick`, `run`, `rate`, `quiet`, `settings`) applied at once,
queued, and posted in batches to `POST /api/ops`. `GET /api/library` reads the server's copy back
with an ETag; ops still queued are applied on top. A guest's queue is the library itself, sent as
ops when they sign up or in. Two tabs share the copy: before a tab writes, it takes over what the
other one wrote and puts its own unsaved changes back on top. Only the ops the server refuses are
dropped (found by halving the batch), signing out sends the queue first, and what a session that ran
out hadn't sent waits on the device (`continuum:unsent`) for the same person to sign in again.

The server (`server/server.mjs`, Node 24, `node:sqlite`) keeps accounts, passkeys, sessions,
invites, ticks and a catalogue of the shows anyone follows (`server/store.mjs`). `server/catalog.mjs`
talks to TMDB on the server's token, in German, queues and caches its calls, refreshes the followed
shows nightly and keeps the pictures on the volume (`/img/<size>/<file>`), so the browser never
talks to TMDB. Without a token it serves made-up demo shows (`server/demo.mjs`) that move with the
calendar. `server/auth.mjs` is the passkey ceremony on `@simplewebauthn/server` (discoverable
credentials, the user handle checked on sign-in), invites, recovery and device codes; cookies are
random session tokens stored hashed. `server/push.mjs` writes the morning message on `web-push`.
`server/owner.mjs` is the owner's page (`/owner`, behind Cloudflare Access, the token checked by
`server/access.mjs`): accounts, invites, reset links, never anyone's library.

Nightly from 04:00 (Berlin) the server refreshes the catalogue, drops year-old sessions and expired
codes, and writes a backup of the database (`/data/backups/continuum-<weekday>.sqlite`, seven kept).
From 08:00 it sends the morning notifications, once a day.

## Run it

```bash
npm install
npm run dev         # http://localhost:7910, the API in Vite's dev server (data/dev.sqlite, demo shows)
npm run check       # svelte-check
npm test            # unit tests: progress rules, settings, the API, the owner page, push, Census
npm run build && npm start   # the production server on :8080 (PORT to change it)
```

Passkeys work on `localhost`. In the dev server the owner page is open; `CONTINUUM_OWNER_DEV=1` opens
it in a local production server too. CI runs the type check, the unit tests, the build and a smoke
test of the production server.

## Deploy (NAS)

A push to `release` runs the checks (`ci.yml`) and publishes `ghcr.io/ewolution94/continuum:latest`
(amd64 and arm64); the shared Watchtower deploys it. The stack is `deploy/portainer-stack.yml`, not
`docker-compose.yml` (that one builds from source). Everything lives in the `continuum-data` volume.
Secrets are the stack's variables in Portainer.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8080` | Where the server listens (the NAS stack sets its registry port). |
| `HOST` | `0.0.0.0` | |
| `CONTINUUM_DATA` | `./data` (`/data` in the image) | The folder for `continuum.sqlite`, the picture cache and the backups. |
| `CONTINUUM_ORIGIN` | `https://continuum.ewolution.cloud` | The origin passkeys are bound to, and the one in invite links and link previews. |
| `TMDB_TOKEN` | off | TMDB's API read access token. Off: the demo shows. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | off | The push key pair (`npx web-push generate-vapid-keys`). Off: no notifications. |
| `VAPID_SUBJECT` | the origin | A contact for the push services (`mailto:` or a URL). |
| `CONTINUUM_ACCESS_AUD` | off | The AUD tag of the Access application on `/owner`. Off: the owner page is closed. |
| `ACCESS_TEAM` | `ewolution.cloudflareaccess.com` | The Access team domain whose keys sign the token. |
| `CONTINUUM_CENSUS` | off | Census's ingest origin (`http://census:4901` on the `ewolution` network). |
| `DASHBOARD_URL` | off | Dashboard's apps' port (`http://dashboard:8081`): the family's language for a device that hasn't picked one, and where the Feedback button's reports go (`/_f.js`, `/_f`; without it the button doesn't show). |

TMDB's terms ask for their logo and their notice where the data is shown: the You tab and the
privacy page carry both (`src/components/Credits.svelte`; the logo is TMDB's approved "Primary
short", unaltered, in `src/assets/`). JustWatch is credited right under them the same way, logo and notice (`src/assets/justwatch.svg`, from their widget's attribution assets, only its viewBox made unitless; moved off the show page, the user, 2026-12-04).

## Project layout

```
shared/              progress.mjs (lists, next episode, "up to here"), settings.mjs (both sides)
server/              server.mjs (static, page heads, headers, nightly jobs), api.mjs (library, ops,
                     accounts), auth.mjs (passkeys, invites, codes), catalog.mjs (TMDB, pictures),
                     demo.mjs, store.mjs (SQLite), push.mjs, owner.mjs, access.mjs, census.mjs
src/lib/             library (the device's copy and sync), shows, poster (drawn posters for the demo
                     and missing art), colour (the glow), router, i18n and strings, passkeys, push,
                     stats, ui, toast, census
src/components/      Home (the deck), ShowPage, Library, Search, IndexList, Me, Join (invites and
                     resets), Owner, Privacy, Poster, Logos
vendor/ewo/          Folio's tokens and elements (npm run vendor -- continuum, in Folio)
tests/               node --test, over an in-memory store (tests/env.mjs)
tests/e2e/app.mjs    browser tests for Folio's shared runner: node folio/e2e/run.mjs continuum (local only)
```
