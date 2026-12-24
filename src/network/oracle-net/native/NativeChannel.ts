import { concatBytes, equalBytes } from '@/crypto/encoding';
import { AES_FAMILY, DES_FAMILY, TRIPLE_DES_FAMILY, type BlockCipherFamily } from '@/crypto/cipher/blockCiphers';
import { createModeTransform, pkcs7Pad, pkcs7Unpad } from '@/crypto/cipher/blockModes';
import { Rc4 } from '@/crypto/cipher/rc4';
import { MD5, SHA1, SHA256, SHA384, SHA512, type HashAlgorithm } from '@/crypto/hash';
import { hmac } from '@/crypto/mac/hmac';
import type { PayloadGuard } from '../wire/NsStream';
import type { NetSide } from './NativeServiceOffer';

export interface NativeServicesInUse {
  readonly encryption: string | null;
  readonly integrity: string | null;
}

interface DirectionalCipher {
  encrypt(data: Uint8Array): Uint8Array;
  decrypt(data: Uint8Array): Uint8Array;
}

const TRAILER = Uint8Array.of(0);
const LARGEST_PADDING = 16;
const SEQUENCE_BYTES = 4;
const MAX_KEY_BYTES = 32;

const HASHES: Readonly<Record<string, HashAlgorithm>> = { MD5, SHA1, SHA256, SHA384, SHA512 };

const blockCipher = (family: BlockCipherFamily) => (key: Uint8Array): DirectionalCipher => {
  const primitive = family.create(key);
  const run = (direction: 'encrypt' | 'decrypt', data: Uint8Array): Uint8Array =>
    createModeTransform('cbc', primitive, direction, new Uint8Array(family.blockSize)).update(data);
  return {
    encrypt: (data) => run('encrypt', pkcs7Pad(data, family.blockSize)),
    decrypt: (data) => pkcs7Unpad(run('decrypt', data), family.blockSize),
  };
};

const streamCipher = (key: Uint8Array): DirectionalCipher => {
  const keystream = new Rc4(key);
  return { encrypt: (data) => keystream.process(data), decrypt: (data) => keystream.process(data) };
};

const CIPHERS: Readonly<Record<string, { readonly keyBytes: number; readonly create: (key: Uint8Array) => DirectionalCipher }>> = {
  AES256: { keyBytes: 32, create: blockCipher(AES_FAMILY) },
  AES192: { keyBytes: 24, create: blockCipher(AES_FAMILY) },
  AES128: { keyBytes: 16, create: blockCipher(AES_FAMILY) },
  '3DES168': { keyBytes: 24, create: blockCipher(TRIPLE_DES_FAMILY) },
  '3DES112': { keyBytes: 16, create: blockCipher(TRIPLE_DES_FAMILY) },
  DES: { keyBytes: 8, create: blockCipher(DES_FAMILY) },
  DES40: { keyBytes: 8, create: (key) => blockCipher(DES_FAMILY)(concatBytes([new Uint8Array(3), key.subarray(3)])) },
  RC4_256: { keyBytes: 32, create: streamCipher },
  RC4_128: { keyBytes: 16, create: streamCipher },
  RC4_56: { keyBytes: 7, create: streamCipher },
  RC4_40: { keyBytes: 5, create: streamCipher },
};

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

class Direction {
  private sequence = 0;
  readonly cipher: DirectionalCipher | null;
  private readonly checksumKey: Uint8Array;

  constructor(secret: Uint8Array, writer: NetSide, services: NativeServicesInUse) {
    const keyFor = (purpose: string): Uint8Array => hmac(SHA256, secret, ascii(`${writer} ${purpose}`)).subarray(0, MAX_KEY_BYTES);
    const cipher = services.encryption === null ? null : CIPHERS[services.encryption];
    this.cipher = cipher === null ? null : cipher.create(keyFor('encryption').slice(0, cipher.keyBytes));
    this.checksumKey = keyFor('checksum');
  }

  checksum(hash: HashAlgorithm, payload: Uint8Array): Uint8Array {
    const counter = new Uint8Array(SEQUENCE_BYTES);
    new DataView(counter.buffer).setUint32(0, this.sequence++, false);
    return hash.digest(concatBytes([payload, this.checksumKey, counter]));
  }
}

export class NativeChannel implements PayloadGuard {
  private readonly writing: Direction;
  private readonly reading: Direction;
  private readonly hash: HashAlgorithm | null;

  constructor(side: NetSide, secret: Uint8Array, readonly services: NativeServicesInUse) {
    this.writing = new Direction(secret, side, services);
    this.reading = new Direction(secret, side === 'SERVER' ? 'CLIENT' : 'SERVER', services);
    this.hash = services.integrity === null ? null : HASHES[services.integrity];
  }

  get overhead(): number {
    return TRAILER.length + (this.hash?.digestSize ?? 0) + (this.services.encryption === null ? 0 : LARGEST_PADDING);
  }

  seal(payload: Uint8Array): Uint8Array {
    const checked = this.hash === null ? payload : concatBytes([payload, this.writing.checksum(this.hash, payload)]);
    return concatBytes([this.writing.cipher?.encrypt(checked) ?? checked, TRAILER]);
  }

  open(payload: Uint8Array): Uint8Array | null {
    const body = payload.subarray(0, payload.length - TRAILER.length);
    let checked: Uint8Array;
    try { checked = this.reading.cipher?.decrypt(body) ?? body; } catch { return null; }
    if (this.hash === null) return checked;
    const text = checked.subarray(0, Math.max(0, checked.length - this.hash.digestSize));
    const expected = this.reading.checksum(this.hash, text);
    return equalBytes(checked.subarray(text.length), expected) ? text : null;
  }
}
