export type CipherFamily = 'AES-CBC' | 'AES-GCM' | '3DES' | 'DES' | 'OTHER';

export interface CipherShape {
  readonly family: CipherFamily;
  readonly keyBits: number;
  readonly keyword: string;
}

export function cipherShapeOf(word: string): CipherShape {
  const keyword = word.toLowerCase();
  const declared = /(128|192|256)/.exec(keyword);
  const aesBits = declared ? Number(declared[1]) : 128;
  if (keyword.includes('gcm')) return { family: 'AES-GCM', keyBits: aesBits, keyword };
  if (keyword.includes('3des')) return { family: '3DES', keyBits: 168, keyword };
  if (keyword.includes('des')) return { family: 'DES', keyBits: 56, keyword };
  if (keyword.includes('aes')) return { family: 'AES-CBC', keyBits: aesBits, keyword };
  return { family: 'OTHER', keyBits: 0, keyword };
}

export type HashName = 'md5' | 'sha1' | 'sha256' | 'sha384' | 'sha512';

export function hashNameOf(word: string): HashName | null {
  const compact = word.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^hmac|^esp|^ah/, '').replace(/hmac$/, '');
  if (compact === 'md5' || compact === 'md596') return 'md5';
  if (compact === 'sha' || compact === 'sha1' || compact === 'sha196') return 'sha1';
  if (compact === 'sha256' || compact === 'sha2256') return 'sha256';
  if (compact === 'sha384' || compact === 'sha2384') return 'sha384';
  if (compact === 'sha512' || compact === 'sha2512') return 'sha512';
  return null;
}

const DH_GROUP_BITS: Readonly<Record<number, number>> = Object.freeze({
  1: 768, 2: 1024, 5: 1536, 14: 2048, 15: 3072, 16: 4096, 19: 256, 20: 384, 21: 521, 24: 2048,
});

const ELLIPTIC_GROUPS: ReadonlySet<number> = new Set([19, 20, 21]);

export function dhGroupBits(group: number): number {
  return DH_GROUP_BITS[group] ?? group * 256;
}

export function isEllipticGroup(group: number): boolean {
  return ELLIPTIC_GROUPS.has(group);
}

export function dhGroupNumber(word: string | undefined): number | null {
  const digits = /(\d+)$/.exec(word ?? '');
  return digits ? Number(digits[1]) : null;
}
