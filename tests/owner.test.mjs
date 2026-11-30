import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './env.mjs';
import { DEMO_IDS } from '../server/demo.mjs';

test('without Access set up the owner page is closed; with a wrong token it is refused', async () => {
  const closed = await start({ owner: false });
  const refused = await start({ owner: null });
  try {
    assert.equal((await closed.get('/api/owner')).status, 503);
    assert.equal((await refused.get('/api/owner')).status, 403);
    assert.equal((await refused.post('/api/owner/invite')).status, 403);
  } finally {
    closed.close();
    refused.close();
  }
});

test('the owner sees accounts and invites, never what anyone watches', async () => {
  const env = await start();
  try {
    const mara = await env.person('Mara');
    await env.post('/api/ops', { ops: [{ t: 'tick', show: DEMO_IDS[0], run: 0, eps: [[1, 1]], day: '2026-11-30' }] }, { cookie: mara.cookie });
    const { link } = await (await env.post('/api/owner/invite')).json();
    assert.match(link, /\/i\/[A-Za-z0-9_-]{22}$/);
    const page = await (await env.get('/api/owner')).json();
    assert.equal(page.email, 'owner@example.com');
    assert.equal(page.users.length, 1);
    assert.deepEqual(Object.keys(page.users[0]).sort(), ['created', 'devices', 'id', 'invitedBy', 'invites', 'name', 'passkeys', 'seen']);
    assert.equal(page.invites[0].by, null);
    assert.equal(page.invites[0].state, 'open');
    assert.doesNotMatch(JSON.stringify(page), /Night Ferry|ticks|-\d{1,3},/);
  } finally {
    env.close();
  }
});

test('a reset link gives someone who lost everything a new passkey, and only once', async () => {
  const env = await start();
  try {
    const kim = await env.person('Kim');
    const { link } = await (await env.post('/api/owner/reset', { user: kim.id })).json();
    const tokenValue = link.split('/reset/')[1];
    assert.deepEqual(await (await env.post('/api/auth/reset', { token: tokenValue })).json(), { name: 'Kim' });
    const options = await (await env.post('/api/auth/register/options', { reset: tokenValue })).json();
    assert.equal(options.options.user.name, 'Kim');
    assert.equal((await (await env.get('/api/owner')).json()).resets.length, 1);
    env.clock.now += 25 * 3600_000;
    assert.equal((await env.post('/api/auth/reset', { token: tokenValue })).status, 404, 'a day, then closed');
    assert.equal((await env.post('/api/owner/reset', { user: 9999 })).status, 404);
  } finally {
    env.close();
  }
});

test('the owner sets the invites per person and per account, and deletes an account', async () => {
  const env = await start();
  try {
    const ola = await env.person('Ola', { invites: 1 });
    assert.equal((await env.post('/api/owner/invites', { user: ola.id, n: 51 })).status, 400);
    await env.post('/api/owner/invites', { user: ola.id, n: 5 });
    assert.equal((await (await env.get('/api/me', { cookie: ola.cookie })).json()).invitesLeft, 5);
    await env.post('/api/owner/per-person', { n: 0 });
    assert.equal(env.api.invitesPerPerson(), 0);
    await env.post('/api/owner/delete', { user: ola.id });
    assert.equal((await env.get('/api/me', { cookie: ola.cookie })).status, 401);
  } finally {
    env.close();
  }
});
