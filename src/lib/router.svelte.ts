/**
 * Addresses: `/` Up next, `/library`, `/search`, `/me` (stats, settings), `/me/account`, `/show/<id>`,
 * `/i/<code>` an invite, `/reset/<token>` a reset link from the owner, `/owner`, `/privacy`.
 * One document serves them all; moving between them is the History API, so Android's back gesture
 * and the browser's back button close a show page like any other.
 */

export const route = $state({ path: location.pathname, search: location.search, ua: false });

// `ua`: the browser has already animated this step itself (Safari's swipe from the edge slides in a
// picture of the screen before): the page then changes at once, or a show page faded out over that
// picture (the user's "faint showing of the previous show page", 2026-11-30).
addEventListener('popstate', (e) => {
  closeSheets();
  route.ua = !!(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition;
  route.path = location.pathname;
  route.search = location.search;
});

// A sheet open as the address changes closes first (the user, 2026-12-04: iOS's back swipe with
// Settings open left the app frozen). Its tab only hides, so the sheet stayed a modal dialog inside a
// hidden view: unseen, yet everything else inert and the page's scroll locked. Each sheet's onclose
// puts its own state back.
function closeSheets() {
  for (const sheet of document.querySelectorAll<HTMLElement & { open: boolean }>('ewo-sheet')) if (sheet.open) sheet.open = false;
}

/** Opens an address in the page. */
export function go(path: string, { replace = false } = {}) {
  if (path === location.pathname + location.search) return;
  closeSheets();
  if (replace) history.replaceState(history.state, '', path);
  else history.pushState({ inApp: true }, '', path);
  const url = new URL(path, location.origin);
  route.ua = false;
  route.path = url.pathname;
  route.search = url.search;
}

/** Back where the page came from, or to a given address when it was opened directly. */
export function back(fallback = '/') {
  if (history.state?.inApp) history.back();
  else go(fallback, { replace: true });
}

/** For `<a href>` in the app: a plain click stays in the page; a modified one opens a tab. */
export function nav(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const a = (event.currentTarget as HTMLElement).closest('a');
  if (!a || a.target === '_blank' || a.origin !== location.origin) return;
  event.preventDefault();
  go(a.pathname + a.search);
}

export type Tab = 'home' | 'library' | 'search' | 'me';

export function tabOf(path: string): Tab | null {
  if (path === '/') return 'home';
  if (path === '/library') return 'library';
  if (path === '/search') return 'search';
  if (path === '/me' || path === '/me/account') return 'me';
  return null;
}

export const showOf = (path: string) => {
  const m = /^\/show\/(-?\d{1,9})\/?$/.exec(path);
  return m ? Number(m[1]) : null;
};
