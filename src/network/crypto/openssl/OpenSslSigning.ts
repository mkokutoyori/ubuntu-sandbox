import {
  hexToSignature, materialToP256Private, materialToP256Public, P256, signatureToHex, type P256Signature,
} from '@/crypto/ecc';
import { bytesToHex } from '@/crypto/encoding';
import type { HashAlgorithm } from '@/crypto/hash';
import {
  beToBig, bigToBe, bitLength, byteLength, materialToPrivateKey, materialToPublicKey, modPow, rsaDigestInfo,
  rsaPrivateEncryptType1, rsaPssRecoverSaltLength, rsaPssSignDigest, rsaPssVerifyDigest,
} from '@/crypto/rsa';
import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { signatureFromDer, signatureToDer } from '@/network/pki/der/X509Der';
import type { OpenSslDigest } from './OpenSslDigests';
import { findDigest } from './OpenSslDigests';
import { controlNotSupported, digestNotAllowed, PROVIDER_RSA_VERIFY, rsaError, type QueuedError } from './OpenSslErrorQueue';

export type RsaPaddingMode = 'pkcs1' | 'none' | 'oaep' | 'pss';
export type SaltLength = number | 'digest' | 'auto' | 'max';

export interface KeyOperationSettings {
  padding: RsaPaddingMode;
  saltLength: SaltLength;
  mgf1: OpenSslDigest | null;
  oaep: OpenSslDigest | null;
  digest: OpenSslDigest | null;
}

export function defaultSettings(): KeyOperationSettings {
  return { padding: 'pkcs1', saltLength: 'auto', mgf1: null, oaep: null, digest: null };
}

const PADDING_NAMES: Readonly<Record<string, RsaPaddingMode>> = { pkcs1: 'pkcs1', none: 'none', oaep: 'oaep', oeap: 'oaep', pss: 'pss' };

function saltLengthOf(text: string): SaltLength | null {
  if (text === 'digest' || text === '-1') return 'digest';
  if (text === 'auto' || text === '-2') return 'auto';
  if (text === 'max' || text === '-3') return 'max';
  return /^\d+$/.test(text) ? Number(text) : null;
}

export function applyKeyOption(
  settings: KeyOperationSettings, option: string, algorithm: PkiPublicKey['algorithm'],
): readonly QueuedError[] | null {
  const colon = option.indexOf(':');
  if (colon < 0) return [];
  const name = option.slice(0, colon);
  const value = option.slice(colon + 1);
  const unsupported = [controlNotSupported(name, value)];
  if (name === 'digest') {
    settings.digest = findDigest(value);
    return settings.digest === null ? [] : null;
  }
  if (algorithm !== 'rsa') return unsupported;
  if (name === 'rsa_padding_mode') {
    const mode = PADDING_NAMES[value];
    if (mode === undefined) return [];
    settings.padding = mode;
    return null;
  }
  if (name === 'rsa_pss_saltlen') {
    const length = saltLengthOf(value);
    if (settings.padding !== 'pss' || length === null) return [];
    settings.saltLength = length;
    return null;
  }
  if (name === 'rsa_mgf1_md' || name === 'rsa_oaep_md') {
    const digest = findDigest(value);
    if (digest === null) return [];
    if (name === 'rsa_mgf1_md') settings.mgf1 = digest; else settings.oaep = digest;
    return null;
  }
  return unsupported;
}

export type Signed = { readonly ok: true; readonly signature: Uint8Array } | { readonly ok: false; readonly errors: readonly QueuedError[] };

const failed = (...errors: readonly QueuedError[]): { ok: false; errors: readonly QueuedError[] } => ({ ok: false, errors });

function maximumSalt(modulusBits: number, hash: HashAlgorithm): number {
  return Math.ceil((modulusBits - 1) / 8) - hash.digestSize - 2;
}

function signingSalt(saltLength: SaltLength, modulusBits: number, hash: HashAlgorithm): number {
  if (typeof saltLength === 'number') return saltLength;
  return saltLength === 'digest' ? hash.digestSize : maximumSalt(modulusBits, hash);
}

