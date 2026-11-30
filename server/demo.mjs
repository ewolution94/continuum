// The demo catalogue: fourteen made-up shows (the ones from the sketches, plans/continuum/looks.html),
// served until TMDB's token is set, and always for their own ids. Their ids are negative, so they can
// never meet a real TMDB id. Air dates move with the calendar: each season keeps its distance from
// today that it had on 2026-11-30, so the demo always has something airing next week.
//
// They have no poster files: `art` tells the page how to draw one (src/lib/poster.ts).

const BANKS = {
  ferry: [['Last', 'Second', 'Cold', 'Open', 'Quiet', 'Low', 'Far', 'Black'], ['Crossing', 'Harbour', 'Manifest', 'Lantern', 'Ballast', 'Wake', 'Tide', 'Signal', 'Deck', 'Berth', 'Foghorn', 'Passenger']],
  lind: [['White', 'Frozen', 'Silent', 'Long', 'Dark', 'First', 'Hidden'], ['Lake', 'Ice', 'Winter', 'Witness', 'Cabin', 'Snowfall', 'Pines', 'Thaw', 'Ridge', 'Shore']],
  salt: [['Mandatory', 'Casual', 'Annual', 'Emergency', 'Hybrid', 'Surprise', 'Secret'], ['Meeting', 'Friday', 'Audit', 'Offsite', 'Birthday', 'Printer', 'Lunch', 'Review', 'Party', 'Memo']],
  moor: [['Grey', 'Wet', 'Burnt', 'Old', 'Hollow', 'Drowned', 'Lost'], ['Bog', 'Peat', 'Bell', 'Village', 'Path', 'Chapel', 'Well', 'Lantern', 'Mist']],
  orbit: [['Zero', 'Silent', 'Final', 'Inner', 'Far', 'Binary', 'Cold'], ['Orbit', 'Signal', 'Burn', 'Station', 'Drift', 'Horizon', 'Launch', 'Eclipse', 'Relay', 'Dock']],
  brig: [['Family', 'Late', 'Full', 'Open', 'Burnt', 'Raw', 'Second'], ['Service', 'Kitchen', 'Menu', 'Pass', 'Shift', 'Prep', 'Stock', 'Table', 'Ticket', 'Brunch']],
  kings: [['Paper', 'Gilded', 'Last', 'Young', 'Crowned', 'Exiled', 'Red'], ['Crown', 'Court', 'Heir', 'Ledger', 'Treaty', 'Winter', 'Press', 'Seal', 'Throne']],
  hollow: [['Hollow', 'Ember', 'Green', 'Silver', 'Thorned', 'Waking', 'Long'], ['Moon', 'Wood', 'King', 'Gate', 'Song', 'Harvest', 'Root', 'Crown', 'Dark']],
};

/** TMDB's provider ids for Germany, so a demo show filters like a real one. */
export const DEMO_PROVIDERS = {
  netflix: { id: 8, name: 'Netflix' },
  prime: { id: 9, name: 'Amazon Prime Video' },
  disney: { id: 337, name: 'Disney Plus' },
  apple: { id: 350, name: 'Apple TV+' },
  ard: { id: 219, name: 'ARD Mediathek' },
  zdf: { id: 537, name: 'ZDF' },
};

