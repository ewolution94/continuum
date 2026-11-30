import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayBefore, episodes, progress, upTo } from '../shared/progress.mjs';

const show = (seasons, ended = false) => ({ ended, seasons: seasons.map((eps, i) => ({ n: i, eps })) });
const ep = (n, air) => [n, `E${n}`, air, 45];
// Season 0 holds the specials; 1 and 2 are the show.
const series = show([
  [ep(1, '2024-12-24')],
  [ep(1, '2025-01-01'), ep(2, '2025-01-08'), ep(3, '2025-01-15')],
  [ep(1, '2026-12-01'), ep(2, '2026-12-08')],
]);
const DAY = '2026-11-30';

test('episodes come in order, specials last and only when asked for', () => {
  assert.deepEqual(episodes(series).map((e) => `${e.s}:${e.e}`), ['1:1', '1:2', '1:3', '2:1', '2:2']);
  assert.deepEqual(episodes(series, { specials: true }).map((e) => `${e.s}:${e.e}`).at(-1), '0:1');
});

test('a show nobody has ticked is on Want; one with nothing out yet is Waiting', () => {
  assert.equal(progress(series, new Set(), DAY).list, 'want');
  assert.equal(progress(show([[], [ep(1, '2027-01-01')]]), new Set(), DAY).list, 'waiting');
  assert.equal(progress(show([[], [ep(1, null)]]), new Set(), DAY).list, 'waiting');
});

test('ticks move a show through Watching to Waiting, and Finished once it has ended', () => {
  const p = progress(series, new Set(['1:1']), DAY);
  assert.equal(p.list, 'watching');
  assert.deepEqual([p.next.s, p.next.e], [1, 2]);
  assert.equal(p.left, 2);
  const caught = progress(series, new Set(['1:1', '1:2', '1:3']), DAY);
  assert.equal(caught.list, 'waiting');
  assert.equal(caught.upcoming.air, '2026-12-01');
  const ended = show([[], [ep(1, '2025-01-01')]], true);
  assert.equal(progress(ended, new Set(['1:1']), DAY).list, 'finished');
  // Ended but with an episode still announced: not finished yet.
  assert.equal(progress({ ...series, ended: true }, new Set(['1:1', '1:2', '1:3']), DAY).list, 'waiting');
});

test('paused and dropped are her own, whatever the ticks say', () => {
  assert.equal(progress(series, new Set(['1:1']), DAY, { state: 'paused' }).list, 'paused');
  assert.equal(progress(series, new Set(), DAY, { state: 'dropped' }).list, 'dropped');
});

test('a rewatch with no ticks yet is Watching, not Want', () => {
  assert.equal(progress(series, new Set(), DAY, { run: 1 }).list, 'watching');
});

test('"mark up to here" gives the unticked episodes up to and including the one held', () => {
  assert.deepEqual(upTo(series, new Set(['1:2']), 2, 1), [[1, 1], [1, 3], [2, 1]]);
  assert.deepEqual(upTo(series, new Set(), 9, 9), []);
  // Holding a special reaches the specials even with them hidden.
  assert.deepEqual(upTo(series, new Set(['1:1', '1:2', '1:3', '2:1', '2:2']), 0, 1), [[0, 1]]);
});

test('the day before crosses months and years', () => {
  assert.equal(dayBefore('2026-03-01'), '2026-02-28');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
});
