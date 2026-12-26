import { DEFAULT_SECURITY_LEVEL, DEFAULT_VERSION_SECURITY_LEVEL, cipherPermitted, versionPermitted } from './securityPolicy';
import { TLS13_SUITES } from '../suite13';
import type { OpensslAuth, OpensslKeyExchange } from './opensslCipherTable';
import { createCipherList, isCompiledIn, ALL_CIPHERS, type OpensslCipher } from './cipherString';

export const FALLBACK_SCSV = 0x5600;

export type LegacyVersion = '1.0' | '1.1' | '1.2';
export type TlsProtocolVersion = LegacyVersion | '1.3';

export const PROTOCOL_VERSION_WIRE: Record<TlsProtocolVersion, number> = {
  '1.0': 0x0301,
  '1.1': 0x0302,
  '1.2': 0x0303,
  '1.3': 0x0304,
};

export const PROTOCOL_VERSIONS_BY_PREFERENCE: readonly TlsProtocolVersion[] = ['1.3', '1.2', '1.1', '1.0'];

export type KeyExchangeKind =
  | 'ECDHE_RSA' | 'ECDHE_ECDSA' | 'DHE_RSA' | 'DHE_DSS' | 'RSA' | 'PSK' | 'RSA_PSK' | 'DHE_PSK' | 'ECDHE_PSK'
  | 'DHE_ANON' | 'ECDHE_ANON' | 'SRP' | 'SRP_RSA' | 'SRP_DSS';

export type SharedSecretSource = 'rsa' | 'dh' | 'ecdh' | 'srp' | 'none';

export interface KeyExchangeTraits {
  readonly secret: SharedSecretSource;
  readonly preShared: boolean;
  readonly certificate: 'rsa' | 'ecdsa' | 'dsa' | null;
  readonly signed: boolean;
}

const traits = (secret: SharedSecretSource, certificate: KeyExchangeTraits['certificate'], signed: boolean, preShared = false): KeyExchangeTraits =>
  ({ secret, certificate, signed, preShared });

export const KEY_EXCHANGE_TRAITS: Readonly<Record<KeyExchangeKind, KeyExchangeTraits>> = {
  RSA: traits('rsa', 'rsa', false), DHE_RSA: traits('dh', 'rsa', true), DHE_DSS: traits('dh', 'dsa', true),
  ECDHE_RSA: traits('ecdh', 'rsa', true), ECDHE_ECDSA: traits('ecdh', 'ecdsa', true),
  DHE_ANON: traits('dh', null, false), ECDHE_ANON: traits('ecdh', null, false),
  PSK: traits('none', null, false, true), RSA_PSK: traits('rsa', 'rsa', false, true),
  DHE_PSK: traits('dh', null, false, true), ECDHE_PSK: traits('ecdh', null, false, true),
  SRP: traits('srp', null, false), SRP_RSA: traits('srp', 'rsa', true), SRP_DSS: traits('srp', 'dsa', true),
};
export type BulkCipher =
  | 'AES_128_GCM' | 'AES_256_GCM' | 'AES_128_CBC' | 'AES_256_CBC' | '3DES_EDE_CBC'
  | 'AES_128_CCM' | 'AES_256_CCM' | 'AES_128_CCM_8' | 'AES_256_CCM_8' | 'CHACHA20_POLY1305'
  | 'CAMELLIA_128_CBC' | 'CAMELLIA_256_CBC' | 'ARIA_128_GCM' | 'ARIA_256_GCM' | 'NULL';
export type MacHash = 'MD5' | 'SHA1' | 'SHA256' | 'SHA384' | 'AEAD';
export type PrfHash = 'SHA256' | 'SHA384';

export interface LegacySuiteDefinition {
  readonly name: string;
  readonly opensslName: string;
  readonly code: number;
  readonly keyExchange: KeyExchangeKind;
  readonly cipher: BulkCipher;
  readonly mac: MacHash;
  readonly prf: PrfHash;
  readonly minVersion: LegacyVersion;
  readonly strengthBits: number;
  readonly cipherEntry: OpensslCipher;
}

