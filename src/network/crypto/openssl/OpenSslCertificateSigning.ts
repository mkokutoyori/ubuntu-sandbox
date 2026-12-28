import { isEdwards } from '@/network/pki/rawKeys';
import { bitLength, byteLength, materialToPrivateKey, rsaDigestInfo } from '@/crypto/rsa';
import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { signatureToDer } from '@/network/pki/der/X509Der';
import {
  canSign, pssAlgorithmName, signatureAlgorithmExists, signatureAlgorithmOf, signatureScheme, type PkiSignatureAlgorithm, type SignatureDigest,
} from '@/network/pki/signatureAlgorithms';
import { findDigest, unavailableDigestErrors, type OpenSslDigest } from './OpenSslDigests';
import { controlNotSupported, digestNotAllowed, fetchUnsupported, rsaError, SIGNATURE_KEYTYPE_UNSUPPORTED, withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { applyKeyOption, restrictionErrors, settingsForKey, signatureProviderError, signingSalt, verifyDigestValue, type KeyOperationSettings } from './OpenSslSigning';

const PKCS1_OVERHEAD = 11;
const PSS_OVERHEAD = 2;
const LEGACY_IDENTIFIERS: Readonly<Record<string, string>> = { md4: 'md4 : 88' };

const RSA_LIBRARY_AT = (line: number): QueuedError => ({
  code: 0x1c880004, library: 'Provider routines', routine: 'rsa_sign', reason: 'RSA lib', file: '../providers/implementations/signature/rsa_sig.c', line,
});
const SIGNATURE_INITIALIZATION: QueuedError = {
  code: 0x03000086, library: 'digital envelope routines', routine: 'do_sigver_init', reason: 'initialization error', file: '../crypto/evp/m_sigver.c', line: 253,
};
const ITEM_SIGN: QueuedError = {
  code: 0x06880006, library: 'asn1 encoding routines', routine: 'ASN1_item_sign_ctx', reason: 'EVP lib', file: '../crypto/asn1/a_sign.c', line: 284,
};

export const CANNOT_SIGN: QueuedError = { ...SIGNATURE_KEYTYPE_UNSUPPORTED, routine: 'do_sigver_init', file: '../crypto/evp/m_sigver.c', line: 309 };

export interface SigningRequest {
  readonly key: PkiPrivateKey;
  readonly digest: string | null;
  readonly options: readonly string[];
}

function unknownDigest(host: OpenSslHost, key: PkiPrivateKey, name: string): Loaded<never> {
  const setup = (code: number, reason: string, line: number, data: string): QueuedError => (key.algorithm === 'rsa'
    ? signatureProviderError(code, 'rsa_setup_md', reason, line, data)
    : { code, library: 'Provider routines', routine: 'ecdsa_setup_md', reason, file: '../providers/implementations/signature/ecdsa_sig.c', line: 236, data });
  if (unavailableDigestErrors(name) === null) return refused(withErrors(host, '', [fetchUnsupported(`${name} : 0`, '<null>'), SIGNATURE_INITIALIZATION]));
  return refused(withErrors(host, '', [
    fetchUnsupported(LEGACY_IDENTIFIERS[name] ?? `${name} : 0`, '<null>'),
    setup(0x1c80007a, 'invalid digest', 302, `${name} could not be fetched`),
    ...(key.algorithm === 'rsa' ? [digestNotAllowed(name)] : []),
  ]));
}

function rsaAlgorithm(host: OpenSslHost, key: PkiPrivateKey, digest: OpenSslDigest, settings: KeyOperationSettings): Loaded<PkiSignatureAlgorithm> {
  const refuse = (...errors: readonly QueuedError[]): Loaded<never> => refused(withErrors(host, '', errors));
  const modulus = materialToPrivateKey(key.material)?.n ?? 0n;
  const name = digest.rsaName as SignatureDigest;
  if (settings.padding === 'pss') {
    const salt = signingSalt(settings.saltLength, bitLength(modulus), digest.hash);
    if (salt < 0) return refuse(signatureProviderError(0x1c8c0103, 'rsa_pss_compute_saltlen', 'internal error', 211));
    if (Math.ceil((bitLength(modulus) - 1) / 8) < digest.hash.digestSize + salt + PSS_OVERHEAD) {
      return refuse(rsaError(0x6e, 'RSA_padding_add_PKCS1_PSS_mgf1', 'data too large for key size', 'rsa_pss.c', 199), RSA_LIBRARY_AT(631), ITEM_SIGN);
    }
    return loaded(pssAlgorithmName(name, salt, (settings.mgf1?.rsaName ?? name) as SignatureDigest));
  }
  if (settings.padding !== 'pkcs1') {
    return refuse(signatureProviderError(0x1c88010c, 'rsa_generate_signature_aid', 'unsupported', 270, 'Algorithm ID generation - pad mode: 5'));
  }
  if (digest.rsaName === 'md5sha1') {
    return refuse(signatureProviderError(0x1c88010c, 'rsa_generate_signature_aid', 'unsupported', 249, 'Algorithm ID generation - md NID: 114'));
  }
  if (rsaDigestInfo(name, new Uint8Array(digest.hash.digestSize)).length + PKCS1_OVERHEAD > byteLength(modulus)) {
    return refuse(rsaError(0x70, 'RSA_sign', 'digest too big for rsa key', 'rsa_sign.c', 306), RSA_LIBRARY_AT(589), ITEM_SIGN);
  }
  return loaded(signatureAlgorithmOf('rsa', name));
}

export function chosenSignatureAlgorithm(host: OpenSslHost, { key, digest: digestName, options }: SigningRequest): Loaded<PkiSignatureAlgorithm> {
  if (!canSign(key.algorithm)) return refused(withErrors(host, '', [CANNOT_SIGN]));
  const digest = findDigest(digestName ?? 'sha256');
  if (!isEdwards(key.algorithm)) {
    if (digest === null) return unknownDigest(host, key, digestName!);
    if (key.algorithm === 'rsa' && digest.rsaName === null) return refused(withErrors(host, '', [digestNotAllowed(digestName ?? digest.name)]));
  }
  const restricted = digest === null ? null : restrictionErrors(key, digest);
  if (restricted !== null) return refused(withErrors(host, '', restricted));
  const settings = settingsForKey(key, digest);
  for (const option of options) {
    const separator = option.indexOf(':');
    const errors = option.startsWith('digest:')
      ? [controlNotSupported('digest', option.slice(separator + 1))] : applyKeyOption(settings, option, key.algorithm);
    if (errors !== null) return refused(withErrors(host, `parameter error "${option}"`, errors));
  }
  if (isEdwards(key.algorithm)) return loaded(signatureAlgorithmOf(key.algorithm));
  if (key.algorithm === 'rsa') return rsaAlgorithm(host, key, digest!, settings);
  const name = digest!.rsaName as SignatureDigest | null;
  return name !== null && signatureAlgorithmExists(key.algorithm, name) ? loaded(signatureAlgorithmOf(key.algorithm, name)) : refused('');
}

const VERIFICATION_PARAMETERS: ReadonlySet<string> = new Set(['distid', 'hexdistid']);

export function verificationParameterRefusal(options: readonly string[]): string | null {
  const wrong = options.find((option) => !option.includes(':') || !VERIFICATION_PARAMETERS.has(option.slice(0, option.indexOf(':')))
    || (option.startsWith('hexdistid:') && !/^([0-9a-fA-F]{2}:?)*$/.test(option.slice('hexdistid:'.length))));
  return wrong === undefined ? null : `parameter error "${wrong}"`;
}

const ITEM_VERIFY: QueuedError = {
  code: 0x06880006, library: 'asn1 encoding routines', routine: 'ASN1_item_verify_ctx', reason: 'EVP lib', file: '../crypto/asn1/a_verify.c', line: 217,
};

export interface SignedItem {
  readonly key: PkiPublicKey;
  readonly content: Uint8Array;
  readonly algorithm: PkiSignatureAlgorithm;
  readonly signature: string;
}

export function itemVerificationErrors({ key, content, algorithm, signature }: SignedItem): readonly QueuedError[] {
  const scheme = signatureScheme(algorithm);
  const digest = scheme?.digest === null || scheme === null ? null : findDigest(scheme.digest);
  if (digest === null) return [ITEM_VERIFY];
  const settings: KeyOperationSettings = {
    ...settingsForKey(key, digest),
    ...(scheme!.pss === undefined ? {} : { padding: 'pss' as const, saltLength: scheme!.pss.saltLength, mgf1: findDigest(scheme!.pss.maskDigest) }),
  };
  return [...verifyDigestValue(key, digest.hash.digest(content), signatureToDer(algorithm, signature), digest, settings) ?? [], ITEM_VERIFY];
}