const DATA_TOO_LARGE_TYPE_1 = rsaError(0x6e, 'RSA_padding_add_PKCS1_type_1', 'data too large for key size', 'rsa_pk1.c', 35);

export function signatureDigestRefusal(key: { readonly algorithm: PkiPublicKey['algorithm'] }, digest: OpenSslDigest): readonly QueuedError[] | null {
  return key.algorithm === 'rsa' && digest.rsaName === null ? [digestNotAllowed(digest.name)] : null;
}

export function ecdsaSignatureDer(signature: P256Signature): Uint8Array {
  return signatureToDer('ecdsa-with-SHA256', `ecdsa:${signatureToHex(signature)}`);
}

export function ecdsaSignatureFromDer(bytes: Uint8Array): P256Signature | null {
  try { return hexToSignature(signatureFromDer('ecdsa-with-SHA256', bytes).slice('ecdsa:'.length)); } catch { return null; }
}

export function signDigestValue(
  key: PkiPrivateKey, digest: Uint8Array, digestSpec: OpenSslDigest | null, settings: KeyOperationSettings,
  random: (n: number) => Uint8Array,
): Signed {
  const scalar = materialToP256Private(key.material);
  if (scalar !== null) return { ok: true, signature: ecdsaSignatureDer(P256.signDigest(scalar, digest)) };
  const rsa = materialToPrivateKey(key.material);
  if (rsa === null) return failed();
  if (settings.padding === 'pss' && digestSpec !== null) {
    const salt = signingSalt(settings.saltLength, bitLength(rsa.n), digestSpec.hash);
    try {
      return { ok: true, signature: rsaPssSignDigest(rsa, digest, digestSpec.hash, salt, random) };
    } catch {
      return failed(rsaError(0x6e, 'ossl_rsa_padding_add_PKCS1_PSS_mgf1', 'data too large for key size', 'rsa_pss.c', 199));
    }
  }
  if (settings.padding === 'none') {
    const k = byteLength(rsa.n);
    if (digest.length !== k) {
      return failed(digest.length > k
        ? rsaError(0x6e, 'RSA_padding_add_none', 'data too large for key size', 'rsa_none.c', 24)
        : rsaError(0x7a, 'RSA_padding_add_none', 'data too small for key size', 'rsa_none.c', 29));
    }
    return { ok: true, signature: bigToBe(modPow(beToBig(digest), rsa.d, rsa.n), k) };
  }
  const block = digestSpec === null || digestSpec.rsaName === null ? digest : rsaDigestInfo(digestSpec.rsaName, digest);
  try {
    return { ok: true, signature: rsaPrivateEncryptType1(rsa, block) };
  } catch {
    return failed(DATA_TOO_LARGE_TYPE_1);
  }
}

export type Recovered = { readonly ok: true; readonly block: Uint8Array } | { readonly ok: false; readonly errors: readonly QueuedError[] };

const PUBLIC_PADDING_FAILED = rsaError(0x72, 'rsa_ossl_public_decrypt', 'padding check failed', 'rsa_ossl.c', 599);

export function recoverSignedBlock(key: PkiPublicKey, signature: Uint8Array, provider: QueuedError | null): Recovered {
  const trail = provider === null ? [] : [provider];
  const rsa = materialToPublicKey(key.material);
  if (rsa === null) return failed();
  const k = byteLength(rsa.n);
  const s = beToBig(signature);
  if (signature.length > k) return failed(rsaError(0x6c, 'rsa_ossl_public_decrypt', 'data greater than mod len', 'rsa_ossl.c', 555), ...trail);
  if (s >= rsa.n) return failed(rsaError(0x84, 'rsa_ossl_public_decrypt', 'data too large for modulus', 'rsa_ossl.c', 563), ...trail);
  const em = bigToBe(modPow(s, rsa.e, rsa.n), k);
  const refuse = (code: number, reason: string, line: number): Recovered =>
    failed(rsaError(code, 'RSA_padding_check_PKCS1_type_1', reason, 'rsa_pk1.c', line), PUBLIC_PADDING_FAILED, ...trail);
  if (em[0] !== 0x00) return refuse(0x8a, 'invalid padding', 75);
  if (em[1] !== 0x01) return refuse(0x6a, 'block type is not 01', 82);
  let index = 2;
  while (index < k && em[index] === 0xff) index++;
  if (index < k && em[index] !== 0x00) return refuse(0x66, 'bad fixed header decrypt', 94);
  if (index === k) return refuse(0x71, 'null before block missing', 102);
  if (index < 10) return refuse(0x67, 'bad pad byte count', 107);
  return { ok: true, block: em.slice(index + 1) };
}

