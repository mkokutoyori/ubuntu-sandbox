import { pemToPrivateKey, privateKeyToPem } from '@/network/pki/pem';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';

const writtenKeys = new WeakMap<PkiPrivateKey, string>();

export function writtenKey(privateKey: PkiPrivateKey): string {
  const pem = writtenKeys.get(privateKey) ?? privateKeyToPem(privateKey);
  writtenKeys.set(privateKey, pem);
  return pem;
}

export function readKey(pem: string): PkiPrivateKey | null {
  const privateKey = pemToPrivateKey(pem);
  if (privateKey) writtenKeys.set(privateKey, pem);
  return privateKey;
}
