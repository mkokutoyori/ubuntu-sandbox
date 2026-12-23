export type AclTag = 'user-obj' | 'user' | 'group-obj' | 'group' | 'mask' | 'other';

export interface AclEntry {
  readonly tag: AclTag;
  readonly id: number | null;
  readonly perm: number;
}

export type Acl = readonly AclEntry[];

export interface ExtendedAcl {
  readonly users: readonly (readonly [uid: number, perm: number])[];
  readonly owningGroup: number;
  readonly groups: readonly (readonly [gid: number, perm: number])[];
}

export interface AclBearer {
  readonly uid: number;
  readonly gid: number;
  readonly permissions: number;
  readonly acl?: ExtendedAcl;
  readonly defaultAcl?: Acl;
}

export type AclProblem = 'Multiple entries of same type' | 'Duplicate entries' | 'Missing or wrong entry';

const ORDER: readonly AclTag[] = ['user-obj', 'user', 'group-obj', 'group', 'mask', 'other'];
const MASKED: ReadonlySet<AclTag> = new Set(['user', 'group-obj', 'group']);

const triplet = (mode: number, shift: number): number => (mode >> shift) & 7;

export function ordered(acl: Acl): AclEntry[] {
  return [...acl].sort((a, b) => ORDER.indexOf(a.tag) - ORDER.indexOf(b.tag) || (a.id ?? 0) - (b.id ?? 0));
}

export function entryOf(acl: Acl, tag: AclTag, id: number | null = null): AclEntry | undefined {
  return acl.find((entry) => entry.tag === tag && (id === null || entry.id === id));
}

export function isMinimal(acl: Acl): boolean {
  return acl.every(({ tag }) => tag !== 'user' && tag !== 'group' && tag !== 'mask');
}

export function accessAclOf(node: AclBearer): Acl {
  const mode = node.permissions;
  const entry = (tag: AclTag, perm: number, id: number | null = null): AclEntry => ({ tag, id, perm });
  if (node.acl === undefined) {
    return [entry('user-obj', triplet(mode, 6)), entry('group-obj', triplet(mode, 3)), entry('other', triplet(mode, 0))];
  }
  return [
    entry('user-obj', triplet(mode, 6)),
    ...node.acl.users.map(([uid, perm]) => entry('user', perm, uid)),
    entry('group-obj', node.acl.owningGroup),
    ...node.acl.groups.map(([gid, perm]) => entry('group', perm, gid)),
    entry('mask', triplet(mode, 3)),
    entry('other', triplet(mode, 0)),
  ];
}

export function storedForm(acl: Acl): { readonly mode: number; readonly acl: ExtendedAcl | undefined } {
  const perm = (tag: AclTag): number => entryOf(acl, tag)?.perm ?? 0;
  const mask = entryOf(acl, 'mask');
  const named = (tag: AclTag): [number, number][] =>
    ordered(acl).filter((entry) => entry.tag === tag).map((entry) => [entry.id ?? 0, entry.perm]);
  return {
    mode: (perm('user-obj') << 6) | ((mask?.perm ?? perm('group-obj')) << 3) | perm('other'),
    acl: isMinimal(acl) ? undefined : { users: named('user'), owningGroup: perm('group-obj'), groups: named('group') },
  };
}

export function withRecalculatedMask(acl: Acl): AclEntry[] {
  const perm = acl.filter(({ tag }) => MASKED.has(tag)).reduce((all, entry) => all | entry.perm, 0);
  return ordered([...acl.filter(({ tag }) => tag !== 'mask'), { tag: 'mask', id: null, perm }]);
}

export function aclProblem(acl: Acl): { readonly text: AclProblem; readonly at: number } | null {
  const entries = ordered(acl);
  const count = (tag: AclTag): number => entries.filter((entry) => entry.tag === tag).length;
  for (let at = 0; at < entries.length; at++) {
    const { tag, id } = entries[at];
    const previous = entries[at - 1];
    if (at === 0 && tag !== 'user-obj') return { text: 'Missing or wrong entry', at };
    if (previous !== undefined && previous.tag === tag) {
      if (tag !== 'user' && tag !== 'group') return { text: 'Multiple entries of same type', at };
      if (previous.id === id) return { text: 'Duplicate entries', at };
    }
    if ((tag === 'group' || tag === 'mask' || tag === 'other') && count('group-obj') === 0) return { text: 'Missing or wrong entry', at };
    if (tag === 'other' && count('mask') === 0 && !isMinimal(entries)) return { text: 'Missing or wrong entry', at };
  }
  return count('other') === 0 ? { text: 'Missing or wrong entry', at: entries.length } : null;
}

export function sameAcl(a: Acl, b: Acl): boolean {
  return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}

export function grantedBits(node: AclBearer, uid: number, gids: ReadonlySet<number>): readonly number[] {
  const { permissions: mode, acl } = node;
  if (node.uid === uid) return [triplet(mode, 6)];
  if (acl === undefined) return [gids.has(node.gid) ? triplet(mode, 3) : triplet(mode, 0)];
  const mask = triplet(mode, 3);
  const own = acl.users.find(([named]) => named === uid);
  if (own !== undefined) return [own[1] & mask];
  const matched = [
    ...(gids.has(node.gid) ? [acl.owningGroup] : []),
    ...acl.groups.filter(([gid]) => gids.has(gid)).map(([, perm]) => perm),
  ];
  return matched.length > 0 ? matched.map((perm) => perm & mask) : [triplet(mode, 0)];
}

export function inheritedAcl(parentDefault: Acl, requestedMode: number): Acl {
  const cut = (entry: AclEntry, shift: number): AclEntry => ({ ...entry, perm: entry.perm & triplet(requestedMode, shift) });
  const masked = entryOf(parentDefault, 'mask') !== undefined;
  return parentDefault.map((entry) => {
    if (entry.tag === 'user-obj') return cut(entry, 6);
    if (entry.tag === 'other') return cut(entry, 0);
    if (entry.tag === 'mask' || (entry.tag === 'group-obj' && !masked)) return cut(entry, 3);
    return entry;
  });
}
