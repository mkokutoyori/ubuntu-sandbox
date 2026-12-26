import { base64ToBytes, bytesToBase64 } from '@/crypto/encoding';
import { bitStringBytes, children, der, parseDer, stringValue } from '@/network/pki/der/Asn1';
import { algorithmFrom, algorithmIdentifier, decodeSubjectPublicKeyInfo, encodeSubjectPublicKeyInfo, signatureFromDer, signatureToDer } from '@/network/pki/der/X509Der';
import { PkiKeyPair, type PkiKeyPair as KeyPair, type PkiPublicKey, type PkiSignatureAlgorithm } from '@/network/pki/PkiKeyPair';

export interface SignedPublicKey {
  readonly publicKey: PkiPublicKey;
  readonly challenge: string;
  readonly signatureAlgorithm: PkiSignatureAlgorithm;
  readonly signature: string;
  readonly signedBytes: Uint8Array;
}

export function decodeSpkac(text: string): SignedPublicKey | null {
  try {
    const [content, algorithm, signature] = children(parseDer(base64ToBytes(text.replace(/\s+/g, ''))));
    const [key, challenge] = children(content);
    const signatureAlgorithm = algorithmFrom(algorithm);
    return {
      publicKey: decodeSubjectPublicKeyInfo(key), challenge: stringValue(challenge), signatureAlgorithm,
      signature: signatureFromDer(signatureAlgorithm, bitStringBytes(signature).bytes), signedBytes: content.raw,
    };
  } catch { return null; }
}

export function encodeSpkac({ signatureAlgorithm, signature, signedBytes }: SignedPublicKey): string {
  return bytesToBase64(der.sequence(signedBytes, algorithmIdentifier(signatureAlgorithm), der.bitString(signatureToDer(signatureAlgorithm, signature))));
}

export function signSpkac(keys: Pick<KeyPair, 'publicKey' | 'privateKey'>, challenge: string, signatureAlgorithm: PkiSignatureAlgorithm): SignedPublicKey {
  const signedBytes = der.sequence(encodeSubjectPublicKeyInfo(keys.publicKey), der.ia5String(challenge));
  return {
    publicKey: keys.publicKey, challenge, signatureAlgorithm, signedBytes, signature: PkiKeyPair.sign(keys.privateKey, signedBytes, signatureAlgorithm),
  };
}

export function spkacIsValid(spkac: SignedPublicKey): boolean {
  return PkiKeyPair.verify(spkac.publicKey, spkac.signedBytes, spkac.signature, spkac.signatureAlgorithm);
}

