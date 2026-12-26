import { storedForm, type Acl, type AclEntry, type AclTag } from '@/network/devices/linux/acl/PosixAcl';
import { bytesToBinaryString, binaryStringToBytes } from '@/crypto/encoding';
import type { RsyncAccounts } from './RsyncEntry';
import type { RsyncPeer } from './RsyncPeer';

const PRESENT = { USER: 1, GROUP: 2, MASK: 4, OTHER: 8, NAMES: 16 } as const;
const NAME_FOLLOWS = 1;
const NAME_IS_USER = 2;

interface SentAcl {
  readonly user: number | null;
  readonly group: number | null;
  readonly mask: number | null;
  readonly other: number | null;
  readonly names: readonly AclEntry[];
}

const permissionOf = (acl: Acl, tag: AclTag): number | null => acl.find((entry) => entry.tag === tag)?.perm ?? null;

const everyEntry = (acl: Acl): SentAcl => ({
  user: permissionOf(acl, 'user-obj'), group: permissionOf(acl, 'group-obj'), mask: permissionOf(acl, 'mask'), other: permissionOf(acl, 'other'),
  names: acl.filter(({ tag }) => tag === 'user' || tag === 'group'),
});

function withoutModeBits(acl: Acl, mode: number): SentAcl {
  const { group, mask, names } = everyEntry(acl);
  const ofGroup = (mode >> 3) & 7;
  if (mask === null) return { user: null, group: null, mask: null, other: null, names };
  return { user: null, other: null, names, group: group === ofGroup ? null : group, mask: names.length > 0 && mask === ofGroup ? null : mask };
}

function withModeBits({ group, mask, names }: SentAcl, mode: number): Acl {
  const ofGroup = (mode >> 3) & 7;
  const entry = (tag: AclTag, perm: number): AclEntry => ({ tag, id: null, perm });
  const extended = names.length > 0 || mask !== null;
  return [
    entry('user-obj', (mode >> 6) & 7), ...names, entry('group-obj', extended ? group ?? ofGroup : ofGroup), ...(extended ? [entry('mask', mask ?? ofGroup)] : []), entry('other', mode & 7),
  ];
}

function allEntries({ user, group, mask, other, names }: SentAcl): Acl {
  const present = ([tag, perm]: readonly [AclTag, number | null]): AclEntry[] => (perm === null ? [] : [{ tag, id: null, perm }]);
  return [...present(['user-obj', user]), ...names, ...present(['group-obj', group]), ...present(['mask', mask]), ...present(['other', other])];
}

export class AclWriter {
  private readonly sent = { access: new Map<string, number>(), default: new Map<string, number>() };

  constructor(private readonly peer: RsyncPeer, private readonly accounts: RsyncAccounts, private readonly numericIds: boolean) {}

  write(kind: 'access' | 'default', acl: Acl, mode: number): void {
    const { peer } = this;
    const wanted = kind === 'access' ? withoutModeBits(acl, mode) : everyEntry(acl);
    const key = JSON.stringify(wanted);
    const known = this.sent[kind];
    const already = known.get(key);
    peer.number(already === undefined ? 0 : already + 1);
    if (already !== undefined) return;
    known.set(key, known.size);
    const { user, group, mask, other, names } = wanted;
    const flag = (value: number | null, bit: number): number => (value === null ? 0 : bit);
    peer.byte(flag(user, PRESENT.USER) | flag(group, PRESENT.GROUP) | flag(mask, PRESENT.MASK) | flag(other, PRESENT.OTHER) | (names.length > 0 ? PRESENT.NAMES : 0));
    for (const value of [user, group, mask, other]) if (value !== null) peer.number(value);
    if (names.length === 0) return;
    peer.number(names.length);
    for (const { tag, id, perm } of names) {
      const name = this.numericIds ? null : tag === 'user' ? this.accounts.userName(id ?? 0) : this.accounts.groupName(id ?? 0);
      peer.number(id ?? 0);
      peer.number((perm << 2) | (tag === 'user' ? NAME_IS_USER : 0) | (name === null ? 0 : NAME_FOLLOWS));
      if (name !== null) peer.text(name);
    }
  }
}

export class AclReader {
  private readonly received: { readonly access: SentAcl[]; readonly default: SentAcl[] } = { access: [], default: [] };

  constructor(private readonly peer: RsyncPeer, private readonly accounts: RsyncAccounts) {}

  async read(kind: 'access' | 'default', mode: number): Promise<Acl> {
    const known = this.received[kind];
    const index = await this.peer.readNumber();
    const found = index === 0 ? await this.readLiteral() : known[index - 1];
    if (index === 0) known.push(found);
    return kind === 'access' ? withModeBits(found, mode) : allEntries(found);
  }

  private async readLiteral(): Promise<SentAcl> {
    const { peer, accounts } = this;
    const flags = await peer.readByte();
    const optional = async (bit: number): Promise<number | null> => ((flags & bit) === 0 ? null : peer.readNumber());
    const user = await optional(PRESENT.USER);
    const group = await optional(PRESENT.GROUP);
    const mask = await optional(PRESENT.MASK);
    const other = await optional(PRESENT.OTHER);
    const names: AclEntry[] = [];
    const total = (flags & PRESENT.NAMES) === 0 ? 0 : await peer.readNumber();
    for (let at = 0; at < total; at++) {
      const id = await peer.readNumber();
      const bits = await peer.readNumber();
      const isUser = (bits & NAME_IS_USER) !== 0;
      const name = (bits & NAME_FOLLOWS) === 0 ? null : await peer.readText();
      const local = name === null ? null : isUser ? accounts.userId(name) : accounts.groupId(name);
      names.push({ tag: isUser ? 'user' : 'group', id: local ?? id, perm: bits >> 2 });
    }
    return { user, group, mask, other, names };
  }
}

export type InodeAttributes = ReadonlyMap<string, string>;

export class AttributesWriter {
  private readonly sent = new Map<string, number>();

  constructor(private readonly peer: RsyncPeer) {}

  write(attributes: InodeAttributes): void {
    const { peer } = this;
    const key = JSON.stringify([...attributes]);
    const already = this.sent.get(key);
    peer.number(already === undefined ? 0 : already + 1);
    if (already !== undefined) return;
    this.sent.set(key, this.sent.size);
    peer.number(attributes.size);
    for (const [name, value] of attributes) {
      const label = binaryStringToBytes(`${name}\0`);
      peer.number(label.length);
      peer.number(value.length);
      peer.bytes(label);
      peer.bytes(binaryStringToBytes(value));
    }
  }
}

export class AttributesReader {
  private readonly received: InodeAttributes[] = [];

  constructor(private readonly peer: RsyncPeer) {}

  async read(): Promise<InodeAttributes> {
    const { peer, received } = this;
    const index = await peer.readNumber();
    if (index !== 0) return received[index - 1];
    const attributes = new Map<string, string>();
    for (let left = await peer.readNumber(); left > 0; left--) {
      const nameLength = await peer.readNumber();
      const valueLength = await peer.readNumber();
      const name = bytesToBinaryString(await peer.take(nameLength)).slice(0, -1);
      attributes.set(name, bytesToBinaryString(await peer.take(valueLength)));
    }
    received.push(attributes);
    return attributes;
  }
}

export const aclsDiffer = (left: Acl, right: Acl): boolean => JSON.stringify(storedForm(left).acl ?? null) !== JSON.stringify(storedForm(right).acl ?? null);

export const attributesDiffer = (left: InodeAttributes, right: InodeAttributes): boolean => left.size !== right.size || [...left].some(([name, value]) => right.get(name) !== value);
