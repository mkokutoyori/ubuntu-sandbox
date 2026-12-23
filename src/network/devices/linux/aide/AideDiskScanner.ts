import { fileTextToBytes } from '@/crypto/encoding';
import { fileCapabilitiesToState, capabilitiesToText, encodeCapabilityAttribute } from '../security/FileCapabilities';
import { aclToText } from '../acl/AclText';
import { accessAclOf } from '../acl/PosixAcl';
import { lsSize } from '../LinuxFileCommands';
import { blocksOf, modeBits } from '../coreutils/StatCommand';
import type { INode } from '../VirtualFileSystem';
import { attributeSet, attributeBit, EVERY_HASH, includesAny, kindOfMode, without, type AttributeKey, type AttributeSet } from './AideAttributes';
import { computeHashes, EMPTY_ENTRY, type AideEntry } from './AideEntry';
import type { AideHost } from './AideHost';
import type { AideLog } from './AideLog';
import type { RuleTree, RuleTreeNode, Verdict } from './AideRuleTree';
import type { AideSettings } from './AideSettings';

const FILENAME = attributeSet('filename');
const TIMES = ['atime', 'mtime', 'ctime'] as const;

export type PathJudge = (path: string, kind: string) => Verdict | 'outside';

export class AideDiskScanner {
  constructor(
    private readonly settings: AideSettings, private readonly tree: RuleTree, private readonly host: AideHost,
    private readonly log: AideLog, private readonly judge: PathJudge,
  ) {}

  scan(dryRun: boolean): AideEntry[] {
    const entries: AideEntry[] = [];
    this.consider('/', dryRun, entries);
    this.readDirectory(this.tree.root, dryRun, entries);
    this.descend(this.tree.root, dryRun, entries);
    return entries;
  }

  private onDisk(path: string): string {
    return this.settings.prefix + path;
  }

  private consider(path: string, dryRun: boolean, entries: AideEntry[]): void {
    const inode = this.host.vfs.lstat(this.onDisk(path));
    if (inode === null) {
      this.log.message('warning', `get_file_status: lstat() failed for ${this.onDisk(path)}: ${this.host.vfs.absenceOf(this.onDisk(path))}`);
      return;
    }
    const verdict = this.judge(path, kindOfMode(modeBits(inode)));
    if (verdict === 'outside') return;
    const { match, rule } = verdict;
    if (match === null || rule === null) return;
    if (inode.type !== 'directory' && match === 'selective') this.tree.ensureNode(path).visited = true;
    if (!dryRun) entries.push(this.entryOf(path, inode, rule.attributes));
  }

  private readDirectory(node: RuleTreeNode, dryRun: boolean, entries: AideEntry[]): boolean {
    const path = this.onDisk(node.path);
    const { vfs } = this.host;
    const inode = vfs.resolveInode(path);
    if (inode === null) {
      this.log.message('rule', `There are rules referring to non-existent directory ${path}`);
      return false;
    }
    if (inode.type !== 'directory') return false;
    const refusal = this.host.readRefusal(path);
    if (refusal !== null) {
      this.log.message('warning', `open_dir() failed for ${path}: ${refusal}`);
      return false;
    }
    const base = node.path === '/' ? '' : node.path;
    for (const { name } of vfs.listDirectory(path) ?? []) {
      if (name !== '.' && name !== '..') this.consider(`${base}/${name}`, dryRun, entries);
    }
    return true;
  }

  private descend(node: RuleTreeNode, dryRun: boolean, entries: AideEntry[]): void {
    for (;;) {
      const child = node.children.find((candidate) => !candidate.visited);
      if (child === undefined) return;
      child.visited = true;
      if (this.readDirectory(child, dryRun, entries)) this.descend(child, dryRun, entries);
    }
  }

  private entryOf(path: string, inode: INode, requested: AttributeSet): AideEntry {
    let attributes = requested | FILENAME;
    const wants = (key: AttributeKey): boolean => includesAny(attributes, attributeBit(key));
    const drop = (key: AttributeKey): void => { attributes = without(attributes, attributeBit(key)); };
    this.noticeFutureTimes(path, inode);
    if (inode.type === 'symlink') {
      if (!this.settings.keepsSymlinkAcl) drop('acl');
      if (this.settings.warnsDeadSymlinks && this.host.vfs.resolveInode(this.onDisk(path)) === null) {
        this.log.message('warning', `Dead symlink detected at ${this.onDisk(path)}`);
      }
    } else drop('linkname');
    drop('selinux');
    const capabilities = inode.type === 'file' ? inode.fileCapabilities ?? null : null;
    if (capabilities === null) drop('capabilities');
    if (inode.type !== 'file' && inode.type !== 'directory') drop('e2fsattrs');
    const hashes = this.hashesOf(path, inode, attributes);
    if (hashes === null) attributes = without(attributes, EVERY_HASH);
    const seconds = (key: (typeof TIMES)[number]): number => (wants(key) ? Math.floor(inode[key] / 1000) : 0);
    return {
      ...EMPTY_ENTRY, path, attributes, mode: modeBits(inode), inode: inode.id,
      linkTarget: inode.type === 'symlink' && wants('linkname') ? this.host.vfs.linkTarget(inode) : null,
      uid: wants('uid') ? inode.uid : 0, gid: wants('gid') ? inode.gid : 0, size: wants('size') || wants('sizeg') ? lsSize(inode) : 0,
      atime: seconds('atime'), ctime: seconds('ctime'), mtime: seconds('mtime'),
      linkCount: wants('linkcount') ? inode.linkCount : 0, blocks: wants('bcount') ? blocksOf(inode) : 0, hashes: hashes ?? new Map(),
      acl: wants('acl') ? {
        access: `${aclToText(accessAclOf(inode), this.host)}\n`,
        defaults: inode.defaultAcl === undefined ? null : `${aclToText(inode.defaultAcl, this.host)}\n`,
      } : null,
      xattrs: wants('xattrs') && capabilities !== null ? [{ name: 'security.capability', value: encodeCapabilityAttribute(capabilities) }] : null,
      inodeFlags: wants('e2fsattrs') ? this.host.vfs.inodeFlags(inode) : 0,
      capabilities: wants('capabilities') && capabilities !== null ? capabilitiesToText(fileCapabilitiesToState(capabilities)) : null,
    };
  }

  private noticeFutureTimes(path: string, inode: INode): void {
    const now = Math.floor(this.host.nowMs() / 1000);
    for (const key of TIMES) {
      if (Math.floor(inode[key] / 1000) > now) this.log.message('notice', `${this.onDisk(path)} ${key} in future`);
    }
  }

  private hashesOf(path: string, inode: INode, attributes: AttributeSet): Map<AttributeKey, string> | null {
    if (inode.type !== 'file' || !includesAny(attributes, EVERY_HASH)) return null;
    const onDisk = this.onDisk(path);
    const refusal = this.host.readRefusal(onDisk);
    if (refusal !== null) {
      this.log.message('warning', `hash calculation: open() failed for ${onDisk}: ${refusal}`);
      return null;
    }
    const keepsAccessTime = this.host.uid === 0 || this.host.uid === inode.uid;
    return computeHashes(fileTextToBytes(this.host.vfs.readFile(onDisk, !keepsAccessTime) ?? ''), attributes);
  }
}
