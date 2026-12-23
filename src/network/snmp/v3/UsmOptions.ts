import type { UsmAuthProtocol, UsmCredentials, UsmPrivProtocol } from './UsmKeys';
import { USM_MIN_PASSPHRASE_LENGTH } from './UsmKeys';
import type { UsmSecurityLevel } from './SnmpV3Message';

const AUTH_LABELS: ReadonlyArray<readonly [string, UsmAuthProtocol]> = Object.freeze([
  ['SHA', 'sha1'], ['SHA-1', 'sha1'], ['SHA1', 'sha1'], ['MD5', 'md5'], ['SHA-224', 'sha224'], ['SHA224', 'sha224'],
  ['SHA-256', 'sha256'], ['SHA256', 'sha256'], ['SHA-384', 'sha384'], ['SHA384', 'sha384'], ['SHA-512', 'sha512'], ['SHA512', 'sha512'],
]);

const PRIV_LABELS: ReadonlyArray<readonly [string, UsmPrivProtocol]> = Object.freeze([
  ['DES', 'des'], ['AES', 'aes128'], ['AES-128', 'aes128'], ['AES128', 'aes128'], ['AES-192', 'aes192'], ['AES192', 'aes192'],
  ['AES-256', 'aes256'], ['AES256', 'aes256'], ['AES-192-C', 'aes192-cisco'], ['AES192C', 'aes192-cisco'],
  ['AES-256-C', 'aes256-cisco'], ['AES256C', 'aes256-cisco'],
]);

function lookup<T>(labels: ReadonlyArray<readonly [string, T]>, text: string): T | null {
  const wanted = text.toUpperCase();
  return labels.find(([label]) => label.startsWith(wanted))?.[1] ?? null;
}

export const authProtocolOf = (text: string): UsmAuthProtocol | null => lookup(AUTH_LABELS, text);
export const privProtocolOf = (text: string): UsmPrivProtocol | null => lookup(PRIV_LABELS, text);

const LEVEL_WORDS: ReadonlyMap<string, UsmSecurityLevel> = new Map([
  ['noauthnopriv', 'no-auth-no-priv'], ['1', 'no-auth-no-priv'], ['noauth', 'no-auth-no-priv'], ['nanp', 'no-auth-no-priv'],
  ['authnopriv', 'auth-no-priv'], ['auth', 'auth-no-priv'], ['2', 'auth-no-priv'], ['anp', 'auth-no-priv'],
  ['authpriv', 'auth-priv'], ['3', 'auth-priv'], ['priv', 'auth-priv'], ['ap', 'auth-priv'],
]);

export const securityLevelOf = (text: string): UsmSecurityLevel | null => LEVEL_WORDS.get(text.toLowerCase()) ?? null;

export function engineIdOfHex(text: string): Uint8Array | null {
  const digits = text.replace(/^0x/i, '');
  if (digits === '' || digits.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(digits)) return null;
  return Uint8Array.from(digits.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

export const PASSPHRASE_TOO_SHORT = `Error: passphrase chosen is below the length requirements of the USM (min=${USM_MIN_PASSPHRASE_LENGTH}).`;

export interface UsmUserDirective {
  readonly name: string;
  readonly engineId: Uint8Array | null;
  readonly credentials: UsmCredentials;
}

export type UsmUserDirectiveParse = { readonly user: UsmUserDirective } | { readonly error: string; readonly tooShort?: boolean };

export function parseCreateUser(words: readonly string[]): UsmUserDirectiveParse {
  const rest = [...words];
  let engineId: Uint8Array | null = null;
  if (rest[0] === '-M') rest.shift();
  if (rest[0] === '-e') {
    engineId = engineIdOfHex(rest[1] ?? '');
    if (engineId === null) return { error: 'invalid EngineID argument to -e' };
    rest.splice(0, 2);
  }
  const [name = '', authWord, authPassphrase = '', privWord, privPassphrase = authPassphrase] = rest;
  if (authWord === undefined) return { user: { name, engineId, credentials: {} } };
  const authProtocol = authProtocolOf(authWord);
  if (authProtocol === null) return { error: 'unknown authProtocol' };
  if (authPassphrase === '-l' || authPassphrase === '-m') return { error: 'keys given with -l or -m are not simulated: write the pass phrase' };
  if (authPassphrase.length < USM_MIN_PASSPHRASE_LENGTH) {
    return { error: 'could not generate the authentication key from the supplied pass phrase.', tooShort: true };
  }
  const auth = { protocol: authProtocol, passphrase: authPassphrase };
  if (privWord === undefined) return { user: { name, engineId, credentials: { auth } } };
  const privProtocol = privProtocolOf(privWord);
  if (privProtocol === null) return { error: 'unknown privProtocol' };
  if (privPassphrase.length < USM_MIN_PASSPHRASE_LENGTH) {
    return { error: 'could not generate the privacy key from the supplied pass phrase.', tooShort: true };
  }
  return { user: { name, engineId, credentials: { auth, priv: { protocol: privProtocol, passphrase: privPassphrase } } } };
}
