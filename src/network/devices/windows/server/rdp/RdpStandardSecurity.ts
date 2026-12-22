import { Rc4 } from '@/crypto/cipher/rc4';
import { md5, sha1 } from '@/crypto/hash';
import { concatBytes } from '@/crypto/encoding';

export const RANDOM_LENGTH = 32;
const SECRET_HALF_LENGTH = 24;
const KEY_LENGTH = 16;
const SIGNATURE_LENGTH = 8;
const KEY_UPDATE_INTERVAL = 4096;
const PAD_1 = new Uint8Array(40).fill(0x36);
const PAD_2 = new Uint8Array(48).fill(0x5c);

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

function saltedHash(secret: Uint8Array, label: string, first: Uint8Array, second: Uint8Array): Uint8Array {
  return md5(concatBytes([secret, sha1(concatBytes([ascii(label), secret, first, second]))]));
}

function macKeyHash(key: Uint8Array, data: readonly Uint8Array[]): Uint8Array {
  return md5(concatBytes([key, PAD_2, sha1(concatBytes([key, PAD_1, ...data]))]));
}

export interface RdpSessionKeys {
  readonly sign: Uint8Array;
  readonly clientToServer: Uint8Array;
  readonly serverToClient: Uint8Array;
}

export function deriveSessionKeys(clientRandom: Uint8Array, serverRandom: Uint8Array): RdpSessionKeys {
  const preMaster = concatBytes([clientRandom.subarray(0, SECRET_HALF_LENGTH), serverRandom.subarray(0, SECRET_HALF_LENGTH)]);
  const master = concatBytes(['A', 'BB', 'CCC'].map((label) => saltedHash(preMaster, label, clientRandom, serverRandom)));
  const [sign, server, client] = ['X', 'YY', 'ZZZ'].map((label) => saltedHash(master, label, clientRandom, serverRandom));
  const finalKey = (half: Uint8Array): Uint8Array => md5(concatBytes([half, clientRandom, serverRandom]));
  return { sign, serverToClient: finalKey(server), clientToServer: finalKey(client) };
}

function littleEndian32(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]);
}

export class RdpRc4Direction {
  private key: Uint8Array;
  private cipher: Rc4;
  private uses = 0;

  constructor(private readonly initialKey: Uint8Array, private readonly signKey: Uint8Array) {
    this.key = initialKey;
    this.cipher = new Rc4(initialKey);
  }

  encrypt(plaintext: Uint8Array): Uint8Array {
    const signature = this.signature(plaintext);
    return concatBytes([signature, this.process(plaintext)]);
  }

  decrypt(packet: Uint8Array): Uint8Array | null {
    if (packet.length < SIGNATURE_LENGTH) return null;
    const plaintext = this.process(packet.subarray(SIGNATURE_LENGTH));
    const expected = this.signature(plaintext);
    return expected.every((byte, index) => byte === packet[index]) ? plaintext : null;
  }

  private signature(plaintext: Uint8Array): Uint8Array {
    return macKeyHash(this.signKey, [littleEndian32(plaintext.length), plaintext]).subarray(0, SIGNATURE_LENGTH);
  }

  private process(data: Uint8Array): Uint8Array {
    if (this.uses >= KEY_UPDATE_INTERVAL) this.updateKey();
    this.uses++;
    return this.cipher.process(data);
  }

  private updateKey(): void {
    const temporary = macKeyHash(this.initialKey, [this.key]).subarray(0, KEY_LENGTH);
    this.key = new Rc4(temporary).process(temporary);
    this.cipher = new Rc4(this.key);
    this.uses = 0;
  }
}