const BULK: Readonly<Record<string, BulkCipher>> = {
  '3DES': '3DES_EDE_CBC', AES128: 'AES_128_CBC', AES256: 'AES_256_CBC', AES128GCM: 'AES_128_GCM',
  AES256GCM: 'AES_256_GCM', AES128CCM: 'AES_128_CCM', AES256CCM: 'AES_256_CCM',
  AES128CCM8: 'AES_128_CCM_8', AES256CCM8: 'AES_256_CCM_8', CHACHA20: 'CHACHA20_POLY1305',
  CAMELLIA128: 'CAMELLIA_128_CBC', CAMELLIA256: 'CAMELLIA_256_CBC', ARIA128GCM: 'ARIA_128_GCM', ARIA256GCM: 'ARIA_256_GCM', NULL: 'NULL',
};

const PRE_SHARED_KINDS: Readonly<Partial<Record<OpensslKeyExchange, KeyExchangeKind>>> = { PSK: 'PSK', RSAPSK: 'RSA_PSK', DHEPSK: 'DHE_PSK', ECDHEPSK: 'ECDHE_PSK' };
const EPHEMERAL_SIGNER: Readonly<Record<OpensslAuth, 'RSA' | 'ECDSA' | 'DSS' | 'ANON'>> = {
  RSA: 'RSA', ECDSA: 'ECDSA', DSS: 'DSS', NULL: 'ANON', PSK: 'ANON', SRP: 'ANON',
};

function keyExchangeOf(mkey: OpensslKeyExchange, auth: OpensslAuth): KeyExchangeKind {
  const preShared = PRE_SHARED_KINDS[mkey];
  if (preShared !== undefined) return preShared;
  if (mkey === 'RSA') return 'RSA';
  if (mkey === 'SRP') return auth === 'SRP' ? 'SRP' : auth === 'RSA' ? 'SRP_RSA' : 'SRP_DSS';
  return `${mkey as 'DHE' | 'ECDHE'}_${EPHEMERAL_SIGNER[auth]}` as KeyExchangeKind;
}

function toDefinition(cipher: OpensslCipher): LegacySuiteDefinition {
  const entry = cipher.entry;
  return {
    name: entry.standard, opensslName: entry.openssl, code: entry.code, keyExchange: keyExchangeOf(entry.mkey, entry.auth),
    cipher: BULK[entry.enc], mac: entry.mac,
    prf: entry.prf === 'SHA384' ? 'SHA384' : 'SHA256',
    minVersion: entry.minTls === 'TLS1_2' ? '1.2' : '1.0',
    strengthBits: entry.strengthBits, cipherEntry: cipher,
  };
}

export const LEGACY_CIPHER_SUITES: readonly LegacySuiteDefinition[] = ALL_CIPHERS.map(toDefinition);

const BY_NAME = new Map(LEGACY_CIPHER_SUITES.map((definition) => [definition.name, definition]));
const BY_OPENSSL = new Map(LEGACY_CIPHER_SUITES.map((definition) => [definition.opensslName, definition]));
const BY_CODE = new Map(LEGACY_CIPHER_SUITES.map((definition) => [definition.code, definition]));

const BULK_KEY_BYTES: Readonly<Record<BulkCipher, number>> = {
  '3DES_EDE_CBC': 24, AES_128_CBC: 16, AES_256_CBC: 32, AES_128_GCM: 16, AES_256_GCM: 32, AES_128_CCM: 16, AES_256_CCM: 32,
  AES_128_CCM_8: 16, AES_256_CCM_8: 32, CHACHA20_POLY1305: 32, CAMELLIA_128_CBC: 16, CAMELLIA_256_CBC: 32,
  ARIA_128_GCM: 16, ARIA_256_GCM: 32, NULL: 0,
};

export function legacyKeyBits(suiteName: string): number | null {
  const definition = BY_NAME.get(suiteName);
  return definition === undefined ? null : BULK_KEY_BYTES[definition.cipher] * 8;
}

