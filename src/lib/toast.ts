// Folio's toast, with Undo where a change can be taken back.
import { toast } from '../../vendor/ewo/elements/toaster.js';
import { t } from './i18n.svelte.ts';

export function say(message: string, undo?: () => void) {
  return toast(message, undo ? { duration: 5200, action: { label: t('undo'), run: undo } } : { duration: 2600 });
}

export function oops() {
  return toast(t('toast.error'), { tone: 'bad', duration: 3600 });
}
