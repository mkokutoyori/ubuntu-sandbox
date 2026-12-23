import { crc32MostSignificantFirst, gostHash94, haval256, md5, ripemd160, sha1, sha256, sha512, tiger, whirlpool } from '@/crypto/hash';
import { crc32 } from '@/network/rsyslog/Zlib';

export type AttributeSet = bigint;

export type AttributeKey =
  | 'filename' | 'linkname' | 'perm' | 'uid' | 'gid' | 'size' | 'atime' | 'ctime' | 'mtime' | 'inode' | 'bcount' | 'linkcount'
  | 'md5' | 'sha1' | 'rmd160' | 'tiger' | 'crc32' | 'haval' | 'gost' | 'crc32b' | 'attr' | 'acl' | 'bsize' | 'rdev' | 'dev'
  | 'allhashsums' | 'sizeg' | 'checkinode' | 'allownewfile' | 'allowrmfile' | 'sha256' | 'sha512' | 'selinux' | 'xattrs'
  | 'whirlpool' | 'ftype' | 'e2fsattrs' | 'capabilities' | 'stribog256' | 'stribog512';

export interface AideAttribute {
  readonly key: AttributeKey;
  readonly configName: string | null;
  readonly details: string | null;
  readonly databaseName: string | null;
  readonly summary: string;
}

const attribute = (key: AttributeKey, configName: string | null, details: string | null, databaseName: string | null, summary = ''): AideAttribute =>
  ({ key, configName, details, databaseName, summary });

export const ATTRIBUTES: readonly AideAttribute[] = [
  attribute('filename', null, null, 'name'),
  attribute('linkname', 'l', 'Lname', 'lname', 'l'),
  attribute('perm', 'p', 'Perm', 'perm', 'p'),
  attribute('uid', 'u', 'Uid', 'uid', 'u'),
  attribute('gid', 'g', 'Gid', 'gid', 'g'),
  attribute('size', 's', 'Size', 'size', '>'),
  attribute('atime', 'a', 'Atime', 'atime', 'a'),
  attribute('ctime', 'c', 'Ctime', 'ctime', 'c'),
  attribute('mtime', 'm', 'Mtime', 'mtime', 'm'),
  attribute('inode', 'i', 'Inode', 'inode', 'i'),
  attribute('bcount', 'b', 'Bcount', 'bcount', 'b'),
  attribute('linkcount', 'n', 'Linkcount', 'lcount', 'n'),
  attribute('md5', 'md5', 'MD5', 'md5'),
  attribute('sha1', 'sha1', 'SHA1', 'sha1'),
  attribute('rmd160', 'rmd160', 'RMD160', 'rmd160'),
  attribute('tiger', 'tiger', 'TIGER', 'tiger'),
  attribute('crc32', 'crc32', 'CRC32', 'crc32'),
  attribute('haval', 'haval', 'HAVAL', 'haval'),
  attribute('gost', 'gost', 'GOST', 'gost'),
  attribute('crc32b', 'crc32b', 'CRC32B', 'crc32b'),
  attribute('attr', null, null, 'attr'),
  attribute('acl', 'acl', 'ACL', 'acl', 'A'),
  attribute('bsize', null, null, null),
  attribute('rdev', null, null, null),
  attribute('dev', null, null, null),
  attribute('allhashsums', null, null, null, 'H'),
  attribute('sizeg', 'S', 'Size (>)', null),
  attribute('checkinode', 'I', null, null),
  attribute('allownewfile', 'ANF', null, null),
  attribute('allowrmfile', 'ARF', null, null),
  attribute('sha256', 'sha256', 'SHA256', 'sha256'),
  attribute('sha512', 'sha512', 'SHA512', 'sha512'),
  attribute('selinux', 'selinux', 'SELinux', 'selinux', 'S'),
  attribute('xattrs', 'xattrs', 'XAttrs', 'xattrs', 'X'),
  attribute('whirlpool', 'whirlpool', 'WHIRLPOOL', 'whirlpool'),
  attribute('ftype', 'ftype', 'File type', null, '!'),
  attribute('e2fsattrs', 'e2fsattrs', 'E2FSAttrs', 'e2fsattrs', 'E'),
  attribute('capabilities', 'caps', 'Caps', 'capabilities', 'C'),
  attribute('stribog256', 'stribog256', 'STRIBOG256', 'stribog256'),
  attribute('stribog512', 'stribog512', 'STRIBOG512', 'stribog512'),
];

