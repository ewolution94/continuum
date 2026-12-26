// Continuum's API. Every route is under /api/.
//
// For everyone (a guest keeps the library on the device until signing up):
//   GET  /api/hello                    → { me, live, vapid }
//   GET  /api/search?q=                → { results: [card] }
//   GET  /api/show/<id>                → { show, providers }          (the whole show, summaries too)
//   GET  /api/similar/<id>             → { results: [card] }
//   (these three and /api/library take ?lang=en for the English texts; German without it)
//   GET  /api/providers                → { providers: [{ id, name, logo }] }   (Germany)
//   GET  /api/suggest                  → { results: [card] }          (the demo shows, until TMDB is set)
//
// Signing in (auth.mjs has the why):
//   POST /api/auth/invite   { code }   → { from }          POST /api/auth/reset { token } → { name }
//   POST /api/auth/register/options { invite? | reset? , name? }   → { flow, options }
//   POST /api/auth/register/verify  { flow, response, label? }    → { me, recovery? }
//   POST /api/auth/login/options → { flow, options }     POST /api/auth/login/verify { flow, response } → { me }
//   POST /api/auth/recover { code } → { me, recovery }   POST /api/auth/device { code } → { me }
//   POST /api/auth/logout
//
// Signed in:
//   GET  /api/library                  → { me, version, shows, entries, ticks }   (ETag)
//   POST /api/ops { ops: [op] }        → { version }
//   GET  /api/me                       → { me, passkeys, invites, invitesLeft, sessions }
//   POST /api/me/name, /api/me/device-code, /api/me/recovery (+ /saved { code }), /api/me/passkey/remove,
//        /api/me/invite, /api/me/invite/revoke, /api/me/delete
//   POST /api/push { subscription }    POST /api/push/remove { endpoint }
//
// The owner, behind Cloudflare Access (owner.mjs): /api/owner/*.

import { cleanName, createAuth, limiter } from './auth.mjs';
import { cleanSettings } from '../shared/settings.mjs';
import { today } from '../shared/progress.mjs';
import { DEMO_IDS } from './demo.mjs';
import { localize } from './catalog.mjs';

/** The language a request asks for: `?lang=en`, else German (the catalogue's own). */
const langOf = (url) => (url?.searchParams.get('lang') === 'en' ? 'en' : 'de');

const BODY_LIMIT = 1_000_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATES = new Set([null, 'paused', 'dropped']);
const MAX_OPS = 2000;
const MAX_EPS = 2000;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readJson(req, limit = BODY_LIMIT) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'too large');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'not JSON');
  }
}

export function json(res, status, body, headers = {}) {
  const raw = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'content-length': raw.length, ...headers });
  res.end(raw);
}

/** The address a request came from: Cloudflare's header in production, the socket's locally. */
export const addressOf = (req) => String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? '');

const isShowId = (n, demoIds) => Number.isInteger(n) && (n > 0 ? n < 1e8 : demoIds.has(n));
const isRun = (n) => Number.isInteger(n) && n >= 0 && n < 100;

/** The library's copy of a show: no summaries or stills, which only the show page needs. */
function slim(row, lang = 'de') {
  const { overview, seasons, ...rest } = localize(row.data, lang);
  return {
    ...rest,
    seasons: (seasons ?? []).map((s) => ({ n: s.n, eps: s.eps.map((e) => e.slice(0, 4)) })),
    providers: row.providers ?? null,
  };
}

/** What the page may know about the signed-in person. */
const meOf = (user) => ({ id: user.id, name: user.name, settings: cleanSettings(user.settings), created: user.created });

/**
 * @param {{ store: ReturnType<import('./store.mjs').openStore>, catalog: ReturnType<import('./catalog.mjs').createCatalog>,
 *   origin: string, vapid?: string | null, now?: () => number }} options
 */
