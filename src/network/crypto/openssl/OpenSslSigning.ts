import {
  curveSignatureToHex, hexToCurveSignature, materialToEcPrivate, materialToEcPublic, type CurveSignature, type NistCurve,
} from '@/crypto/ecc';
import { dsaSign, dsaVerify, materialToDsaPrivate, materialToDsaPublic, type DsaSignature } from '@/crypto/dsa';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import type { HashAlgorithm } from '@/crypto/hash';
import {
  beToBig, bigToBe, bitLength, byteLength, materialToPrivateKey, materialToPublicKey, modPow, rsaDigestInfo,
  rsaPrivateEncryptType1, rsaPssRecoverSaltLength, rsaPssSignDigest, rsaPssVerifyDigest, x931HashIdentifier, x931Recover, x931Sign,
  type PssRecoveryFailure,
} from '@/crypto/rsa';
import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import type { PssKey } from '@/network/pki/signatureAlgorithms';
import { children, der, parseDer } from '@/network/pki/der/Asn1';
import { positiveInteger, positiveValue, signatureFromDer, signatureToDer } from '@/network/pki/der/X509Der';
import type { OpenSslDigest } from './OpenSslDigests';
import { findDigest } from './OpenSslDigests';
import { controlNotSupported, digestNotAllowed, fetchUnsupported, PROVIDER_RSA_VERIFY, rsaError, type QueuedError } from './OpenSslErrorQueue';

export type RsaPaddingMode = 'pkcs1' | 'none' | 'oaep' | 'pss' | 'x931';
export type SaltLength = number | 'digest' | 'auto' | 'max';

export interface KeyOperationSettings {
  padding: RsaPaddingMode;
  saltLength: SaltLength;
  mgf1: OpenSslDigest | null;
  oaep: OpenSslDigest | null;
  digest: OpenSslDigest | null;
  pss?: PssKey;
  verifying?: boolean;
}

export function defaultSettings(): KeyOperationSettings {
  return { padding: 'pkcs1', saltLength: 'auto', mgf1: null, oaep: null, digest: null };
}

export function settingsForKey({ pss }: Pick<PkiPublicKey, 'pss'>, digest: OpenSslDigest | null, verifying = false): KeyOperationSettings {
  const settings: KeyOperationSettings = { ...defaultSettings(), digest, verifying };
  if (pss === undefined) return settings;
  const { restrictions } = pss;
  return {
    ...settings, padding: 'pss', pss, ...(restrictions === null ? {} : { saltLength: restrictions.saltLength, mgf1: findDigest(restrictions.maskDigest) }),
  };
}

const PSS_DIGEST_REFUSED = (): QueuedError => signatureProviderError(0x1c8000ae, 'rsa_check_padding', 'digest not allowed', 144);

export function restrictionErrors({ pss, material }: Pick<PkiPublicKey, 'pss' | 'material'>, digest: OpenSslDigest): readonly QueuedError[] | null {
  const restrictions = pss?.restrictions;
  if (restrictions === undefined || restrictions === null) return null;
  const allowed = findDigest(restrictions.digest)!;
  const bits = bitLength(materialToPublicKey(material)?.n ?? 0n);
  if (restrictions.saltLength > Math.ceil(bits / 8) - allowed.hash.digestSize - (bits % 8 === 1 ? 1 : 0)) {
    return [signatureProviderError(0x1c800070, 'rsa_check_parameters', 'invalid salt length', 165)];
  }
  return digest.rsaName === restrictions.digest ? null : [PSS_DIGEST_REFUSED()];
}

const OPERATION_BITS = { encrypt: 512, decrypt: 1024 } as const;

export const cipherRefusal = (operation: keyof typeof OPERATION_BITS): QueuedError => ({
  code: 0x1c8000b2, library: 'Provider routines', routine: 'ossl_rsa_check_key', reason: 'operation not supported for this keytype',
  file: '../providers/common/securitycheck.c', line: 48, data: `operation: ${OPERATION_BITS[operation]}`,
});

const REFUSED_PADDINGS: Readonly<Partial<Record<RsaPaddingMode, string>>> = { pkcs1: 'PKCS#1', none: 'No', x931: 'X.931' };

export const paddingRefusal = (mode: RsaPaddingMode): QueuedError => signatureProviderError(
  0x1c8000a5, 'rsa_set_ctx_params', 'illegal or unsupported padding mode', 1249, `${REFUSED_PADDINGS[mode] ?? ''} padding not allowed with RSA-PSS`,
);

