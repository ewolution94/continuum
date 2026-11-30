// The icons, as SVG strings for {@html}: 24 px, round caps, currentColor.
const ic = (d: string, sw = 2) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const I = {
  check: ic('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 2.4),
  back: ic('<path d="M15 5l-7 7 7 7"/>', 2.2),
  left: ic('<path d="M19 12H5M11 6l-6 6 6 6"/>', 2.2),
  right: ic('<path d="M5 12h14M13 6l6 6-6 6"/>', 2.2),
  view: ic('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  rows: ic('<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" stroke-width="3"/>'),
  filter: ic('<path d="M4 6.5h16M7 12h10M10 17.5h4"/>'),
  chevron: ic('<path d="M9 6l6 6-6 6"/>', 2.2),
  search: ic('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  plus: ic('<path d="M12 5v14M5 12h14"/>', 2.4),
  clock: ic('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  stack: ic('<rect x="5" y="7.5" width="14" height="13" rx="2.5"/><path d="M7.5 4.5h9"/>'),
  grid: ic('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  me: ic('<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>'),
  more: ic('<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>'),
  star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3.2l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.5l6-.8z"/></svg>',
  bell: ic('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  bellOff: ic('<path d="M8.5 5.2A6 6 0 0 1 18 11v4M6 11v5.5l-1.5 2H17"/><path d="M10 20.5a2 2 0 0 0 4 0M3.5 3.5l17 17"/>'),
  pause: ic('<path d="M9 6v12M15 6v12"/>', 2.4),
  play: ic('<path d="M8 5.5v13l10-6.5z"/>'),
  x: ic('<path d="M6 6l12 12M18 6L6 18"/>', 2.2),
  trash: ic('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>'),
  again: ic('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.7h3.7"/>'),
  key: ic('<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>'),
  link: ic('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  cal: ic('<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M9 3.5v4M15 3.5v4"/>'),
  tv: ic('<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M9 3l3 3 3-3"/>'),
};

/** The round tick of an episode. */
export const CK = '<svg viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="13"/><path d="M9 15.5l4 4 8-8.5"/></svg>';

/** An icon in a Folio button's start slot. */
export const slot = (svg: string) => svg.replace('<svg', '<svg slot="start"');
