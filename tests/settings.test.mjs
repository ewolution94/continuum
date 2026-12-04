import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, cleanSettings } from '../shared/settings.mjs';

test('settings keep only known keys of the right type', () => {
  const out = cleanSettings({ summaries: true, view: 'index', lang: 'en', evil: 1, push: 'yes', services: [8, '9', 8, -1, 3.5, 337] });
  assert.equal(out.summaries, true);
  assert.equal(out.view, 'index');
  assert.equal(out.lang, 'en');
  assert.equal(out.push, DEFAULTS.push);
  assert.equal(out.watchTime, true);
  assert.equal(cleanSettings({ watchTime: false }).watchTime, false);
  assert.equal('evil' in out, false);
  assert.deepEqual(out.services, [8, 337]);
});

test('a patch lands on the stored settings, and junk falls back to the defaults', () => {
  const base = cleanSettings({ stills: true, lang: 'en' });
  assert.deepEqual(cleanSettings({ view: 'index' }, base), { ...base, view: 'index' });
  assert.deepEqual(cleanSettings(null), DEFAULTS);
  assert.deepEqual(cleanSettings('x'), DEFAULTS);
  assert.equal(cleanSettings({ view: 'grid', lang: 'fr' }).view, 'posters');
  assert.equal(cleanSettings({ startAt: 'middle' }).startAt, 'first');
  assert.equal(cleanSettings({ startAt: 'latest' }).startAt, 'latest');
  assert.equal(cleanSettings({ buy: 'yes' }).buy, false);
  assert.equal(cleanSettings({ buy: true }).buy, true);
  assert.equal(cleanSettings({ services: Array.from({ length: 99 }, (_, i) => i + 1) }).services.length, 40);
});