// [id, title, original, genre, provider, free, year, runtime, palette, ui, motif, font, bank, ended, overview, seasons[[episodes, first air, days between]]]
const SHOWS = [
  [-1, 'Night Ferry', 'Night Ferry', 'Thriller', 'netflix', 0, 2024, 52, ['#0f4256', '#f4a259', '#06141c'], '#f4a259', 'ferry', 'archivo', 'ferry', 0, 'Eine Ingenieurin auf der Nachtfähre von Kiel nach Oslo findet einen Passagier, der auf keiner Liste steht.', [[8, '2024-09-12', 0], [8, '2026-11-06', 7]]],
  [-2, 'Lindqvist', 'Lindqvist', 'Krimi', 'ard', 1, 2022, 88, ['#1b2a4a', '#d8342c', '#eef2f7'], '#ff6f61', 'snow', 'fraunces', 'lind', 0, 'Eine Kommissarin in einer Kleinstadt am See in Värmland, ein gefrorener Fall alle zwei Folgen.', [[6, '2022-01-09', 7], [6, '2024-01-07', 7], [8, '2026-10-11', 7]]],
  [-3, 'Das Salzbüro', 'The Salt Office', 'Komödie', 'prime', 0, 2025, 24, ['#ffd23f', '#1d1d1f', '#ff6b35'], '#ffc81a', 'office', 'geist', 'salt', 0, 'Elf Leute führen die Regionalstelle einer Salzfirma, an deren Gründung sich niemand erinnert.', [[10, '2025-05-02', 0]]],
  [-4, 'Moor', 'Moorland', 'Mystery', 'zdf', 1, 2026, 45, ['#3b2a4d', '#c58fd6', '#efe6f5'], '#c58fd6', 'moor', 'fraunces', 'moor', 0, 'Ein Dorf am Rand des Teufelsmoors, und eine Glocke, die läutet, wenn niemand zieht.', [[6, '2026-11-15', 7]]],
  [-5, 'Orbitals', 'Orbitals', 'Science-Fiction', 'apple', 0, 2023, 58, ['#0b1026', '#7cc6ff', '#ffcf7a'], '#7cc6ff', 'planet', 'geist', 'orbit', 0, 'Vier Crews auf einer Ringstation, und die achtzehn Minuten, die eine Nachricht nach Hause braucht.', [[10, '2023-06-01', 7], [10, '2025-04-04', 7], [10, '2027-01-14', 7]]],
  [-6, 'Die Brigade', 'Brigade', 'Drama', 'disney', 0, 2023, 33, ['#1c1412', '#ff5a1f', '#ffd166'], '#ff7a3d', 'flame', 'archivo', 'brig', 0, 'Ein Sternekoch führt im letzten Jahr eines Duisburger Stahlwerks dessen Kantine.', [[8, '2023-06-20', 0], [10, '2024-06-20', 0], [10, '2025-06-25', 0], [10, '2026-06-24', 0]]],
  [-7, 'Papierkönige', 'Paper Kings', 'Historiendrama', 'netflix', 0, 2021, 61, ['#173d2f', '#e7c56b', '#f4efe1'], '#e7c56b', 'crown', 'fraunces', 'kings', 1, 'Zwei Druckerfamilien kämpfen um die Zeitungen im Leipzig der 1890er.', [[8, '2021-03-01', 0], [8, '2023-03-01', 0]]],
  [-8, 'Hollow Season', 'Hollow Season', 'Fantasy', 'prime', 0, 2026, 55, ['#2a1e5c', '#ff9f6b', '#ffd9a8'], '#ff9f6b', 'mount', 'fraunces', 'hollow', 0, 'Die Ernte bleibt aus in einem Königreich, dessen Mond hohl geworden ist.', [[9, '2026-09-03', 0]]],
  [-9, 'Kaltfront', 'Cold Front', 'Thriller', 'ard', 1, 2025, 44, ['#20324a', '#3d8bd9', '#f3f6fa'], '#6fb3ff', 'snow', 'archivo', 'lind', 0, 'Ein Hamburger Meteorologe sagt einen Sturm voraus, den die Stadt lieber ignoriert.', [[6, '2025-10-05', 7]]],
  [-10, 'Die Zweitbesetzung', 'The Understudy', 'Drama', 'prime', 0, 2024, 47, ['#7a1326', '#f2c14e', '#160406'], '#f2c14e', 'curtain', 'fraunces', 'kings', 0, 'Am Abend, an dem die Hauptdarstellerin geht, erfährt die Zweitbesetzung, warum.', [[8, '2024-02-09', 0], [8, '2025-11-14', 0]]],
  [-11, 'Signal Lost', 'Signal Lost', 'Science-Fiction', 'netflix', 0, 2025, 49, ['#06231c', '#4fe3a5', '#d8fff0'], '#4fe3a5', 'planet', 'archivo', 'orbit', 0, 'Ein Vermessungsschiff antwortet nicht mehr, und seine letzte Nachricht ist ein Wiegenlied.', [[8, '2025-08-21', 0]]],
  [-12, 'Wildwald', 'Wildwood', 'Familie', 'disney', 0, 2022, 28, ['#183a1f', '#f6c445', '#e6f2d8'], '#8fd16a', 'mount', 'geist', 'hollow', 0, 'Drei Geschwister und ein Wald, der sich jede Nacht neu ordnet.', [[10, '2022-04-01', 0], [10, '2023-04-07', 0], [10, '2024-04-05', 0]]],
  [-13, 'Neon-Schrebergarten', 'Neon Allotment', 'Komödie', 'apple', 0, 2026, 26, ['#ff4f8b', '#1a1a2e', '#fff1f6'], '#ff4f8b', 'office', 'geist', 'salt', 0, 'Ein Kleingartenverein in Leipzig-Plagwitz zieht in den Krieg um einen leuchtenden Kürbis.', [[8, '2026-07-10', 7]]],
  [-14, 'Tidewater', 'Tidewater', 'Krimi', 'netflix', 0, 2024, 50, ['#12343b', '#e8d9a8', '#081c20'], '#e8c76a', 'ferry', 'fraunces', 'ferry', 0, 'Auf Föhr werden Tote angespült, immer bei Ebbe, immer an einem Sonntag.', [[6, '2024-05-16', 0], [6, '2025-05-15', 0]]],
];

