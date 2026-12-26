import { materialToEcPublic } from '@/crypto/ecc';
import { DIGESTS, digestOfSignature, type PkiSignatureAlgorithm } from '@/network/pki/signatureAlgorithms';
import type { PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { materialToDsaPublic } from '@/crypto/dsa';
import { bitLength, modulusHex } from '@/crypto/rsa';
import { isForwardSecret, type TlsProtocolVersion, type LegacySuiteDefinition } from './legacyCipherSuites';

export const DEFAULT_SECURITY_LEVEL = 1;
export const DEFAULT_VERSION_SECURITY_LEVEL = 2;

const MIN_BITS: readonly number[] = [0, 80, 112, 128, 192, 256];
const LOG_2 = Math.LN2;

export function clampLevel(level: number): number {
  return Math.min(5, Math.max(0, level));
}

export function minimumBits(level: number): number {
  return MIN_BITS[clampLevel(level)];
}

export function ffcSecurityBits(modulusBits: number): number {
  switch (modulusBits) {
    case 2048: return 112;
    case 3072: return 128;
    case 4096: return 152;
    case 6144: return 176;
    case 7680: return 192;
    case 8192: return 200;
    case 15360: return 256;
    default: break;
  }
  if (modulusBits >= 687737) return 1200;
  if (modulusBits < 8) return 0;
  const cap = modulusBits <= 7680 ? 192 : modulusBits <= 15360 ? 256 : 1200;
  const x = modulusBits * LOG_2;
  const lx = Math.log(x);
  const raw = (1.923 * Math.cbrt(x * lx * lx) - 4.69) / LOG_2;
  return Math.min(cap, (Math.floor(raw) + 4) & ~7);
}

const SUBGROUP_STRENGTHS: readonly (readonly [number, number])[] = [[15360, 256], [7680, 192], [3072, 128], [2048, 112], [1024, 80]];

function subgroupSecurityBits(primeBits: number, subprimeBits: number): number {
  const strength = SUBGROUP_STRENGTHS.find(([smallest]) => primeBits >= smallest)?.[1] ?? 0;
  const bits = Math.floor(subprimeBits / 2);
  return bits < 80 ? 0 : Math.min(bits, strength);
}

export function keySecurityBits(publicKey: PkiPublicKey): number {
  if (publicKey.algorithm === 'ed25519') return 128;
  if (publicKey.algorithm === 'ed448' || publicKey.algorithm === 'x448') return 224;
  if (publicKey.algorithm === 'ecdsa') return Math.floor((materialToEcPublic(publicKey.material)?.curve.orderBits ?? 256) / 2);
  if (publicKey.algorithm === 'x25519') return 128;
  const discrete = materialToDsaPublic(publicKey.material);
  if (discrete !== null) return subgroupSecurityBits(bitLength(discrete.p), bitLength(discrete.q));
  const modulus = modulusHex(publicKey.material);
  if (modulus === null) return -1;
  return ffcSecurityBits(modulus.replace(/^0+/, '').length * 4);
}

export const minimumTlsVersion = (level: number): number => (versionPermitted(level, '1.0') ? 0x0301 : 0x0303);

export function versionPermitted(level: number, version: TlsProtocolVersion): boolean {
  const lvl = clampLevel(level);
  return lvl < 2 || (version !== '1.0' && version !== '1.1');
}

export function cipherPermitted(level: number, suite: LegacySuiteDefinition): boolean {
  const lvl = clampLevel(level);
  if (lvl === 0) return true;
  const minbits = minimumBits(lvl);
  if (suite.strengthBits < minbits) return false;
  if (suite.keyExchange === 'DHE_ANON' || suite.keyExchange === 'ECDHE_ANON' || suite.mac === 'MD5') return false;
  if (minbits > 160 && suite.mac === 'SHA1') return false;
  return lvl < 3 || isForwardSecret(suite);
}

export function tls13CipherPermitted(level: number, strengthBits: number): boolean {
  const lvl = clampLevel(level);
  return lvl === 0 || strengthBits >= minimumBits(lvl);
}

export function keyPermitted(level: number, publicKey: PkiPublicKey): boolean {
  const lvl = clampLevel(level);
  if (lvl === 0) return true;
  return keySecurityBits(publicKey) >= minimumBits(lvl);
}

const COLLISION_BITS: Readonly<Record<string, number>> = { md5: 39, sha1: 63 };

export function signaturePermitted(level: number, algorithm: PkiSignatureAlgorithm): boolean {
  const lvl = clampLevel(level);
  const digest = digestOfSignature(algorithm);
  if (lvl === 0 || digest === null) return true;
  return (COLLISION_BITS[digest] ?? DIGESTS[digest].hash.digestSize * 4) >= minimumBits(lvl);
}

export function dhPermitted(level: number, primeBits: number): boolean {
  const lvl = clampLevel(level);
  const bits = ffcSecurityBits(primeBits);
  if (lvl === 0) return bits >= 80;
  return bits >= minimumBits(lvl);
}