const PSS_VERIFY = 'RSA_verify_PKCS1_PSS_mgf1';
const PROVIDER_PSS_VERIFY: QueuedError = { ...PROVIDER_RSA_VERIFY, line: 816 };

function verifyPss(
  key: PkiPublicKey, digest: Uint8Array, signature: Uint8Array, hash: HashAlgorithm, saltLength: SaltLength,
): readonly QueuedError[] | null {
  const rsa = materialToPublicKey(key.material);
  if (rsa === null) return [];
  const recovered = rsaPssRecoverSaltLength(rsa, signature, hash);
  if (recovered === null) return [rsaError(0x86, PSS_VERIFY, 'last octet invalid', 'rsa_pss.c', 94), PROVIDER_PSS_VERIFY];
  const wanted = saltLength === 'auto' ? recovered : saltLength === 'max' ? maximumSalt(bitLength(rsa.n), hash)
    : saltLength === 'digest' ? hash.digestSize : saltLength;
  if (wanted !== recovered) {
    return [{ ...rsaError(0x88, PSS_VERIFY, 'salt length check failed', 'rsa_pss.c', 116), data: `expected: ${wanted} retrieved: ${recovered}` }, PROVIDER_PSS_VERIFY];
  }
  if (rsaPssVerifyDigest(rsa, digest, signature, hash, recovered)) return null;
  return [rsaError(0x68, PSS_VERIFY, 'bad signature', 'rsa_pss.c', 132), PROVIDER_PSS_VERIFY];
}

export function verifyDigestValue(
  key: PkiPublicKey, digest: Uint8Array, signature: Uint8Array, digestSpec: OpenSslDigest | null, settings: KeyOperationSettings,
): readonly QueuedError[] | null {
  const point = materialToP256Public(key.material);
  if (point !== null) {
    const parsed = ecdsaSignatureFromDer(signature);
    return parsed !== null && P256.verifyDigest(point, digest, parsed) ? null : [];
  }
  if (settings.padding === 'pss' && digestSpec !== null) return verifyPss(key, digest, signature, digestSpec.hash, settings.saltLength);
  const rsa = materialToPublicKey(key.material);
  if (rsa !== null && digestSpec !== null && signature.length !== byteLength(rsa.n)) {
    return [rsaError(0x77, 'ossl_rsa_verify', 'wrong signature length', 'rsa_sign.c', 340), PROVIDER_RSA_VERIFY];
  }
  const recovered = recoverSignedBlock(key, signature, digestSpec === null ? null : PROVIDER_RSA_VERIFY);
  if (recovered.ok === false) return recovered.errors;
  const expected = digestSpec === null || digestSpec.rsaName === null ? digest : rsaDigestInfo(digestSpec.rsaName, digest);
  if (bytesToHex(recovered.block) === bytesToHex(expected)) return null;
  return digestSpec === null ? [] : [rsaError(0x68, 'ossl_rsa_verify', 'bad signature', 'rsa_sign.c', 430), PROVIDER_RSA_VERIFY];
}

export function digestFromRecoveredBlock(block: Uint8Array, digest: OpenSslDigest): Uint8Array | null {
  if (digest.rsaName === null) return null;
  const value = block.slice(block.length - digest.hash.digestSize);
  return bytesToHex(rsaDigestInfo(digest.rsaName, value)) === bytesToHex(block) ? value : null;
}

