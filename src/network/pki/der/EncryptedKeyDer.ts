import type { PkiPrivateKey } from '../PkiKeyPair';
import { children, der, parseDer } from './Asn1';
import { decodePrivateKeyPkcs8, encodePrivateKeyPkcs8 } from './KeyDer';
import { DEFAULT_PBE_ITERATIONS, openWithPassword, sealWithPassword, type KeyDerivationChoice } from './PasswordEncryption';

export type KeyEncryptionCipher = string;

export function encryptPrivateKeyPkcs8(
  key: PkiPrivateKey, passphrase: string, random: (length: number) => Uint8Array, iterations = DEFAULT_PBE_ITERATIONS,
  cipher: KeyEncryptionCipher = 'aes-256-cbc', derivation?: KeyDerivationChoice,
): Uint8Array {
  const sealed = sealWithPassword(encodePrivateKeyPkcs8(key), passphrase, random, iterations, cipher, derivation);
  return der.sequence(sealed.algorithm, der.octetString(sealed.ciphertext));
}

export function decryptPrivateKeyPkcs8(bytes: Uint8Array, passphrase: string): PkiPrivateKey | null {
  try {
    const [algorithm, data] = children(parseDer(bytes));
    return decodePrivateKeyPkcs8(openWithPassword(algorithm, data.content, passphrase));
  } catch {
    return null;
  }
}
