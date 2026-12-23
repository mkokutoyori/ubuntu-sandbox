import type { Acl, AclEntry, AclTag } from './PosixAcl';

export interface AccountNames {
  userName(uid: number): string | null;
  groupName(gid: number): string | null;
  uidOf(name: string): number | null;
  gidOf(name: string): number | null;
}

export interface AclTextOptions {
  readonly names: AccountNames;
  readonly prefix?: string;
  readonly separator?: string;
  readonly abbreviate?: boolean;
  readonly numeric?: boolean;
  readonly effective?: 'none' | 'some' | 'all';
  readonly smartIndent?: boolean;
}

const KEYWORD: Readonly<Record<AclTag, string>> = {
  'user-obj': 'user', user: 'user', 'group-obj': 'group', group: 'group', mask: 'mask', other: 'other',
};
const LIMITED: ReadonlySet<AclTag> = new Set(['user', 'group-obj', 'group']);
const LONGEST_INDENT = 4;

export function permissionText(perm: number): string {
  return `${perm & 4 ? 'r' : '-'}${perm & 2 ? 'w' : '-'}${perm & 1 ? 'x' : '-'}`;
}

export function aclQuote(text: string, specials: string): string {
  return [...text].map((char) => {
    if (char === '\\') return '\\\\';
    return specials.includes(char) ? `\\${char.charCodeAt(0).toString(8).padStart(3, '0')}` : char;
  }).join('');
}

export function aclUnquote(text: string): string {
  return text.replace(/\\([0-7]{3}|\\)/g, (_whole, code: string) => (code === '\\' ? '\\' : String.fromCharCode(parseInt(code, 8))));
}

export function qualifierName(entry: AclEntry, names: AccountNames, numeric = false): string {
  if (entry.id === null) return '';
  const name = numeric ? null : entry.tag === 'user' ? names.userName(entry.id) : names.groupName(entry.id);
  return name ?? String(entry.id);
}

export function aclToText(acl: Acl, options: AclTextOptions): string {
  const { prefix = '', separator = '\n', effective = 'none' } = options;
  const mask = acl.find(({ tag }) => tag === 'mask');
  return acl.map((entry) => {
    const keyword = options.abbreviate === true ? KEYWORD[entry.tag][0] : KEYWORD[entry.tag];
    const line = `${prefix}${keyword}:${aclQuote(qualifierName(entry, options.names, options.numeric), ':, \t\n\r')}:${permissionText(entry.perm)}`;
    if (effective === 'none' || mask === undefined || !LIMITED.has(entry.tag)) return line;
    const left = entry.perm & mask.perm;
    if (left === entry.perm && effective !== 'all') return line;
    const skipped = options.smartIndent === true ? Math.min(Math.floor(line.length / 8), LONGEST_INDENT - 1) : LONGEST_INDENT - 1;
    return `${line}${'\t'.repeat(LONGEST_INDENT - skipped)}#effective:${permissionText(left)}`;
  }).join(separator);
}
