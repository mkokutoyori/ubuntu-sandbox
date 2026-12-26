import { equalBytes } from '@/crypto/encoding';
import { der, type DerNode } from '@/network/pki/der/Asn1';
import { signatureAlgorithmExists, signatureAlgorithmOf, signatureScheme, type SignatureDigest } from '@/network/pki/signatureAlgorithms';
import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { algorithm, RSA_ENCRYPTION } from './SignedData';
import type { OpenSslDigest } from './OpenSslDigests';
import { digestNotAllowed, type QueuedError } from './OpenSslErrorQueue';
import { defaultSettings, signDigestValue, signatureDigestRefusal, verifyDigestValue, type KeyOperationSettings, type Signed } from './OpenSslSigning';

export const DEFAULT_MESSAGE_DIGEST = 'sha256';

export function keySignatureAlgorithm(key: { readonly algorithm: PkiPublicKey['algorithm'] }, digest: OpenSslDigest): Uint8Array | null {
  if (key.algorithm === 'rsa') return algorithm(RSA_ENCRYPTION, der.null());
  const name = digest.rsaName as SignatureDigest | null;
  if (name === null || !signatureAlgorithmExists(key.algorithm, name)) return null;
  return algorithm(signatureScheme(signatureAlgorithmOf(key.algorithm, name))!.oid);
}

export function signedDigest(
  key: PkiPrivateKey, digest: OpenSslDigest, content: Uint8Array, digestLabel: string, random: (length: number) => Uint8Array,
  settings: KeyOperationSettings = { ...defaultSettings(), digest },
): Signed {
  const refusal = signatureDigestRefusal(key, digest);
  if (refusal !== null) return { ok: false, errors: digest.rsaName === null ? [digestNotAllowed(digestLabel)] : refusal };
  return signDigestValue(key, digest.hash.digest(content), digest, settings, random);
}

export function signatureErrors(
  key: PkiPublicKey, digest: OpenSslDigest, content: Uint8Array, signature: Uint8Array, settings: KeyOperationSettings = { ...defaultSettings(), digest },
): readonly QueuedError[] | null {
  return verifyDigestValue(key, digest.hash.digest(content), signature, digest, settings);
}

export function carriesDigest(value: DerNode | null, digest: OpenSslDigest, content: Uint8Array): 'missing' | 'wrong length' | 'different' | 'same' {
  if (value === null) return 'missing';
  const own = digest.hash.digest(content);
  if (own.length !== value.content.length) return 'wrong length';
  return equalBytes(own, value.content) ? 'same' : 'different';
}
