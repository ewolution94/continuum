// The owner's API (/api/owner/*), for the page at /owner. Both sit behind Cloudflare Access, and the
// token Access attaches is checked here too: a request that skipped Cloudflare (the LAN port) has
// none and gets 403. Without CONTINUUM_ACCESS_AUD the owner API is closed (503), except locally with
// CONTINUUM_OWNER_DEV=1.
//
// The owner sees who has an account and the invites, and can make an invite, a reset link for
// someone who lost every device, change how many invites someone has, or delete an account. Never
// what anyone watches: that isn't here at all.
//
//   GET  /api/owner                          → { users, invites, resets, invitesPerPerson, email }
//   POST /api/owner/invite                   → { link, expires }
//   POST /api/owner/invite/revoke { id }
//   POST /api/owner/reset { user }           → { link, expires }
//   POST /api/owner/invites { user, n }      (n: how many invites they may hand out)
//   POST /api/owner/per-person { n }         (for accounts made from now on)
//   POST /api/owner/delete { user }

import { HttpError, json, readJson } from './api.mjs';

/**
 * @param {{ store: ReturnType<import('./store.mjs').openStore>, auth: ReturnType<import('./auth.mjs').createAuth>,
 *   check: ((req: import('node:http').IncomingMessage) => Promise<string | undefined>) | null, now?: () => number }} options
 */
export function createOwner({ store, auth, check, now = Date.now }) {
  const users = () =>
    store.users().map((u) => ({
      id: u.id,
      name: u.name,
      created: u.created,
      seen: u.seen,
      invitedBy: u.invited_by ? (store.user(u.invited_by)?.name ?? '—') : null,
      invites: u.invites,
      passkeys: store.passkeys(u.id).length,
      devices: store.sessions(u.id).length,
    }));

  const invites = (t = now()) =>
    store.allInvites().map((i) => ({
      id: i.hash,
      by: i.by == null ? null : (store.user(i.by)?.name ?? '—'),
      created: i.created,
      expires: i.expires,
      state: i.used ? 'used' : i.revoked ? 'revoked' : i.expires < t ? 'expired' : 'open',
      usedBy: i.used_by ? (store.user(i.used_by)?.name ?? '—') : null,
    }));

  const userId = (v) => {
    const id = Number(v);
    if (!Number.isInteger(id) || !store.user(id)) throw new HttpError(404, 'user');
    return id;
  };

  /** Answers, and tells the server the request is handled. */
  const done = (...args) => (json(...args), true);

  return {
    async handle(req, res, url) {
      const p = url.pathname;
      if (p !== '/api/owner' && !p.startsWith('/api/owner/')) return false;
      try {
        if (!check) throw new HttpError(503, 'owner page not set up');
        const email = await check(req);
        if (!email) throw new HttpError(403, 'owner only');
        if (req.method === 'POST' && !/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'json');
        const route = `${req.method} ${p}`;
        const t = now();
        if (route === 'GET /api/owner') {
          return done(res, 200, {
            email,
            users: users(),
            invites: invites(t),
            resets: store.openResets(t).map((r) => ({ user: store.user(r.user)?.name ?? '—', expires: r.expires })),
            invitesPerPerson: Number(store.meta('invitesPerPerson') ?? 3),
          });
        }
        if (req.method !== 'POST') throw new HttpError(404, 'not found');
        const body = await readJson(req, 4096);
        if (route === 'POST /api/owner/invite') return done(res, 200, auth.makeInvite(null));
        if (route === 'POST /api/owner/invite/revoke') {
          if (!store.revokeInvite(String(body.id ?? ''), t)) throw new HttpError(404, 'invite');
          return done(res, 200, { ok: true });
        }
        if (route === 'POST /api/owner/reset') return done(res, 200, auth.makeReset(userId(body.user)));
        if (route === 'POST /api/owner/invites' || route === 'POST /api/owner/per-person') {
          const n = Number(body.n);
          if (!Number.isInteger(n) || n < 0 || n > 50) throw new HttpError(400, 'n');
          if (route.endsWith('/invites')) store.setInvites(userId(body.user), n);
          else store.setMeta('invitesPerPerson', n);
          return done(res, 200, { ok: true });
        }
        if (route === 'POST /api/owner/delete') {
          store.dropUser(userId(body.user));
          return done(res, 200, { ok: true });
        }
        throw new HttpError(404, 'not found');
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        if (!res.headersSent) json(res, error.status, { error: error.message });
      }
      return true;
    },
  };
}