function saltRefusal(length: SaltLength, { pss, digest, verifying }: KeyOperationSettings): QueuedError | null {
  const minimum = pss?.restrictions?.saltLength;
  if (minimum === undefined || length === 'max') return null;
  const tooSmall = (text: string, line: number): QueuedError => signatureProviderError(0x1c8000ac, 'rsa_set_ctx_params', 'pss saltlen too small', line, `Should be more than ${minimum}, but would be ${text}`);
  if (length === 'auto') return verifying ? signatureProviderError(0x1c800070, 'rsa_set_ctx_params', 'invalid salt length', 1298, 'Cannot use autodetected salt length') : null;
  const size = digest?.hash.digestSize ?? 0;
  if (length === 'digest') return minimum > size ? tooSmall(`set to match digest size (${size})`, 1306) : null;
  return length < minimum ? tooSmall(`set to ${length}`, 1316) : null;
}

const PADDING_NAMES: Readonly<Record<string, RsaPaddingMode>> = { pkcs1: 'pkcs1', none: 'none', oaep: 'oaep', oeap: 'oaep', pss: 'pss', x931: 'x931' };
const SIGNING_PADDINGS: ReadonlySet<RsaPaddingMode> = new Set(['pkcs1', 'none', 'pss', 'x931']);

export const signatureProviderError = (code: number, routine: string, reason: string, line: number, data?: string): QueuedError => ({
  code, library: 'Provider routines', routine, reason, file: '../providers/implementations/signature/rsa_sig.c', line, ...(data === undefined ? {} : { data }),
});

const SALT_WITHOUT_PSS = signatureProviderError(
  0x1c800088, 'rsa_set_ctx_params', 'not supported', 1249, 'PSS saltlen can only be specified if PSS padding has been specified first',
);
const INVALID_SALT_LENGTH = signatureProviderError(0x1c800070, 'rsa_set_ctx_params', 'invalid salt length', 1280);
const unknownMaskDigest = (name: string): readonly QueuedError[] => [
  fetchUnsupported(`${name} : 0`, '<null>'), signatureProviderError(0x1c80007a, 'rsa_setup_mgf1_md', 'invalid digest', 358, `${name} could not be fetched`),
];

function saltLengthOf(text: string): SaltLength {
  if (text === 'digest' || text === '-1') return 'digest';
  if (text === 'auto' || text === '-2') return 'auto';
  if (text === 'max' || text === '-3') return 'max';
  return Math.trunc(Number(/^\s*[-+]?\d+/.exec(text)?.[0] ?? 0));
}

