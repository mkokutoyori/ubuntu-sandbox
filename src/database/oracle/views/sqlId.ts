import { md5 } from '@/crypto/hash/md5';
import { utf8ToBytes } from '@/crypto/encoding';
import { remembering } from '@/network/core/Remembered';

const SQL_ID_ALPHABET = '0123456789abcdfghjkmnpqrstuvwxyz';
const SQL_ID_LENGTH = 13;
const SQL_ID_DIGIT_BITS = 5n;
const SQL_ID_DIGIT_MASK = 31n;
const SQL_TEXT_LENGTH = 1000;

export interface SqlIdentity {
  readonly sqlId: string;
  readonly hashValue: number;
}

export const sqlIdentity = remembering((text: string): SqlIdentity => {
  const digest = md5(utf8ToBytes(`${text}\0`));
  const words = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const high = words.getUint32(8, true);
  const low = words.getUint32(12, true);
  let value = (BigInt(high) << 32n) | BigInt(low);
  let sqlId = '';
  for (let digit = 0; digit < SQL_ID_LENGTH; digit++) {
    sqlId = SQL_ID_ALPHABET[Number(value & SQL_ID_DIGIT_MASK)] + sqlId;
    value >>= SQL_ID_DIGIT_BITS;
  }
  return Object.freeze({ sqlId, hashValue: low });
});

export function singleLineSqlText(text: string): string {
  return text.replace(/[\n\t]/g, ' ');
}

export function firstThousandSqlText(text: string): string {
  return singleLineSqlText(text).slice(0, SQL_TEXT_LENGTH);
}
