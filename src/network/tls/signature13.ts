import { SHA256 } from '@/crypto/hash';
import { materialToPrivateKey, materialToPublicKey, rsaPssSign, rsaPssVerify } from '@/crypto/rsa';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { PkiKeyPair, type PkiKeyAlgorithm, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';

export type Tls13SignatureScheme = 'rsa_pss_rsae_sha256' | 'ecdsa_secp256r1_sha256' | 'ed25519';

export const SUPPORTED_SIGNATURE_SCHEMES: readonly Tls13SignatureScheme[] = ['rsa_pss_rsae_sha256', 'ecdsa_secp256r1_sha256', 'ed25519'];

export const CLIENT_HELLO_SIGNATURE_SCHEMES: readonly string[] = ['rsa_pss_rsae_sha256', 'rsa_pkcs1_sha256', 'ecdsa_secp256r1_sha256', 'ed25519'];

const PSS_SALT_LENGTH = 32;

const SCHEME_OF_KEY: Readonly<Record<PkiKeyAlgorithm, Tls13SignatureScheme>> = {
  rsa: 'rsa_pss_rsae_sha256', ecdsa: 'ecdsa_secp256r1_sha256', ed25519: 'ed25519',
};

const ED25519_PREFIX = 'ed25519:';

export function schemeForKey(algorithm: PkiKeyAlgorithm): Tls13SignatureScheme {
  return SCHEME_OF_KEY[algorithm];
}

export function signCertificateVerify(
  privateKey: PkiPrivateKey, content: Uint8Array,
): { scheme: Tls13SignatureScheme; signature: string } | null {
  const scheme = schemeForKey(privateKey.algorithm);
  if (scheme === 'ecdsa_secp256r1_sha256') return { scheme, signature: PkiKeyPair.sign(privateKey, content) };
  if (scheme === 'ed25519') return { scheme, signature: PkiKeyPair.sign(privateKey, content).slice(ED25519_PREFIX.length) };
  const key = materialToPrivateKey(privateKey.material);
  if (key === null) return null;
  try {
    return { scheme, signature: bytesToHex(rsaPssSign(key, content, SHA256, PSS_SALT_LENGTH)) };
  } catch {
    return null;
  }
}

export function verifyCertificateVerify(
  publicKey: PkiPublicKey, content: Uint8Array, scheme: string | undefined, signature: string,
): boolean {
  if (scheme === undefined || scheme !== schemeForKey(publicKey.algorithm)) return false;
  if (scheme === 'ecdsa_secp256r1_sha256') return PkiKeyPair.verify(publicKey, content, signature);
  if (scheme === 'ed25519') return /^[0-9a-f]{128}$/i.test(signature) && PkiKeyPair.verify(publicKey, content, `${ED25519_PREFIX}${signature}`);
  const key = materialToPublicKey(publicKey.material);
  if (key === null || !/^[0-9a-f]+$/i.test(signature) || signature.length % 2 !== 0) return false;
  return rsaPssVerify(key, content, hexToBytes(signature), SHA256, PSS_SALT_LENGTH);
}
