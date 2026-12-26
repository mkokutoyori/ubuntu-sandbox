import { modeString } from '@/network/devices/linux/coreutils/TarCommand';
import type { RsyncEntry } from './RsyncEntry';

export const ITEM = {
  ACCESS_TIME: 1 << 0, CHANGE: 1 << 1, SIZE: 1 << 2, TIME: 1 << 3, PERMS: 1 << 4, OWNER: 1 << 5, GROUP: 1 << 6, ACL: 1 << 7, ATTRIBUTES: 1 << 8, HARD_LINK: 1 << 12, IS_NEW: 1 << 13, LOCAL_CHANGE: 1 << 14, TRANSFER: 1 << 15, DELETED: 1 << 17,
} as const;

const SIGNIFICANT = ~(ITEM.LOCAL_CHANGE | ITEM.HARD_LINK);

export interface ItemContext {
  readonly operation: 'send' | 'recv' | 'del.';
  readonly local: boolean;
  readonly preservesTimes: boolean;
  readonly bytes: number;
  readonly pid: number;
  readonly timestamp: (seconds: number) => string;
  readonly nowSeconds: number;
  readonly directory: string;
  readonly host?: string;
  readonly address?: string;
  readonly module?: string;
  readonly user?: string;
  readonly path?: string;
  readonly hardLink?: string;
}

export const permissionString = ({ permissions, kind }: Pick<RsyncEntry, 'permissions' | 'kind'>): string => modeString(permissions, kind === 'directory' ? 'dir' : kind);

const TYPE_LETTERS = { file: 'f', directory: 'd', symlink: 'L' } as const;

export function itemString(entry: RsyncEntry, flags: number, context: ItemContext): string {
  if ((flags & ITEM.DELETED) !== 0) return '*deleting  ';
  const has = (bit: number): boolean => (flags & bit) !== 0;
  const letters = [
    has(ITEM.LOCAL_CHANGE) ? (has(ITEM.HARD_LINK) ? 'h' : 'c') : !has(ITEM.TRANSFER) ? '.' : !context.local && context.operation === 'send' ? '<' : '>',
    TYPE_LETTERS[entry.kind], has(ITEM.CHANGE) ? 'c' : '.', has(ITEM.SIZE) && entry.kind === 'file' ? 's' : '.',
    has(ITEM.TIME) ? (context.preservesTimes ? 't' : 'T') : '.', has(ITEM.PERMS) ? 'p' : '.', has(ITEM.OWNER) ? 'o' : '.', has(ITEM.GROUP) ? 'g' : '.',
    has(ITEM.ACCESS_TIME) ? 'u' : '.', has(ITEM.ACL) ? 'a' : '.', has(ITEM.ATTRIBUTES) ? 'x' : '.',
  ];
  if (has(ITEM.IS_NEW)) return letters.slice(0, 2).join('') + '+'.repeat(9);
  if ('.hc'.includes(letters[0]) && letters.slice(2).every((letter) => letter === '.')) return letters.slice(0, 2).join('') + ' '.repeat(9);
  return letters.join('');
}

export const isSignificant = (flags: number): boolean => (flags & SIGNIFICANT) !== 0;

export function isShown(entry: RsyncEntry, flags: number, itemizes: number, hardLink = ''): boolean {
  const significant = isSignificant(flags);
  if (hardLink !== '') return true;
  if (itemizes > 0) return significant || itemizes > 1;
  return (flags & ITEM.TRANSFER) !== 0 || (significant && ((flags & ITEM.LOCAL_CHANGE) !== 0 || entry.kind === 'directory'));
}

export function formattedItem(format: string, entry: RsyncEntry, flags: number, context: ItemContext): string {
  const deleted = (flags & ITEM.DELETED) !== 0;
  const name = `${entry.name}${entry.kind === 'directory' ? '/' : ''}`;
  const values: Readonly<Record<string, () => string>> = {
    a: () => context.address ?? '', h: () => context.host ?? '', m: () => context.module ?? '', u: () => context.user ?? '', P: () => context.path ?? '',
    b: () => String(context.bytes), c: () => '0', l: () => String(entry.size), U: () => String(entry.uid), G: () => String(entry.gid), p: () => String(context.pid),
    M: () => context.timestamp(entry.seconds).replace(/ /g, '-'), t: () => context.timestamp(context.nowSeconds), B: () => permissionString(entry).slice(1),
    o: () => context.operation, f: () => `${context.directory === '' ? '' : `${context.directory}/`}${entry.name === '.' ? '' : entry.name}`.replace(/^\//, '').replace(/\/$/, ''),
    n: () => name, L: () => (context.hardLink ? ` => ${context.hardLink}` : entry.kind === 'symlink' && !deleted ? ` -> ${entry.link ?? ''}` : ''), i: () => itemString(entry, flags, context), I: () => '', C: () => ' '.repeat(32),
  };
  return format.replace(/%('*)(-?)(\d*)('*)([A-Za-z])/g, (whole, _before, left, width, _after, letter: string) => {
    const value = values[letter]?.();
    if (value === undefined) return whole;
    const columns = Number(width || 0);
    return left === '-' ? value.padEnd(columns) : value.padStart(columns);
  });
}
