import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.mjs';
import { createPush } from '../server/push.mjs';

const DAY = '2026-11-30';
const show = (title, eps) => ({ title, seasons: [{ n: 1, eps: eps.map(([n, air]) => [n, `E${n}`, air, 45]) }] });

function setup() {
  const store = openStore(':memory:');
  store.putShow(1, show('Night Ferry', [[1, '2026-11-22'], [2, '2026-11-29'], [3, '2026-12-06']]));
  store.putShow(2, show('Moor', [[1, '2026-11-29'], [2, '2026-11-29']]));
  store.putShow(3, show('Quiet One', [[1, '2026-11-29']]));
  const catalog = { demoShow: () => undefined };
  const sent = [];
  let fail = null;
  const push = createPush({
    store,
    catalog,
    origin: 'http://localhost',
    sender: async (sub, payload) => {
      if (fail) throw Object.assign(new Error('gone'), { statusCode: fail });
      sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) });
    },
    log: { warn() {} },
  });
  const user = store.addUser({ handle: 'h', name: 'Mara' });
  for (const id of [1, 2, 3]) store.addEntry(user, id);
  store.setQuiet(user, 3, true);
  store.tick(user, 1, 1, 1, 0, '2026-11-23');
  store.addPush('https://push.example/a', user, { p256dh: 'p', auth: 'a' });
  return { store, push, user, sent, failWith: (s) => (fail = s) };
}

test('the morning after: one message for what came out yesterday, quiet shows left out', async () => {
  const { store, push, user, sent } = setup();
  const message = push.digest(store.user(user), DAY);
  assert.deepEqual(message, { title: '3 neue Folgen', body: 'Night Ferry · Moor', url: '/', tag: 'continuum-2026-11-30' });
  store.setSettings(user, { lang: 'en' });
  store.tick(user, 2, 1, 1, 0, DAY);
  store.tick(user, 2, 1, 2, 0, DAY);
  assert.deepEqual(push.digest(store.user(user), DAY), { title: 'Night Ferry', body: 'New episode: S1 · E2', url: '/show/1', tag: 'continuum-2026-11-30' });
  assert.equal(await push.morning(DAY), 1);
  assert.equal(await push.morning(DAY), 0, 'once a day');
  assert.equal(sent.length, 1);
});

test('paused shows and switched-off notifications send nothing', () => {
  const { store, push, user } = setup();
  store.setState(user, 1, 'paused');
  store.setState(user, 2, 'dropped');
  assert.equal(push.digest(store.user(user), DAY), undefined);
  store.setState(user, 1, null);
  store.setSettings(user, { push: false });
  assert.equal(push.digest(store.user(user), DAY), undefined);
});

test('a subscription the push service calls gone is dropped', async () => {
  const { store, push, user, failWith } = setup();
  failWith(410);
  assert.equal(await push.morning(DAY), 0);
  assert.deepEqual(store.pushes(user), []);
});
