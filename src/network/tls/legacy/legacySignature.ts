import { rsaSign, rsaVerify, rsaPssSign, rsaPssVerify, materialToPrivateKey, materialToPublicKey } from '@/crypto/rsa';
import { SHA256 } from '@/crypto/hash';
import { materialToEcPrivate, materialToEcPublic } from '@/crypto/ecc';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { PkiKeyPair, type PkiPrivateKey, type PkiPublicKey, type PkiSignatureAlgorithm } from '@/network/pki/PkiKeyPair';
import { allowsTlsPss, ecdsaAlgorithmOfScheme } from '../signature13';
import type { LegacyVersion } from './legacyCipherSuites';

const RSA_PSS_SCHEME = 'rsa_pss_rsae_sha256';
const PSS_KEY_SCHEME = 'rsa_pss_pss_sha256';
const PSS_SALT_LENGTH = 32;

const PSS_MINIMUM_MODULUS_BYTES = 2 + 32 + PSS_SALT_LENGTH;

const ECDSA_SCHEMES = ['ecdsa_secp256r1_sha256', 'ecdsa_secp384r1_sha384', 'ecdsa_secp521r1_sha512'];

function ecdsaAlgorithm(version: LegacyVersion, scheme: string | undefined): PkiSignatureAlgorithm {
  if (version !== '1.2') return 'ecdsa-with-SHA1';
  return (scheme === undefined ? undefined : ecdsaAlgorithmOfScheme(scheme)) ?? 'ecdsa-with-SHA256';
}

function modulusBytes(key: PkiPrivateKey): number {
  const parsed = materialToPrivateKey(key.material);
  return parsed === null ? 0 : Math.ceil(parsed.n.toString(16).length / 2);
}

export const signsLegacy = (key: PkiPublicKey, version: LegacyVersion, keyExchange: string): boolean =>
  key.pss === undefined || (version === '1.2' && keyExchange !== 'RSA' && allowsTlsPss(key));

export function signatureAlgorithmName(
  key: PkiPrivateKey, version: LegacyVersion, peerOffered: readonly string[] = [],
): string {
  if (key.algorithm === 'ecdsa') return version === '1.2' ? ECDSA_SCHEMES.find((scheme) => peerOffered.includes(scheme)) ?? ECDSA_SCHEMES[0] : 'ecdsa_sha1';
  if (key.pss !== undefined) return PSS_KEY_SCHEME;
  if (version !== '1.2') return 'rsa_md5_sha1';
  return peerOffered.includes(RSA_PSS_SCHEME) && modulusBytes(key) >= PSS_MINIMUM_MODULUS_BYTES ? RSA_PSS_SCHEME : 'rsa_pkcs1_sha256';
}

export function signLegacy(privateKey: PkiPrivateKey, version: LegacyVersion, data: Uint8Array, scheme?: string): string {
  if (privateKey.algorithm === 'ecdsa') {
    if (materialToEcPrivate(privateKey.material) === null) return PkiKeyPair.sign(privateKey, bytesToHex(data));
    return PkiKeyPair.sign(privateKey, data, ecdsaAlgorithm(version, scheme));
  }
  const key = materialToPrivateKey(privateKey.material);
  if (key === null) return PkiKeyPair.sign(privateKey, bytesToHex(data));
  if (scheme === RSA_PSS_SCHEME || privateKey.pss !== undefined) return bytesToHex(rsaPssSign(key, data, SHA256, PSS_SALT_LENGTH));
  return bytesToHex(rsaSign(key, data, version === '1.2' ? 'sha256' : 'md5sha1'));
}

export function verifyLegacy(
  publicKey: PkiPublicKey, version: LegacyVersion, data: Uint8Array, signature: string, scheme?: string,
): boolean {
  if (publicKey.algorithm === 'ecdsa') {
    if (materialToEcPublic(publicKey.material) === null) return PkiKeyPair.verify(publicKey, bytesToHex(data), signature);
    return PkiKeyPair.verify(publicKey, data, signature, ecdsaAlgorithm(version, scheme));
  }
  const key = materialToPublicKey(publicKey.material);
  if (key === null) return PkiKeyPair.verify(publicKey, bytesToHex(data), signature);
  if (!/^[0-9a-f]+$/i.test(signature) || signature.length % 2 !== 0) return false;
  if ((scheme === PSS_KEY_SCHEME) !== (publicKey.pss !== undefined) || !allowsTlsPss(publicKey)) return false;
  if (scheme === RSA_PSS_SCHEME || scheme === PSS_KEY_SCHEME) return rsaPssVerify(key, data, hexToBytes(signature), SHA256, PSS_SALT_LENGTH);
  return rsaVerify(key, data, hexToBytes(signature), version === '1.2' ? 'sha256' : 'md5sha1');
}
