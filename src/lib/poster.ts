// Posters drawn from a few motifs, for the demo shows and for any show TMDB has no poster for
// (look A's sketch, plans/continuum/looks.html). A string of SVG, put in the page with {@html}: every
// value in it comes from here or is escaped.

import type { Art, Show } from './library.svelte.ts';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const hash = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 2147483646) + 1;
};
const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const hexA = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (a: number[]) => '#' + a.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
export const mix = (a: string, b: string, t: number) => {
  const x = hexA(a);
  const y = hexA(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
};
export const shade = (h: string, t: number) => (t < 0 ? mix(h, '#000000', -t) : mix(h, '#ffffff', t));

type Motif = (g: string, a: string, k: string, r: () => number, id: string) => [string, string];

// prettier-ignore
const MOTIFS: Record<string, Motif> = {
  ferry(g, a, k, r, id) {
    let s = `<defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${k}"/><stop offset=".62" stop-color="${g}"/></linearGradient></defs><rect width="200" height="300" fill="url(#${id}s)"/><circle cx="148" cy="72" r="20" fill="${a}" opacity=".92"/><circle cx="141" cy="66" r="20" fill="${k}" opacity=".35"/>`;
    s += `<rect y="186" width="200" height="114" fill="${shade(k, -.2)}"/>`;
    for (let i = 0; i < 16; i++) s += `<rect x="${(r() * 190).toFixed(0)}" y="${(194 + r() * 100).toFixed(0)}" width="${(8 + r() * 36).toFixed(0)}" height="1.4" fill="${a}" opacity="${(.12 + r() * .3).toFixed(2)}"/>`;
    s += `<path d="M26 174h148l-14 18H42z" fill="${shade(k, -.4)}"/><rect x="56" y="154" width="90" height="20" fill="${shade(k, -.3)}"/><rect x="74" y="141" width="50" height="13" fill="${shade(k, -.3)}"/><rect x="103" y="126" width="10" height="15" fill="${a}" opacity=".9"/>`;
    for (let i = 0; i < 10; i++) s += `<rect x="${60 + i * 8.4}" y="160" width="4" height="4" fill="${a}"/><rect x="${60 + i * 8.4}" y="${198 + r() * 6}" width="3" height="${8 + r() * 10}" fill="${a}" opacity=".22"/>`;
    return [s, a];
  },
  snow(g, a, k, r, id) {
    let s = `<rect width="200" height="300" fill="${g}"/>`;
    for (let i = 0; i < 26; i++) s += `<circle cx="${(r() * 200).toFixed(0)}" cy="${(r() * 150).toFixed(0)}" r="${(.5 + r()).toFixed(1)}" fill="${k}" opacity="${(.3 + r() * .6).toFixed(2)}"/>`;
    s += `<circle cx="52" cy="62" r="15" fill="${k}" opacity=".9"/><path d="M0 214Q60 180 120 204T200 192V300H0z" fill="${k}"/><path d="M0 236Q80 214 200 232V300H0z" fill="${shade(k, -.08)}"/>`;
    const tree = (x: number, y: number, h: number) => `<path d="M${x} ${y - h}l${h * .32} ${h * .55}h-${h * .14}l${h * .26} ${h * .45}h-${h * .88}l${h * .26}-${h * .45}h-${h * .14}z" fill="${shade(g, -.35)}"/>`;
    for (let i = 0; i < 9; i++) { const x = 8 + i * 22 + r() * 10, h = 40 + r() * 34; s += tree(x, 206 - (i % 3) * 3, h); }
    s += `<rect x="118" y="182" width="36" height="24" fill="${a}"/><path d="M113 184l23-16 23 16z" fill="${shade(a, -.35)}"/><rect x="129" y="190" width="8" height="8" fill="#ffd27a"/>`;
    return [s, g];
  },
  office(g, a, k, r) {
    let s = `<rect width="200" height="300" fill="${g}"/><rect y="190" width="200" height="9" fill="${a}"/>`;
    [[28, 7], [78, 11], [128, 5]].forEach(([x, n]) => { for (let i = 0; i < n; i++) s += `<rect x="${x + (r() - .5) * 6}" y="${183 - i * 7}" width="44" height="6" fill="#fff" stroke="${a}" stroke-width="1" transform="rotate(${((r() - .5) * 6).toFixed(1)} ${x + 22} ${186 - i * 7})"/>`; });
    s += `<path d="M168 190l-16-74 22-26" fill="none" stroke="${a}" stroke-width="5" stroke-linecap="round"/><path d="M172 82l30 16-14 20z" fill="${k}"/><path d="M188 112l-60 78h72z" fill="#fff" opacity=".28"/><circle cx="60" cy="70" r="26" fill="#fff" opacity=".35"/>`;
    return [s, a];
  },
  moor(g, a, k, r, id) {
    let s = `<defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${g}"/><stop offset="1" stop-color="${mix(g, a, .45)}"/></linearGradient></defs><rect width="200" height="300" fill="url(#${id}s)"/><circle cx="142" cy="70" r="17" fill="${k}" opacity=".85"/>`;
    s += `<path d="M0 170Q50 146 100 162T200 150V300H0z" fill="${mix(g, a, .32)}"/><rect x="52" y="140" width="9" height="22" fill="${shade(g, -.3)}"/><path d="M49 141l7.5-12 7.5 12z" fill="${shade(g, -.3)}"/>`;
    s += `<rect y="182" width="200" height="24" fill="${k}" opacity=".3"/><path d="M0 206Q70 186 130 202T200 196V300H0z" fill="${shade(mix(g, a, .2), -.15)}"/><path d="M0 240Q90 220 200 236V300H0z" fill="${shade(g, -.35)}"/>`;
    for (let i = 0; i < 40; i++) s += `<circle cx="${(r() * 200).toFixed(0)}" cy="${(212 + r() * 80).toFixed(0)}" r="${(1 + r() * 1.5).toFixed(1)}" fill="${a}" opacity="${(.4 + r() * .5).toFixed(2)}"/>`;
    s += `<rect x="118" y="196" width="4" height="12" rx="2" fill="${shade(g, -.5)}"/><circle cx="120" cy="193" r="3" fill="${shade(g, -.5)}"/>`;
    return [s, k];
  },
  planet(g, a, k, r, id) {
    let s = `<defs><radialGradient id="${id}p" cx=".35" cy=".32" r=".8"><stop offset="0" stop-color="${shade(a, .35)}"/><stop offset=".55" stop-color="${a}"/><stop offset="1" stop-color="${shade(a, -.6)}"/></radialGradient></defs><rect width="200" height="300" fill="${g}"/>`;
    for (let i = 0; i < 46; i++) s += `<circle cx="${(r() * 200).toFixed(0)}" cy="${(r() * 300).toFixed(0)}" r="${(.4 + r() * .9).toFixed(1)}" fill="#fff" opacity="${(.25 + r() * .7).toFixed(2)}"/>`;
    s += `<g transform="rotate(-14 100 128)"><path d="M4 128A96 17 0 0 1 196 128" fill="none" stroke="${k}" stroke-width="4" opacity=".75"/></g><circle cx="100" cy="128" r="60" fill="url(#${id}p)"/><g transform="rotate(-14 100 128)"><path d="M4 128A96 17 0 0 0 196 128" fill="none" stroke="${k}" stroke-width="4.5"/></g><circle cx="164" cy="56" r="7" fill="${k}"/>`;
    return [s, '#ffffff'];
  },
  flame(g, a, k, r) {
    let s = `<rect width="200" height="300" fill="${g}"/>`;
    for (let y = 0; y < 10; y++) for (let x = 0; x < 6; x++) s += `<rect x="${x * 34 + (y % 2) * 17 - 8}" y="${y * 20}" width="32" height="18" fill="#fff" opacity=".045"/>`;
    s += `<rect y="210" width="200" height="90" fill="${shade(g, -.35)}"/><rect y="210" width="200" height="2" fill="${k}" opacity=".35"/>`;
    s += `<path d="M100 58C132 98 152 130 142 170C136 196 117 208 100 208C83 208 64 196 58 172C50 140 76 120 84 94C92 118 97 128 105 132C101 110 96 84 100 58z" fill="${a}"/><path d="M100 120C116 142 124 162 118 182C114 196 107 202 100 202C92 202 84 196 82 184C79 168 90 154 94 140C97 152 101 156 104 158C103 146 99 134 100 120z" fill="${k}"/>`;
    s += `<ellipse cx="100" cy="210" rx="62" ry="9" fill="${shade(g, -.6)}"/><rect x="160" y="206" width="38" height="6" rx="3" fill="${shade(g, -.6)}"/>`;
    return [s, k];
  },
  crown(g, a, k, r) {
    let s = `<rect width="200" height="300" fill="${g}"/>`;
    for (let i = 0; i < 5; i++) s += `<rect x="${12 + i * 38}" y="20" width="30" height="260" fill="${k}" opacity=".05"/>`;
    s += `<ellipse cx="100" cy="196" rx="70" ry="10" fill="${shade(g, -.45)}"/><path d="M38 182V104l31 36 31-58 31 58 31-36v78z" fill="${k}"/><path d="M38 104l31 36v42H38zM100 82l31 58v42h-31z" fill="${shade(k, -.14)}"/><rect x="38" y="166" width="124" height="18" fill="${a}"/>`;
    [56, 100, 144].forEach(x => { s += `<circle cx="${x}" cy="175" r="4.5" fill="${g}"/>`; });
    return [s, a];
  },
  mount(g, a, k, r, id) {
    let s = `<defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${g}"/><stop offset="1" stop-color="${a}"/></linearGradient></defs><rect width="200" height="300" fill="url(#${id}s)"/>`;
    s += `<circle cx="100" cy="96" r="36" fill="${k}"/><circle cx="104" cy="94" r="23" fill="${mix(g, a, .35)}"/>`;
    s += `<path d="M0 200L40 150L70 176L112 120L150 170L176 146L200 168V300H0z" fill="${mix(g, a, .5)}"/><path d="M0 230L52 182L92 214L136 168L200 222V300H0z" fill="${shade(mix(g, a, .2), -.25)}"/><path d="M0 262Q100 236 200 258V300H0z" fill="${shade(g, -.5)}"/>`;
    s += `<path d="M30 262V200M30 214l-14-14M30 226l16-18M30 206l10-12" stroke="${shade(g, -.6)}" stroke-width="5" stroke-linecap="round" fill="none"/>`;
    return [s, k];
  },
  curtain(g, a, k, r) {
    let s = `<rect width="200" height="300" fill="${k}"/><path d="M100 30L40 240H160z" fill="${a}" opacity=".18"/><ellipse cx="100" cy="242" rx="56" ry="10" fill="${a}" opacity=".45"/>`;
    s += `<rect x="94" y="206" width="12" height="34" rx="5" fill="${k}"/><circle cx="100" cy="200" r="7" fill="${k}"/>`;
    for (let i = 0; i < 5; i++) s += `<path d="M${i * 12} 0h12v${300 - i * 30}q-6 10-12 0z" fill="${i % 2 ? shade(g, -.25) : g}"/><path d="M${200 - i * 12} 0h-12v${300 - i * 30}q6 10 12 0z" fill="${i % 2 ? shade(g, -.25) : g}"/>`;
    s += `<rect width="200" height="22" fill="${shade(g, -.15)}"/>`;
    for (let i = 0; i < 10; i++) s += `<circle cx="${10 + i * 20}" cy="22" r="10" fill="${shade(g, -.15)}"/>`;
    return [s, a];
  },
};

/** The poster fonts: Archivo condensed, Fraunces italic, Geist. */
export const FONTS: Record<string, string> = {
  archivo: "font-family:'Archivo Variable',Archivo,sans-serif;font-stretch:68%;font-weight:900",
  fraunces: "font-family:'Fraunces Variable',Fraunces,serif;font-weight:700;font-style:italic",
  geist: 'font-family:Geist,sans-serif;font-weight:700;letter-spacing:-.03em',
};

/** Night palettes for a show without art of its own: ground, accent, light. */
const PALETTES: [string, string, string][] = [
  ['#1d2b4a', '#f4a259', '#f7e3c4'],
  ['#3b1f2b', '#e8576e', '#f6d2c6'],
  ['#13302c', '#5cc8a8', '#e6f2d8'],
  ['#2a2140', '#a68cff', '#ece4ff'],
  ['#3a2a12', '#f0c04a', '#fbefcf'],
  ['#102a3a', '#4fb3e8', '#d9f0fb'],
  ['#2d1a12', '#e0703a', '#f8dccb'],
  ['#1f2a1a', '#9ccf58', '#eef6dc'],
];
const MOTIF_NAMES = Object.keys(MOTIFS);
const FONT_NAMES = ['archivo', 'fraunces', 'geist'];

/** A show's art: its own (the demo shows), else one picked from its id, the same every time. */
export function artOf(show: { id: number; art?: Art | null }): NonNullable<Art> {
  if (show.art) return show.art;
  const h = hash(String(show.id));
  const pal = PALETTES[h % PALETTES.length];
  return { motif: MOTIF_NAMES[(h >> 3) % MOTIF_NAMES.length], pal, ui: pal[1], font: FONT_NAMES[(h >> 7) % FONT_NAMES.length] };
}

let pid = 0;

/** The drawn poster, with the title on it unless `titled` is false. */
export function poster(show: Pick<Show, 'id' | 'title'> & { art?: Art | null }, { titled = true } = {}): string {
  const art = artOf(show);
  const id = 'p' + ++pid;
  const r = rng(hash(String(show.id)));
  const [g, a, k] = art.pal;
  const [body, tc] = (MOTIFS[art.motif] ?? MOTIFS.curtain)(g, a, k, r, id);
  const words = show.title.split(' ');
  const lines = show.title.length > 10 && words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [show.title];
  const fs = art.font === 'archivo' ? 40 : lines.length > 1 ? 28 : 32;
  const y0 = 274 - (lines.length - 1) * fs * 0.92;
  const title = titled
    ? `<g style="${FONTS[art.font] ?? FONTS.geist}" font-size="${fs}" fill="${tc}" text-anchor="middle">${lines
        .map((l, i) => `<text x="100" y="${(y0 + i * fs * 0.92).toFixed(1)}"${art.font === 'archivo' ? ' style="text-transform:uppercase"' : ''}>${esc(l)}</text>`)
        .join('')}</g>`
    : '';
  return `<svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${body}${title}</svg>`;
}
