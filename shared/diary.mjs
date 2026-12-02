// What she's watched, read back: the diary in You (one line per day, show and watch-through), the
// episodes of a line as ranges, and the spreadsheet she downloads. Pure, so the tests can hold it.

const seasonOrder = (s) => (s === 0 ? Infinity : s);

/**
 * Her ticks as diary lines, newest day first: one per day, show and watch-through, its episodes in
 * watching order (specials last).
 * @param {Record<number, Record<number, Record<string, string>>>} ticks ticks[show][run]["s:e"] = day
 * @param {(show: number) => number} [rank] within a day, the larger first (when she last ticked it)
 * @returns {{ day: string, show: number, run: number, eps: [number, number][] }[]}
 */
export function diary(ticks, rank = () => 0) {
  const lines = new Map();
  for (const [show, runs] of Object.entries(ticks ?? {})) {
    for (const [run, days] of Object.entries(runs ?? {})) {
      for (const [k, day] of Object.entries(days ?? {})) {
        const id = `${day}|${show}|${run}`;
        let line = lines.get(id);
        if (!line) lines.set(id, (line = { day, show: Number(show), run: Number(run), eps: [] }));
        const [s, e] = k.split(':').map(Number);
        line.eps.push([s, e]);
      }
    }
  }
  const out = [...lines.values()];
  for (const line of out) line.eps.sort((a, b) => seasonOrder(a[0]) - seasonOrder(b[0]) || a[1] - b[1]);
  return out.sort((a, b) => b.day.localeCompare(a.day) || rank(b.show) - rank(a.show) || a.show - b.show || a.run - b.run);
}

/**
 * Episodes in watching order as ranges per season: [[1, [[1, 3], [5, 5]]], [2, [[1, 2]]]].
 * @param {[number, number][]} eps
 * @returns {[number, [number, number][]][]}
 */
export function ranges(eps) {
  const out = [];
  for (const [s, e] of eps) {
    let season = out.at(-1);
    if (!season || season[0] !== s) out.push((season = [s, []]));
    const last = season[1].at(-1);
    if (last && e === last[1] + 1) last[1] = e;
    else season[1].push([e, e]);
  }
  return out;
}

/**
 * Rows as CSV (RFC 4180): a field with a comma, a quote, a semicolon or a line break is quoted.
 * @param {(string | number | null | undefined)[][]} rows
 */
export function csv(rows) {
  const field = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((row) => row.map(field).join(',')).join('\r\n') + '\r\n';
}
