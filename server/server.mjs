// Production server: the built page from ../dist, the API (api.mjs) and the owner's API (owner.mjs) on
// a SQLite file (store.mjs), the catalogue from TMDB (catalog.mjs) with its pictures cached on the
// volume, the morning notifications (push.mjs), the Census forwarder, the feedback forwarder (to
// Dashboard, feedback.mjs), and Dashboard's defaults in the page (Folio's config-server; the manifest
// is public/ewo.config.json).
//
//   PORT=8080 HOST=0.0.0.0 CONTINUUM_DATA=./data node server/server.mjs
//
// The environment variables are in the README.

import http from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createCensus } from './census.mjs';
import { createFeedback } from './feedback.mjs';
import { openStore } from './store.mjs';
import { createCatalog } from './catalog.mjs';
import { createApi } from './api.mjs';
import { createOwner } from './owner.mjs';
import { createPush } from './push.mjs';
import { createAccess } from './access.mjs';
import { today } from '../shared/progress.mjs';
import { createConfig } from '../vendor/ewo/elements/config-server.js';

const env = process.env;
const PRODUCTION = env.NODE_ENV === 'production';
const portFlag = process.argv.indexOf('--port');
const PORT = Number(portFlag > -1 ? process.argv[portFlag + 1] : (env.PORT ?? 8080));
const HOST = env.HOST ?? '0.0.0.0';
const DIST = path.resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const DATA = path.resolve(env.CONTINUUM_DATA ?? fileURLToPath(new URL('../data', import.meta.url)));
const ORIGIN = (env.CONTINUUM_ORIGIN ?? 'https://continuum.ewolution.cloud').replace(/\/$/, '');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.txt']);

// The build writes the pre-paint script (public/boot.js) into the page; the policy names it by its hash.
const inline = [...readFileSync(path.join(DIST, 'index.html'), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
  ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
);

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  // https only from the first secure visit on (browsers ignore it over plain http).
  'strict-transport-security': 'max-age=31536000',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'content-security-policy': [
    "default-src 'self'",
    `script-src 'self' ${inline.join(' ')}`,
    // Svelte writes style="" attributes (each poster's colours); the shared elements use
    // constructable stylesheets.
    "style-src 'self' 'unsafe-inline'",
    // Posters and logos come through our own /img/ (TMDB's pictures, cached on the volume).
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
};

const store = openStore(path.join(DATA, 'continuum.sqlite'));
const catalog = createCatalog({ store, token: env.TMDB_TOKEN ?? '', dataDir: DATA });
const push = createPush({
  store,
  catalog,
  publicKey: env.VAPID_PUBLIC_KEY,
  privateKey: env.VAPID_PRIVATE_KEY,
  subject: env.VAPID_SUBJECT,
  origin: ORIGIN,
});
const api = createApi({ store, catalog, origin: ORIGIN, vapid: push.ready ? env.VAPID_PUBLIC_KEY : null });

// The owner page: Cloudflare Access in front, its token checked here too. Locally, CONTINUUM_OWNER_DEV=1
// lets every request in (never in production).
const access = createAccess({ team: env.ACCESS_TEAM ?? 'ewolution.cloudflareaccess.com', aud: env.CONTINUUM_ACCESS_AUD });
const devOwner = !PRODUCTION && env.CONTINUUM_OWNER_DEV === '1';
if (devOwner) console.warn('Every request is let into the owner page (CONTINUUM_OWNER_DEV=1).');
else if (!access) console.warn('Cloudflare Access is not set up (CONTINUUM_ACCESS_AUD): the owner page answers 503.');
const owner = createOwner({ store, auth: api.auth, check: devOwner ? async () => 'owner@localhost' : access ? (req) => access.check(req) : null });

const census = createCensus({ target: env.CONTINUUM_CENSUS ?? '', site: 'continuum' });
// The Feedback button in You: /_f.js and /_f relayed to Dashboard (without it, an empty script).
const feedback = createFeedback({ target: env.DASHBOARD_URL ?? '', site: 'continuum' });
const compressed = new Map();
if (!catalog.live) console.warn('No TMDB_TOKEN: the catalogue is the demo shows.');
if (!push.ready) console.warn('No VAPID keys: no notifications.');

// Dashboard's values for Continuum (the family's defaults a device that hasn't picked starts from),
// checked against the manifest. Until Dashboard answers, and whenever it's down, the built-in ones.
// Never part of /healthz.
const config = createConfig({
  manifest: JSON.parse(await readFile(path.join(DIST, 'ewo.config.json'), 'utf8')),
  url: env.DASHBOARD_URL ?? '',
});
config.start();

let built = null;
let template = { etag: '', html: '' };

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The page for an address. A show's page gets the show's name as its title; invite and reset links
 * get nothing from what they point at (a messenger fetching the link sees only "Continuum"). Nothing
 * but the home is for search engines.
 */
function render(html, pathname) {
  if (pathname === '/') return { status: 200, html };
  let status = 404;
  let title = 'Continuum';
  const show = /^\/show\/(-?\d{1,9})\/?$/.exec(pathname);
  if (show) {
    const id = Number(show[1]);
    const row = id < 0 ? catalog.demoShow(id) : store.show(id);
    // A show nobody has opened yet isn't stored: the page still opens it (and fetches it then).
    status = 200;
    if (row?.data?.title) title = `${row.data.title} · Continuum`;
  } else if (/^\/(i|reset)\/[A-Za-z0-9_-]{16,64}\/?$/.test(pathname) || /^\/(library|search|soon|stats|me|me\/account|settings|privacy|owner|sign-in)\/?$/.test(pathname)) {
    status = 200;
  }
  html = html
    .replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${escape(title)}`)
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${ORIGIN}${escape(pathname)}`)
    .replace(/<link rel="canonical"[^>]*>\n?\s*/, '')
    .replace('</head>', '  <meta name="robots" content="noindex" />\n  </head>');
  return { status, html };
}

