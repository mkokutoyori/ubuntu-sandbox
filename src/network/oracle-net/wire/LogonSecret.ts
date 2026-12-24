import { AES_FAMILY } from '@/crypto/cipher/blockCiphers';
import { createModeTransform, pkcs7Pad, pkcs7Unpad } from '@/crypto/cipher/blockModes';
import { generateModpKeyPair, modpFromHex, modpGroup, modpSharedSecret, modpToHex, type ModpGroup, type ModpKeyPair } from '@/crypto/dh/modp';
import { bytesToHex, concatBytes, hexToBytes } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import { SHA256 } from '@/crypto/hash';

const EXCHANGE_GROUP = 2;
const SALT_BYTES = 16;

function exchangeGroup(): ModpGroup {
  const group = modpGroup(EXCHANGE_GROUP);
  if (group === undefined) throw new Error(`no group ${EXCHANGE_GROUP}`);
  return group;
}

export class LogonSecret {
  private readonly pair: ModpKeyPair = generateModpKeyPair(exchangeGroup());

  get publicKey(): string { return modpToHex(this.pair.publicKey); }

  hide(password: string, peerKey: string): string | null {
    const key = this.keyWith(peerKey);
    if (key === null) return null;
    const clear = concatBytes([systemRandom(SALT_BYTES), new TextEncoder().encode(password)]);
    return bytesToHex(this.run('encrypt', key, pkcs7Pad(clear, AES_FAMILY.blockSize)));
  }

  reveal(hidden: string, peerKey: string): string | null {
    const key = this.keyWith(peerKey);
    if (key === null) return null;
    try {
      const clear = pkcs7Unpad(this.run('decrypt', key, hexToBytes(hidden)), AES_FAMILY.blockSize);
      return new TextDecoder().decode(clear.subarray(SALT_BYTES));
    } catch { return null; }
  }

  private keyWith(peerKey: string): Uint8Array | null {
    const secret = modpSharedSecret(this.pair, modpFromHex(peerKey));
    return secret === null ? null : SHA256.digest(hexToBytes(modpToHex(secret)));
  }

  private run(direction: 'encrypt' | 'decrypt', key: Uint8Array, data: Uint8Array): Uint8Array {
    return createModeTransform('cbc', AES_FAMILY.create(key), direction, new Uint8Array(AES_FAMILY.blockSize)).update(data);
  }
}
