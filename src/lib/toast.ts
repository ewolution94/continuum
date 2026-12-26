// Folio's toast, with Undo where a change can be taken back.
import { toast } from '../../vendor/ewo/elements/toaster.js';
import { t } from './i18n.svelte.ts';

// One toast on screen at a time (the user, 2026-11-30: four stacked over the page): a new one sends
// the one before on its way, so Undo always belongs to the latest change. A tick further back is
// taken back on the show's list itself.
const MAX = 1;
const shown: Array<() => void> = [];

function keep(dismiss: () => void) {
  shown.push(dismiss);
  while (shown.length > MAX) shown.shift()?.();
  return dismiss;
}

export function say(message: string, undo?: () => void) {
  return keep(toast(message, undo ? { duration: 5200, action: { label: t('undo'), run: undo } } : { duration: 2600 }));
}

export function oops() {
  return keep(toast(t('toast.error'), { tone: 'bad', duration: 3600 }));
}

/** Something to read and act on: it stays longer. */
export function bad(message: string) {
  return keep(toast(message, { tone: 'bad', duration: 9000 }));
}
