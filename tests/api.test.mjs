import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './env.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../server/store.mjs';
import { DEMO_IDS } from '../server/demo.mjs';

let env;
before(async () => (env = await start()));
after(() => env.close());

const [NIGHT_FERRY, LINDQVIST] = DEMO_IDS;

test('a guest gets the demo catalogue and no account', async () => {
  const hello = await (await env.get('/api/hello')).json();
  assert.deepEqual(hello, { me: null, live: false, vapid: 'BPublicKey' });
  const suggest = await (await env.get('/api/suggest')).json();
  assert.ok(suggest.results.length >= 6);
  assert.ok(suggest.results.every((c) => c.id < 0 && c.title && 'providers' in c));
  const search = await (await env.get('/api/search?q=ferry')).json();
  assert.equal(search.results[0].id, NIGHT_FERRY);
  const show = await (await env.get(`/api/show/${NIGHT_FERRY}`)).json();
  assert.equal(show.show.title, 'Night Ferry');
  assert.ok(show.show.overview, 'the show page gets the summary');
  assert.equal((await env.get('/api/show/-999')).status, 404);
  assert.equal((await env.get('/api/library')).status, 401);
});

test('POSTs must be JSON, so a form on another site cannot send one', async () => {
  const res = await fetch(env.base + '/api/auth/recover', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"code":"x"}' });
  assert.equal(res.status, 415);
});

test('ops build the library, the server keeps it, and the ETag spares a second download', async () => {
  const mara = await env.person('Mara');
  const ops = [
    { t: 'add', show: NIGHT_FERRY, at: env.clock.now },
    { t: 'tick', show: NIGHT_FERRY, run: 0, eps: [[1, 1], [1, 2]], day: '2026-11-29', at: env.clock.now },
    { t: 'rate', show: NIGHT_FERRY, rating: 4 },
    // A tick on a show she hasn't added adds it.
    { t: 'tick', show: LINDQVIST, run: 0, eps: [[1, 1]], day: '2026-11-30' },
    { t: 'settings', settings: { services: [8], view: 'index', evil: true } },
  ];
  const sent = await env.post('/api/ops', { ops }, { cookie: mara.cookie });
  assert.equal(sent.status, 200);
  const res = await env.get('/api/library', { cookie: mara.cookie });
  const lib = await res.json();
  assert.deepEqual(Object.keys(lib.shows).map(Number).sort(), [NIGHT_FERRY, LINDQVIST].sort());
  assert.equal(lib.shows[NIGHT_FERRY].overview, undefined, 'the library copy has no summaries');
  assert.equal(lib.shows[NIGHT_FERRY].seasons[0].eps[0].length, 4);
  assert.deepEqual(lib.ticks.filter((t) => t[0] === NIGHT_FERRY).map((t) => t.slice(1)), [[1, 1, 0, '2026-11-29'], [1, 2, 0, '2026-11-29']]);
  assert.equal(lib.entries.find((e) => e.show === NIGHT_FERRY).rating, 4);
  assert.deepEqual(lib.me.settings.services, [8]);
  assert.equal(lib.me.settings.view, 'index');
  assert.equal('evil' in lib.me.settings, false);

  const again = await env.get('/api/library', { cookie: mara.cookie, headers: { 'if-none-match': res.headers.get('etag') } });
  assert.equal(again.status, 304);
  await env.post('/api/ops', { ops: [{ t: 'untick', show: NIGHT_FERRY, run: 0, eps: [[1, 2]] }] }, { cookie: mara.cookie });
  const changed = await env.get('/api/library', { cookie: mara.cookie, headers: { 'if-none-match': res.headers.get('etag') } });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).ticks.filter((t) => t[0] === NIGHT_FERRY).length, 1);
});

