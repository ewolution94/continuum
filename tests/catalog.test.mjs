import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.mjs';
import { createCatalog, localize } from '../server/catalog.mjs';

// A TMDB that knows one show, Dark (two episodes), in German and English; English has no title for
// the second episode (TMDB then says "Episode 2").
function fakeTmdb() {
  const calls = [];
  const texts = {
    'de-DE': { name: 'Dark', overview: 'Ein Kind verschwindet.', genre: 'Krimi', eps: [['Geheimnisse', 'Folge eins.'], ['Lügen', 'Folge zwei.']] },
    'en-US': { name: 'Dark', overview: 'A child goes missing.', genre: 'Crime', eps: [['Secrets', 'Episode one.'], ['Episode 2', '']] },
  };
  const fetcher = async (url) => {
    const u = new URL(url);
    calls.push(u.pathname + '?' + u.searchParams.get('language'));
    const lang = texts[u.searchParams.get('language')] ?? texts['de-DE'];
    const body = { id: 70523, name: lang.name, original_name: 'Dark', overview: lang.overview, first_air_date: '2017-12-01', status: 'Ended', genres: [{ id: 80, name: lang.genre }], seasons: [{ season_number: 1 }] };
    for (const part of (u.searchParams.get('append_to_response') ?? '').split(',')) {
      if (part === 'season/1') body[part] = { episodes: lang.eps.map(([name, overview], i) => ({ episode_number: i + 1, name, overview, air_date: '2017-12-01', runtime: 50 })) };
    }
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  };
  return { fetcher, calls };
}

test('a show is kept in German with its English texts, and the page gets the one it asks for', async () => {
  const store = openStore(':memory:');
  const { fetcher } = fakeTmdb();
  const catalog = createCatalog({ store, token: 't', dataDir: '/nonexistent', fetcher, log: { warn() {}, error() {} } });
  const row = await catalog.ensure(70523);
  const de = localize(row.data, 'de');
  assert.equal(de.overview, 'Ein Kind verschwindet.');
  assert.equal(de.seasons[0].eps[0][1], 'Geheimnisse');
  assert.equal(de.lang, 'de');
  assert.ok(!('en' in de), 'one language goes to the page');
  const en = localize(row.data, 'en');
  assert.equal(en.overview, 'A child goes missing.');
  assert.deepEqual(en.genres, ['Crime']);
  assert.equal(en.seasons[0].eps[0][1], 'Secrets');
  assert.equal(en.seasons[0].eps[0][4], 'Episode one.');
  // No English title or summary for episode 2: the German ones, not "Episode 2".
  assert.equal(en.seasons[0].eps[1][1], 'Lügen');
  assert.equal(en.seasons[0].eps[1][4], 'Folge zwei.');
});

test('a show kept before the English texts gets them when English is asked for', async () => {
  const store = openStore(':memory:');
  const { fetcher, calls } = fakeTmdb();
  const catalog = createCatalog({ store, token: 't', dataDir: '/nonexistent', fetcher, log: { warn() {}, error() {} } });
  const row = await catalog.ensure(70523);
  const { en: _en, ...old } = row.data;
  store.putShow(70523, old);
  assert.equal(localize(store.show(70523).data, 'en').overview, 'Ein Kind verschwindet.');
  calls.length = 0;
  assert.equal((await catalog.ensure(70523, 'de')).data.en, undefined, 'German asks TMDB nothing');
  assert.equal(calls.length, 0);
  const fresh = await catalog.ensure(70523, 'en');
  assert.equal(localize(fresh.data, 'en').overview, 'A child goes missing.');
  assert.ok(calls.every((c) => c.endsWith('en-US')));
  assert.equal(store.show(70523).data.en.title, 'Dark', 'and keeps them');
});
