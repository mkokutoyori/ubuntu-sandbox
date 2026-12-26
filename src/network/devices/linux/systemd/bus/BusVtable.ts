export interface BusMember {
  readonly kind: 'method' | 'property' | 'signal';
  readonly name: string;
  readonly signature: string;
  readonly result: string;
  readonly writable: boolean;
  readonly argumentNames: readonly string[];
  readonly deprecated: boolean;
  readonly hidden: boolean;
  readonly unprivileged: boolean;
  readonly noReply: boolean;
  readonly explicit: boolean;
  readonly announced: 'const' | 'emits-change' | 'emits-invalidation' | 'no';
}

const KINDS = { m: 'method', p: 'property', w: 'property', s: 'signal' } as const;

function memberOf(entry: string): BusMember {
  const [kind, name, signature = '', result = '', flags = '', names = ''] = entry.split('|');
  const has = (flag: string): boolean => flags.includes(flag);
  return {
    kind: KINDS[kind as keyof typeof KINDS], name, signature, result, writable: kind === 'w', argumentNames: names === '' ? [] : names.split(','),
    deprecated: has('d'), hidden: has('h'), unprivileged: has('u'), noReply: has('n'), explicit: has('x'),
    announced: has('c') ? 'const' : has('e') ? 'emits-change' : has('i') ? 'emits-invalidation' : 'no',
  };
}

export type BusVtable = readonly BusMember[];

export const vtableOf = (...tables: readonly string[]): BusVtable => tables.flatMap((table) => table.trim().split(/\s+/).filter(Boolean).map(memberOf));
