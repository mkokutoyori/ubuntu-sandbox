import { hexToBytes } from '@/crypto/encoding';
import type { QueuedError } from './OpenSslErrorQueue';

const SHORTEST_STRING = 2;

const cryptoError = (code: number, reason: string, line: number, routine = 'hexstr2buf_sep'): QueuedError =>
  ({ code: 0x07800000 + code, library: 'common libcrypto routines', routine, reason, file: '../crypto/o_str.c', line });

const ODD_DIGITS = cryptoError(103, 'odd number of digits', 151);
const ILLEGAL_DIGIT = cryptoError(102, 'illegal hex digit', 157);
const TOO_SMALL = cryptoError(116, 'too small buffer', 163);
const TOO_SHORT = cryptoError(121, 'hex string too short', 192, 'ossl_hexstr2buf_sep');

export type HexadecimalOutcome = { readonly bytes: Uint8Array } | { readonly error: QueuedError };

export function separatedHexadecimal(text: string): HexadecimalOutcome {
  const pairs: string[] = [];
  for (let at = 0; at < text.length;) {
    if (text[at] === ':') { at++; continue; }
    if (at + 1 >= text.length) return { error: ODD_DIGITS };
    const pair = text.slice(at, at + 2);
    if (!/^[0-9a-fA-F]{2}$/.test(pair)) return { error: ILLEGAL_DIGIT };
    pairs.push(pair);
    at += 2;
  }
  return pairs.length > text.length >> 1 ? { error: TOO_SMALL } : { bytes: hexToBytes(pairs.join('').toLowerCase()) };
}

export function hexadecimalString(text: string): HexadecimalOutcome {
  return text.length < SHORTEST_STRING ? { error: TOO_SHORT } : separatedHexadecimal(text);
}
