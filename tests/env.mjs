// One API and owner page over an in-memory store and the demo catalogue, on a clock the test moves.
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore } from '../server/store.mjs';
import { createCatalog } from '../server/catalog.mjs';
import { createApi } from '../server/api.mjs';
import { createOwner } from '../server/owner.mjs';
import { recoveryCode, sha, squash, token } from '../server/auth.mjs';

export async function start({ owner = 'owner@example.com' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'continuum-test-'));
  const clock = { now: Date.parse('2026-11-30T10:00:00+01:00') };
  const now = () => clock.now;
  const store = openStore(':memory:');
  const catalog = createCatalog({ store, token: '', dataDir: dir, now, log: { warn() {}, error() {}, log() {} } });
  const api = createApi({ store, catalog, origin: 'http://localhost', vapid: 'BPublicKey', now });
  const ownerPage = createOwner({ store, auth: api.auth, check: owner === false ? undefined : async () => owner, now });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (await ownerPage.handle(req, res, url)) return;
      if (await api.handle(req, res, url)) return;
      res.writeHead(404).end();
    } catch (error) {
      res.writeHead(500).end(String(error?.stack ?? error));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const request = (method, p, { body, cookie, headers = {} } = {}) =>
    fetch(base + p, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  /** An account with a recovery code, signed in through it: the one way in without an authenticator. */
  async function person(name = 'Mara', { invites = 3 } = {}) {
    const code = recoveryCode();
    const id = Number(store.addUser({ handle: token(16), name, invites, recovery: sha(squash(code)), now: clock.now }));
    const res = await request('POST', '/api/auth/recover', { body: { code } });
    if (res.status !== 200) throw new Error(`recover: ${res.status}`);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const out = await res.json();
    return { id, cookie, recovery: out.recovery, me: out.me };
  }

  return {
    store,
    catalog,
    api,
    clock,
    base,
    request,
    get: (p, opts) => request('GET', p, opts),
    post: (p, body = {}, opts = {}) => request('POST', p, { ...opts, body }),
    person,
    close() {
      server.closeAllConnections();
      server.close();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
