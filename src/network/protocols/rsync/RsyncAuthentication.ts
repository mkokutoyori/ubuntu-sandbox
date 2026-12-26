import { bytesToBase64, concatBytes, fileTextToBytes } from '@/crypto/encoding';
import { md5 } from '@/crypto/hash/md5';

export function daemonHash(secret: string, challenge: string): string {
  return bytesToBase64(md5(concatBytes([fileTextToBytes(secret), fileTextToBytes(challenge)]))).replace(/=+$/, '');
}
