import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { cipherDescription, createCipherList, DEFAULT_CIPHER_RULE, requiresPreSharedKey, requiresSrp, tls13Description } from '@/network/tls/legacy/cipherString';
import { isImplementedTls13Cipher, legacySuiteByName, legacySuiteByOpensslName } from '@/network/tls/legacy/legacyCipherSuites';
import { DEFAULT_SECURITY_LEVEL, DEFAULT_VERSION_SECURITY_LEVEL, cipherPermitted, minimumTlsVersion, tls13CipherPermitted } from '@/network/tls/legacy/securityPolicy';
import { withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, ok, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { parseCommandLine, type CommandLine } from './OpenSslOptions';
import { CIPHERS_OPTIONS } from './UtilityOptionTables';

const TLS_1_2 = 0x0303;
const TLS_1_3 = 0x0304;
const VERSIONS: Readonly<Record<string, number>> = { tls1: 0x0301, tls1_1: 0x0302, tls1_2: TLS_1_2, tls1_3: TLS_1_3 };
const STANDARD_NAME_WIDTH = 45;
const SSL3_CIPHER = 0x03;

const noCipherMatch = (routine: string, file: string, line: number): QueuedError =>
  ({ code: 0x0a0000b9, library: 'SSL routines', routine, reason: 'no cipher match', file: `../ssl/${file}`, line });

interface ListedCipher { readonly id: number; readonly name: string; readonly standardName: string; readonly description: string }

function hexadecimalByte(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

function described(cipher: ListedCipher, line: CommandLine): string {
  const { id } = cipher;
  const code = id >>> 24 === SSL3_CIPHER ? `          ${hexadecimalByte(id >> 8)},${hexadecimalByte(id)}` : [24, 16, 8, 0].map((shift) => hexadecimalByte(id >> shift)).join(',');
  return `${line.has('V') ? `${code} - ` : ''}${line.has('stdname') ? `${padToWidth(cipher.standardName, STANDARD_NAME_WIDTH)} - ` : ''}${cipher.description}`;
}

export function runCiphers(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(CIPHERS_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 1) return line.usageError();
  const convert = line.value('convert');
  if (convert !== undefined) {
    const name = convert.startsWith('TLS_AES') || convert.startsWith('TLS_CHACHA20') ? convert : legacySuiteByName(convert)?.opensslName;
    return ok(`OpenSSL cipher name: ${name ?? '(NONE)'}`);
  }
  const suites = line.value('ciphersuites');
  if (suites !== undefined && createCipherList('DEFAULT', { tls13Suites: suites }).ok === false) {
    return fail(withErrors(host, 'Error setting TLSv1.3 ciphersuites', [noCipherMatch('set_ciphersuites', 'ssl_ciph.c', 1303)]));
  }
  const list = createCipherList(line.rest[0] ?? DEFAULT_CIPHER_RULE, {
    isTls13Available: isImplementedTls13Cipher, ...(suites === undefined ? {} : { tls13Suites: suites }),
  });
  if (list.ok === false) return fail(withErrors(host, 'Error in cipher list', [noCipherMatch('SSL_CTX_set_cipher_list', 'ssl_lib.c', 2761)]));
  const level = list.securityLevel ?? DEFAULT_SECURITY_LEVEL;
  const version = VERSIONS[line.lastOf(Object.keys(VERSIONS)) ?? ''];
  const supported = line.has('s');
  const tls13 = list.tls13.filter((cipher) => !supported || ((version ?? TLS_1_3) === TLS_1_3 && tls13CipherPermitted(level, cipher.bits)));
  const reachable = (version ?? TLS_1_2) >= minimumTlsVersion(list.securityLevel ?? DEFAULT_VERSION_SECURITY_LEVEL);
  const legacy = list.ciphers.filter((cipher) => !supported
    || ((line.has('psk') || !requiresPreSharedKey(cipher)) && (line.has('srp') || !requiresSrp(cipher)) && reachable && version !== TLS_1_3 && cipher.minTls <= (version ?? TLS_1_2) && cipherPermitted(level, legacySuiteByOpensslName(cipher.name)!)));
  const ciphers: readonly ListedCipher[] = [
    ...tls13.map((cipher) => ({ id: cipher.id, name: cipher.name, standardName: cipher.name, description: tls13Description(cipher) })),
    ...legacy.map((cipher) => ({ id: cipher.id, name: cipher.name, standardName: cipher.standardName, description: cipherDescription(cipher) })),
  ];
  return ['v', 'V', 'stdname'].some((flag) => line.has(flag))
    ? ok(ciphers.map((cipher) => described(cipher, line)).join('')) : ok(`${ciphers.map((cipher) => cipher.name).join(':')}\n`);
}
