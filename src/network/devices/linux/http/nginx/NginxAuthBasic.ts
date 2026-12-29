import { openFailure, type NginxFileSource } from './NginxConfig';
import { verifyCrypt } from '@/crypto/passwords';
import { sha1 } from '@/crypto/hash';
import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from '@/crypto/encoding';
import { unknownNginxVariable } from './NginxVariables';

export interface NginxAuthDirective {
  readonly name: string;
  readonly args: readonly string[];
}

export interface NginxAuthBasicSettings {
  readonly realm: string | null;
  readonly userFile: string | null;
}

export const NGINX_AUTH_BASIC_DIRECTIVES: ReadonlySet<string> = new Set(['auth_basic', 'auth_basic_user_file']);

export const DEFAULT_AUTH_BASIC_SETTINGS: NginxAuthBasicSettings = Object.freeze({ realm: null, userFile: null });

const ALLOWED_PARENTS: readonly string[] = ['http', 'server', 'location', 'limit_except'];

export function checkAuthBasicDirective(
  name: string, args: readonly string[], siblings: readonly NginxAuthDirective[], parent: string | null,
): string | null {
  if (parent === null || !ALLOWED_PARENTS.includes(parent)) return `"${name}" directive is not allowed here`;
  if (args.length !== 1) return `invalid number of arguments in "${name}" directive`;
  if (siblings.some((d) => d.name === name)) return `"${name}" directive is duplicate`;
  const unknown = unknownNginxVariable(args[0]);
  return unknown === null ? null : `unknown "${unknown}" variable`;
}

export function resolveAuthBasicSettings(
  parent: NginxAuthBasicSettings, block: readonly NginxAuthDirective[],
): NginxAuthBasicSettings {
  let realm = parent.realm;
  let userFile = parent.userFile;
  for (const d of block) {
    if (d.name === 'auth_basic') realm = d.args[0];
    else if (d.name === 'auth_basic_user_file') userFile = d.args[0];
  }
  return realm === parent.realm && userFile === parent.userFile ? parent : { realm, userFile };
}

export interface BasicCredentials {
  readonly user: string;
  readonly password: string;
}

export function basicCredentials(authorization: string | undefined): BasicCredentials | null {
  if (authorization === undefined) return null;
  if (authorization.length < 6 || authorization.slice(0, 6).toLowerCase() !== 'basic ') return null;
  const encoded = authorization.slice(6).replace(/^ +/, '');
  if (encoded.length === 0) return null;
  let decoded: string;
  try {
    decoded = bytesToUtf8(base64ToBytes(encoded));
  } catch {
    return null;
  }
  const colon = decoded.indexOf(':');
  if (colon <= 0) return null;
  return { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

function passwordMatches(hash: string, password: string): boolean {
  if (hash.startsWith('{PLAIN}')) return hash.slice('{PLAIN}'.length) === password;
  if (hash.startsWith('{SHA}')) return bytesToBase64(sha1(utf8ToBytes(password))) === hash.slice('{SHA}'.length);
  if (hash.startsWith('{SSHA}')) {
    let raw: Uint8Array;
    try {
      raw = base64ToBytes(hash.slice('{SSHA}'.length));
    } catch {
      return false;
    }
    if (raw.length < 20) return false;
    const salt = raw.slice(20);
    const digest = sha1(Uint8Array.from([...utf8ToBytes(password), ...salt]));
    return digest.every((byte, index) => byte === raw[index]);
  }
  return verifyCrypt(hash, password);
}

export type BasicAuthVerdict =
  | { readonly kind: 'pass' }
  | { readonly kind: 'challenge'; readonly realm: string; readonly reason: string | null }
  | { readonly kind: 'forbidden'; readonly reason: string };

export function decideBasicAuth(
  realm: string, authorization: string | undefined, userFile: string, files: Pick<NginxFileSource, 'read' | 'absenceErrno'>,
): BasicAuthVerdict {
  if (realm === 'off') return { kind: 'pass' };
  const credentials = basicCredentials(authorization);
  if (credentials === null) return { kind: 'challenge', realm, reason: null };
  const text = files.read(userFile);
  if (text === null) {
    return { kind: 'forbidden', reason: openFailure(files, userFile) };
  }
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || line.startsWith('\r') || line === '') continue;
    const separator = line.indexOf(':');
    if (separator < 0 || line.slice(0, separator) !== credentials.user) continue;
    const rest = line.slice(separator + 1).replace(/\r$/, '');
    const end = rest.search(/[:\r]/);
    const hash = end < 0 ? rest : rest.slice(0, end);
    if (passwordMatches(hash, credentials.password)) return { kind: 'pass' };
    return { kind: 'challenge', realm, reason: `user "${credentials.user}": password mismatch` };
  }
  return { kind: 'challenge', realm, reason: `user "${credentials.user}" was not found in "${userFile}"` };
}