export function createApi({ store, catalog, origin, vapid = null, now = Date.now }) {
  const invitesPerPerson = () => Number(store.meta('invitesPerPerson') ?? 3);
  const auth = createAuth({ store, origin, now, invitesPerPerson });
  // Demo shows stay valid after TMDB's token is set: whoever added one keeps it.
  const demoIds = new Set(DEMO_IDS);

  // Per address: sign-in attempts, typed codes, and catalogue reads (each one may reach TMDB).
  const authLimit = limiter(30, 10 * 60_000, now);
  const codeLimit = limiter(10, 10 * 60_000, now);
  const readLimit = limiter(240, 60_000, now);

  const agentOf = (req) => String(req.headers['user-agent'] ?? '');

  function signedIn(req) {
    const who = auth.who(req);
    if (!who) throw new HttpError(401, 'sign in');
    return who;
  }

  /** The invites someone may still hand out: their allowance, less the ones open or used. */
  function invitesLeft(user) {
    const t = now();
    const taken = store.invitesBy(user.id).filter((i) => i.used || (!i.revoked && i.expires > t)).length;
    return Math.max(0, user.invites - taken);
  }

  function inviteView(i, t = now()) {
    const usedBy = i.used_by ? store.user(i.used_by) : null;
    return {
      id: i.hash,
      created: i.created,
      expires: i.expires,
      state: i.used ? 'used' : i.revoked ? 'revoked' : i.expires < t ? 'expired' : 'open',
      usedBy: usedBy?.name ?? (i.used ? '—' : null),
    };
  }

  // ----- the library -----

  function library(req, res, user, lang) {
    const epoch = store.meta('epoch') ?? '0';
    const entries = store.entries(user.id);
    // Shows kept before their English texts were kept get them now, in the background: the tag counts the
    // ones still missing, so the next poll brings them in once they're there.
    let missing = 0;
    if (lang === 'en')
      for (const entry of entries) {
        const row = entry.show > 0 ? store.show(entry.show) : null;
        if (catalog.untranslated(row)) {
          missing++;
          void catalog.translate(row);
        }
      }
    // The demo shows move with the calendar, so the day is part of the tag.
    const etag = `"${user.version}.${epoch}.${today(now())}.${lang}${missing ? `.${missing}` : ''}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { etag, 'cache-control': 'private, no-cache' }).end();
      return;
    }
    const shows = {};
    for (const entry of entries) {
      if (entry.show < 0) {
        const demo = catalog.demoShow(entry.show);
        if (demo) shows[entry.show] = slim(demo, lang);
        continue;
      }
      const row = store.show(entry.show);
      if (row?.data) shows[entry.show] = slim(row, lang);
    }
    json(res, 200, { me: meOf(user), version: user.version, shows, entries, ticks: store.ticks(user.id) }, { etag, 'cache-control': 'private, no-cache' });
  }

  /** Checks one operation; returns it cleaned, or undefined. */
  function cleanOp(op) {
    if (!op || typeof op !== 'object') return undefined;
    const show = op.show;
    switch (op.t) {
      case 'add':
        return isShowId(show, demoIds) ? { t: 'add', show, at: op.at } : undefined;
      case 'remove':
        return isShowId(show, demoIds) ? { t: 'remove', show } : undefined;
      case 'state':
        return isShowId(show, demoIds) && STATES.has(op.state ?? null) ? { t: 'state', show, state: op.state ?? null } : undefined;
      case 'tick':
      case 'untick': {
        if (!isShowId(show, demoIds) || !isRun(op.run) || !Array.isArray(op.eps) || op.eps.length > MAX_EPS) return undefined;
        const eps = op.eps.filter((p) => Array.isArray(p) && Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[0] >= 0 && p[0] < 1000 && p[1] >= 0 && p[1] < 100000);
        if (eps.length !== op.eps.length) return undefined;
        if (op.t === 'untick') return { t: 'untick', show, run: op.run, eps };
        if (typeof op.day !== 'string' || !DAY_RE.test(op.day)) return undefined;
        return { t: 'tick', show, run: op.run, eps, day: op.day, at: op.at };
      }
      case 'run':
        return isShowId(show, demoIds) && isRun(op.run) ? { t: 'run', show, run: op.run } : undefined;
      case 'rate':
        return isShowId(show, demoIds) && (op.rating === null || (Number.isInteger(op.rating) && op.rating >= 1 && op.rating <= 5)) ? { t: 'rate', show, rating: op.rating } : undefined;
      case 'quiet':
        return isShowId(show, demoIds) && typeof op.quiet === 'boolean' ? { t: 'quiet', show, quiet: op.quiet } : undefined;
      case 'settings':
        return op.settings && typeof op.settings === 'object' ? { t: 'settings', settings: op.settings } : undefined;
      default:
        return undefined;
    }
  }

  /** When something happened, by the device's clock, never later than now (a queued op from offline). */
  const when = (at) => (Number.isFinite(at) && at > 0 ? Math.min(at, now()) : now());

  async function ops(req, res, user) {
    const body = await readJson(req);
    if (!Array.isArray(body.ops) || body.ops.length > MAX_OPS) throw new HttpError(400, 'ops');
    const clean = body.ops.map(cleanOp);
    if (clean.some((op) => !op)) throw new HttpError(400, 'op');
    // Every show added must be in the catalogue first (fetched from TMDB the first time).
    for (const op of clean) {
      if (op.t !== 'add' || op.show < 0) continue;
      // TMDB being away (a 502) is tried again; a show it doesn't know (422) is dropped by the page.
      const have = await catalog.ensure(op.show);
      if (!have) throw new HttpError(422, 'show');
    }
    const id = user.id;
    store.tx(() => {
      for (const op of clean) {
        if (op.t === 'settings') {
          store.setSettings(id, cleanSettings(op.settings, store.user(id).settings));
          continue;
        }
        if (op.t === 'add') {
          store.addEntry(id, op.show, when(op.at));
          continue;
        }
        if (op.t === 'remove') {
          store.dropEntry(id, op.show);
          continue;
        }
        // Everything else is about a show in the library; a tick on one that isn't adds it.
        if (!store.entry(id, op.show)) {
          if (op.t !== 'tick') continue;
          if (op.show > 0 && !store.show(op.show)) continue;
          store.addEntry(id, op.show, when(op.at));
        }
        if (op.t === 'state') store.setState(id, op.show, op.state);
        else if (op.t === 'run') store.setRun(id, op.show, op.run);
        else if (op.t === 'rate') store.setRating(id, op.show, op.rating);
        else if (op.t === 'quiet') store.setQuiet(id, op.show, op.quiet);
        else if (op.t === 'tick') {
          for (const [s, e] of op.eps) store.tick(id, op.show, s, e, op.run, op.day);
          store.touch(id, op.show, when(op.at));
        } else if (op.t === 'untick') {
          for (const [s, e] of op.eps) store.untick(id, op.show, s, e, op.run);
        }
      }
      store.bump(id);
    });
    json(res, 200, { version: store.user(id).version });
  }

  // ----- the catalogue -----

  async function show(res, id, lang) {
    if (!isShowId(id, demoIds)) throw new HttpError(404, 'show');
    const row = await catalog.ensure(id, lang);
    if (!row?.data) throw new HttpError(404, 'show');
    json(res, 200, { show: localize(row.data, lang), providers: row.providers ?? null }, { 'cache-control': 'private, max-age=300' });
  }

  // ----- the routes -----

  const routes = {
    'GET /api/hello': (req, res) => {
      const who = auth.who(req);
      json(res, 200, { me: who ? meOf(who.user) : null, live: catalog.live, vapid });
    },
    'GET /api/search': async (req, res, url) => {
      const results = await catalog.search(url.searchParams.get('q') ?? '', langOf(url));
      json(res, 200, { results }, { 'cache-control': 'private, max-age=600' });
    },
    'GET /api/suggest': (req, res) => {
      json(res, 200, { results: catalog.demoIds().map((id) => catalog.demoCard(id)).filter(Boolean) });
    },
    'GET /api/providers': async (req, res) => {
      json(res, 200, { providers: await catalog.providers() }, { 'cache-control': 'private, max-age=86400' });
    },

    'POST /api/auth/invite': async (req, res) => {
      const body = await readJson(req, 4096);
      const inv = auth.invite(String(body.code ?? ''));
      if (!inv) throw new HttpError(404, 'invite');
      json(res, 200, { from: inv.from });
    },
    'POST /api/auth/reset': async (req, res) => {
      const body = await readJson(req, 4096);
      const r = auth.resetOf(String(body.token ?? ''));
      if (!r) throw new HttpError(404, 'reset');
      json(res, 200, { name: r.user.name });
    },
    'POST /api/auth/register/options': async (req, res) => {
      const body = await readJson(req, 4096);
      const who = auth.who(req);
      const input = body.invite ? { invite: String(body.invite), name: body.name } : body.reset ? { reset: String(body.reset) } : who ? { me: who.user } : null;
      if (!input) throw new HttpError(400, 'invite');
      const out = await auth.registerOptions(input);
      if (out.error) throw new HttpError(out.error === 'name' ? 400 : 404, out.error);
      json(res, 200, out);
    },
    'POST /api/auth/register/verify': async (req, res) => {
      const body = await readJson(req, 64_000);
      const out = await auth.registerVerify({ flow: body.flow, response: body.response, label: body.label, agent: agentOf(req) });
      if (out.error) throw new HttpError(400, out.error);
      json(res, 200, { me: meOf(out.user), recovery: out.recovery ?? null }, out.cookie ? { 'set-cookie': out.cookie } : {});
    },
    'POST /api/auth/login/options': async (req, res) => {
      json(res, 200, await auth.loginOptions());
    },
    'POST /api/auth/login/verify': async (req, res) => {
      const body = await readJson(req, 64_000);
      const out = await auth.loginVerify({ flow: body.flow, response: body.response, agent: agentOf(req) });
      if (out.error) throw new HttpError(out.error === 'unknown' ? 404 : 400, out.error);
      json(res, 200, { me: meOf(out.user) }, { 'set-cookie': out.cookie });
    },
    'POST /api/auth/recover': async (req, res) => {
      if (!codeLimit(addressOf(req))) throw new HttpError(429, 'wait');
      const body = await readJson(req, 4096);
      const out = auth.recover({ code: body.code, agent: agentOf(req) });
      if (out.error) throw new HttpError(404, out.error);
      json(res, 200, { me: meOf(out.user), recovery: out.recovery }, { 'set-cookie': out.cookie });
    },
    'POST /api/auth/device': async (req, res) => {
      if (!codeLimit(addressOf(req))) throw new HttpError(429, 'wait');
      const body = await readJson(req, 4096);
      const out = auth.useDeviceCode({ code: body.code, agent: agentOf(req) });
      if (out.error) throw new HttpError(404, out.error);
      json(res, 200, { me: meOf(out.user) }, { 'set-cookie': out.cookie });
    },
    'POST /api/auth/logout': (req, res) => {
      const who = auth.who(req);
      json(res, 200, { ok: true }, { 'set-cookie': auth.logout(who?.session) });
    },

    'GET /api/library': (req, res, url) => library(req, res, signedIn(req).user, langOf(url)),
    'POST /api/ops': (req, res) => ops(req, res, signedIn(req).user),

    'GET /api/me': (req, res) => {
      const { user, session } = signedIn(req);
      const t = now();
      json(res, 200, {
        me: meOf(user),
        passkeys: store.passkeys(user.id).map((p) => ({ id: p.id, label: p.label, created: p.created, used: p.used })),
        sessions: store.sessions(user.id).map((s) => ({ agent: s.agent, seen: s.seen, here: s.hash === session })),
        invites: store.invitesBy(user.id).map((i) => inviteView(i, t)),
        invitesLeft: invitesLeft(user),
      });
    },
    'POST /api/me/name': async (req, res) => {
      const { user } = signedIn(req);
      const name = cleanName((await readJson(req, 4096)).name);
      if (!name) throw new HttpError(400, 'name');
      store.rename(user.id, name);
      json(res, 200, { me: meOf(store.user(user.id)) });
    },
    'POST /api/me/device-code': (req, res) => {
      const { user } = signedIn(req);
      json(res, 200, auth.deviceCode(user.id));
    },
    'POST /api/me/recovery': (req, res) => {
      const { user } = signedIn(req);
      json(res, 200, { recovery: auth.newRecovery(user.id) });
    },
    'POST /api/me/recovery/saved': async (req, res) => {
      const { user } = signedIn(req);
      if (!auth.keepRecovery(user.id, (await readJson(req, 4096)).code)) throw new HttpError(409, 'replaced');
      json(res, 200, { ok: true });
    },
    'POST /api/me/passkey/remove': async (req, res) => {
      const { user } = signedIn(req);
      const { id } = await readJson(req, 4096);
      // The last passkey stays: without one, only the recovery code would let her back in.
      if (store.passkeys(user.id).length <= 1) throw new HttpError(409, 'last');
      if (!store.dropPasskey(String(id ?? ''), user.id)) throw new HttpError(404, 'passkey');
      json(res, 200, { ok: true });
    },
    'POST /api/me/invite': (req, res) => {
      const { user } = signedIn(req);
      if (invitesLeft(user) < 1) throw new HttpError(409, 'none left');
      json(res, 200, auth.makeInvite(user.id));
    },
    'POST /api/me/invite/revoke': async (req, res) => {
      const { user } = signedIn(req);
      const { id } = await readJson(req, 4096);
      const row = store.invite(String(id ?? ''));
      if (!row || row.by !== user.id) throw new HttpError(404, 'invite');
      store.revokeInvite(row.hash, now());
      json(res, 200, { ok: true });
    },
    'POST /api/me/sign-out-others': (req, res) => {
      const { user, session } = signedIn(req);
      for (const s of store.sessions(user.id)) if (s.hash !== session) store.dropSession(s.hash);
      json(res, 200, { ok: true });
    },
    'POST /api/me/delete': async (req, res) => {
      const { user } = signedIn(req);
      const { confirm } = await readJson(req, 4096);
      if (cleanName(confirm) !== user.name) throw new HttpError(400, 'confirm');
      store.dropUser(user.id);
      json(res, 200, { ok: true }, { 'set-cookie': auth.clearCookie() });
    },

    'POST /api/push': async (req, res) => {
      const { user } = signedIn(req);
      const { subscription } = await readJson(req, 8192);
      const endpoint = subscription?.endpoint;
      const keys = subscription?.keys;
      if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000 || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string') {
        throw new HttpError(400, 'subscription');
      }
      store.addPush(endpoint, user.id, { p256dh: keys.p256dh.slice(0, 200), auth: keys.auth.slice(0, 100) }, now());
      json(res, 200, { ok: true });
    },
    'POST /api/push/remove': async (req, res) => {
      const { user } = signedIn(req);
      const { endpoint } = await readJson(req, 8192);
      if (store.pushes(user.id).some((p) => p.endpoint === endpoint)) store.dropPush(endpoint);
      json(res, 200, { ok: true });
    },
  };

  return {
    auth,
    invitesPerPerson,

    /** Handles a request under /api/; returns false for anything else. */
    async handle(req, res, url) {
      const p = url.pathname;
      if (!p.startsWith('/api/') || p.startsWith('/api/owner')) return false;
      try {
        const address = addressOf(req);
        if (p.startsWith('/api/auth/') && !authLimit(address)) throw new HttpError(429, 'wait');
        if (req.method === 'GET' && !readLimit(address)) throw new HttpError(429, 'wait');
        // Pages post JSON from this origin only: a form on another site can't send this header.
        if (req.method === 'POST' && !/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'json');

        const route = routes[`${req.method === 'HEAD' ? 'GET' : req.method} ${p}`];
        if (route) {
          await route(req, res, url);
          return true;
        }
        let m = /^\/api\/show\/(-?\d{1,9})$/.exec(p);
        if (m && req.method === 'GET') {
          await show(res, Number(m[1]), langOf(url));
          return true;
        }
        m = /^\/api\/similar\/(-?\d{1,9})$/.exec(p);
        if (m && req.method === 'GET') {
          const id = Number(m[1]);
          if (!isShowId(id, demoIds)) throw new HttpError(404, 'show');
          json(res, 200, { results: await catalog.similar(id, langOf(url)) }, { 'cache-control': 'private, max-age=3600' });
          return true;
        }
        throw new HttpError(404, 'not found');
      } catch (error) {
        if (!(error instanceof HttpError)) {
          if (/TMDB|abort|deadline/i.test(String(error?.message))) error = new HttpError(502, 'catalogue');
          else throw error;
        }
        if (!res.headersSent) json(res, error.status, { error: error.message });
        return true;
      }
    },
  };
}