test('one bad op turns the whole batch away, and nothing of it is kept', async () => {
  const kim = await env.person('Kim');
  for (const bad of [
    { t: 'tick', show: NIGHT_FERRY, run: 0, eps: [[1, 1]], day: '30.11.2026' },
    { t: 'rate', show: NIGHT_FERRY, rating: 9 },
    { t: 'add', show: -424242 },
    { t: 'state', show: NIGHT_FERRY, state: 'finished' },
    { t: 'nope' },
  ]) {
    const res = await env.post('/api/ops', { ops: [{ t: 'add', show: LINDQVIST }, bad] }, { cookie: kim.cookie });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  const lib = await (await env.get('/api/library', { cookie: kim.cookie })).json();
  assert.deepEqual(lib.entries, []);
});

test('a ticked date from the future of the device clock never lands after now', async () => {
  const jo = await env.person('Jo');
  await env.post('/api/ops', { ops: [{ t: 'add', show: NIGHT_FERRY, at: env.clock.now + 86_400_000 }] }, { cookie: jo.cookie });
  const lib = await (await env.get('/api/library', { cookie: jo.cookie })).json();
  assert.ok(lib.entries[0].added <= env.clock.now);
});

test('the recovery code holds until the new one is confirmed', async () => {
  const recover = async (code) => {
    const res = await env.post('/api/auth/recover', { code }, { headers: { 'cf-connecting-ip': '10.9.9.9' } });
    return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0], ...(await res.json()) };
  };
  const lea = await env.person('Lea');
  assert.match(lea.recovery, /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
  // Typing the new one in is as good as confirming it. Any case and spacing.
  const used = await recover(lea.recovery.toLowerCase().replaceAll('-', ' '));
  assert.equal(used.status, 200);
  assert.notEqual(used.recovery, lea.recovery);
  // The answer never arrived: she only has the old one, and it still works.
  const again = await recover(lea.recovery);
  assert.equal(again.status, 200);
  assert.equal((await recover(used.recovery)).status, 404, 'the one nobody saw is replaced');
  // Somebody else can't confirm hers, nor a wrong code.
  const jo = await env.person('Jo');
  const saved = async (code, cookie) => (await env.post('/api/me/recovery/saved', { code }, { cookie })).status;
  assert.equal(await saved(again.recovery, jo.cookie), 409);
  assert.equal(await saved('nonsense', again.cookie), 409);
  assert.equal(env.store.user(lea.id).recovery_next !== null, true);
  // Two devices: the first one's code is replaced by the second's before she confirms it.
  const newer = await (await env.post('/api/me/recovery', {}, { cookie: again.cookie })).json();
  assert.equal(await saved(again.recovery, again.cookie), 409, 'a replaced code was called saved');
  assert.equal((await recover(lea.recovery)).status, 200, 'the old one still works');
  again.recovery = (await (await env.post('/api/me/recovery', {}, { cookie: again.cookie })).json()).recovery;
  assert.notEqual(newer.recovery, again.recovery);
  assert.equal(await saved(again.recovery, again.cookie), 200);
  assert.equal(await saved(again.recovery, again.cookie), 200, 'the same tap again after a lost answer');
  assert.equal((await recover(lea.recovery)).status, 404);
  assert.equal((await recover(again.recovery)).status, 200);
  assert.equal((await env.post('/api/me/recovery/saved', { code: again.recovery })).status, 401);
});

test('a database from before the waiting code gets the column, a damaged cookie is no error', async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'continuum-old-')), 'c.sqlite');
  const old = openStore(file);
  old.addUser({ handle: 'h', name: 'Mara', recovery: 'hash' });
  old.close();
  const db = new DatabaseSync(file);
  db.exec('ALTER TABLE users DROP COLUMN recovery_next');
  db.close();
  const store = openStore(file);
  assert.equal(store.userByRecovery('hash').name, 'Mara');
  store.close();
  rmSync(path.dirname(file), { recursive: true });
  assert.equal((await env.get('/api/hello', { cookie: 'continuum=%E0%A4%A' })).status, 200);
});

test('a device code signs in another device once, within ten minutes', async () => {
  const ana = await env.person('Ana');
  const { code } = await (await env.post('/api/me/device-code', {}, { cookie: ana.cookie })).json();
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const res = await env.post('/api/auth/device', { code });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).me.name, 'Ana');
  assert.equal((await env.post('/api/auth/device', { code })).status, 404, 'used up');
  const late = (await (await env.post('/api/me/device-code', {}, { cookie: ana.cookie })).json()).code;
  env.clock.now += 11 * 60_000;
  assert.equal((await env.post('/api/auth/device', { code: late })).status, 404, 'expired');
});

test('invites: as many as allowed, each link opens once, and a revoked one is closed', async () => {
  const eva = await env.person('Eva', { invites: 2 });
  const one = await (await env.post('/api/me/invite', {}, { cookie: eva.cookie })).json();
  assert.match(one.link, /^http:\/\/localhost\/i\/[A-Za-z0-9_-]{22}$/);
  const two = await (await env.post('/api/me/invite', {}, { cookie: eva.cookie })).json();
  assert.equal((await env.post('/api/me/invite', {}, { cookie: eva.cookie })).status, 409, 'none left');
  assert.deepEqual(await (await env.post('/api/auth/invite', { code: one.code })).json(), { from: 'Eva' });

  const me = await (await env.get('/api/me', { cookie: eva.cookie })).json();
  assert.equal(me.invitesLeft, 0);
  const open = me.invites.find((i) => i.state === 'open');
  assert.equal((await env.post('/api/me/invite/revoke', { id: open.id }, { cookie: eva.cookie })).status, 200);
  const left = await (await env.get('/api/me', { cookie: eva.cookie })).json();
  assert.equal(left.invitesLeft, 1, 'a revoked invite is given back');
  const closed = [one.code, two.code].filter((c) => c);
  const statuses = await Promise.all(closed.map(async (code) => (await env.post('/api/auth/invite', { code })).status));
  assert.deepEqual(statuses.sort(), [200, 404]);

  // Someone else can't take Eva's invite back.
  const other = await env.person('Ola');
  const mine = left.invites.find((i) => i.state === 'open');
  assert.equal((await env.post('/api/me/invite/revoke', { id: mine.id }, { cookie: other.cookie })).status, 404);
});

