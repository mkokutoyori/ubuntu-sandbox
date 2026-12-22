import { publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from './PkiKeyPair';

export function privateKeyPairsWith(publicKey: PkiPublicKey, privateKey: PkiPrivateKey): boolean {
  return publicKey.algorithm === privateKey.algorithm && publicKeyOf(privateKey).material === publicKey.material;
}
