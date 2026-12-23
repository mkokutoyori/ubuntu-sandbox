import {
  attributeBit, attributeSet, describeAttributes, formatOfMode, HASHES, includesAny, without, type AttributeKey, type AttributeSet,
} from './AideAttributes';
import type { AideEntry, AideXattr } from './AideEntry';
import type { AideLog } from './AideLog';
import { parentDirectory, type RuleTree, type RuleTreeNode } from './AideRuleTree';

const MOVE_MARKERS = attributeSet('allownewfile', 'allowrmfile', 'checkinode');
const CTIME = attributeSet('ctime');

function xattrsDiffer(before: readonly AideXattr[] | null, after: readonly AideXattr[] | null): boolean {
  const flat = (xattrs: readonly AideXattr[] | null): string =>
    [...(xattrs ?? [])].sort((a, b) => (a.name < b.name ? -1 : 1)).map(({ name, value }) => `${name}=${value.join('.')}`).join('\n');
  return flat(before) !== flat(after);
}

const DIFFERENCES: ReadonlyArray<readonly [AttributeKey, (before: AideEntry, after: AideEntry) => boolean]> = [
  ['ftype', (before, after) => formatOfMode(before.mode) !== formatOfMode(after.mode)],
  ['linkname', (before, after) => before.linkTarget !== after.linkTarget],
  ['sizeg', (before, after) => before.size > after.size],
  ['size', (before, after) => before.size !== after.size],
  ['bcount', (before, after) => before.blocks !== after.blocks],
  ['perm', (before, after) => before.mode !== after.mode],
  ['uid', (before, after) => before.uid !== after.uid],
  ['gid', (before, after) => before.gid !== after.gid],
  ['atime', (before, after) => before.atime !== after.atime],
  ['mtime', (before, after) => before.mtime !== after.mtime],
  ['ctime', (before, after) => before.ctime !== after.ctime],
  ['inode', (before, after) => before.inode !== after.inode],
  ['linkcount', (before, after) => before.linkCount !== after.linkCount],
  ...HASHES.map(({ key }) => [key, (before: AideEntry, after: AideEntry) => before.hashes.get(key) !== after.hashes.get(key)] as const),
  ['acl', (before, after) => before.acl?.access !== after.acl?.access || before.acl?.defaults !== after.acl?.defaults],
  ['xattrs', (before, after) => xattrsDiffer(before.xattrs, after.xattrs)],
  ['selinux', (before, after) => before.selinux !== after.selinux],
  ['e2fsattrs', (before, after) => before.inodeFlags !== after.inodeFlags],
  ['capabilities', (before, after) => before.capabilities !== after.capabilities],
];

export function changedAttributes(before: AideEntry, after: AideEntry): AttributeSet {
  const shared = before.attributes & after.attributes;
  return DIFFERENCES.reduce((changed, [key, differ]) =>
    (includesAny(shared, attributeBit(key)) && differ(before, after) ? changed | attributeBit(key) : changed), 0n);
}

export class AideComparison {
  constructor(private readonly tree: RuleTree, private readonly log: AideLog, private readonly keepsUnchanged: boolean) {}

  addNew(entry: AideEntry): void {
    const node = this.tree.ensureNode(entry.path);
    node.inNew = true;
    node.newEntry = entry;
    this.settle(node, entry, 'new');
  }

  addOld(entry: AideEntry): void {
    const node = this.tree.ensureNode(entry.path);
    node.inOld = true;
    node.oldEntry = entry;
    this.settle(node, entry, 'old');
  }

  keepUnchecked(entry: AideEntry): void {
    const node = this.tree.ensureNode(entry.path);
    node.inOld = true;
    node.inNew = true;
    node.newEntry = entry;
  }

  private settle(node: RuleTreeNode, entry: AideEntry, side: 'old' | 'new'): void {
    if (node.oldEntry !== null && node.newEntry !== null) {
      node.changed = changedAttributes(node.oldEntry, node.newEntry);
      if (node.changed === 0n && node.oldEntry.attributes === node.newEntry.attributes) {
        node.oldEntry = null;
        if (!this.keepsUnchanged) node.newEntry = null;
        return;
      }
    }
    if (includesAny(entry.attributes, attributeBit('checkinode'))) this.detectMove(node, entry, side);
    if (side === 'new' && includesAny(entry.attributes, attributeBit('allownewfile'))) node.newAllowed = true;
    if (side === 'old' && includesAny(entry.attributes, attributeBit('allowrmfile'))) node.removalAllowed = true;
  }

  private detectMove(node: RuleTreeNode, entry: AideEntry, side: 'old' | 'new'): void {
    const counterpart = this.sameInode(entry, side === 'old' ? 'new' : 'old');
    if (counterpart === null || counterpart === node) return;
    const before = side === 'new' ? counterpart.oldEntry : node.oldEntry;
    const after = side === 'new' ? node.newEntry : counterpart.newEntry;
    if (before === null || after === null) return;
    if (without(before.attributes ^ after.attributes, MOVE_MARKERS) !== 0n) {
      this.log.message('debug', `ignoring moved entry ('${before.path}' => '${after.path}') due to different attributes: ${
        describeAttributes(without(after.attributes, MOVE_MARKERS), without(before.attributes, MOVE_MARKERS))}`);
      return;
    }
    if (without(changedAttributes(before, after), CTIME) !== 0n) return;
    const [source, destination] = side === 'new' ? [counterpart, node] : [node, counterpart];
    source.movedOut = true;
    destination.movedIn = true;
    this.log.message('debug', `  entry has been moved: '${before.path}' => '${after.path}'`);
  }

  private sameInode(entry: AideEntry, side: 'old' | 'new'): RuleTreeNode | null {
    const holds = (node: RuleTreeNode): boolean => (side === 'old' ? node.oldEntry : node.newEntry)?.inode === entry.inode;
    const ancestors: RuleTreeNode[] = [];
    for (let node = this.tree.nodeAt(parentDirectory(entry.path)); node !== null; node = node.parent) ancestors.unshift(node);
    const above = ancestors.find(holds);
    if (above !== undefined) return above;
    for (const node of ancestors[ancestors.length - 1]?.walk() ?? []) if (holds(node)) return node;
    return null;
  }
}