test('an invite opens registration only with a name, and an unknown one not at all', async () => {
  const eva = await env.person('Eve', { invites: 1 });
  const { code } = await (await env.post('/api/me/invite', {}, { cookie: eva.cookie })).json();
  assert.equal((await env.post('/api/auth/register/options', { invite: code, name: '   ' })).status, 400);
  assert.equal((await env.post('/api/auth/register/options', { invite: 'x'.repeat(22), name: 'Tom' })).status, 404);
  const ok = await env.post('/api/auth/register/options', { invite: code, name: 'Tom' });
  assert.equal(ok.status, 200);
  const { flow, options } = await ok.json();
  assert.ok(flow);
  assert.equal(options.rp.id, 'localhost');
  assert.equal(options.user.name, 'Tom');
  assert.equal(options.authenticatorSelection.residentKey, 'required');
  // A made-up response is turned away and the flow is spent.
  assert.equal((await env.post('/api/auth/register/verify', { flow, response: { id: 'x', response: {} } })).status, 400);
  assert.equal((await env.post('/api/auth/register/verify', { flow, response: {} })).status, 400);
});

test('the last passkey stays; signing out others keeps this device', async () => {
  const ida = await env.person('Ida');
  env.store.addPasskey({ id: 'pk1', user: ida.id, key: Buffer.from('k') });
  assert.equal((await env.post('/api/me/passkey/remove', { id: 'pk1' }, { cookie: ida.cookie })).status, 409);
  env.store.addPasskey({ id: 'pk2', user: ida.id, key: Buffer.from('k') });
  assert.equal((await env.post('/api/me/passkey/remove', { id: 'pk1' }, { cookie: ida.cookie })).status, 200);

  const second = await env.post('/api/auth/recover', { code: ida.recovery });
  const other = second.headers.get('set-cookie').split(';')[0];
  assert.equal((await env.get('/api/me', { cookie: other })).status, 200);
  await env.post('/api/me/sign-out-others', {}, { cookie: ida.cookie });
  assert.equal((await env.get('/api/me', { cookie: other })).status, 401);
  assert.equal((await env.get('/api/me', { cookie: ida.cookie })).status, 200);
});

test('deleting an account needs its name, and takes everything with it', async () => {
  const ben = await env.person('Ben');
  await env.post('/api/ops', { ops: [{ t: 'tick', show: NIGHT_FERRY, run: 0, eps: [[1, 1]], day: '2026-11-30' }] }, { cookie: ben.cookie });
  await env.post('/api/push', { subscription: { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } } }, { cookie: ben.cookie });
  assert.equal((await env.post('/api/me/delete', { confirm: 'Bob' }, { cookie: ben.cookie })).status, 400);
  const res = await env.post('/api/me/delete', { confirm: ' Ben ' }, { cookie: ben.cookie });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(env.store.user(ben.id), undefined);
  assert.deepEqual(env.store.ticks(ben.id), []);
  assert.deepEqual(env.store.pushes(ben.id), []);
  assert.equal((await env.get('/api/me', { cookie: ben.cookie })).status, 401);
});

test('a push subscription must be an https endpoint with keys', async () => {
  const una = await env.person('Una');
  for (const subscription of [null, { endpoint: 'http://push.example/x', keys: { p256dh: 'p', auth: 'a' } }, { endpoint: 'https://push.example/x' }]) {
    assert.equal((await env.post('/api/push', { subscription }, { cookie: una.cookie })).status, 400);
  }
  assert.equal((await env.post('/api/push', { subscription: { endpoint: 'https://push.example/x', keys: { p256dh: 'p', auth: 'a' } } }, { cookie: una.cookie })).status, 200);
  assert.equal(env.store.pushes(una.id).length, 1);
  await env.post('/api/push/remove', { endpoint: 'https://push.example/x' }, { cookie: una.cookie });
  assert.equal(env.store.pushes(una.id).length, 0);
});

test('typed codes are limited per address', async () => {
  const many = await start();
  try {
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await many.post('/api/auth/recover', { code: 'AAAAA-AAAAA-AAAAA-AAAAA' })).status);
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(404));
    assert.deepEqual(statuses.slice(10), [429, 429]);
    many.clock.now += 11 * 60_000;
    assert.equal((await many.post('/api/auth/recover', { code: 'AAAAA-AAAAA-AAAAA-AAAAA' })).status, 404);
  } finally {
    many.close();
  }
});

test("TMDB being away is no reason to refuse a show for good, and one it doesn't know is", async () => {
  const una = await env.person('Nele');
  const ensure = env.catalog.ensure;
  try {
    env.catalog.ensure = async () => {
      throw new Error('TMDB 503');
    };
    assert.equal((await env.post('/api/ops', { ops: [{ t: 'add', show: 1234, at: 1 }] }, { cookie: una.cookie })).status, 502);
    env.catalog.ensure = async () => undefined;
    assert.equal((await env.post('/api/ops', { ops: [{ t: 'add', show: 1234, at: 1 }] }, { cookie: una.cookie })).status, 422);
  } finally {
    env.catalog.ensure = ensure;
  }
});
