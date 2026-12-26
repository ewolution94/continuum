// What Folio's runner needs to know about Continuum (folio/e2e/README.md). From development/:
//   node folio/e2e/run.mjs continuum [--grep words]
// Made-up people and the demo shows only (no TMDB token). Accounts are put into the test's own database
// with a recovery code, the one way in without an authenticator.
import assert from 'node:assert/strict';
import path from 'node:path';
import { openStore } from '../../server/store.mjs';
import { demoShow } from '../../server/demo.mjs';
import { recoveryCode, sha, squash, token } from '../../server/auth.mjs';

let dataDir;
const DAY = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
/** A guest's device: a show she's in, one she wants to watch, one more she's in, one she has finished. */
const GUEST = (() => {
  const now = Date.now();
  const ids = [-1, -2, -4, -7];
  const shows = Object.fromEntries(
    ids.map((id) => {
      const { data, providers } = demoShow(id, now);
      const { overview: _o, en: _e, ...rest } = data;
      return [id, { ...rest, lang: 'en', providers, seasons: data.seasons.map((s) => ({ n: s.n, eps: s.eps.map((e) => e.slice(0, 4)) })) }];
    }),
  );
  const entries = Object.fromEntries(ids.map((show, i) => [show, { show, added: now - 9e8, touched: now - i * 1e6, state: null, run: 0, rating: null, quiet: 0 }]));
  const all = Object.fromEntries(shows[-7].seasons.flatMap((s) => s.eps.map((e) => [`${s.n}:${e[0]}`, DAY])));
  const settings = { services: [8], summaries: false, stills: false, specials: false, ratings: false, similar: true, watchTime: true, buy: false, view: 'posters', startAt: 'first', push: true, lang: 'en' };
  return { v: 1, me: null, etag: null, shows, entries, ticks: { '-1': { 0: { '1:1': DAY, '1:2': DAY } }, '-4': { 0: { '1:1': DAY } }, '-7': { 0: all } }, settings, later: [], front: null };
})();
const LIB = 'continuum:library';
const QUEUE = 'continuum:queue';
const tick = (page, s, e) => page.locator(`.ck[data-s="${s}"][data-e="${e}"]`);
const read = (page, key = LIB) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
const ticksOf = (lib, show, run = 0) => Object.keys(lib?.ticks?.[show]?.[run] ?? {}).sort();