const BITS = Object.fromEntries(ATTRIBUTES.map((entry, index) => [entry.key, 1n << BigInt(index)])) as Readonly<Record<AttributeKey, AttributeSet>>;

export const attributeBit = (key: AttributeKey): AttributeSet => BITS[key];

export const attributeSet = (...keys: readonly AttributeKey[]): AttributeSet => keys.reduce((set, key) => set | BITS[key], 0n);

export const includesAny = (set: AttributeSet, wanted: AttributeSet): boolean => (set & wanted) !== 0n;

export const without = (set: AttributeSet, removed: AttributeSet): AttributeSet => set & ~removed;

export interface AideHash {
  readonly key: AttributeKey;
  readonly digest: ((bytes: Uint8Array) => Uint8Array) | null;
}

function littleEndian(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

export const HASHES: readonly AideHash[] = [
  { key: 'md5', digest: md5 },
  { key: 'sha1', digest: sha1 },
  { key: 'sha256', digest: sha256 },
  { key: 'sha512', digest: sha512 },
  { key: 'rmd160', digest: ripemd160 },
  { key: 'tiger', digest: tiger },
  { key: 'crc32', digest: (bytes) => littleEndian(~crc32MostSignificantFirst(bytes, 0xffffffff) >>> 0) },
  { key: 'crc32b', digest: (bytes) => littleEndian(crc32(bytes)) },
  { key: 'haval', digest: haval256 },
  { key: 'whirlpool', digest: whirlpool },
  { key: 'gost', digest: gostHash94 },
  { key: 'stribog256', digest: null },
  { key: 'stribog512', digest: null },
];

export const EVERY_HASH = attributeSet(...HASHES.map((hash) => hash.key));
export const AVAILABLE_HASHES = attributeSet(...HASHES.filter((hash) => hash.digest !== null).map((hash) => hash.key));

function describeDifference(before: AttributeSet, after: AttributeSet, nameOf: (entry: AideAttribute) => string | null): string {
  let text = '';
  for (const entry of ATTRIBUTES) {
    const name = nameOf(entry);
    if (name === null || !includesAny(before ^ after, BITS[entry.key])) continue;
    if (text !== '' || before !== 0n) text += includesAny(after, BITS[entry.key]) ? '+' : '-';
    text += name;
  }
  return text;
}

export const describeAttributes = (after: AttributeSet, before: AttributeSet = 0n): string => describeDifference(before, after, (entry) => entry.configName);

export const describeDatabaseAttributes = (set: AttributeSet): string => describeDifference(0n, set, (entry) => entry.databaseName);

export type RuleType = 'selective' | 'equal' | 'negative';

export const RULE_PREFIX: Readonly<Record<RuleType, string>> = { selective: '', equal: '=', negative: '!' };

const FILE_KINDS: ReadonlyArray<readonly [string, number]> = [
  ['f', 0o100000], ['d', 0o040000], ['p', 0o010000], ['l', 0o120000], ['b', 0o060000], ['c', 0o020000], ['s', 0o140000],
];

const FORMAT_MASK = 0o170000;

export const isKindLetter = (letter: string): boolean => FILE_KINDS.some(([known]) => known === letter);

export const kindOfMode = (mode: number): string => FILE_KINDS.find(([, format]) => format === (mode & FORMAT_MASK))?.[0] ?? '?';

export const formatOfMode = (mode: number): number => mode & FORMAT_MASK;

export function describeRestriction(kinds: ReadonlySet<string>): string {
  return kinds.size === 0 ? '(none)' : FILE_KINDS.filter(([letter]) => kinds.has(letter)).map(([letter]) => letter).join(',');
}
