import { readFile } from 'node:fs/promises';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
// @ts-expect-error: plain .mjs modules shared with the production server
import { createCensus } from './server/census.mjs';
// @ts-expect-error: as above
import { openStore } from './server/store.mjs';
// @ts-expect-error: as above
import { createCatalog } from './server/catalog.mjs';
// @ts-expect-error: as above
import { createApi } from './server/api.mjs';
// @ts-expect-error: as above
import { createOwner } from './server/owner.mjs';

const PORT = 7910;

// The dev server answers the API with the production code, on its own file in data/: the demo shows
// (or TMDB with TMDB_TOKEN set), passkeys on localhost, the owner page open to everyone, and Census
// counting nothing. With CONTINUUM_UPSTREAM=https://continuum.ewolution.cloud the catalogue (search,
// shows, pictures) comes from there instead, read only, so real posters can be checked without the
// token; the library, the account and the ticks stay local.
const UPSTREAM = process.env.CONTINUUM_UPSTREAM?.replace(/\/$/, '') ?? '';
const CATALOGUE = /^\/(img\/|api\/(search|suggest|show\/|similar\/|providers))/;

async function fromUpstream(req: any, res: any) {
  const up = await fetch(UPSTREAM + req.url, { headers: { accept: req.headers.accept ?? '*/*' } });
  const headers: Record<string, string> = {};
  for (const name of ['content-type', 'cache-control']) {
    const value = up.headers.get(name);
    if (value) headers[name] = value;
  }
  res.writeHead(up.status, headers);
  res.end(Buffer.from(await up.arrayBuffer()));
}

function server(origin: string): Plugin {
  const census = createCensus({ site: 'continuum' });
  type Handler = { handle(req: unknown, res: unknown, url: URL): Promise<boolean> };
  let handlers: Handler[] | null = null;
  const middleware = async (req: any, res: any, next: (error?: unknown) => void) => {
    try {
      if (await census(req, res)) return;
      if (UPSTREAM && req.method === 'GET' && CATALOGUE.test(req.url ?? '')) return void (await fromUpstream(req, res));
      if (!handlers) {
        const store = openStore('data/dev.sqlite');
        const catalog = createCatalog({ store, token: process.env.TMDB_TOKEN ?? '', dataDir: 'data' });
        const api = createApi({ store, catalog, origin });
        handlers = [createOwner({ store, auth: api.auth, check: async () => 'owner@localhost' }), api];
      }
      const url = new URL(req.url ?? '/', 'http://localhost');
      for (const h of handlers) if (await h.handle(req, res, url)) return;
      next();
    } catch (error) {
      next(error);
    }
  };
  return {
    name: 'continuum-server',
    configureServer: (s) => void s.middlewares.use(middleware),
    configurePreviewServer: (s) => void s.middlewares.use(middleware),
  };
}

// public/boot.js runs before the first paint (the theme, the splash). As a file it would put a network round trip in
// front of the first pixel, which an installed app shows as a white screen, so the build writes it into the page
// (Fundus's pattern). The server allows it by its hash (server/server.mjs).
function inlineBoot(): Plugin {
  return {
    name: 'continuum-inline-boot',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      async handler(html) {
        const tag = '<script src="/boot.js"></script>';
        if (!html.includes(tag)) throw new Error('index.html no longer loads /boot.js the same way');
        const code = await readFile('public/boot.js', 'utf8');
        if (/<\/script/i.test(code)) throw new Error('boot.js holds a </script and cannot be inlined');
        return html.replace(tag, () => `<script>\n${code.trimEnd()}\n    </script>`);
      },
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [svelte(), inlineBoot(), server(`http://localhost:${command === 'serve' ? PORT : PORT + 1}`)],
  // 7900 is the NAS port; locally the app runs beside it.
  server: { port: PORT, strictPort: true },
  preview: { port: PORT + 1, strictPort: true },
  build: {
    target: 'es2022',
    cssTarget: ['chrome123', 'safari17.5', 'firefox120'],
    // The CSP allows fonts from 'self' only, not data: (learnings/toolchain.md).
    assetsInlineLimit: 0,
  },
}));
