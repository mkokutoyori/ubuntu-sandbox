import { hexToBytes } from '@/crypto/encoding';
import { CLIENT_COOKIE_LENGTH, SERVER_COOKIE_LENGTH } from '@/network/dns/cookie/DnsCookie';
import { cookieOf } from '@/network/dns/wire/EdnsOptRecord';
import type { DnsMessage } from '@/network/dns/wire/DnsMessage';

export type CookieVerdict = 'good' | 'echoed' | 'bad';

export interface CookieReading {
  readonly verdict: CookieVerdict | null;
  readonly warnings: readonly string[];
  readonly received: Uint8Array | null;
  readonly nextCookie: Uint8Array | null;
}

export interface DigCookieSetting {
  readonly send: boolean;
  readonly hex: string | null;
  readonly retryBadCookie: boolean;
  readonly showBadCookie: boolean;
}

export const DEFAULT_COOKIE_SETTING: DigCookieSetting = { send: true, hex: null, retryBadCookie: true, showBadCookie: false };

const HEX_DIGITS = /^([0-9a-fA-F]{2})*$/;

export function parseCookieHex(text: string): Uint8Array | null {
  return HEX_DIGITS.test(text) && text.length > 0 ? hexToBytes(text) : null;
}

export function readCookie(message: DnsMessage, sent: Uint8Array): CookieReading {
  const received = cookieOf(message);
  if (received === null) return { verdict: null, warnings: [], received: null, nextCookie: null };
  if (sent.length >= CLIENT_COOKIE_LENGTH && received.length >= CLIENT_COOKIE_LENGTH) {
    const matches = sent.subarray(0, CLIENT_COOKIE_LENGTH).every((byte, index) => byte === received[index]);
    if (matches) {
      return { verdict: received.length >= SERVER_COOKIE_LENGTH ? 'good' : 'echoed', warnings: [], received, nextCookie: received };
    }
    return { verdict: 'bad', warnings: [';; Warning: Client COOKIE mismatch'], received, nextCookie: null };
  }
  return { verdict: 'bad', warnings: [';; Warning: COOKIE bad token (too short)'], received, nextCookie: null };
}

export function cookieLine(reading: CookieReading): string | null {
  if (reading.received === null) return null;
  const hex = [...reading.received].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `; COOKIE: ${hex}${reading.verdict === null ? '' : ` (${reading.verdict})`}`;
}
