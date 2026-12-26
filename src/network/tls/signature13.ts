import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { materialToEcPublic } from '@/crypto/ecc';
import { SHA256 } from '@/crypto/hash';
import { materialToPrivateKey, materialToPublicKey, rsaPssSign, rsaPssVerify } from '@/crypto/rsa';
import { pssKeyAllows } from '@/network/pki/signatureAlgorithms';
import { PkiKeyPair, type PkiPrivateKey, type PkiPublicKey, type PkiSignatureAlgorithm } from '@/network/pki/PkiKeyPair';

export type Tls13SignatureScheme =
  | 'rsa_pss_rsae_sha256' | 'rsa_pss_pss_sha256' | 'ecdsa_secp256r1_sha256' | 'ecdsa_secp384r1_sha384' | 'ecdsa_secp521r1_sha512' | 'ed25519';

export const SUPPORTED_SIGNATURE_SCHEMES: readonly Tls13SignatureScheme[] = [
  'rsa_pss_rsae_sha256', 'rsa_pss_pss_sha256', 'ecdsa_secp256r1_sha256', 'ed25519', 'ecdsa_secp384r1_sha384', 'ecdsa_secp521r1_sha512',
];

export const CLIENT_HELLO_SIGNATURE_SCHEMES: readonly string[] = [
  'rsa_pss_rsae_sha256', 'rsa_pss_pss_sha256', 'rsa_pkcs1_sha256', 'ecdsa_secp256r1_sha256', 'ed25519', 'ecdsa_secp384r1_sha384', 'ecdsa_secp521r1_sha512',
];

const PSS_SALT_LENGTH = 32;

const SCHEME_OF_CURVE: Readonly<Record<string, Tls13SignatureScheme>> = {
  nistp256: 'ecdsa_secp256r1_sha256', nistp384: 'ecdsa_secp384r1_sha384', nistp521: 'ecdsa_secp521r1_sha512',
};

const ED25519_PREFIX = 'ed25519:';

const ECDSA_ALGORITHMS: Readonly<Record<string, PkiSignatureAlgorithm>> = {
  ecdsa_secp256r1_sha256: 'ecdsa-with-SHA256', ecdsa_secp384r1_sha384: 'ecdsa-with-SHA384', ecdsa_secp521r1_sha512: 'ecdsa-with-SHA512',
};

export interface PeerSignature {
  readonly digest: string | null;
  readonly type: string;
}

export function peerSignatureOf(scheme: string): PeerSignature {
  if (scheme === 'ed25519') return { digest: null, type: 'Ed25519' };
  const digest = scheme.slice(scheme.lastIndexOf('_') + 1).toUpperCase();
  if (scheme.startsWith('ecdsa')) return { digest, type: 'ECDSA' };
  return { digest, type: scheme.startsWith('rsa_pss') ? 'RSA-PSS' : 'RSA' };
}

export function ecdsaAlgorithmOfScheme(scheme: string): PkiSignatureAlgorithm | undefined {
  return ECDSA_ALGORITHMS[scheme];
}

export function schemeForKey(key: PkiPublicKey): Tls13SignatureScheme {
  if (key.algorithm === 'rsa') return key.pss === undefined ? 'rsa_pss_rsae_sha256' : 'rsa_pss_pss_sha256';
  if (key.algorithm === 'ed25519') return 'ed25519';
  return SCHEME_OF_CURVE[materialToEcPublic(key.material)?.curve.name ?? 'nistp256'] ?? 'ecdsa_secp256r1_sha256';
}

export const allowsTlsPss = ({ pss }: PkiPublicKey): boolean =>
  pss === undefined || pssKeyAllows(pss, { digest: 'sha256', pss: { saltLength: PSS_SALT_LENGTH, maskDigest: 'sha256' } });

export function signCertificateVerify(
  privateKey: PkiPrivateKey, content: Uint8Array,
): { scheme: Tls13SignatureScheme; signature: string } | null {
  const scheme = schemeForKey(privateKey);
  if (scheme === 'ed25519') return { scheme, signature: PkiKeyPair.sign(privateKey, content).slice(ED25519_PREFIX.length) };
  const algorithm = ECDSA_ALGORITHMS[scheme];
  if (algorithm !== undefined) return { scheme, signature: PkiKeyPair.sign(privateKey, content, algorithm) };
  const key = materialToPrivateKey(privateKey.material);
  if (key === null || !allowsTlsPss(privateKey)) return null;
  try {
    return { scheme, signature: bytesToHex(rsaPssSign(key, content, SHA256, PSS_SALT_LENGTH)) };
  } catch {
    return null;
  }
}

export function verifyCertificateVerify(
  publicKey: PkiPublicKey, content: Uint8Array, scheme: string | undefined, signature: string,
): boolean {
  if (scheme === undefined || scheme !== schemeForKey(publicKey)) return false;
  if (scheme === 'ed25519') return /^[0-9a-f]{128}$/i.test(signature) && PkiKeyPair.verify(publicKey, content, `${ED25519_PREFIX}${signature}`);
  const algorithm = ECDSA_ALGORITHMS[scheme];
  if (algorithm !== undefined) return PkiKeyPair.verify(publicKey, content, signature, algorithm);
  const key = materialToPublicKey(publicKey.material);
  if (!allowsTlsPss(publicKey)) return false;
  if (key === null || !/^[0-9a-f]+$/i.test(signature) || signature.length % 2 !== 0) return false;
  return rsaPssVerify(key, content, hexToBytes(signature), SHA256, PSS_SALT_LENGTH);
}