export function applyKeyOption(
  settings: KeyOperationSettings, option: string, algorithm: PkiPublicKey['algorithm'], signing = true,
): readonly QueuedError[] | null {
  const colon = option.indexOf(':');
  if (colon < 0) return [];
  const name = option.slice(0, colon);
  const value = option.slice(colon + 1);
  const unsupported = [controlNotSupported(name, value)];
  if (name === 'digest') {
    const digest = findDigest(value);
    const allowed = settings.pss?.restrictions?.digest;
    if (digest !== null && allowed !== undefined && digest.rsaName !== allowed) return [PSS_DIGEST_REFUSED()];
    settings.digest = digest;
    return digest === null ? [] : null;
  }
  if (algorithm !== 'rsa') return unsupported;
  if (name === 'rsa_padding_mode') {
    const mode = PADDING_NAMES[value];
    if (mode !== undefined && settings.pss !== undefined && mode in REFUSED_PADDINGS) return [paddingRefusal(mode)];
    if (mode === 'none' && settings.digest !== null) return [signatureProviderError(0x1c8000a8, 'rsa_check_padding', 'invalid padding mode', 130)];
    if (mode === 'x931' && x931HashIdentifier(settings.digest?.rsaName ?? null) === null) {
      return [signatureProviderError(0x1c8000aa, 'rsa_check_padding', 'invalid x931 digest', 136)];
    }
    if (mode !== undefined && (!signing || SIGNING_PADDINGS.has(mode))) settings.padding = mode;
    return null;
  }
  if (name === 'rsa_pss_saltlen') {
    const length = saltLengthOf(value);
    if (settings.padding !== 'pss') return [SALT_WITHOUT_PSS];
    if (typeof length === 'number' && length < 0) return [INVALID_SALT_LENGTH];
    const refusal = saltRefusal(length, settings);
    if (refusal !== null) return [refusal];
    settings.saltLength = length;
    return null;
  }
  if (name === 'rsa_mgf1_md' || name === 'rsa_oaep_md') {
    const digest = findDigest(value);
    if (digest === null) return name === 'rsa_mgf1_md' ? unknownMaskDigest(value) : [];
    const mask = settings.pss?.restrictions?.maskDigest;
    if (name === 'rsa_mgf1_md' && mask !== undefined && digest.rsaName !== mask) return [PSS_DIGEST_REFUSED()];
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

export function signingSalt(saltLength: SaltLength, modulusBits: number, hash: HashAlgorithm): number {
  if (typeof saltLength === 'number') return saltLength;
  return saltLength === 'digest' ? hash.digestSize : maximumSalt(modulusBits, hash);
}

const DATA_TOO_LARGE_TYPE_1 = rsaError(0x6e, 'RSA_padding_add_PKCS1_type_1', 'data too large for key size', 'rsa_pk1.c', 35);

export function signatureDigestRefusal(key: PkiPublicKey, digest: OpenSslDigest): readonly QueuedError[] | null {
  return key.algorithm === 'rsa' && digest.rsaName === null ? [digestNotAllowed(digest.name)] : restrictionErrors(key, digest);
}

export function ecdsaSignatureDer(curve: NistCurve, signature: CurveSignature): Uint8Array {
  return signatureToDer('ecdsa-with-SHA256', `ecdsa:${curveSignatureToHex(curve, signature)}`);
}

export function ecdsaSignatureFromDer(bytes: Uint8Array): CurveSignature | null {
  try { return hexToCurveSignature(signatureFromDer('ecdsa-with-SHA256', bytes).slice('ecdsa:'.length)); } catch { return null; }
}

const dsaSignatureDer = ({ r, s }: DsaSignature): Uint8Array => der.sequence(positiveInteger(r), positiveInteger(s));

function dsaSignatureFromDer(bytes: Uint8Array): DsaSignature | null {
  try {
    const node = parseDer(bytes);
    const [r, s, ...more] = children(node).map(positiveValue);
    return more.length > 0 || node.raw.length !== bytes.length ? null : { r, s };
  } catch { return null; }
}

export function signatureIsUnreadable({ material }: PkiPublicKey, signature: Uint8Array): boolean {
  const isPair = materialToEcPublic(material) !== null || materialToDsaPublic(material) !== null;
  return isPair && dsaSignatureFromDer(signature) === null;
}

const x931Content = (digest: Uint8Array, spec: OpenSslDigest): Uint8Array => Uint8Array.of(...digest, x931HashIdentifier(spec.rsaName) ?? 0);

export function signDigestValue(
  key: PkiPrivateKey, digest: Uint8Array, digestSpec: OpenSslDigest | null, settings: KeyOperationSettings,
  random: (n: number) => Uint8Array,
): Signed {
  const elliptic = materialToEcPrivate(key.material);
  if (elliptic !== null) return { ok: true, signature: ecdsaSignatureDer(elliptic.curve, elliptic.curve.signDigest(elliptic.scalar, digest, random(elliptic.curve.fieldBytes))) };
  const discrete = materialToDsaPrivate(key.material);
  if (discrete !== null) return { ok: true, signature: dsaSignatureDer(dsaSign(discrete, digest, random)) };
  const rsa = materialToPrivateKey(key.material);
  if (rsa === null) return failed();
  if (settings.padding === 'pss' && digestSpec !== null) {
    const salt = signingSalt(settings.saltLength, bitLength(rsa.n), digestSpec.hash);
    try {
      return { ok: true, signature: rsaPssSignDigest(rsa, digest, digestSpec.hash, salt, random, settings.mgf1?.hash) };
    } catch {
      return failed(rsaError(0x6e, 'ossl_rsa_padding_add_PKCS1_PSS_mgf1', 'data too large for key size', 'rsa_pss.c', 199));
    }
  }
  if (settings.padding === 'x931' && digestSpec !== null) {
    const signature = x931Sign(rsa, x931Content(digest, digestSpec));
    return signature === null ? failed(signatureProviderError(
      0x1c8000ab, 'rsa_sign', 'key size too small', 566, `RSA key size = ${byteLength(rsa.n)}, expected minimum = ${digest.length + 1}`,
    )) : { ok: true, signature };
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

function signatureOutOfRange(modulus: bigint, signature: Uint8Array): QueuedError | null {
  if (signature.length > byteLength(modulus)) return rsaError(0x6c, 'rsa_ossl_public_decrypt', 'data greater than mod len', 'rsa_ossl.c', 555);
  return beToBig(signature) >= modulus ? rsaError(0x84, 'rsa_ossl_public_decrypt', 'data too large for modulus', 'rsa_ossl.c', 563) : null;
}

export function recoverSignedBlock(key: PkiPublicKey, signature: Uint8Array, provider: QueuedError | null): Recovered {
  const trail = provider === null ? [] : [provider];
  const rsa = materialToPublicKey(key.material);
  if (rsa === null) return failed();
  const k = byteLength(rsa.n);
  const outOfRange = signatureOutOfRange(rsa.n, signature);
  if (outOfRange !== null) return failed(outOfRange, ...trail);
  const s = beToBig(signature);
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
const PSS_RECOVERY_ERRORS: Readonly<Record<PssRecoveryFailure, QueuedError>> = {
  'first-octet': rsaError(0x85, PSS_VERIFY, 'first octet invalid', 'rsa_pss.c', 80),
  size: rsaError(0x6d, PSS_VERIFY, 'data too large', 'rsa_pss.c', 88),
  'last-octet': rsaError(0x86, PSS_VERIFY, 'last octet invalid', 'rsa_pss.c', 94),
  'salt-length': rsaError(0x87, PSS_VERIFY, 'salt length recovery failed', 'rsa_pss.c', 112),
};
const PROVIDER_PSS_VERIFY: QueuedError = { ...PROVIDER_RSA_VERIFY, line: 816 };
const PROVIDER_PSS_DECRYPT: QueuedError = { ...PROVIDER_RSA_VERIFY, line: 808 };

function verifyPss(
  key: PkiPublicKey, digest: Uint8Array, signature: Uint8Array, hash: HashAlgorithm, saltLength: SaltLength,
  maskHash: HashAlgorithm = hash,
): readonly QueuedError[] | null {
  const rsa = materialToPublicKey(key.material);
  if (rsa === null) return [];
  const outOfRange = signatureOutOfRange(rsa.n, signature);
  if (outOfRange !== null) return [outOfRange, PROVIDER_PSS_DECRYPT];
  const recovered = rsaPssRecoverSaltLength(rsa, signature, hash, maskHash);
  if (typeof recovered !== 'number') return [PSS_RECOVERY_ERRORS[recovered], PROVIDER_PSS_VERIFY];
  const wanted = saltLength === 'auto' ? recovered : saltLength === 'max' ? maximumSalt(bitLength(rsa.n), hash)
    : saltLength === 'digest' ? hash.digestSize : saltLength;
  if (wanted !== recovered) {
    return [{ ...rsaError(0x88, PSS_VERIFY, 'salt length check failed', 'rsa_pss.c', 116), data: `expected: ${wanted} retrieved: ${recovered}` }, PROVIDER_PSS_VERIFY];
  }
  if (rsaPssVerifyDigest(rsa, digest, signature, hash, recovered, maskHash)) return null;
  return [rsaError(0x68, PSS_VERIFY, 'bad signature', 'rsa_pss.c', 132), PROVIDER_PSS_VERIFY];
}

export function verifyDigestValue(
  key: PkiPublicKey, digest: Uint8Array, signature: Uint8Array, digestSpec: OpenSslDigest | null, settings: KeyOperationSettings,
): readonly QueuedError[] | null {
  const elliptic = materialToEcPublic(key.material);
  if (elliptic !== null) {
    const parsed = ecdsaSignatureFromDer(signature);
    return parsed !== null && elliptic.curve.verifyDigest(elliptic.point, digest, parsed) ? null : [];
  }
  const discrete = materialToDsaPublic(key.material);
  if (discrete !== null) {
    const parsed = dsaSignatureFromDer(signature);
    return parsed !== null && dsaVerify(discrete, digest, parsed) ? null : [];
  }
  if (settings.padding === 'pss' && digestSpec !== null) return verifyPss(key, digest, signature, digestSpec.hash, settings.saltLength, settings.mgf1?.hash);
  const rsa = materialToPublicKey(key.material);
  if (settings.padding === 'x931' && digestSpec !== null && rsa !== null) {
    const content = x931Recover(rsa, signature);
    if (content === null) return [PROVIDER_RSA_VERIFY];
    return bytesToHex(content) === bytesToHex(x931Content(digest, digestSpec)) ? null : [];
  }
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

const integerSize = (bits: number): number => 2 + Math.floor(bits / 8) + 1;

export function largestSignature(key: PkiPublicKey): number {
  const rsa = materialToPublicKey(key.material);
  if (rsa !== null) return byteLength(rsa.n);
  const bits = materialToEcPublic(key.material)?.curve.orderBits ?? bitLength(materialToDsaPublic(key.material)?.q ?? 0n);
  const content = 2 * integerSize(bits);
  return content + (content < 128 ? 2 : 3);
}

export function corruptedSignature(signature: string): string {
  const separator = signature.lastIndexOf(':') + 1;
  const bytes = hexToBytes(signature.slice(separator));
  bytes[bytes.length - 1] ^= 0x01;
  return signature.slice(0, separator) + bytesToHex(bytes);
}
