// The server's API (server/api.mjs). Every call is same-origin JSON; a POST says so in its
// content-type, which the server insists on (a form on another site can't send it).

import { locale } from './i18n.svelte.ts';

/** A catalogue address in the page's language (titles, summaries, genres: German without it). */
export const inLang = (path: string) => `${path}${path.includes('?') ? '&' : '?'}lang=${locale()}`;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function answer<T>(res: Response): Promise<T> {
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  let message = res.statusText;
  try {
    message = (await res.json()).error ?? message;
  } catch {}
  throw new ApiError(res.status, message);
}

export async function get<T>(path: string, init: RequestInit = {}): Promise<T> {
  return answer<T>(await fetch(path, { credentials: 'same-origin', ...init }));
}

export async function post<T>(path: string, body: unknown = {}, init: RequestInit = {}): Promise<T> {
  return answer<T>(
    await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...init,
    }),
  );
}

/** A TMDB picture through our own cache (server.mjs: /img/<size>/<file>). */
export const img = (path: string | null | undefined, size: 'w92' | 'w185' | 'w342' | 'w500' | 'w780' = 'w342') =>
  path ? `/img/${size}/${path.replace(/^\//, '')}` : null;