export function legacySuiteByName(name: string): LegacySuiteDefinition | undefined {
  return BY_NAME.get(name);
}

export function legacySuiteByOpensslName(name: string): LegacySuiteDefinition | undefined {
  return BY_OPENSSL.get(name);
}

export function legacySuiteByCode(code: number): LegacySuiteDefinition | undefined {
  return BY_CODE.get(code);
}


export function isImplementedTls13Cipher(cipher: { readonly name: string }): boolean {
  return suiteInfoByName(cipher.name);
}

export function suiteUsableAt(definition: LegacySuiteDefinition, version: LegacyVersion): boolean {
  const order: readonly LegacyVersion[] = ['1.0', '1.1', '1.2'];
  return order.indexOf(version) >= order.indexOf(definition.minVersion);
}

export function isForwardSecret(definition: LegacySuiteDefinition): boolean {
  return ['dh', 'ecdh'].includes(KEY_EXCHANGE_TRAITS[definition.keyExchange].secret);
}

export interface ResolvedCipherPolicy {
  readonly suites: readonly LegacySuiteDefinition[];
  readonly securityLevel: number | null;
}

export type CipherPolicyResult =
  | ({ readonly ok: true } & ResolvedCipherPolicy)
  | { readonly ok: false; readonly error: string };

export function resolveCipherList(ruleString: string): CipherPolicyResult {
  const list = createCipherList(ruleString);
  if (list.ok === false) return { ok: false, error: list.error };
  return {
    ok: true, securityLevel: list.securityLevel,
    suites: list.ciphers.map((cipher) => BY_OPENSSL.get(cipher.name)!),
  };
}

export interface TlsPolicyConfig {
  readonly cipherList?: string;
  readonly legacyCipherSuites?: readonly string[];
  readonly securityLevel?: number;
  readonly legacyPsk?: unknown;
}

function hasSecretFor({ legacyPsk }: TlsPolicyConfig, { keyExchange }: LegacySuiteDefinition): boolean {
  const { preShared, secret } = KEY_EXCHANGE_TRAITS[keyExchange];
  return secret !== 'srp' && (!preShared || legacyPsk !== undefined);
}

export interface ResolvedLegacyPolicy {
  readonly suites: readonly LegacySuiteDefinition[];
  readonly securityLevel: number;
  readonly versionSecurityLevel: number;
  readonly error: string | null;
}

export function resolveLegacyPolicy(config: TlsPolicyConfig): ResolvedLegacyPolicy {
  const baseLevel = config.securityLevel ?? DEFAULT_SECURITY_LEVEL;
  const versionLevel = config.securityLevel ?? DEFAULT_VERSION_SECURITY_LEVEL;
  if (config.legacyCipherSuites) {
    const suites = config.legacyCipherSuites
      .map((name) => BY_NAME.get(name))
      .filter((definition): definition is LegacySuiteDefinition => definition !== undefined)
      .filter((definition) => cipherPermitted(baseLevel, definition) && hasSecretFor(config, definition));
    return { suites, securityLevel: baseLevel, versionSecurityLevel: versionLevel, error: null };
  }
  const resolved = resolveCipherList(config.cipherList ?? 'DEFAULT');
  if (resolved.ok === false) return { suites: [], securityLevel: baseLevel, versionSecurityLevel: versionLevel, error: resolved.error };
  const level = resolved.securityLevel ?? baseLevel;
  return {
    suites: resolved.suites.filter((definition) => cipherPermitted(level, definition) && hasSecretFor(config, definition)),
    securityLevel: level, versionSecurityLevel: resolved.securityLevel ?? versionLevel, error: null,
  };
}

export function permittedVersions(versions: readonly TlsProtocolVersion[], level: number): TlsProtocolVersion[] {
  return versions.filter((version) => versionPermitted(level, version));
}

function suiteInfoByName(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(TLS13_SUITES, name);
}
