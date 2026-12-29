import { systemRandom } from '@/crypto/random';
import { isEncryptedPrivateKeyPem, pemToPrivateKeyWithPassphrase, pemToPublicKey, publicKeyToPem, traditionalEncryptedKeyToPem } from '@/network/pki/pem';
import { publicKeyOf, type PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { PEM_CIPHER_NAMES, passphraseProblem, type PemCipher } from './TrustpointPem';

export interface KeyPairPem {
  readonly publicPem: string;
  readonly privatePem: string;
}

export type Refused = { readonly error: string };

export interface ExportableKey {
  readonly exportable: boolean;
  readonly privateKey: PkiPrivateKey | null;
}

export function keyPairToPem(label: string, key: ExportableKey | null, cipher: PemCipher, phrase: string): KeyPairPem | Refused {
  const problem = passphraseProblem(phrase);
  if (problem) return { error: problem };
  if (!key || !key.privateKey) return { error: `% Key pair ${label} does not exist` };
  if (!key.exportable) return { error: `% Key pair ${label} is not exportable` };
  return {
    publicPem: publicKeyToPem(publicKeyOf(key.privateKey)),
    privatePem: traditionalEncryptedKeyToPem(key.privateKey, phrase, PEM_CIPHER_NAMES[cipher], systemRandom),
  };
}

export function keyPairFromPem(publicText: string, privateText: string, phrase: string): { readonly privateKey: PkiPrivateKey } | Refused {
  const problem = passphraseProblem(phrase);
  if (problem) return { error: problem };
  const publicKey = pemToPublicKey(publicText);
  if (!publicKey) return { error: '% The public key PEM could not be read' };
  if (!isEncryptedPrivateKeyPem(privateText)) return { error: '% The private key PEM is not encrypted' };
  const privateKey = pemToPrivateKeyWithPassphrase(privateText, phrase);
  if (!privateKey) return { error: '% Unable to decrypt the private key: wrong password phrase or damaged PEM' };
  if (publicKeyOf(privateKey).material !== publicKey.material) return { error: '% The public key does not match the private key' };
  return { privateKey };
}