async function resolveFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const file = path.join(DIST, path.normalize(decoded));
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return null;
  try {
    const info = await stat(file);
    if (info.isFile()) return { file, size: info.size, mtime: info.mtime };
  } catch {}
  return null;
}

function send(req, res, status, headers, raw, ext) {
  const accept = req.headers['accept-encoding'] ?? '';
  const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (encoding && COMPRESSIBLE.has(ext)) {
    const body = encoding === 'br' ? zlib.brotliCompressSync(raw) : zlib.gzipSync(raw);
    res.writeHead(status, { ...headers, 'content-encoding': encoding, 'content-length': body.length, vary: 'accept-encoding' });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  res.writeHead(status, { ...headers, 'content-length': raw.length });
  res.end(req.method === 'HEAD' ? undefined : raw);
}

async function servePage(req, res, pathname) {
  built ??= await readFile(path.join(DIST, 'index.html'), 'utf8');
  if (template.etag !== config.etag()) template = { etag: config.etag(), html: config.inject(built) };
  const page = render(template.html, pathname);
  const headers = { 'content-type': MIME['.html'], 'cache-control': 'no-cache' };
  if (pathname !== '/') headers['x-robots-tag'] = 'noindex';
  send(req, res, page.status, headers, Buffer.from(page.html), '.html');
}

/** A TMDB picture through our cache: /img/<size>/<file>. File names change with the picture. */
async function serveImage(req, res, size, file) {
  const target = await catalog.image(size, file).catch(() => null);
  if (!target) {
    // Not kept anywhere: a missing picture is usually TMDB's image server failing for a moment, and a
    // cached 404 kept the poster away for an hour (the page also retries once past every cache).
    res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('Not found');
    return;
  }
  const info = await stat(target);
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': 'public, max-age=31536000, immutable',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(target).pipe(res);
}

async function serveStatic(req, res, pathname) {
  if (pathname === '/robots.txt') {
    const robots = 'User-agent: *\nAllow: /$\nDisallow: /\n';
    return send(req, res, 200, { 'content-type': MIME['.txt'], 'cache-control': 'no-cache' }, Buffer.from(robots), '.txt');
  }
  if (pathname === '/' || pathname === '/index.html') return servePage(req, res, '/');
  const img = /^\/img\/(w\d{2,3})\/([^/]+)$/.exec(pathname);
  if (img) return serveImage(req, res, img[1], img[2]);

  const entry = await resolveFile(pathname);
  // A path without an extension is a page; a missing file with one stays a plain 404, so an old
  // /assets/ name after a deploy never gets the HTML.
  if (!entry) {
    if (!path.extname(pathname)) return servePage(req, res, pathname);
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  if (entry.file === path.join(DIST, 'index.html')) return servePage(req, res, '/');

  const ext = path.extname(entry.file);
  const headers = {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'last-modified': entry.mtime.toUTCString(),
  };
  // The service worker must be allowed to control the whole site.
  if (pathname === '/sw.js') headers['service-worker-allowed'] = '/';

  const accept = req.headers['accept-encoding'] ?? '';
  const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (encoding && COMPRESSIBLE.has(ext) && entry.size < 8 * 1024 * 1024) {
    const key = `${entry.file}:${entry.mtime.getTime()}:${encoding}`;
    let body = compressed.get(key);
    if (!body) {
      const raw = await readFile(entry.file);
      body = encoding === 'br' ? zlib.brotliCompressSync(raw) : zlib.gzipSync(raw);
      compressed.set(key, body);
    }
    res.writeHead(200, { ...headers, 'content-encoding': encoding, 'content-length': body.length, vary: 'accept-encoding' });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }

  res.writeHead(200, { ...headers, 'content-length': entry.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(entry.file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/healthz') return res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');

  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);

  try {
    if (await census(req, res)) return;
    if (await feedback(req, res)) return;
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (await owner.handle(req, res, url)) return;
    if (await api.handle(req, res, url)) return;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    await serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500).end('Internal error');
    else res.destroy();
  }
});

// ----- the nightly work and the morning notification -----
//
// A look every ten minutes at the hour in Berlin: from 04:00 the catalogue's refresh, the backup and
// the tidy-up; from 08:00 the notifications. Each once a day, remembered in the database, so a
// restart doesn't run them twice and a container that was down at 04:00 catches up when it's back.

const BACKUPS = path.join(DATA, 'backups');
const hourIn = (at = Date.now()) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Berlin' }).format(at));
let busy = false;

async function nightly(day) {
  const refreshed = await catalog.refresh().catch((error) => ({ error: error.message }));
  store.dropOldSessions(Date.now() - 366 * 86_400_000);
  store.dropOldCodes(Date.now());
  // Seven backups, one per weekday, each a consistent copy of the database.
  await mkdir(BACKUPS, { recursive: true });
  const file = path.join(BACKUPS, `continuum-${new Date(`${day}T12:00:00Z`).getUTCDay()}.sqlite`);
  await rm(file, { force: true });
  store.backup(file);
  for (const name of await readdir(BACKUPS)) if (name.endsWith('.tmp')) await rm(path.join(BACKUPS, name), { force: true });
  console.log(`nightly ${day}: ${JSON.stringify(refreshed)}`);
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const day = today();
    const hour = hourIn();
    if (hour >= 4 && store.meta('nightly') !== day) {
      store.setMeta('nightly', day);
      await nightly(day);
    }
    if (hour >= 8 && hour < 22 && store.meta('morning') !== day) {
      store.setMeta('morning', day);
      const sent = await push.morning(day);
      if (sent) console.log(`morning ${day}: ${sent} notifications`);
    }
  } catch (error) {
    console.error(error);
  } finally {
    busy = false;
  }
}
const timer = setInterval(tick, 10 * 60_000);
timer.unref();
setTimeout(tick, 30_000).unref();

// Docker stops containers with SIGTERM, which Node ignores as PID 1 unless handled; without this,
// every Watchtower update waits out the 10 s grace period and then kills us.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    clearInterval(timer);
    config.stop?.();
    server.close(() => {
      store.close();
      process.exit(0);
    });
    server.closeAllConnections();
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

server.listen(PORT, HOST, () => {
  console.log(`Continuum listening on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
