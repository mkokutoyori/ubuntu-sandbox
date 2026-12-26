import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { materialToEcPrivate, materialToEcPublic } from '@/crypto/ecc';
import { materialToDsaPrivate, materialToDsaPublic } from '@/crypto/dsa';
import { materialToPrivateKey, materialToPublicKey, rsaSign, rsaVerify } from '@/crypto/rsa';
import { isEdwards, rawKeyOf } from '@/network/pki/rawKeys';
import { PkiKeyPair, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { chosenScheme, signWithScheme, verifyWithScheme } from '../signatureSchemes';
import type { LegacyVersion } from './legacyCipherSuites';

const isRealKey = ({ material }: PkiPublicKey): boolean =>
  (materialToPrivateKey(material) ?? materialToPublicKey(material) ?? materialToEcPrivate(material) ?? materialToEcPublic(material)
    ?? rawKeyOf(material) ?? materialToDsaPrivate(material) ?? materialToDsaPublic(material)) !== null;

const defaultScheme = (key: PkiPublicKey): string => (key.algorithm === 'ecdsa' ? 'ecdsa_secp256r1_sha256' : 'rsa_pkcs1_sha256');

export const signsLegacy = (key: PkiPublicKey, version: LegacyVersion, keyExchange: string): boolean =>
  (key.pss === undefined && !isEdwards(key.algorithm)) || (version === '1.2' && keyExchange !== 'RSA');

export function signatureAlgorithmName(key: PkiPrivateKey, version: LegacyVersion, shared: readonly string[]): string | null {
  if (version !== '1.2') return key.algorithm === 'ecdsa' ? 'ecdsa_sha1' : key.algorithm === 'dsa' ? 'dsa_sha1' : 'rsa_md5_sha1';
  if (!isRealKey(key)) return shared.find((scheme) => scheme === defaultScheme(key)) ?? null;
  return chosenScheme(key, shared, false);
}

export function signLegacy(key: PkiPrivateKey, version: LegacyVersion, data: Uint8Array, scheme: string): string {
  if (!isRealKey(key)) return PkiKeyPair.sign(key, bytesToHex(data));
  if (version === '1.2') return signWithScheme(key, data, scheme) ?? '';
  if (key.algorithm === 'ecdsa') return PkiKeyPair.sign(key, data, 'ecdsa-with-SHA1');
  if (key.algorithm === 'dsa') return PkiKeyPair.sign(key, data, 'dsaWithSHA1');
  return bytesToHex(rsaSign(materialToPrivateKey(key.material)!, data, 'md5sha1'));
}

export function verifyLegacy(key: PkiPublicKey, version: LegacyVersion, data: Uint8Array, signature: string, scheme = defaultScheme(key)): boolean {
  if (!isRealKey(key)) return PkiKeyPair.verify(key, bytesToHex(data), signature);
  if (version === '1.2') return verifyWithScheme(key, data, scheme, signature);
  if (key.algorithm === 'ecdsa') return PkiKeyPair.verify(key, data, signature, 'ecdsa-with-SHA1');
  if (key.algorithm === 'dsa') return PkiKeyPair.verify(key, data, signature, 'dsaWithSHA1');
  return key.pss === undefined && /^(?:[0-9a-f]{2})+$/i.test(signature) && rsaVerify(materialToPublicKey(key.material)!, data, hexToBytes(signature), 'md5sha1');
}