const hash = (s) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 2147483646) + 1;
};
const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const BASE = Date.UTC(2026, 10, 30);
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

function titles(bank, n, r) {
  const [A, N] = BANKS[bank];
  const out = new Set();
  let guard = 0;
  while (out.size < n && guard++ < 800) {
    const a = A[Math.floor(r() * A.length)];
    const b = N[Math.floor(r() * N.length)];
    const c = N[Math.floor(r() * N.length)];
    const p = r();
    out.add(p < 0.4 ? `The ${a} ${b}` : p < 0.7 ? `${a} ${b}` : p < 0.85 ? b : b !== c ? `${b} and ${c}` : `The ${b}`);
  }
  return [...out];
}

/** Today at UTC midnight, in ms; injectable for tests. */
const todayUtc = (now) => {
  const d = new Date(now);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

/**
 * One demo show in the catalogue's shape, its air dates moved to today.
 * @param {number} id
 * @param {number} [now]
 */
export function demoShow(id, now = Date.now()) {
  const row = SHOWS.find((s) => s[0] === id);
  if (!row) return undefined;
  const [, title, original, genre, provider, free, year, runtime, pal, ui, motif, font, bank, ended, overview, seasons] = row;
  const shift = todayUtc(now) - BASE;
  const r = rng(hash(String(id)));
  const total = seasons.reduce((a, [n]) => a + n, 0);
  const names = titles(bank, total, r);
  let t = 0;
  const data = {
    id,
    title,
    original,
    year,
    ended: !!ended,
    genres: [genre],
    overview,
    poster: null,
    backdrop: null,
    art: { motif, pal, ui, font },
    runtime,
    seasons: seasons.map(([n, first, gap], i) => {
      const start = Date.parse(`${first}T00:00:00Z`) + shift;
      return {
        n: i + 1,
        eps: Array.from({ length: n }, (_, e) => [e + 1, names[t++] ?? `Episode ${e + 1}`, iso(start + gap * e * DAY), Math.max(20, runtime + Math.round((r() - 0.5) * 8))]),
      };
    }),
    ids: { tmdb: null, imdb: null, tvdb: null },
    demo: true,
  };
  const p = DEMO_PROVIDERS[provider];
  const providers = { link: null, flat: free ? [] : [{ ...p, logo: null }], free: free ? [{ ...p, logo: null }] : [], ads: [], rent: [], buy: [] };
  return { data, providers };
}

export const DEMO_IDS = SHOWS.map((s) => s[0]);

const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss');

/** Search the demo shows by either title, genre or service, like TMDB's search would by title. */
export function demoSearch(query, now = Date.now()) {
  const q = fold(query).trim();
  if (!q) return [];
  return SHOWS.filter(([, title, original, genre, provider]) => [title, original, genre, DEMO_PROVIDERS[provider].name].some((x) => fold(x).includes(q))).map((s) => demoCard(s[0], now));
}

/** A search result: what a card in the results needs. */
export function demoCard(id, now = Date.now()) {
  const { data, providers } = demoShow(id, now);
  return { id, title: data.title, original: data.original, year: data.year, poster: null, art: data.art, overview: data.overview, genres: data.genres, providers };
}

/** Shows like this one: the others of its genre first, then a few more. */
export function demoSimilar(id, now = Date.now()) {
  const me = SHOWS.find((s) => s[0] === id);
  if (!me) return [];
  return SHOWS.filter((s) => s[0] !== id)
    .sort((a, b) => Number(b[3] === me[3]) - Number(a[3] === me[3]) || a[0] - b[0])
    .slice(0, 6)
    .map((s) => demoCard(s[0], now));
}

/** The services the demo knows, for the settings' picker. */
export const demoProviderList = () => Object.values(DEMO_PROVIDERS).map((p) => ({ ...p, logo: null }));
