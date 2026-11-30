// Passkeys in the page: WebAuthn through @simplewebauthn/browser (the server's half is
// server/auth.mjs). The browser offers whatever holds them: Google Password Manager on Android,
// iCloud Keychain on an iPhone, a phone's QR code anywhere else.

import { startAuthentication, startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { ApiError, post } from './api.ts';
import type { Me } from './library.svelte.ts';

export const supported = () => browserSupportsWebAuthn();

/** Why a ceremony ended without a passkey: she cancelled, or something failed. */
export class Cancelled extends Error {}

const cancelled = (error: unknown) => error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError');

function label() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return '';
}

/** Makes a passkey: for a new account (an invite and a name), for a reset link, or one more for her. */
export async function register(input: { invite?: string; name?: string; reset?: string }): Promise<{ me: Me; recovery: string | null }> {
  const { flow, options } = await post<{ flow: string; options: Parameters<typeof startRegistration>[0]['optionsJSON'] }>('/api/auth/register/options', input);
  let response;
  try {
    response = await startRegistration({ optionsJSON: options });
  } catch (error) {
    if (cancelled(error)) throw new Cancelled();
    throw error;
  }
  return post('/api/auth/register/verify', { flow, response, label: label() });
}

/** Signs in with any passkey of this site. */
export async function signIn(): Promise<Me> {
  const { flow, options } = await post<{ flow: string; options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('/api/auth/login/options');
  let response;
  try {
    response = await startAuthentication({ optionsJSON: options });
  } catch (error) {
    if (cancelled(error)) throw new Cancelled();
    throw error;
  }
  const out = await post<{ me: Me }>('/api/auth/login/verify', { flow, response });
  return out.me;
}

export { ApiError };