/** Someone with an account: `call` is their other device. */
async function person(t, name = 'Mara') {
  const { base, n } = t.data;
  const store = openStore(path.join(dataDir, 'continuum.sqlite'));
  const code = recoveryCode();
  store.addUser({ handle: token(16), name, invites: 3, recovery: sha(squash(code)) });
  store.close();
  const res = await fetch(`${base}/api/auth/recover`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.2.${++n.at >> 8}.${n.at & 255}` }, body: JSON.stringify({ code }) });
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const call = async (p, body) => (await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) })).json();
  const ticks = async (show) => (await call('/api/library')).ticks.filter((r) => r[0] === show).map((r) => `${r[1]}:${r[2]}`).sort();
  return { name, code: (await call('/api/me')) && code, cookie, call, ticks, ops: (...ops) => call('/api/ops', { ops }) };
}
const signIn = (page, t, who) => page.context().addCookies([{ name: 'continuum', value: who.cookie.slice('continuum='.length), url: t.base }]);
const signedOutGuest = (page) => page.addInitScript(() => sessionStorage.getItem('emptied') || (localStorage.clear(), sessionStorage.setItem('emptied', '1')));
/** A page of somebody with an account. */
async function as(t, name) {
  const who = await person(t, name);
  const page = await t.page();
  await signedOutGuest(page);
  await signIn(page, t, who);
  return { who, page };
}
const synced = (t, page) => t.until(async () => (await read(page))?.me && !(await read(page, QUEUE))?.length, 'the queue to go up');

export default {
  start: { env: ({ data }) => ((dataDir ??= data), { CONTINUUM_DATA: data, CONTINUUM_ORIGIN: 'http://localhost' }) },
  themes: ['dark'],

  setup: ({ base }) => ({ base, guest: GUEST, day: DAY, n: { at: 0 } }),

  /** Every page is a guest's with four shows, unless the device has something already. */
  async context(context, t) {
    if (!t.data) return;
    // An address of its own per visitor: the server limits requests per address.
    const n = ++t.data.n.at;
    await context.setExtraHTTPHeaders({ 'cf-connecting-ip': `10.1.${n >> 8}.${n & 255}` });
    await context.addInitScript((guest) => {
      // Playwright's WebKit has no push service: asking for the subscription hangs the whole page there.
      delete window.PushManager;
      try {
        if (localStorage.getItem('continuum:library') === null && !sessionStorage.getItem('emptied')) localStorage.setItem('continuum:library', JSON.stringify(guest));
      } catch {}
    }, t.data.guest);
  },

  align: ['.tabs', 'section.view'],
  pages: [
    { name: 'up next', path: '/', ready: '.card, ewo-empty:visible' },
    { name: 'library', path: '/library', ready: '.gi:visible, ewo-empty:visible' },
    { name: 'search', path: '/search', ready: '.gi:visible', offline: false },
    { name: 'you', path: '/me', ready: 'main h1:visible' },
    { name: 'show', path: '/show/-1', ready: '.ck' },
    { name: 'invite gone', align: 'this page has no header', path: '/i/AAAAAAAAAAAAAAAAAAAAAA', ready: 'main h1:visible', offline: false },
    { name: 'privacy', align: 'this page has no header', path: '/privacy', ready: 'h1' },
  ],
  // The page of an invite that doesn't exist; the browser logs the server's 404.
  quiet: [/api\/auth\/invite/],
  storage: [
    { key: 'continuum:deck-uses', value: 5 },
    { key: 'continuum:library', value: GUEST, precious: true },
  ],

  tests: {
    'a tick is kept although she closes the page at once': async (t) => {
      const page = await t.page();
      await page.goto(`${t.base}/show/-1`);
      await tick(page, 1, 3).click();
      await page.goto('about:blank');
      await page.goto(`${t.base}/show/-1`);
      await tick(page, 1, 3).waitFor();
      assert.deepEqual(ticksOf(await read(page), -1), ['1:1', '1:2', '1:3']);
    },
    'two tabs of a guest keep both ticks': async (t) => {
      const one = await t.page();
      await one.goto(`${t.base}/show/-1`);
      const two = await one.context().newPage();
      await two.goto(`${t.base}/show/-4`);
      await tick(two, 1, 2).waitFor();
      await tick(one, 1, 3).click();
      await one.waitForTimeout(500);
      await tick(two, 1, 2).click();
      await two.waitForTimeout(500);
      const lib = await read(one);
      assert.deepEqual([ticksOf(lib, -1), ticksOf(lib, -4)], [['1:1', '1:2', '1:3'], ['1:1', '1:2']]);
    },
    'signed in with two tabs: what one ticked without a connection goes up': async (t) => {
      t.quiet(/ERR_|Load failed|api\//);
      const { who, page: one } = await as(t);
      await who.ops({ t: 'add', show: -1, at: 1 }, { t: 'add', show: -4, at: 1 });
      await one.goto(`${t.base}/show/-1`);
      await synced(t, one);
      const two = await one.context().newPage();
      await two.goto(`${t.base}/show/-4`);
      await tick(two, 1, 1).waitFor();
      await one.context().route('**/api/ops', (r) => r.abort());
      await tick(one, 1, 1).click();
      await one.waitForTimeout(400);
      await tick(two, 1, 1).click();
      await two.waitForTimeout(400);
      await one.close();
      await two.context().unroute('**/api/ops');
      await two.reload();
      await t.until(async () => (await who.ticks(-4)).length === 1, 'the second tab');
      assert.deepEqual(await who.ticks(-1), ['1:1'], "the first tab's tick is gone");
    },
    "one change the server refuses doesn't take the others with it": async (t) => {
      t.quiet(/400|422/);
      const { who, page } = await as(t);
      await page.goto(t.base);
      await synced(t, page);
      await page.evaluate((k) => localStorage.setItem(k, JSON.stringify([{ t: 'add', show: -1, at: 1 }, { t: 'rate', show: -1, rating: 9 }, { t: 'tick', show: -1, run: 0, eps: [[1, 1]], day: '2026-12-01', at: 1 }, { t: 'add', show: 99999, at: 1 }, { t: 'tick', show: -1, run: 0, eps: [[1, 2]], day: '2026-12-01', at: 1 }])), QUEUE);
      await page.reload();
      await t.until(async () => !(await read(page, QUEUE)).length, 'the queue to empty');
      assert.deepEqual(await who.ticks(-1), ['1:1', '1:2']);
    },
    '"Up to here" on a show with thousands of episodes stays': async (t) => {
      t.quiet(/400/);
      const { who, page } = await as(t);
      const long = { ...t.data.guest.shows[-1], id: -2, ended: false, seasons: [{ n: 1, eps: Array.from({ length: 2600 }, (_, i) => [i + 1, `Folge ${i + 1}`, '2020-01-01', 25]) }] };
      await who.ops({ t: 'add', show: -2, at: 1 });
      await page.route('**/api/show/-2*', (r) => r.fulfill({ json: { show: long, providers: null } }));
      await page.goto(`${t.base}/show/-2`);
      await synced(t, page);
      await page.getByRole('button', { name: /mark season/i }).first().click();
      await t.until(async () => (await who.ticks(-2)).length === 2600, 'all of them on the server', 8000);
    },
    "signing in on a new device doesn't reset the account's settings": async (t) => {
      const who = await person(t);
      await who.ops({ t: 'settings', settings: { services: [8, 9], specials: true } });
      const page = await t.page();
      await page.addInitScript(() => localStorage.setItem('ewo:lang', 'en'));
      await signedOutGuest(page);
      await page.goto(`${t.base}/me`);
      await page.waitForTimeout(400);
      await signInByCode(page, t, who);
      const { me } = await who.call('/api/library');
      assert.deepEqual([me.settings.services, me.settings.specials], [[8, 9], true]);
    },
    "a guest's shows go along when she signs in, and stay when the answer gets lost": async (t) => {
      t.quiet(/ERR_|Load failed|api\//);
      const who = await person(t);
      const page = await t.page();
      await page.goto(`${t.base}/me`);
      await page.route('**/api/auth/device', async (r) => (await r.fetch(), r.abort()));
      await signIn(page, t, who); // the cookie came, the page never heard
      await page.reload();
      await t.until(async () => (await who.ticks(-1)).length === 2, 'her shows in the account');
      await synced(t, page);
      assert.deepEqual(ticksOf(await read(page), -4), ['1:1']);
    },
    'signing out sends what waits first, and says so when it cannot': async (t) => {
      t.quiet(/ERR_|Load failed|api\//);
      const { who, page } = await as(t);
      await who.ops({ t: 'add', show: -1, at: 1 });
      await page.goto(`${t.base}/show/-1`);
      await synced(t, page);
      await page.route('**/api/{ops,auth/logout}', (r) => r.abort());
      await tick(page, 1, 1).click();
      await page.waitForTimeout(300);
      await page.goto(`${t.base}/me/account`);
      await page.getByText('Sign out', { exact: true }).click();
      await page.waitForTimeout(600);
      assert.equal((await read(page)).me?.name, who.name, 'signed out here, still signed in there, and the tick gone');
      await page.unroute('**/api/{ops,auth/logout}');
      await page.getByText('Sign out', { exact: true }).click();
      await t.until(async () => !(await read(page)).me, 'the sign-out');
      const again = openStore(path.join(dataDir, 'continuum.sqlite'));
      assert.equal(again.ticks((await again.users()).find((u) => u.name === who.name).id).length >= 1, true);
      again.close();
    },
    'the old recovery code works until the new one is confirmed': async (t) => {
      const { who, page } = await as(t, 'Lea');
      await page.goto(`${t.base}/me/account`);
      await page.getByText('Make a new one', { exact: true }).click();
      const code = (await page.locator('.code-box').innerText()).trim();
      const works = async (c) => (await fetch(`${t.base}/api/auth/recover`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.3.0.${++t.data.n.at & 255}` }, body: JSON.stringify({ code: c }) })).status;
      await page.route('**/recovery/saved', (r) => r.abort(), { times: 1 });
      t.quiet(/ERR_|Load failed|saved/);
      await page.getByText('I’ve saved it', { exact: true }).click();
      await page.waitForTimeout(400);
      assert.equal(await page.locator('.code-box').count(), 1, 'the code went away though nobody heard that it was saved');
      await page.getByText('I’ve saved it', { exact: true }).click();
      await page.locator('.code-box').waitFor({ state: 'detached' });
      assert.equal(await works(who.code), 404);
      assert.equal(await works(code), 200);
    },
    'a recovery code another device has replaced is not called saved': async (t) => {
      const { who, page } = await as(t, 'Mara');
      await page.goto(`${t.base}/me/account`);
      await page.getByText('Make a new one', { exact: true }).click();
      await page.locator('.code-box').waitFor();
      assert.equal(await page.evaluate(() => fetch('/api/me/recovery', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.status)), 200);
      t.quiet(/409|Conflict/);
      await page.getByText('I’ve saved it', { exact: true }).click();
      await page.getByText('This code no longer works').waitFor();
      await page.locator('.code-box').waitFor({ state: 'detached' });
      assert.ok(who.code);
    },
    'changes nobody signed in for go after a month': async (t) => {
      const old = { user: 1, ops: [], at: Date.now() - 31 * 864e5 };
      const page = await t.page({ storage: { 'continuum:unsent': JSON.stringify(old) } });
      await page.goto(t.base);
      await page.waitForTimeout(500);
      assert.equal(await read(page, 'continuum:unsent'), null);
      const recent = await t.page({ storage: { 'continuum:unsent': JSON.stringify({ user: 1, ops: [] }) } });
      await recent.goto(t.base);
      await recent.waitForTimeout(500);
      assert.ok((await read(recent, 'continuum:unsent')).at > 0);
    },
    'a session that ran out keeps what was not sent yet': async (t) => {
      t.quiet(/401|ERR_|Load failed|api\//);
      const { who, page } = await as(t, 'Ida');
      await who.ops({ t: 'add', show: -1, at: 1 });
      await page.goto(`${t.base}/show/-1`);
      await synced(t, page);
      await page.route('**/api/ops', (r) => r.abort());
      await tick(page, 1, 1).click();
      await page.waitForTimeout(400);
      await page.context().clearCookies();
      await page.unroute('**/api/ops');
      await page.goto(`${t.base}/me`);
      await t.until(async () => !(await read(page)).me, 'the page to notice');
      await signIn(page, t, who);
      await page.reload();
      await t.until(async () => (await who.ticks(-1)).length === 1, 'the tick');
    },
    'a change made while the library comes down goes up too': async (t) => {
      const { who, page } = await as(t);
      await who.ops({ t: 'add', show: -1, at: 1 });
      let slow = 0;
      await page.route('**/api/library*', async (r) => (slow && (await new Promise((f) => setTimeout(f, 1500))), r.continue()));
      await page.goto(`${t.base}/show/-1`);
      await synced(t, page);
      slow = 1;
      await tick(page, 1, 1).click();
      await page.waitForTimeout(900);
      await tick(page, 1, 2).click();
      await t.until(async () => (await who.ticks(-1)).length === 2, 'the second tick', 5000);
    },
    "a setting changed here leaves the other device's alone": async (t) => {
      const { who, page } = await as(t);
      await page.goto(`${t.base}/search`);
      await synced(t, page);
      await page.waitForTimeout(500);
      await who.ops({ t: 'settings', settings: { services: [8, 9] } });
      await page.locator('.iconbtn:visible').first().click();
      await t.until(async () => (await who.call('/api/library')).me.settings.view === 'index', 'the setting');
      assert.deepEqual((await who.call('/api/library')).me.settings.services, [8, 9]);
    },
    'Undo gives an episode its earlier day back': async (t) => {
      const page = await t.page();
      await page.goto(`${t.base}/show/-1`);
      await tick(page, 1, 1).click({ delay: 600 });
      await page.getByText('Watched today', { exact: true }).click();
      await page.getByRole('button', { name: 'Undo' }).click();
      await page.waitForTimeout(500);
      assert.equal((await read(page)).ticks[-1][0]['1:1'], t.data.day);
    },
    'an emptied search stays empty': async (t) => {
      const page = await t.page();
      await page.route('**/api/search*', async (r) => (await new Promise((f) => setTimeout(f, 700)), r.continue()));
      await page.goto(`${t.base}/search`);
      const field = page.locator('ewo-field input').first();
      await page.locator('.gi:visible').first().waitFor();
      const before = await page.locator('.gi:visible').count();
      await field.fill('Moor');
      await page.waitForTimeout(500);
      await field.fill('');
      await page.waitForTimeout(900);
      assert.equal(await page.locator('.gi:visible').count(), before, 'the results of the old search came in');
    },
  },
};

async function signInByCode(page, t, who) {
  const { code } = await who.call('/api/me/device-code', {});
  await page.getByText('Code from another device', { exact: true }).click();
  await page.locator('ewo-field input:visible').first().fill(code);
  await page.getByText('Sign in', { exact: true }).click();
  await t.until(async () => (await read(page))?.me, 'the sign-in');
  await synced(t, page);
}
