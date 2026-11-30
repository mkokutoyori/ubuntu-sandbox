import { aesCmac } from '@/crypto/mac';
import { utf8ToBytes } from '@/crypto/encoding';

export function ieee8021xKdf(key: Uint8Array, label: string, context: Uint8Array, bits: number): Uint8Array {
  if (key.length !== 16 && key.length !== 32) throw new Error('KDF key must be 128 or 256 bits');
  const labelBytes = utf8ToBytes(label);
  const blocks = Math.ceil(bits / 128);
  const out = new Uint8Array(blocks * 16);
  for (let counter = 1; counter <= blocks; counter++) {
    const message = new Uint8Array(1 + labelBytes.length + 1 + context.length + 2);
    message[0] = counter;
    message.set(labelBytes, 1);
    message.set(context, 2 + labelBytes.length);
    message[message.length - 2] = (bits >> 8) & 0xff;
    message[message.length - 1] = bits & 0xff;
    out.set(aesCmac(key, message), (counter - 1) * 16);
  }
  return out.slice(0, bits / 8);
}

function keyIdContext(ckn: Uint8Array): Uint8Array {
  const context = new Uint8Array(16);
  context.set(ckn.slice(0, 16));
  return context;
}

export function deriveIck(cak: Uint8Array, ckn: Uint8Array): Uint8Array {
  return ieee8021xKdf(cak, 'IEEE8021 ICK', keyIdContext(ckn), cak.length * 8);
}

export function deriveKek(cak: Uint8Array, ckn: Uint8Array): Uint8Array {
  return ieee8021xKdf(cak, 'IEEE8021 KEK', keyIdContext(ckn), cak.length * 8);
}
