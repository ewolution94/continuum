// The morning notification: at most one a day per person, the morning after an episode came out,
// for the shows she follows that aren't quiet, paused or dropped, and only for episodes she hasn't
// ticked. Web Push, the open standard, with our own VAPID keys (the web-push library): Android's
// Chrome, Firefox and the iPhone's installed app all speak it; no Firebase on our side.
//
// A subscription the push service calls gone (404, 410) is dropped.

import * as webpush from 'web-push';
import { dayBefore, episodes, key } from '../shared/progress.mjs';
import { cleanSettings } from '../shared/settings.mjs';

const WORDS = {
  de: { one: (t, se) => [t, `Neue Folge: ${se}`], many: (n, titles) => [`${n} neue Folgen`, titles] },
  en: { one: (t, se) => [t, `New episode: ${se}`], many: (n, titles) => [`${n} new episodes`, titles] },
};

const se = (s, e) => (s === 0 ? `Special ${e}` : `S${s} · E${e}`);

/**
 * @param {{ store: ReturnType<import('./store.mjs').openStore>, catalog: ReturnType<import('./catalog.mjs').createCatalog>,
 *   publicKey?: string, privateKey?: string, subject?: string, origin: string,
 *   sender?: (sub: object, payload: string) => Promise<unknown>, log?: Pick<Console, 'warn'> }} options
 */
export function createPush({ store, catalog, publicKey, privateKey, subject, origin, sender, log = console }) {
  const ready = !!(publicKey && privateKey) || !!sender;
  if (publicKey && privateKey) webpush.setVapidDetails(subject || origin, publicKey, privateKey);
  const send = sender ?? ((sub, payload) => webpush.sendNotification(sub, payload, { TTL: 12 * 3600, urgency: 'normal' }));

  /** What one person would be told about this morning, or undefined. */
  function digest(user, day) {
    const settings = cleanSettings(user.settings);
    if (!settings.push) return undefined;
    const yesterday = dayBefore(day);
    const found = [];
    for (const entry of store.entries(user.id)) {
      if (entry.quiet || entry.state === 'paused' || entry.state === 'dropped') continue;
      const row = entry.show < 0 ? catalog.demoShow(entry.show) : store.show(entry.show);
      if (!row?.data) continue;
      const seen = store.seenIn(user.id, entry.show, entry.run);
      const fresh = episodes(row.data, { specials: settings.specials }).filter((ep) => ep.air === yesterday && !seen.has(key(ep.s, ep.e)));
      if (fresh.length) found.push({ id: entry.show, title: row.data.title, first: fresh[0], count: fresh.length });
    }
    if (!found.length) return undefined;
    const lang = settings.lang === 'en' ? 'en' : 'de';
    const words = WORDS[lang];
    const total = found.reduce((n, f) => n + f.count, 0);
    const [title, body] =
      found.length === 1 && total === 1
        ? words.one(found[0].title, se(found[0].first.s, found[0].first.e))
        : words.many(total, found.map((f) => f.title).join(' · '));
    return { title, body, url: found.length === 1 ? `/show/${found[0].id}` : '/', tag: `continuum-${day}` };
  }

  return {
    ready,
    digest,

    /** Sends this morning's notifications; each person at most once a day. Returns how many went out. */
    async morning(day) {
      if (!ready) return 0;
      let sent = 0;
      for (const userId of store.pushUsers()) {
        const user = store.user(userId);
        if (!user || store.meta(`pushed:${userId}`) === day) continue;
        const message = digest(user, day);
        store.setMeta(`pushed:${userId}`, day);
        if (!message) continue;
        const payload = JSON.stringify(message);
        for (const sub of store.pushes(userId)) {
          try {
            await send({ endpoint: sub.endpoint, keys: sub.keys }, payload);
            sent++;
          } catch (error) {
            const status = error?.statusCode;
            if (status === 404 || status === 410) store.dropPush(sub.endpoint);
            else log.warn(`push to ${new URL(sub.endpoint).host}: ${status ?? error?.message}`);
          }
        }
      }
      return sent;
    },
  };
}
