import test from 'node:test';
import assert from 'node:assert/strict';
import { csv, diary, ranges } from '../shared/diary.mjs';

test('diary: one line per day, show and watch-through, newest day first', () => {
  const ticks = {
    7: { 0: { '1:2': '2026-11-30', '1:1': '2026-11-30', '0:1': '2026-11-30', '1:3': '2026-12-01' }, 1: { '1:1': '2026-12-01' } },
    9: { 0: { '2:1': '2026-11-30' } },
  };
  const lines = diary(ticks, (id) => (id === 9 ? 2 : 1));
  assert.deepEqual(
    lines.map((l) => [l.day, l.show, l.run, l.eps]),
    [
      ['2026-12-01', 7, 0, [[1, 3]]],
      ['2026-12-01', 7, 1, [[1, 1]]],
      ['2026-11-30', 9, 0, [[2, 1]]],
      ['2026-11-30', 7, 0, [[1, 1], [1, 2], [0, 1]]],
    ],
  );
  assert.deepEqual(diary({}), []);
  assert.deepEqual(diary(undefined), []);
});

test('ranges: runs per season', () => {
  assert.deepEqual(ranges([[1, 1], [1, 2], [1, 3], [1, 5], [2, 1], [2, 2]]), [
    [1, [[1, 3], [5, 5]]],
    [2, [[1, 2]]],
  ]);
  assert.deepEqual(ranges([[3, 4]]), [[3, [[4, 4]]]]);
  assert.deepEqual(ranges([]), []);
});

test('csv: quotes what needs it', () => {
  assert.equal(csv([['a', 1, null], ['Kill, Bill', 'say "hi"', 'x;y']]), 'a,1,\r\n"Kill, Bill","say ""hi""","x;y"\r\n');
  assert.equal(csv([['two\nlines']]), '"two\nlines"\r\n');
});
