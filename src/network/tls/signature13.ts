import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { chosenScheme, schemeFitsKey, signatureSchemeNamed, signWithScheme, verifyWithScheme } from './signatureSchemes';

export const SUPPORTED_SIGNATURE_SCHEMES: readonly string[] = [
  'ecdsa_secp256r1_sha256', 'ecdsa_secp384r1_sha384', 'ecdsa_secp521r1_sha512', 'ed25519',
  'rsa_pss_pss_sha256', 'rsa_pss_pss_sha384', 'rsa_pss_pss_sha512', 'rsa_pss_rsae_sha256', 'rsa_pss_rsae_sha384', 'rsa_pss_rsae_sha512',
  'rsa_pkcs1_sha256', 'rsa_pkcs1_sha384', 'rsa_pkcs1_sha512', 'ecdsa_sha224', 'rsa_pkcs1_sha224',
];

export const CLIENT_HELLO_SIGNATURE_SCHEMES: readonly string[] = SUPPORTED_SIGNATURE_SCHEMES;

export interface PeerSignature {
  readonly digest: string | null;
  readonly type: string;
}

const TYPE_TEXTS: Readonly<Record<string, string>> = {
  ecdsa: 'ECDSA', 'pss-rsae': 'RSA-PSS', 'pss-pss': 'RSA-PSS', pkcs1: 'RSA', dsa: 'DSA', ed25519: 'Ed25519', ed448: 'Ed448',
};

export function peerSignatureOf(scheme: string): PeerSignature {
  const { family = 'pkcs1', digest = null } = signatureSchemeNamed(scheme) ?? {};
  return { digest: digest?.toUpperCase() ?? null, type: TYPE_TEXTS[family] };
}

export const sharedSchemes = (peer: readonly string[], own: readonly string[] = SUPPORTED_SIGNATURE_SCHEMES): readonly string[] =>
  peer.filter((scheme) => own.includes(scheme));

export function signCertificateVerify(
  privateKey: PkiPrivateKey, content: Uint8Array, offered: readonly string[] = SUPPORTED_SIGNATURE_SCHEMES,
): { scheme: string; signature: string } | null {
  const scheme = chosenScheme(privateKey, offered, true);
  if (scheme === null) return null;
  try {
    const signature = signWithScheme(privateKey, content, scheme);
    return signature === null ? null : { scheme, signature };
  } catch {
    return null;
  }
}

export function verifyCertificateVerify(publicKey: PkiPublicKey, content: Uint8Array, scheme: string | undefined, signature: string): boolean {
  return scheme !== undefined && schemeFitsKey(publicKey, scheme, true) && verifyWithScheme(publicKey, content, scheme, signature);
}
