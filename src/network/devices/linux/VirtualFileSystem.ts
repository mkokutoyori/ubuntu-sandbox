import type { FileSizeCeiling } from './limits/FileSizeCeiling';
import { FileLockTable } from './fs/FileLockTable';
import { strerror } from '@/network/core/Errno';
import { grantedBits, inheritedAcl, ordered, storedForm, type Acl, type ExtendedAcl } from './acl/PosixAcl';
import {
  JAMMY_OPENSSL_CONFIG, OPENSSL_CONFIG_FILE, OPENSSL_DEFAULT_CONFIG, OPENSSL_DIRECTORY,
} from '@/network/crypto/openssl/OpenSslConfigFile';
import { SYSCTL_PACKAGE_FILES } from './SysctlPackageFiles';
import { JAMMY_CLOUD_SOURCES_LIST, SOURCES_LIST_D, SOURCES_LIST_PATH } from './packages/AptSources';
import { provisionUnattendedUpgrades } from './packages/UnattendedUpgradesFiles';
import { LIBC_PATH } from './process/AddressSpace';
import { EXT4_EXTENTS_FL, EXT4_NOATIME_FL, initialInodeFlags, isAppendOnlyFlags, isImmutableFlags } from './fs/Ext4InodeFlags';
import type { Errno } from '@/network/core/Errno';
import type { FileCapabilitySet } from './security/FileCapabilities';
import { UFW_PACKAGE_FILES } from './netfilter/UfwPackageFiles';
import { UFW_RULES_FILES, UFW_SHARED_RULES_DIRECTORY } from './netfilter/UfwInit';
import { compactBytes } from '@/network/core/nulRuns';
import { inPages, type PagedBytes } from '@/network/core/PagedBytes';
import { appendContent, bytesHeldBy, bytesOnDemand, holdsBytes, deferContent, firstLineOf, forgetDeferral, holdBytes, holdPackedText, holdText, readPackedAhead, type BytesOnDemand, type ContentHolder, type PackedText, type TextOnDemand } from '@/network/core/DeferredContent';
import { UBUNTU_2204_SSH_CONFIG } from '@/network/protocols/ssh/client/UbuntuSshClientConfigFile';
import { bytesToFileText, concatBytes, fileTextByteLength, fileTextToBytes, joinFileText } from '@/crypto/encoding';
/**
 * Inode-based Virtual File System for Linux device simulation.
 * Supports files, directories, symlinks, hard links, FIFOs, and special devices.
 */

import { PathMemory } from './PathMemory';
import { StoredInode } from './vfs/StoredInode';
import { sharedEmptyMap } from '@/lib/sharedEmptyMap';
import { simulationNowMs } from '../../core/SystemClock';
import { SAMPLE_SCRIPTS } from './SampleScripts';
import { binaryStubContent, shippedProgramContent, programFileStoodFor } from './service/CriticalFiles';
import { programSize } from './packages/ProgramSizes';
import { DEBIAN_VERSION, OS_RELEASE } from './system/SystemInfo';
import { SAVELOG_PATH, SAVELOG_SCRIPT } from './packages/DebianutilsFiles';
import { NANO_PACKAGE_DIRECTORIES, NANO_PACKAGE_FILES, NANO_PACKAGE_LINKS } from './editors/nano/NanoPackageFiles';
import { VfsPath, type PathActor } from './VfsPath';
import { fnmatch, globPaths, type GlobOptions } from './fs/Glob';
import { PACKAGED_AT_DENY } from './at/AtPermissions';
import { AT_JOB_DIRECTORY, AT_OUTPUT_DIRECTORY, AT_SEQUENCE_FILE } from './at/AtSpool';
import { ETC_RESOLV_CONF, PACKAGED_RESOLV_CONF_TARGET } from './net/ResolvConfPaths';
import { GAI_CONF_FACTORY, GAI_CONF_PATH } from './network/GaiConf';
import { SYSTEM_CONFIG_DEFAULTS, SYSTEM_CONFIG_DIRECTORY, SYSTEM_CONFIG_FILE } from '../../ldap/openldap/ldapOptions';
import { LIBSASL2_MODULES_PLUGINS, SASL_PLUGIN_DIRECTORY, pluginFilePaths } from '../../ldap/openldap/sasl/saslFiles';
import { UBUNTU_SUDOERS, UBUNTU_SUDOERS_D_README } from './iam/UbuntuSudoersFiles';
import { VIM_PROGRAM, shippedLinkAt } from './system/ShippedLinks';
import { LOGIN_MESSAGE_FILES, UPDATE_NOTIFIER_FILES } from './system/DynamicMotdFiles';
import { PAM_AUTH_UPDATE_FILES } from './pam/PamAuthUpdateFiles';
import { TMPFILES_CONFIGURATION } from './tmpfiles/TmpfilesConfiguration';
import { LSB_INIT_FILES } from './system/LsbInitFiles';
import { APPARMOR_IMAGE_DIRECTORIES, APPARMOR_IMAGE_FILES, DISABLED_POLICY_LINK } from './apparmor/PolicyImage';
import { RELEASE_UPGRADER_FILES, TIMER_PROGRAM_FILES, UPDATE_STATE_DIRECTORIES } from './system/ReleaseUpgraderFiles';
import { CONFIGURATION_FILES, CONFIGURATION_LINKS } from './system/PackagedConfigurationFiles';
import { GAWK_LIBRARY_FILES } from './awk/gawk/GawkLibraryFiles';
import { SHADOW_PACKAGE_FILES } from './shadow/ShadowPackageFiles';
import { HostsFile } from '../HostsFile';
import { PERIODIC_JOB_FILES } from './system/PeriodicJobFiles';
import { UBUNTU_CRONTAB, UBUNTU_SHELLS, UBUNTU_SYSCTL_CONF } from './system/UbuntuEtcFiles';

export interface AccessMediator {
  opens(path: string, access: 'r' | 'w' | 'a'): boolean;
  creates(path: string, operation: 'mknod' | 'mkdir' | 'symlink'): boolean;
  removes(path: string, directory: boolean): boolean;
  renames(from: string, to: string, directory: boolean): boolean;
  links(from: string, to: string): boolean;
  changes(path: string, operation: 'chmod' | 'chown' | 'truncate'): boolean;
  capable(number: number, name: string): boolean;
}

export type AtimePolicy = 'noatime' | 'relatime' | 'strictatime';

const CAP_DAC_OVERRIDE = 1;
const CAP_DAC_READ_SEARCH = 2;

export type FileType = 'file' | 'directory' | 'symlink' | 'fifo' | 'chardev' | 'blockdev' | 'socket';

const CHAR_DEVICE_DRIVERS: ReadonlyMap<string, string> = new Map([['1:3', 'null'], ['1:5', 'zero'], ['1:7', 'full'], ['1:8', 'random'], ['1:9', 'urandom']]);
const DEVICES_TAKING_ANY_WRITE: ReadonlySet<string | undefined> = new Set(['null', 'zero', 'random', 'urandom']);
export interface GlobAccess {
  readonly mayList: (path: string) => boolean;
  readonly mayReach: (path: string) => boolean;
}

const UNRESTRICTED_GLOB: GlobAccess = { mayList: () => true, mayReach: () => true };
const MAN_UID = 6;
const MAN_GID = 12;
const MAIL_GID = 8;
const STAFF_GID = 50;
const CHAR_DEVICE_READ_SIZE = 1024;

const FIND_TYPES = ['f', 'd', 'l', 'p', 's', 'c', 'b'] as const;

export type FindType = typeof FIND_TYPES[number];

export type FindVisit = void | 'prune' | 'stop';

export type FindFailure = { readonly reason: Errno } | { readonly sameLoopAs: string };

export interface FindWalkOptions {
  maxdepth?: number;
  device?: number;
  deviceOf?: (absPath: string) => number;
  postOrder?: boolean;
  follow?: 'none' | 'args' | 'all';
  onFailure?: (path: string, failure: FindFailure) => void;
  mayList?: (path: string) => boolean;
}

export function isFindType(text: string): text is FindType {
  return (FIND_TYPES as readonly string[]).includes(text);
}

export interface RemoteMountStat {
  readonly type: FileType;
  readonly permissions: number;
  readonly uid: number;
  readonly gid: number;
  readonly size: number;
  readonly nlink: number;
  readonly fileid: number;
  readonly atime: number;
  readonly mtime: number;
  readonly ctime: number;
}

export interface RemoteMountSpace {
  readonly totalBytes: number;
  readonly freeBytes: number;
  readonly totalFiles: number;
  readonly freeFiles: number;
}

export interface RemoteMountPort {
  readonly mountCount: number;
  covers(path: string): boolean;
  stat(path: string): RemoteMountStat | null;
  read(path: string): string | null;
  write(path: string, content: string, uid: number, gid: number, createMode: number, declaredSizeBytes?: number): boolean;
  truncate(path: string, size: number, uid: number, gid: number): boolean;
  remove(path: string): boolean;
  makeDirectory(path: string, permissions: number, uid: number, gid: number): boolean;
  list(path: string): readonly string[] | null;
  rename(from: string, to: string): boolean;
  setTimes(path: string, times: { atimeMs?: number; mtimeMs?: number }, uid: number, gid: number): boolean;
  spaceOf(path: string): RemoteMountSpace | null;
}

export type FindTimeTest =
  | { readonly kind: 'age'; readonly field: 'atime' | 'mtime' | 'ctime'; readonly unit: 'day' | 'min'; readonly op: '+' | '-' | '='; readonly n: number; readonly originMs?: number }
  | { readonly kind: 'newer'; readonly field: 'atime' | 'mtime' | 'ctime'; readonly thanMs: number };

const FULL_LINK_DEPTH = 20;
const RELATIME_MAX_AGE_MS = 24 * 3600 * 1000;

export const MATERIALIZED_FILE_LIMIT = 1 << 20;

export interface ByteRange {
  readonly offset: number;
  readonly length: number;
  readonly zeros?: boolean;
}

export interface INode {
  id: number;
  type: FileType;
  permissions: number;    // 12-bit: setuid(1) setgid(1) sticky(1) owner(3) group(3) other(3)
  uid: number;
  gid: number;
  content: string;        // file content
  target: string;         // symlink target path
  children: Map<string, number>;  // directory entries -> inode ids
  linkCount: number;
  size: number;
  mtime: number;
  atime: number;
  ctime: number;
  revision?: number;
  deviceType?: string;
  rdev?: { major: number; minor: number };
  attributeFlags?: number;
  fileCapabilities?: FileCapabilitySet;
  /**
   * Generated pseudo-file: when set, the content is produced by this
   * function on every read (like a real procfs entry), never stored.
   */
  overwrittenRanges?: readonly ByteRange[];
  generator?: () => string;
  writer?: (content: string) => boolean;
  /**
   * A symlink whose displayed target is produced on read.
   *
   * `/proc/<pid>/exe` needs this: the kernel appends ` (deleted)` once
   * the executable is unlinked, and drops the suffix again if the file
   * comes back, so the string cannot be stamped once at creation. Path
   * RESOLUTION keeps using `target`, which stays the plain path — a
   * deleted target then fails to resolve on its own, as it should.
   */
  targetGenerator?: () => string;
  openedInode?: INode;
  acl?: ExtendedAcl;
  defaultAcl?: Acl;
}

export interface AppendActor {
  readonly uid: number;
  readonly gid: number;
  readonly gids: readonly number[];
  readonly umask: number;
}

export interface AppendNotice {
  readonly kind: 'directory-chown' | 'file-chown';
  readonly path: string;
  readonly reason: string;
}

export interface AppendCreation {
  readonly mode: number;
  readonly uid: number | null;
  readonly gid: number | null;
  readonly directoryMode: number;
  readonly directoryUid: number | null;
  readonly directoryGid: number | null;
  readonly createDirectories: boolean;
  readonly failOnChownFailure?: boolean;
  readonly followSymlinks?: boolean;
  readonly actor?: AppendActor;
}

export interface AppendFailure {
  readonly error: string;
  readonly notices: readonly AppendNotice[];
  readonly step?: 'parents' | 'chown';
}

export interface AppendDescriptor {
  readonly path: string;
  readonly notices: readonly AppendNotice[];
  readonly unlinked: boolean;
  readonly description: OpenDescription;
  append(text: string): string | null;
  close(): void;
}

export interface OpenDescription {
  readonly inode: INode;
  currentName(): string;
}

interface HeldInode {
  readonly inode: INode;
  path: string;
  deleted: boolean;
}

const nameOfHeld = (held: HeldInode): string => (held.deleted ? `${held.path} (deleted)` : held.path);

export interface DirEntry {
  name: string;
  inode: INode;
}

/**
 * Notified on every successful `writeFile()` (incl. appends and full
 * rewrites). `previous` is the file's content before the write, `current`
 * after; for newly-created files `previous` is the empty string. Listeners
 * MUST NOT throw — exceptions are swallowed so a faulty subscriber can't
 * corrupt the filesystem.
 */
export type VfsWriteListener = (event: VfsWriteEvent) => void;
export interface VfsWriteEvent {
  readonly path: string;
  readonly previous: string;
  readonly current: string;
  readonly created: boolean;
  readonly truncated: boolean;
}

export interface ContentInBytes {
  read(): Uint8Array;
  write(bytes: Uint8Array): void;
}

export type VfsDirectoryEventKind = 'close-write' | 'moved-to' | 'create' | 'attrib';
export type VfsReadListener = (path: string, granted: boolean) => void;

export type VfsDirectoryListener = (name: string, kind: VfsDirectoryEventKind) => void;

export type VfsChange =
  | { readonly kind: 'modified' | 'attrib'; readonly path: string; readonly inode: number }
  | { readonly kind: 'created' | 'deleted'; readonly path: string; readonly directory: boolean }
  | { readonly kind: 'moved'; readonly from: string; readonly path: string; readonly directory: boolean };

export type DirectoryCover = { readonly path: string; readonly permissions: number } | { readonly path: string; readonly source: string };

const OPEN_DESCRIPTORS = '/proc/self/fd';
const STANDARD_DESCRIPTORS = ['stdin', 'stdout', 'stderr'] as const;

const NO_ENTRIES = sharedEmptyMap<string, number>('only a directory holds entries');

const PROCESS_TREE = '/proc';
const KERNEL_PARAMETERS = '/proc/sys/';

const PATH_COMPONENTS = new PathMemory<readonly string[]>((path) => Object.freeze(path.split('/').filter(Boolean)));

function pathComponents(path: string): readonly string[] {
  return PATH_COMPONENTS.of(path);
}

const NORMALIZED_PATHS = new PathMemory<string>((path) => {
  const resolved: string[] = [];
  for (const part of pathComponents(path)) {
    if (part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return `/${resolved.join('/')}`;
});

interface PlaceOfPath {
  readonly directory: string;
  readonly name: string;
}

const PLACES = new PathMemory<PlaceOfPath | null>((path) => {
  const parts = pathComponents(path);
  return parts.length === 0 ? null : { directory: `/${parts.slice(0, -1).join('/')}`, name: parts[parts.length - 1] };
});

const namesAKernelParameter = (path: string): boolean => path.startsWith(KERNEL_PARAMETERS) && !path.includes('/..');

export const namesADirectory = (path: string): boolean => /\/\.?$/.test(path);

export const LAST_CONSOLE = 63;

export class VirtualFileSystem {
  readonly locks = new FileLockTable();
  private nowMs: () => number = simulationNowMs;

  setClock(now: () => number): void { this.nowMs = () => Math.floor(now()); }

  private inodes: Map<number, INode> = new Map();
  private nextInodeId = 1;
  /** Per-path subscribers — see `onWrite()`. */
  private writeListeners: Map<string, Set<VfsWriteListener>> = new Map();
  private readonly backedInBytes = new WeakMap<INode, ContentInBytes>();
  private directoryListeners: Map<number, Set<VfsDirectoryListener>> = new Map();
  private readonly readListeners = new Set<VfsReadListener>();
  private changeListeners = new Set<(change: VfsChange) => void>();
  private readOnlyResolver?: (path: string) => boolean;
  private remoteMountPort: RemoteMountPort | null = null;
  /**
   * How big this filesystem is, and how many inodes it has.
   *
   * `df -h` and `df -i` already reported real usage against these two
   * numbers — but nothing enforced them, so the report was a rendering
   * with no consequence: a lab could "fill the disk" and every write
   * still succeeded (docs/PRD-Pannes.md §F9.1/§F9.2, both marked ❌).
   * They are the filesystem's own business, so they live here and `df`
   * reads them, rather than each of them holding its own constant.
   *
   * The defaults are the ones `df` used to hardcode, so an untouched
   * machine is unchanged: a 50 GB root is invisible until a lab writes
   * enough to matter, which is exactly the PRD's stated intent.
   */
  private capacityBytes = 50 * 1024 * 1024 * 1024;
  private inodeCapacity = 655_360;

  constructor() {
    this.initializeRootFS();
  }

  // ─── Capacity (docs/PRD-Pannes.md §F9.1, §F9.2) ──────────────────

  getCapacityBytes(): number { return this.capacityBytes; }
  getInodeCapacity(): number { return this.inodeCapacity; }
  /** Shrink (or grow) the volume — how a lab stages a full disk. */
  setCapacityBytes(bytes: number): void { this.capacityBytes = Math.max(0, bytes); }
  setInodeCapacity(count: number): void { this.inodeCapacity = Math.max(0, count); }

  /**
   * Bytes in use — the sum of every file's reported size, which is what
   * `du` and `ls -l` show, so the three agree by construction.
   */
  usedBytes(): number {
    let mounted = 0;
    for (const path of this.mountCapacities.keys()) mounted += this.bytesUnder(path);
    return this.bytesInUse - mounted;
  }

  private readonly mountCapacities = new Map<string, Array<number | null>>();

  private capacityMountOf(path: string): { readonly path: string; readonly capacity: number } | null {
    let best: { path: string; capacity: number | null } | null = null;
    for (const [mount, layers] of this.mountCapacities) {
      if (path !== mount && !path.startsWith(`${mount}/`)) continue;
      if (best === null || mount.length > best.path.length) best = { path: mount, capacity: layers[layers.length - 1] ?? null };
    }
    return best === null || best.capacity === null ? null : { path: best.path, capacity: best.capacity };
  }

  private bytesInUse = 0;

  private countsAgainstCapacity(inode: INode): boolean {
    return inode.type !== 'directory' && !inode.generator;
  }

  private anyOverwrittenRange = false;

  hasOverwrittenFiles(): boolean { return this.anyOverwrittenRange; }

  overwrittenRanges(path: string): readonly ByteRange[] {
    return this.resolveInode(path)?.overwrittenRanges ?? [];
  }

  withOverwrites(path: string, offset: number, bytes: Uint8Array): Uint8Array {
    if (!this.anyOverwrittenRange) return bytes;
    const seen = bytes.slice();
    for (const range of this.overwrittenRanges(path)) {
      const end = Math.min(seen.length, range.offset + range.length - offset);
      for (let index = Math.max(0, range.offset - offset); index < end; index++) seen[index] = range.zeros === true ? 0 : (offset + index) * 167 % 251 + 1;
    }
    return seen;
  }

  setOverwrittenRanges(path: string, ranges: readonly ByteRange[]): void {
    const inode = this.resolveInode(path);
    if (inode?.type !== 'file') return;
    if (ranges.length === 0) delete inode.overwrittenRanges;
    else {
      inode.overwrittenRanges = [...ranges];
      this.anyOverwrittenRange = true;
    }
    inode.revision = (inode.revision ?? 0) + 1;
  }

  private resize(inode: INode, size: number): void {
    if (inode.fileCapabilities !== undefined) delete inode.fileCapabilities;
    if (this.countsAgainstCapacity(inode)) this.bytesInUse += size - inode.size;
    inode.size = size;
    inode.revision = (inode.revision ?? 0) + 1;
  }

  private release(inode: INode): void {
    if (this.countsAgainstCapacity(inode)) this.bytesInUse -= inode.size;
  }

  linkToOpenFile(path: string, inodeId: number): void {
    const link = this.resolveInode(path, false);
    const open = [...this.heldInodes].find((held) => held.inode.id === inodeId);
    if (link?.type !== 'symlink' || open === undefined) return;
    this.treeRearranged();
    link.openedInode = open.inode;
    link.targetGenerator = () => nameOfHeld(open);
  }

  private readonly heldInodes = new Set<HeldInode>();

  private isHeld(inode: INode): boolean {
    for (const held of this.heldInodes) if (held.inode === inode) return true;
    return false;
  }

  private hold(inode: INode, path: string): { readonly description: OpenDescription; close(): void } {
    const held: HeldInode = { inode, path, deleted: false };
    this.heldInodes.add(held);
    return {
      description: { inode, currentName: () => nameOfHeld(held) },
      close: () => {
        if (!this.heldInodes.delete(held)) return;
        if (!this.inodes.has(inode.id) && !this.isHeld(inode)) this.release(inode);
      },
    };
  }

  private forget(inode: INode): void {
    this.treeRearranged(inode);
    this.inodes.delete(inode.id);
    if (!this.isHeld(inode)) this.release(inode);
  }

  private nameRemoved(inode: INode, path: string): void {
    if (this.heldInodes.size === 0) return;
    const name = this.canonicalKey(path);
    for (const held of this.heldInodes) if (held.inode === inode && held.path === name) held.deleted = true;
  }

  private nameMoved(from: string, to: string): void {
    for (const held of this.heldInodes) {
      if (held.deleted) continue;
      if (held.path === from) held.path = to;
      else if (held.path.startsWith(`${from}/`)) held.path = to + held.path.slice(from.length);
    }
  }

  private orphans(): INode[] {
    return [...new Set([...this.heldInodes].map((held) => held.inode))].filter((inode) => !this.inodes.has(inode.id));
  }

  /** Inodes in use — every object, directories included, as on ext4. */
  usedInodes(): number { return this.inodes.size + this.orphans().length; }

  freeBytes(path = '/'): number {
    const mount = this.capacityMountOf(this.normalizePath(path));
    if (mount !== null) return Math.max(0, mount.capacity - this.bytesUnder(mount.path));
    return Math.max(0, this.capacityBytes - this.usedBytes());
  }
  freeInodes(): number { return Math.max(0, this.inodeCapacity - this.usedInodes()); }

  /**
   * Would growing a file by `deltaBytes` fit? A shrink always fits.
   *
   * The check is on the DELTA, not the new size, because overwriting a
   * 1 GB file with another 1 GB of content frees as much as it takes —
   * refusing that on a full disk would be wrong.
   */
  hasRoomFor(path: string, content: string, append: boolean): boolean {
    const existing = this.resolveInode(path);
    if (existing?.deviceType === 'full') return content === '';
    const before = existing?.type === 'file' && !existing.generator ? existing.size : 0;
    const after = (append ? before : 0) + fileTextByteLength(content);
    return this.fitsBytes(after - before, path);
  }

  private fitsBytes(deltaBytes: number, path: string): boolean {
    if (deltaBytes <= 0) return true;
    if (this.mountCapacities.size === 0) return this.bytesInUse + deltaBytes <= this.capacityBytes;
    const mount = this.capacityMountOf(this.normalizePath(path));
    if (mount !== null) return this.bytesUnder(mount.path) + deltaBytes <= mount.capacity;
    return this.bytesInUse + deltaBytes <= this.capacityBytes || this.usedBytes() + deltaBytes <= this.capacityBytes;
  }

  /** Is there an inode left for one more file or directory? */
  private fitsInode(): boolean { return this.usedInodes() < this.inodeCapacity; }

  remoteSpaceOf(path: string): RemoteMountSpace | null {
    const remote = this.remoteFor(path);
    return remote === null ? null : remote.spaceOf(this.canonicalKey(path));
  }

  setRemoteMountPort(port: RemoteMountPort | null): void {
    this.remoteMountPort = port;
  }

  onLocalDisk<T>(read: () => T): T {
    const port = this.remoteMountPort;
    this.remoteMountPort = null;
    try {
      return read();
    } finally {
      this.remoteMountPort = port;
    }
  }

  private remoteFor(path: string): RemoteMountPort | null {
    const port = this.remoteMountPort;
    if (!port || port.mountCount === 0) return null;
    return port.covers(this.canonicalKey(path)) ? port : null;
  }

  private remoteInode(port: RemoteMountPort, path: string): INode | null {
    const stat = port.stat(this.canonicalKey(path));
    if (!stat) return null;
    return {
      id: stat.fileid,
      type: stat.type,
      permissions: stat.permissions,
      uid: stat.uid,
      gid: stat.gid,
      content: '',
      target: '',
      children: new Map(),
      linkCount: stat.nlink,
      size: stat.size,
      mtime: stat.mtime,
      atime: stat.atime,
      ctime: stat.ctime,
    };
  }

  setReadOnlyResolver(resolver: (path: string) => boolean, anyReadOnly: () => boolean): void {
    this.readOnlyResolver = (path) => anyReadOnly() && resolver(path);
    this.anyReadOnly = anyReadOnly;
  }

  private anyReadOnly: () => boolean = () => false;

  isReadOnly(path: string, followFinalLink = true): boolean {
    if (!this.readOnlyResolver || !this.anyReadOnly()) return false;
    const key = this.canonicalKey(path);
    const slash = key.lastIndexOf('/');
    const entry = `${(this.realpath(key.slice(0, slash) || '/', '/', false) ?? key.slice(0, slash)).replace(/\/$/, '')}/${key.slice(slash + 1)}`;
    return this.readOnlyResolver(followFinalLink ? this.realpath(key, '/', false) ?? entry : entry);
  }

  private initializeRootFS(): void {
    // Create root directory (inode 1)
    const rootInode = this.allocInode('directory', 0o755, 0, 0);
    rootInode.children.set('.', rootInode.id);
    rootInode.children.set('..', rootInode.id);

    // Create essential directories (modern Ubuntu/Debian layout)
    // Real directories under /usr; top-level /bin, /sbin, /lib, /lib64 are symlinks
    const dirs = [
      '/usr', '/usr/bin', '/usr/sbin', '/usr/lib', '/usr/lib64',
      '/usr/local', '/usr/local/bin', '/usr/local/sbin',
      '/usr/local/share', '/usr/local/share/ca-certificates', '/usr/local/share/man',
      '/usr/local/games', '/usr/local/src',
      '/usr/share', '/usr/share/ca-certificates', '/usr/share/man', '/usr/share/info',
      '/usr/games', '/usr/include', '/usr/libexec', '/usr/src',
      '/etc/ssl', '/etc/ssl/certs', '/etc/ssl/private',
      '/etc', '/etc/cron.hourly', '/etc/cron.daily', '/etc/cron.weekly', '/etc/cron.monthly', '/etc/cron.d',
      '/etc/sudoers.d', '/etc/tmpfiles.d', SYSTEM_CONFIG_DIRECTORY,
      '/usr/lib/x86_64-linux-gnu', SASL_PLUGIN_DIRECTORY,
      '/etc/ufw', '/etc/ufw/applications.d',
      '/etc/network', '/etc/network/interfaces.d', '/etc/network/if-up.d',
      '/etc/network/if-down.d', '/etc/network/if-pre-up.d', '/etc/network/if-post-down.d',
      '/home', '/home/scripts', '/root', '/tmp', '/var', '/var/lib', '/var/lib/dhcp', '/var/lib/logrotate', '/var/log', '/var/log/apt',
      '/var/lib/apt/lists/partial', '/var/lib/apt/mirrors/partial', '/var/lib/apt/periodic', '/var/cache/apt/archives/partial',
      '/var/tmp', '/var/cache', '/var/spool', '/var/spool/cron', '/var/spool/anacron',
      '/var/opt', '/var/backups', '/var/spool/cron/crontabs',
      '/dev', '/proc', '/sys', '/opt', '/run', '/run/systemd', '/run/systemd/system', '/run/lock', '/mnt', '/media',
      '/boot', '/srv',
    ];
    for (const dir of dirs) {
      this.mkdirp(dir, 0o755, 0, 0);
    }
    this.chmod('/tmp',     0o1777);
    this.chmod('/var/tmp', 0o1777);
    this.mkdirp('/var/cache/man', 0o755, MAN_UID, MAN_GID);
    this.mkdirp('/var/local', 0o2775, 0, STAFF_GID);
    this.mkdirp('/var/mail', 0o2775, 0, MAIL_GID);
    this.createSymlink('/var/spool/mail', '../mail', 0, 0);

    // Modern Linux root symlinks (bin -> usr/bin, etc.)
    this.createSymlink('/bin', 'usr/bin', 0, 0);
    this.createSymlink('/sbin', 'usr/sbin', 0, 0);
    this.createSymlink('/lib', 'usr/lib', 0, 0);
    this.createSymlink('/var/run', '/run', 0, 0);
    this.createSymlink('/var/lock', '/run/lock', 0, 0);
    this.chmod('/run/lock', 0o1777);
    this.createSymlink('/lib64', 'usr/lib64', 0, 0);
    this.createSymlink('/usr/local/man', 'share/man', 0, 0);

    // /tmp is world-writable with sticky bit
    const tmpInode = this.resolveInode('/tmp');
    if (tmpInode) tmpInode.permissions = 0o1777;

    this.chmod('/etc/ssl/private', 0o700);
    this.writeFile(OPENSSL_CONFIG_FILE, JAMMY_OPENSSL_CONFIG, 0, 0, 0o022);
    this.mkdirp(OPENSSL_DIRECTORY, 0o755, 0, 0);
    this.createSymlink(OPENSSL_DEFAULT_CONFIG, OPENSSL_CONFIG_FILE, 0, 0);
    this.createSymlink(`${OPENSSL_DIRECTORY}/certs`, '/etc/ssl/certs', 0, 0);
    this.createSymlink(`${OPENSSL_DIRECTORY}/private`, '/etc/ssl/private', 0, 0);
    // /root is 0o700
    const rootHome = this.resolveInode('/root');
    if (rootHome) rootHome.permissions = 0o700;

    // Create special device files
    this.createCharDev('/dev/null', 'null', 1, 3);
    this.createCharDev('/dev/zero', 'zero', 1, 5);
    this.createCharDev('/dev/full', 'full', 1, 7);
    this.createCharDev('/dev/random', 'random', 1, 8);
    this.createCharDev('/dev/urandom', 'urandom', 1, 9);
    this.createSymlink('/dev/fd', OPEN_DESCRIPTORS, 0, 0);
    STANDARD_DESCRIPTORS.forEach((name, fd) => this.createSymlink(`/dev/${name}`, `${OPEN_DESCRIPTORS}/${fd}`, 0, 0));
    this.createCharDev('/dev/rtc0', 'rtc', 249, 0, 0o600);
    this.createSymlink('/dev/rtc', 'rtc0', 0, 0);

    // devpts — /dev/pts/N slave nodes are materialised per-session by
    // whoever opens a pty (SSH accept, local terminal); ptmx is the
    // always-present cloning device real Linux seeds at boot.
    this.mkdirp('/dev/pts', 0o755, 0, 0);
    this.mkdirp('/dev/shm', 0o755, 0, 0);
    this.chmod('/dev/shm', 0o1777);
    this.createCharDev('/dev/pts/ptmx', 'ptmx', 5, 2);
    // The local console VT is a static device node present from boot,
    // unlike pty slaves which come and go with sessions.
    for (let console = 0; console <= LAST_CONSOLE; console++) this.createCharDev(`/dev/tty${console}`, 'tty', 4, console);

    // Create essential system files
    this.createFileAt('/etc/hostname', 'localhost\n', 0o644, 0, 0);
    this.mkdirp('/etc/ssh/ssh_config.d', 0o755, 0, 0);
    this.createFileAt('/etc/ssh/ssh_config', UBUNTU_2204_SSH_CONFIG, 0o644, 0, 0);
    this.createFileAt('/etc/crontab', UBUNTU_CRONTAB, 0o644, 0, 0);
    for (const { path, content, mode } of [...PERIODIC_JOB_FILES, ...GAWK_LIBRARY_FILES, ...LSB_INIT_FILES, ...SHADOW_PACKAGE_FILES, ...RELEASE_UPGRADER_FILES, ...TIMER_PROGRAM_FILES, ...CONFIGURATION_FILES, ...TMPFILES_CONFIGURATION, ...LOGIN_MESSAGE_FILES, ...UPDATE_NOTIFIER_FILES, ...PAM_AUTH_UPDATE_FILES, ...APPARMOR_IMAGE_FILES]) {
      this.mkdirp(path.slice(0, path.lastIndexOf('/')), 0o755, 0, 0);
      this.createFileAt(path, content, mode, 0, 0);
    }
    for (const directory of [...APPARMOR_IMAGE_DIRECTORIES, ...UPDATE_STATE_DIRECTORIES]) this.mkdirp(directory, 0o755, 0, 0);
    this.createSymlink(DISABLED_POLICY_LINK.path, DISABLED_POLICY_LINK.target, 0, 0);
    for (const [link, target] of Object.entries(CONFIGURATION_LINKS)) {
      this.mkdirp(link.slice(0, link.lastIndexOf('/')), 0o755, 0, 0);
      this.createSymlink(link, target, 0, 0);
    }
    this.createFileAt('/etc/default/anacron',
      '# Environment File for anacron\n' +
      '\n' +
      '# ANACRON_RUN_ON_BATTERY_POWER\n' +
      '#\n' +
      '# NOTE:\n' +
      '#       For ANACRON_RUN_ON_BATTERY_POWER, settings here only works\n' +
      '#       when you are not using systemd.\n' +
      '#       Please read /usr/share/doc/anacron/README.Debian\n' +
      '#       to see how to adjust program behaviour on AC power.\n' +
      '#\n' +
      '# If set to "yes", start anacron even when on battery power.  By\n' +
      '# default, the /etc/init.d/anacron script tries to avoid running\n' +
      '# anacron unless on AC power, so as to avoid running down the battery.\n' +
      '# (Things like the locate updatedb cause a lot of I/O.)\n' +
      '\n' +
      'ANACRON_RUN_ON_BATTERY_POWER=no\n' +
      '\n' +
      '# ANACRON_ARGS\n' +
      '#\n' +
      '# Arguments/options to pass to anacron.\n' +
      '# By default, "-s" is used to ensure serialised job arrangements.\n' +
      '# If you want tasks to execute in parallel when the jobs are due to\n' +
      '# start, do not pass "-s" here.\n' +
      '\n' +
      'ANACRON_ARGS=-s\n',
      0o644, 0, 0);

    // `/etc/anacrontab`, recopié du fichier d'usine d'Ubuntu et non
    // inventé : c'est lui que les trois lignes `test -x /usr/sbin/anacron`
    // du crontab ci-dessus laissent la main quand anacron est installé.
    this.createFileAt('/etc/anacrontab',
      '# /etc/anacrontab: configuration file for anacron\n' +
      '\n' +
      '# See anacron(8) and anacrontab(5) for details.\n' +
      '\n' +
      'SHELL=/bin/sh\n' +
      'HOME=/root\n' +
      'LOGNAME=root\n' +
      '\n' +
      '# These replace cron\'s entries\n' +
      '1\t5\tcron.daily\trun-parts --report /etc/cron.daily\n' +
      '7\t10\tcron.weekly\trun-parts --report /etc/cron.weekly\n' +
      '@monthly\t15\tcron.monthly\trun-parts --report /etc/cron.monthly\n',
      0o644, 0, 0);
    // Le paquet `at` livre un `/etc/at.deny` nommant les comptes de
    // service — contrairement à cron, dont aucun fichier de permission
    // n'existe d'usine. La différence est réelle et se voit à l'`ls`.
    this.createFileAt('/etc/at.deny', PACKAGED_AT_DENY, 0o640, 0, 1);
    for (const directory of [AT_JOB_DIRECTORY, AT_OUTPUT_DIRECTORY]) {
      this.mkdirp(directory, 0o1770, 1, 1);
      this.chmod(directory, 0o1770);
    }
    this.createFileAt(AT_SEQUENCE_FILE, '0\n', 0o600, 1, 1);
    this.chmod('/var/spool/cron/crontabs', 0o1730);
    this.createFileAt('/etc/hosts', HostsFile.defaultLinux('localhost').serialize(), 0o644, 0, 0);
    this.createFileAt(GAI_CONF_PATH, GAI_CONF_FACTORY, 0o644, 0, 0);
    this.createFileAt('/etc/shells', UBUNTU_SHELLS, 0o644, 0, 0);
    this.createFileAt(SYSTEM_CONFIG_FILE, SYSTEM_CONFIG_DEFAULTS, 0o644, 0, 0);
    for (const path of pluginFilePaths(LIBSASL2_MODULES_PLUGINS)) this.createFileAt(path, '\x7fELF', 0o644, 0, 0);
    this.createFileAt(LIBC_PATH, '\x7fELF', 0o755, 0, 0);
    this.createFileAt(SAVELOG_PATH, SAVELOG_SCRIPT, 0o755, 0, 0);
    this.createFileAt('/etc/debian_version', DEBIAN_VERSION, 0o644, 0, 0);
    this.createFileAt('/usr/lib/os-release', OS_RELEASE, 0o644, 0, 0);
    this.createSymlink('/etc/os-release', '../usr/lib/os-release', 0, 0);
    this.mkdirp(SOURCES_LIST_D, 0o755, 0, 0);
    this.mkdirp('/etc/apt/apt.conf.d', 0o755, 0, 0);
    this.createFileAt(SOURCES_LIST_PATH, JAMMY_CLOUD_SOURCES_LIST, 0o644, 0, 0);
    provisionUnattendedUpgrades(this);
    for (const directory of NANO_PACKAGE_DIRECTORIES) this.mkdirp(directory, 0o755, 0, 0);
    for (const file of NANO_PACKAGE_FILES) this.createFileAt(file.path, file.content, 0o644, 0, 0);
    for (const link of NANO_PACKAGE_LINKS) this.createSymlink(link.path, link.target, 0, 0);
    this.createFileAt('/etc/lsb-release',
      'DISTRIB_ID=Ubuntu\nDISTRIB_RELEASE=22.04\n' +
      'DISTRIB_CODENAME=jammy\nDISTRIB_DESCRIPTION="Ubuntu 22.04.4 LTS"\n',
      0o644, 0, 0);
    this.createFileAt('/etc/sudoers', UBUNTU_SUDOERS, 0o440, 0, 0);
    this.createFileAt('/etc/sudoers.d/README', UBUNTU_SUDOERS_D_README, 0o440, 0, 0);
    this.createSymlink(ETC_RESOLV_CONF, PACKAGED_RESOLV_CONF_TARGET, 0, 0);

    // UFW default config files
    this.createFileAt('/etc/host.conf', '# The "order" line is only used by old versions of the C library.\norder hosts,bind\nmulti on\n', 0o644, 0, 0);
    this.createFileAt('/etc/sysctl.conf', UBUNTU_SYSCTL_CONF, 0o644, 0, 0);
    this.mkdirp('/etc/sysctl.d', 0o755, 0, 0);
    this.createSymlink('/etc/sysctl.d/99-sysctl.conf', '../sysctl.conf', 0, 0);
    this.mkdirp('/usr/lib/sysctl.d', 0o755, 0, 0);
    for (const [path, content] of Object.entries(SYSCTL_PACKAGE_FILES)) this.createFileAt(path, content, 0o644, 0, 0);

    for (const file of UFW_PACKAGE_FILES) {
      const directory = file.path.slice(0, file.path.lastIndexOf('/'));
      if (!this.exists(directory)) this.mkdirp(directory, 0o755, 0, 0);
      this.createFileAt(file.path, file.content, file.mode, 0, 0);
    }
    this.mkdirp(UFW_SHARED_RULES_DIRECTORY, 0o755, 0, 0);
    for (const file of UFW_PACKAGE_FILES) {
      if (!UFW_RULES_FILES.includes(file.path)) continue;
      this.createFileAt(`${UFW_SHARED_RULES_DIRECTORY}/${file.path.slice(file.path.lastIndexOf('/') + 1)}`, file.content, 0o644, 0, 0);
    }

    // UFW application profiles
    this.createFileAt('/etc/ufw/applications.d/openssh-server',
      '[OpenSSH]\ntitle=Secure shell server, an rshd replacement\ndescription=OpenSSH is a free implementation of the Secure Shell protocol.\nports=22/tcp\n',
      0o644, 0, 0);

    this.createFileAt('/etc/ufw/applications.d/apache2',
      '[Apache]\ntitle=Apache HTTP Server\ndescription=Apache v2 is the next generation of the omnipresent Apache web server.\nports=80/tcp\n\n' +
      '[Apache Full]\ntitle=Apache HTTP + HTTPS\ndescription=Apache v2 is the next generation of the omnipresent Apache web server.\nports=80,443/tcp\n\n' +
      '[Apache Secure]\ntitle=Apache HTTPS\ndescription=Apache v2 is the next generation of the omnipresent Apache web server.\nports=443/tcp\n',
      0o644, 0, 0);

    this.createFileAt('/etc/ufw/applications.d/nginx',
      '[Nginx HTTP]\ntitle=Nginx HTTP Server\ndescription=Small, but very powerful and efficient web server.\nports=80/tcp\n\n' +
      '[Nginx Full]\ntitle=Nginx HTTP + HTTPS\ndescription=Small, but very powerful and efficient web server.\nports=80,443/tcp\n\n' +
      '[Nginx HTTPS]\ntitle=Nginx HTTPS Server\ndescription=Small, but very powerful and efficient web server.\nports=443/tcp\n',
      0o644, 0, 0);

    for (const program of ['/usr/sbin/ufw', '/usr/sbin/nologin', '/usr/lib/systemd/systemd']) this.shipProgram(program);

    this.createSymlink('/usr/sbin/init', '/lib/systemd/systemd', 0, 0);

    for (const bin of ['iptables', 'ipset', 'iptables-save', 'iptables-restore']) {
      this.shipProgram(`/usr/sbin/${bin}`);
    }

    // Create binaries (stubs) — placed in /usr/bin since /bin -> usr/bin
    const binaries = ['ls', 'cat', 'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'touch', 'chmod',
      'chown', 'chgrp', 'ln', 'find', 'grep', 'head', 'tail', 'wc', 'sort', 'cut',
      'uniq', 'tr', 'awk', 'stat', 'test', 'mkfifo', 'mknod', 'echo', 'pwd', 'bash', 'sh',
      'id', 'whoami', 'groups', 'who', 'w', 'last', 'lastb', 'hostname', 'uname', 'tee', 'sleep',
      'kill', 'locate', 'updatedb', 'install'];
    for (const bin of binaries) {
      this.shipProgram(`/usr/bin/${bin}`);
    }
    const usrBins = ['which', 'whereis', 'sudo'];
    for (const bin of usrBins) {
      this.shipProgram(`/usr/bin/${bin}`);
    }
    const sbinBins = ['useradd', 'usermod', 'userdel', 'groupadd', 'groupmod', 'groupdel',
      'chpasswd'];
    for (const bin of sbinBins) {
      this.shipProgram(`/usr/sbin/${bin}`);
    }

    // Sample bash scripts for practice
    for (const script of SAMPLE_SCRIPTS) {
      this.createFileAt(`/home/scripts/${script.name}`, script.content, script.perms, 0, 0);
    }
  }

  shipProgram(path: string, permissions = 0o755): void {
    const link = shippedLinkAt(path);
    const program = link?.program ?? path;
    if (!this.exists(program)) {
      this.mkdirp(program.slice(0, program.lastIndexOf('/')), 0o755, 0, 0);
      this.createFileAt(program, program === VIM_PROGRAM ? binaryStubContent('vim') : shippedProgramContent(program, path), permissions, 0, 0, [], programSize(program));
    }
    if (link === null) return;
    if (link.next !== program && !this.existsNoFollow(link.next)) this.shipProgram(link.next);
    if (link.alternative !== null && !this.existsNoFollow(link.alternative.path)) {
      this.mkdirp('/etc/alternatives', 0o755, 0, 0);
      this.createSymlink(link.alternative.path, link.alternative.target, 0, 0);
    }
    this.createSymlink(path, link.target, 0, 0);
  }

  private allocChild(parent: INode, type: FileType, permissions: number, uid: number, gid: number): INode {
    const child = (parent.permissions & 0o2000) === 0
      ? this.allocInode(type, permissions, uid, gid)
      : this.allocInode(type, type === 'directory' ? permissions | 0o2000 : permissions, uid, parent.gid);
    const inherited = initialInodeFlags(type, this.inodeFlags(parent));
    if (inherited !== this.inodeFlags(child)) child.attributeFlags = inherited;
    if (parent.defaultAcl !== undefined && type !== 'symlink') this.inheritAcl(child, parent.defaultAcl);
    return child;
  }

  private requestedMode: number | null = null;

  private creatingWith<T>(mode: number, create: () => T): T {
    const outer = this.requestedMode;
    this.requestedMode = mode;
    try {
      return create();
    } finally {
      this.requestedMode = outer;
    }
  }

  private inheritAcl(child: INode, defaults: Acl): void {
    const { mode, acl } = storedForm(inheritedAcl(defaults, this.requestedMode ?? child.permissions));
    child.permissions = (child.permissions & 0o7000) | mode;
    if (acl !== undefined) child.acl = acl;
    if (child.type === 'directory') child.defaultAcl = defaults;
  }

  private readonly coveredDirectories = new Map<number, Array<Pick<INode, 'children' | 'permissions' | 'uid' | 'gid' | 'attributeFlags' | 'linkCount' | 'acl' | 'defaultAcl'>>>();

  attachPartition(path: string, capacityBytes: number): void {
    const key = this.normalizePath(path);
    if (!this.exists(key)) {
      const firstFree = this.nextInodeId;
      this.nextInodeId = this.inodeCapacity + this.mountCapacities.size + 1;
      this.mkdirp(key, 0o755, 0, 0);
      this.nextInodeId = firstFree;
    }
    this.mountCapacities.set(key, [capacityBytes]);
  }

  inodesUnder(path: string): number {
    const directory = this.resolveInode(path);
    if (directory === null || directory.type !== 'directory') return 0;
    const seen = new Set<number>([directory.id]);
    const walk = (node: INode): void => {
      for (const childId of node.children.values()) {
        const child = this.inodes.get(childId);
        if (child === undefined || seen.has(childId)) continue;
        seen.add(childId);
        if (child.type === 'directory') walk(child);
      }
    };
    if (directory.children.has('..')) seen.add(directory.children.get('..')!);
    walk(directory);
    return seen.size - (directory.children.has('..') ? 1 : 0);
  }

  mountFilesystem(path: string, root: { permissions: number; uid: number; gid: number }, capacityBytes: number | null = null): boolean {
    const directory = this.resolveInode(path);
    if (directory === null || directory.type !== 'directory') return false;
    const key = this.normalizePath(path);
    this.mountCapacities.set(key, [...(this.mountCapacities.get(key) ?? []), capacityBytes]);
    const parentId = directory.children.get('..') ?? directory.id;
    this.coveredDirectories.set(directory.id, [...(this.coveredDirectories.get(directory.id) ?? []), {
      children: directory.children, permissions: directory.permissions, uid: directory.uid,
      gid: directory.gid, attributeFlags: directory.attributeFlags, linkCount: directory.linkCount,
      acl: directory.acl, defaultAcl: directory.defaultAcl,
    }]);
    delete directory.acl;
    delete directory.defaultAcl;
    directory.children = new Map([['.', directory.id], ['..', parentId]]);
    this.treeRearranged();
    directory.permissions = root.permissions;
    directory.uid = root.uid;
    directory.gid = root.gid;
    directory.attributeFlags = 0;
    directory.linkCount = 2;
    return true;
  }

  unmountFilesystem(path: string): boolean {
    const directory = this.resolveInode(path);
    if (directory === null) return false;
    const layers = this.coveredDirectories.get(directory.id);
    const covered = layers?.[layers.length - 1];
    if (layers === undefined || covered === undefined) return false;
    const key = this.normalizePath(path);
    const capacities = (this.mountCapacities.get(key) ?? []).slice(0, -1);
    if (capacities.length === 0) this.mountCapacities.delete(key); else this.mountCapacities.set(key, capacities);
    this.discardTree(directory);
    if (layers.length === 1) this.coveredDirectories.delete(directory.id); else this.coveredDirectories.set(directory.id, layers.slice(0, -1));
    Object.assign(directory, covered);
    this.treeRearranged();
    return true;
  }

  cover(covers: readonly DirectoryCover[]): () => void {
    const planned = covers.map((cover) => {
      const place = this.resolveParent(this.realpath(cover.path) ?? cover.path);
      const covered = place === null ? null : this.resolveInode(cover.path);
      if (place === null || covered === null) return null;
      const id = 'source' in cover ? this.resolveInode(cover.source)?.id : this.emptyLike(covered, cover.permissions).id;
      return id === undefined ? null : { parent: place[0], name: place[1], covered: covered.id, id, owned: !('source' in cover) };
    }).filter((step): step is NonNullable<typeof step> => step !== null);
    for (const { parent, name, id } of planned) parent.children.set(name, id);
    this.treeRearranged();
    return () => {
      this.treeRearranged();
      for (const { parent, name, covered, id, owned } of [...planned].reverse()) {
        parent.children.set(name, covered);
        const cover = this.inodes.get(id);
        if (!owned || cover === undefined) continue;
        this.discardTree(cover);
        this.inodes.delete(id);
      }
    };
  }

  private sizeCeiling: FileSizeCeiling | null = null;
  private refusedWrite: Errno = 'ENOSPC';

  get writeErrno(): Errno { return this.refusedWrite; }

  underFileSizeCeiling<T>(ceiling: FileSizeCeiling | null, work: () => T): T {
    const outer = this.sizeCeiling;
    this.sizeCeiling = ceiling;
    try {
      return work();
    } finally {
      this.sizeCeiling = outer;
    }
  }

  allowsFileSize(bytes: number): boolean {
    this.refusedWrite = 'ENOSPC';
    if (this.sizeCeiling === null || bytes <= this.sizeCeiling.bytes) return true;
    this.refusedWrite = 'EFBIG';
    this.sizeCeiling.exceeded();
    return false;
  }

  private writeUpToCeiling<T>(content: string, before: number, declared: number | undefined, write: (kept: string, size: number | undefined) => T): T | null {
    const ceiling = this.sizeCeiling;
    const wanted = before + (declared ?? fileTextByteLength(content));
    if (ceiling === null || wanted <= ceiling.bytes) return this.underFileSizeCeiling(null, () => write(content, declared));
    const room = Math.max(0, ceiling.bytes - before);
    const kept = bytesToFileText(fileTextToBytes(content).subarray(0, room));
    const written = this.underFileSizeCeiling(null, () => write(kept, declared === undefined ? undefined : room));
    if (written === null || written === false) return written;
    this.allowsFileSize(wanted);
    return null;
  }

  everyInode(): IterableIterator<INode> {
    return this.inodes.values();
  }

  renumberInodes(wanted: ReadonlyMap<INode, number>): void {
    const taken = new Set(wanted.values());
    const numbers = new Map<number, number>();
    let last = Math.max(this.nextInodeId - 1, ...taken);
    for (const [id, inode] of this.inodes) {
      const number = wanted.get(inode) ?? (taken.has(id) ? ++last : id);
      if (number !== id) numbers.set(id, number);
    }
    if (numbers.size === 0) return;
    const numberOf = (id: number): number => numbers.get(id) ?? id;
    const renumbered = (children: Map<string, number>): Map<string, number> =>
      new Map([...children].map(([name, id]) => [name, numberOf(id)]));
    const inodes = [...this.inodes.values()];
    this.treeRearranged();
    this.inodes.clear();
    for (const inode of inodes) {
      inode.id = numberOf(inode.id);
      if (inode.children.size > 0) inode.children = renumbered(inode.children);
      this.inodes.set(inode.id, inode);
    }
    const covered = [...this.coveredDirectories];
    this.coveredDirectories.clear();
    for (const [id, layers] of covered) {
      this.coveredDirectories.set(numberOf(id), layers.map((layer) => ({ ...layer, children: renumbered(layer.children) })));
    }
    const listeners = [...this.directoryListeners];
    this.directoryListeners.clear();
    for (const [id, set] of listeners) this.directoryListeners.set(numberOf(id), set);
    this.nextInodeId = last + 1;
  }

  openDescriptor(fd: number, content: string, uid: number, gid: number): (() => void) | null {
    const directory = this.resolveInode(OPEN_DESCRIPTORS);
    if (directory === null || directory.type !== 'directory') return null;
    const name = String(fd);
    const held = directory.children.get(name);
    const pipe = this.allocInode('file', 0o600, uid, gid);
    this.resize(pipe, fileTextByteLength(content));
    pipe.content = content;
    directory.children.set(name, pipe.id);
    return () => {
      if (directory.children.get(name) !== pipe.id) return;
      if (held === undefined) directory.children.delete(name);
      else directory.children.set(name, held);
      this.release(pipe);
      this.inodes.delete(pipe.id);
    };
  }

  private emptyLike(covered: INode, permissions: number): INode {
    const type = covered.type === 'directory' ? 'directory' : 'file';
    const empty = this.allocInode(type, permissions, 0, 0);
    if (type === 'directory') empty.children = new Map([['.', empty.id], ['..', covered.children.get('..') ?? 1]]);
    return empty;
  }

  resizeFilesystem(path: string, capacityBytes: number): void {
    const key = this.normalizePath(path);
    const layers = this.mountCapacities.get(key);
    if (layers !== undefined) this.mountCapacities.set(key, [...layers.slice(0, -1), capacityBytes]);
  }

  bytesUnder(path: string): number {
    const directory = this.resolveInode(path);
    if (directory === null || directory.type !== 'directory') return 0;
    const seen = new Set<number>();
    const walk = (node: INode): number => {
      let total = 0;
      for (const [name, childId] of node.children) {
        if (name === '.' || name === '..' || seen.has(childId)) continue;
        seen.add(childId);
        const child = this.inodes.get(childId);
        if (child === undefined) continue;
        total += child.type === 'directory' ? walk(child) : (this.countsAgainstCapacity(child) ? child.size : 0);
      }
      return total;
    };
    const orphaned = this.orphans().filter((inode) => [...this.heldInodes].some((held) => held.inode === inode && held.path.startsWith(`${path}/`)));
    return walk(directory) + orphaned.reduce((total, inode) => total + (this.countsAgainstCapacity(inode) ? inode.size : 0), 0);
  }

  private discardTree(directory: INode): void {
    for (const [name, childId] of directory.children) {
      if (name === '.' || name === '..') continue;
      const child = this.inodes.get(childId);
      if (child === undefined) continue;
      if (child.type === 'directory') this.discardTree(child);
      child.linkCount--;
      if (child.type === 'directory' || child.linkCount <= 0) this.forget(child);
    }
  }

  fileCapabilitiesOf(path: string): FileCapabilitySet | null {
    return this.resolveInode(path)?.fileCapabilities ?? null;
  }

  setFileCapabilities(path: string, capabilities: FileCapabilitySet | null): Errno | null {
    const inode = this.resolveInode(path);
    if (inode === null) return 'ENOENT';
    if (this.isImmutable(inode) || this.isAppendOnly(inode)) return 'EPERM';
    if (capabilities === null) {
      if (inode.fileCapabilities === undefined) return 'ENODATA';
      delete inode.fileCapabilities;
    } else {
      inode.fileCapabilities = capabilities;
    }
    inode.ctime = this.nowMs();
    this.emitDirectoryEvent(path, 'attrib');
    return null;
  }

  inodeFlags(inode: INode): number {
    if (inode.attributeFlags !== undefined) return inode.attributeFlags;
    return inode.type === 'file' || inode.type === 'directory' ? EXT4_EXTENTS_FL : 0;
  }

  setInodeFlags(path: string, flags: number): boolean {
    const inode = this.resolveInode(path);
    if (!inode) return false;
    inode.attributeFlags = flags >>> 0;
    inode.ctime = this.nowMs();
    this.emitDirectoryEvent(path, 'attrib');
    return true;
  }

  private isImmutable(inode: INode | null | undefined): boolean {
    return inode !== null && inode !== undefined && isImmutableFlags(this.inodeFlags(inode));
  }

  private isAppendOnly(inode: INode | null | undefined): boolean {
    return inode !== null && inode !== undefined && isAppendOnlyFlags(this.inodeFlags(inode));
  }

  private parentInodeOf(path: string): INode | null {
    return this.resolveParent(path)?.[0] ?? null;
  }

  mayOpenForWrite(path: string, mode: { append: boolean; truncate: boolean }): Errno | null {
    const inode = this.resolveInode(path);
    if (inode === null) return this.mayCreate(path);
    if (inode.generator !== undefined || inode.type === 'chardev' || inode.type === 'blockdev') return null;
    if (this.isReadOnly(path)) return 'EROFS';
    if (this.isImmutable(inode)) return 'EPERM';
    if (this.isAppendOnly(inode) && (!mode.append || mode.truncate)) return 'EPERM';
    return null;
  }

  mayCreate(path: string): Errno | null {
    if (this.isReadOnly(path, false)) return 'EROFS';
    return this.isImmutable(this.parentInodeOf(path)) ? 'EPERM' : null;
  }

  mayDelete(path: string): Errno | null {
    if (this.isReadOnly(path, false)) return 'EROFS';
    const parent = this.parentInodeOf(path);
    if (this.isImmutable(parent) || this.isAppendOnly(parent)) return 'EPERM';
    const victim = this.resolveInode(path, false);
    if (this.isImmutable(victim) || this.isAppendOnly(victim)) return 'EPERM';
    return null;
  }

  mayLink(targetPath: string, newPath: string): Errno | null {
    if (this.isReadOnly(newPath, false)) return 'EROFS';
    const target = this.resolveInode(targetPath, false);
    if (this.isImmutable(target) || this.isAppendOnly(target)) return 'EPERM';
    return this.mayCreate(newPath);
  }

  mayRename(srcPath: string, dstPath: string): Errno | null {
    const source = this.mayDelete(srcPath);
    if (source !== null) return source;
    return this.resolveInode(dstPath, false) === null ? this.mayCreate(dstPath) : this.mayDelete(dstPath);
  }

  maySetattr(path: string, change: 'attributes' | 'touch', follow = true): Errno | null {
    if (this.isReadOnly(path, follow)) return 'EROFS';
    const inode = this.resolveInode(path, follow);
    if (this.isImmutable(inode)) return 'EPERM';
    if (change === 'attributes' && this.isAppendOnly(inode)) return 'EPERM';
    return null;
  }

  private allocInode(type: FileType, permissions: number, uid: number, gid: number): INode {
    const id = this.nextInodeId++;
    const directory = type === 'directory';
    const inode = new StoredInode({ id, type, permissions, uid, gid, children: directory ? new Map() : NO_ENTRIES, linkCount: directory ? 2 : 1, now: this.nowMs() });
    this.inodes.set(id, inode);
    return inode;
  }

  private createCharDev(path: string, deviceType: string, major: number, minor: number, mode = 0o666): void {
    const inode = this.createFileAt(path, '', mode, 0, 0);
    if (inode) {
      inode.type = 'chardev';
      inode.deviceType = deviceType;
      inode.rdev = { major, minor };
    }
  }

  createDevice(path: string, kind: 'chardev' | 'blockdev', major: number, minor: number, permissions: number, uid: number, gid: number): boolean {
    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;
    if (parentInode.children.has(basename) || this.isImmutable(parentInode)) return false;
    const inode = this.allocChild(parentInode, kind, permissions, uid, gid);
    inode.rdev = { major, minor };
    if (kind === 'chardev') inode.deviceType = CHAR_DEVICE_DRIVERS.get(`${major}:${minor}`);
    parentInode.children.set(basename, inode.id);
    this.stampContent(parentInode);
    this.emitDirectoryEvent(path, 'create', false);
    return true;
  }

  // ─── Path Resolution ──────────────────────────────────────────────

  normalizePath(path: string, cwd: string = '/'): string {
    if (!path.startsWith('/')) {
      path = cwd.replace(/\/$/, '') + '/' + path;
    }
    const plain = NORMALIZED_PATHS.of(path);
    if (plain === path) return plain;
    return path.includes('/..') || path.endsWith('/') || path.endsWith('/.') ? this.pathThroughDirectories(path) : plain;
  }

  private pathThroughDirectories(path: string): string {
    const parts = pathComponents(path);
    let kept: string[] = [];
    for (const [index, part] of parts.entries()) {
      if (part === '.') continue;
      if (part !== '..') { kept.push(part); continue; }
      const before = `/${kept.join('/')}`;
      const directory = this.directoryNamed(before);
      if (directory === null) return `${before}/${parts.slice(index).join('/')}`;
      if (directory !== before) kept = [...pathComponents(directory)];
      kept.pop();
    }
    const whole = `/${kept.join('/')}`;
    return namesADirectory(path) && this.resolveInode(whole, false) !== null && this.directoryNamed(whole) === null ? `${whole}/.` : whole;
  }

  private directoryNamed(path: string): string | null {
    const entry = this.resolveInode(path, false);
    if (entry?.type === 'directory') return path;
    return entry?.type === 'symlink' && this.resolveInode(path)?.type === 'directory' ? this.realpath(path) : null;
  }

  private linkedPath(link: INode, directory: string): string {
    const target = this.resolutionTarget(link);
    if (target.startsWith('/')) return NORMALIZED_PATHS.of(target);
    const origin = target.startsWith('..') ? this.realpath(directory) ?? directory : directory;
    return NORMALIZED_PATHS.of(`${origin === '/' ? '' : origin}/${target}`);
  }

  linkDestination(path: string): string | null {
    const link = this.resolveInode(path, false);
    if (link?.type !== 'symlink' || this.resolveInode(path) !== null) return null;
    return this.linkedPath(link, PLACES.of(path)?.directory ?? '/');
  }

  lookupFailure(path: string): Errno {
    const parts = pathComponents(path);
    let reached = '/';
    for (const [index, part] of parts.entries()) {
      const directory = this.resolveInode(reached);
      if (directory === null) return this.brokenLink(reached);
      if (directory.type !== 'directory') return 'ENOTDIR';
      reached = `${reached === '/' ? '' : reached}/${part}`;
      if (index === parts.length - 1) return this.brokenLink(reached);
    }
    return 'ENOENT';
  }

  private brokenLink(path: string): Errno {
    const destination = this.linkDestination(path);
    if (destination === null) return 'ENOENT';
    return this.symlinkLoops(path) ? 'ELOOP' : this.lookupFailure(destination);
  }

  path(input: string, cwd = '/', actor?: PathActor): VfsPath {
    return new VfsPath(this, input, cwd, actor);
  }

  readRefusal(path: string): string | null {
    return this.path(path).openRefusal();
  }

  absenceOf(path: string): string {
    return this.path(path).absence();
  }

  removalRefusal(path: string): string | null {
    return this.path(path).removalRefusal();
  }

  realpath(path: string, cwd = '/', requireFinal = true): string | null {
    const input = path.startsWith('/')
      ? path
      : cwd.replace(/\/$/, '') + '/' + path;
    if (!input.includes('/..') && this.hasNoRemoteMount() && this.plainlyReached(input) !== undefined) return this.normalizePath(input);
    let remaining = input.split('/').filter(Boolean);
    const out: string[] = [];
    let links = 0;

    while (remaining.length > 0) {
      const comp = remaining.shift()!;
      if (comp === '.') continue;
      if (comp === '..') { out.pop(); continue; }

      const candidate = '/' + [...out, comp].join('/');
      const node = this.resolveInode(candidate, false);

      if (!node) {
        if (remaining.length === 0 && !requireFinal) {
          out.push(comp);
          break;
        }
        return null;
      }

      if (node.type === 'symlink') {
        if (++links > 40) return null;
        const targetParts = node.target.split('/').filter(Boolean);
        if (node.target.startsWith('/')) out.length = 0;
        remaining = [...targetParts, ...remaining];
        continue;
      }

      out.push(comp);
    }

    return '/' + out.join('/');
  }

  refreshProcesses: (() => void) | null = null;

  /**
   * Resolve a path to its inode, following symlinks.
   * Returns null if path doesn't exist.
   */
  resolveInode(path: string, followSymlinks = true, maxDepth = FULL_LINK_DEPTH): INode | null {
    if (maxDepth <= 0) return null; // symlink loop protection

    const remote = this.remoteFor(path);
    if (remote) return this.remoteInode(remote, path);

    if (path.startsWith(PROCESS_TREE) && !namesAKernelParameter(path)) this.refreshProcesses?.();
    if (maxDepth === FULL_LINK_DEPTH && this.hasNoRemoteMount()) {
      const place = PLACES.of(path);
      const directory = place === null ? undefined : this.reachedDirectories.get(place.directory);
      if (place !== null && directory !== undefined) {
        const child = this.inodes.get(directory.children.get(place.name) ?? 0);
        if (child === undefined) return null;
        if (child.type !== 'symlink' || !followSymlinks) return child;
      }
    }
    const parts = pathComponents(path);
    let currentId = 1; // root inode
    let current = this.inodes.get(currentId)!;
    let stableWalk = maxDepth === FULL_LINK_DEPTH;

    for (let i = 0; i < parts.length; i++) {
      // If current is a symlink, resolve it
      // Un lien INTERMEDIAIRE est toujours suivi, meme quand l'appelant
      // demande un `lstat` : `followSymlinks` ne parle que du DERNIER
      // composant, comme `lstat(2)`. Sans cela, `ls /lib/modules`
      // echouait parce que `/lib` est un lien vers `usr/lib`.
      if (current.type === 'symlink' && current.openedInode !== undefined) {
        current = current.openedInode;
        stableWalk = false;
      }
      if (current.type === 'symlink') {
        if (current.targetGenerator !== undefined) stableWalk = false;
        // La cible RELATIVE d'un lien se lit depuis le repertoire qui
        // CONTIENT le lien, pas depuis le lien lui-meme : `current` est
        // le composant `parts[i - 1]`, donc sa base est `parts[0..i-2]`.
        // Avec `i`, `/proc/self -> 39` menait a `/proc/self/39`, et
        // aucun chemin traversant un lien relatif ne resolvait.
        const base = this.parentPath(path, parts, Math.max(0, i - 1));
        const target = this.linkedPath(current, base);
        const resolved = this.resolveInode(target, true, maxDepth - 1);
        if (!resolved) return null;
        if (stableWalk && this.plainlyReached(target) !== resolved) stableWalk = false;
        current = resolved;
        currentId = current.id;
      }

      if (current.type !== 'directory') return null;
      if (stableWalk && i === parts.length - 1) this.reachedDirectories.set(PLACES.of(path)!.directory, current);

      const childId = current.children.get(parts[i]);
      if (childId === undefined) return null;

      const child = this.inodes.get(childId);
      if (!child) return null;

      current = child;
      currentId = child.id;
    }

    // Final symlink resolution
    if (current.type === 'symlink' && followSymlinks) {
      if (current.openedInode !== undefined) return current.openedInode;
      const parentDir = '/' + parts.slice(0, -1).join('/');
      const target = this.linkedPath(current, parentDir);
      return this.resolveInode(target, true, maxDepth - 1);
    }

    return current;
  }

  private readonly reachedDirectories = new Map<string, INode>();
  private readonly directoriesWithoutSymlink = new Map<string, INode>();

  private hasNoRemoteMount(): boolean {
    return this.remoteMountPort === null || this.remoteMountPort.mountCount === 0;
  }

  private plainlyReached(path: string): INode | undefined {
    let reached = this.inodes.get(1);
    for (const part of pathComponents(path)) {
      const child = reached?.type === 'directory' ? reached.children.get(part) : undefined;
      reached = child === undefined ? undefined : this.inodes.get(child);
    }
    return reached?.type === 'symlink' ? undefined : reached;
  }

  private treeRearranged(inode?: INode): void {
    if (inode !== undefined && inode.type !== 'directory' && inode.type !== 'symlink') return;
    this.reachedDirectories.clear();
    this.directoriesWithoutSymlink.clear();
  }

  /**
   * Resolve path WITHOUT following the final symlink component.
   */
  lstat(path: string): INode | null {
    return this.resolveInode(path, false);
  }

  private parentPath(fullPath: string, parts: readonly string[], currentIndex: number): string {
    return '/' + parts.slice(0, currentIndex).join('/');
  }

  /**
   * Resolve the parent directory and return [parentInode, basename].
   */
  resolveParent(path: string): [INode, string] | null {
    const place = PLACES.of(path);
    if (place === null) return null; // root has no parent

    const parentInode = this.resolveInode(place.directory);
    if (!parentInode || parentInode.type !== 'directory') return null;

    return [parentInode, place.name];
  }

  // ─── File Operations ──────────────────────────────────────────────

  exists(path: string): boolean {
    return this.resolveInode(path) !== null;
  }

  existsNoFollow(path: string): boolean {
    return this.resolveInode(path, false) !== null;
  }

  getType(path: string, followSymlinks = true): FileType | null {
    const inode = followSymlinks ? this.resolveInode(path) : this.resolveInode(path, false);
    return inode?.type ?? null;
  }

  createDeferredFileAt(
    path: string, produce: () => string, permissions: number, uid: number, gid: number, declaredSize: number,
  ): INode | null {
    const inode = this.createFileAt(path, '', permissions, uid, gid);
    if (inode !== null) deferContent(inode, produce, declaredSize);
    return inode;
  }

  createFileAt(
    path: string, content: string, permissions: number, uid: number, gid: number, gids: readonly number[] = [],
    contentBytes: number = fileTextByteLength(content),
  ): INode | null {
    if (this.sizeCeiling !== null) {
      return this.writeUpToCeiling(content, 0, contentBytes, (kept, size) => this.createFileAt(path, kept, permissions, uid, gid, gids, size));
    }
    const remote = this.remoteFor(path);
    if (remote) {
      const key = this.canonicalKey(path);
      if (!remote.write(key, content, uid, gid, permissions)) return null;
      const stat = remote.stat(key);
      return stat ? this.remoteInodeOf(stat) : null;
    }
    const parent = this.resolveParent(path);
    if (!parent) return null;
    const [parentInode, basename] = parent;

    // If file already exists, just update content
    const existingId = parentInode.children.get(basename);
    if (existingId !== undefined) {
      const existing = this.inodes.get(existingId);
      if (existing && existing.type === 'file') {
        if (this.mayOpenForWrite(path, { append: false, truncate: true }) !== null) return null;
        if (!this.canWriteFile(existing, uid, gid, gids)) return null;
        if (!this.fitsBytes(contentBytes - existing.size, path)) return null; // ENOSPC
        existing.content = content;
        delete existing.overwrittenRanges;
        this.resize(existing, contentBytes);
        this.stampContent(existing);
        this.emitChange({ kind: 'modified', path: this.canonicalKey(path), inode: existing.id });
        return existing;
      }
      const destination = this.symlinkLoops(path) ? null : this.linkDestination(path) ?? this.realpath(path);
      return destination === null ? null : this.createFileAt(destination, content, permissions, uid, gid, gids, contentBytes);
    }

    if (!this.canWriteInParent(parentInode, uid, gid, gids)) return null;
    if (this.isImmutable(parentInode)) return null;
    // A new file costs an inode as well as its bytes; a volume can run
    // out of either (docs/PRD-Pannes.md §F9.1, §F9.2).
    if (!this.fitsInode() || !this.fitsBytes(contentBytes, path)) return null;
    const inode = this.allocChild(parentInode, 'file', permissions, uid, gid);
    inode.content = content;
    this.resize(inode, contentBytes);
    parentInode.children.set(basename, inode.id);
    this.stampContent(parentInode);
    this.emitChange({ kind: 'created', path: this.canonicalKey(path), directory: false });
    this.emitDirectoryEvent(path, 'create', false);
    return inode;
  }

  /**
   * Register a generated pseudo-file (a procfs-style entry). Its content is
   * produced by `generator` on every read, so it never goes stale — the
   * model behind it is the single source of truth.
   * Idempotent: re-registering swaps the generator on the existing node.
   */
  registerGeneratedFile(
    path: string,
    generator: () => string,
    permissions = 0o444,
    uid = 0,
    gid = 0,
  ): void {
    const existing = this.resolveInode(path);
    if (existing && existing.type === 'file') {
      this.release(existing);
      existing.generator = generator;
      return;
    }
    const inode = this.createFileAt(path, '', permissions, uid, gid);
    if (inode) {
      this.release(inode);
      inode.generator = generator;
    }
  }

  /**
   * A regular file whose bytes live in a model that is not a string: reads ask the
   * model, writes hand it the new text, and the size is the one the owner declares.
   * Capacity accounting, `ls`, `du`, rename and unlink see an ordinary inode.
   */
  registerBackedFile(
    path: string,
    backing: { read(): string; write(text: string): void; readonly bytes: ContentInBytes },
    size: number,
    permissions = 0o640,
    uid = 0,
    gid = 0,
  ): INode | null {
    const existing = this.resolveInode(path, false);
    const inode = existing && existing.type === 'file' ? existing : this.createFileAt(path, '', permissions, uid, gid);
    if (!inode) return null;
    forgetDeferral(inode);
    Object.defineProperty(inode, 'content', {
      configurable: true,
      enumerable: true,
      get: () => backing.read(),
      set: (text: string) => backing.write(text),
    });
    this.backedInBytes.set(inode, backing.bytes);
    this.resize(inode, size);
    return inode;
  }

  isBackedFile(path: string): boolean {
    const inode = this.resolveInode(path);
    return inode !== null && this.backedInBytes.has(inode);
  }

  isHeldInBytes(path: string): boolean {
    const inode = this.resolveInode(path);
    return inode !== null && holdsBytes(inode);
  }

  releaseBackedFile(path: string): void {
    const inode = this.resolveInode(path);
    const backing = inode === null ? undefined : this.backedInBytes.get(inode);
    if (inode === null || backing === undefined) return;
    this.backedInBytes.delete(inode);
    holdBytes(inode, bytesOnDemand(inode.size, () => backing.read()));
  }

  registerWritableGeneratedFile(
    path: string,
    generator: () => string,
    writer: (content: string) => boolean,
    permissions = 0o644,
    uid = 0,
    gid = 0,
  ): void {
    this.registerGeneratedFile(path, generator, permissions, uid, gid);
    const node = this.resolveInode(path);
    if (!node || node.type !== 'file') return;
    node.writer = writer;
    node.permissions = permissions;
  }

  hasWriter(path: string): boolean {
    return this.resolveInode(path)?.writer !== undefined;
  }

  isVirtualTree(path: string): boolean {
    const normalized = this.normalizePath(path);
    return normalized === '/proc' || normalized.startsWith('/proc/')
      || normalized === '/sys' || normalized.startsWith('/sys/');
  }

  setTimes(path: string, times: { atime?: number; mtime?: number }, uid = 0, gid = 0, follow = true): boolean {
    const remote = this.remoteFor(path);
    if (remote) return remote.setTimes(this.canonicalKey(path), { atimeMs: times.atime, mtimeMs: times.mtime }, uid, gid);
    const inode = this.resolveInode(path, follow);
    if (!inode) return false;
    if (this.maySetattr(path, 'attributes') !== null) return false;
    if (times.atime !== undefined) inode.atime = times.atime;
    if (times.mtime !== undefined) inode.mtime = times.mtime;
    inode.ctime = this.nowMs();
    this.emitDirectoryEvent(path, 'attrib');
    return true;
  }

  private stampContent(inode: INode): void {
    const now = this.nowMs();
    inode.mtime = now;
    inode.ctime = now;
  }

  truncateFile(path: string, size: number, uid: number, gid: number, umask: number): boolean {
    const remote = this.remoteFor(path);
    const key = remote ? this.canonicalKey(path) : path;
    if (remote) {
      return (remote.stat(key) !== null || remote.write(key, '', uid, gid, 0o666 & ~umask)) && remote.truncate(key, size, uid, gid);
    }
    if (!this.allowsFileSize(size)) return false;
    const kept = fileTextToBytes(this.resolveInode(path)?.content ?? '');
    const sparse = size > kept.length && size > MATERIALIZED_FILE_LIMIT;
    const bytes = new Uint8Array(sparse ? kept.length : size);
    bytes.set(kept.subarray(0, bytes.length));
    return this.writeFile(path, bytesToFileText(bytes), uid, gid, umask, false, sparse ? size : undefined, false);
  }

  touch(path: string, uid: number, gid: number, umask: number, gids: readonly number[] = []): boolean {
    const remote = this.remoteFor(path);
    if (remote) {
      const key = this.canonicalKey(path);
      return remote.stat(key) !== null || remote.write(key, '', uid, gid, 0o666 & ~umask);
    }
    const existing = this.resolveInode(path);
    if (existing) {
      if (this.maySetattr(path, 'touch') !== null) return false;
      this.stampContent(existing);
      existing.atime = this.nowMs();
      this.emitDirectoryEvent(path, 'attrib');
      return true;
    }
    if (this.isVirtualTree(path)) return false;
    const perms = 0o666 & ~umask;
    return this.creatingWith(0o666, () => this.createFileAt(path, '', perms, uid, gid, gids)) !== null;
  }

  readFile(path: string, updatesAccessTime = true): string | null {
    const remote = this.remoteFor(path);
    if (remote) return remote.read(this.canonicalKey(path));

    const inode = this.resolveInode(path);
    if (!inode) return null;

    if (inode.type === 'chardev') {
      const bytes = this.charDeviceBytes(inode, CHAR_DEVICE_READ_SIZE);
      if (bytes !== null) return bytesToFileText(bytes);
    }

    if (inode.type === 'blockdev') return inode.content;
    if (inode.type !== 'file') return null;
    const opened = this.normalizePath(path);
    if (updatesAccessTime) this.touchAccessTime(inode, opened);
    this.announceRead(opened, true);
    // Generated pseudo-files (procfs) are produced fresh on every read.
    return inode.generator ? inode.generator() : inode.content;
  }

  private atimePolicy: (path: string) => AtimePolicy = () => 'relatime';

  setAtimePolicy(policy: (path: string) => AtimePolicy): void {
    this.atimePolicy = policy;
  }

  private touchAccessTime(inode: INode, opened: string): void {
    if (((inode.attributeFlags ?? 0) & EXT4_NOATIME_FL) !== 0) return;
    const policy = this.atimePolicy(opened);
    if (policy === 'noatime') return;
    const now = this.nowMs();
    if (policy === 'strictatime' || inode.atime <= inode.mtime || inode.atime <= inode.ctime || now - inode.atime >= RELATIME_MAX_AGE_MS) {
      inode.atime = now;
    }
  }

  storedText(path: string): string | null {
    if (path.startsWith(PROCESS_TREE) || this.remoteFor(path)) return null;
    const inode = this.resolveInode(path);
    return inode?.type === 'file' && inode.generator === undefined ? inode.content : null;
  }

  readFileBytes(path: string, count: number): string {
    const inode = this.remoteFor(path) ? null : this.resolveInode(path);
    const device = inode?.type === 'chardev' ? this.charDeviceBytes(inode, count) : null;
    return bytesToFileText(device ?? this.readBytesAt(path, 0, count) ?? new Uint8Array(0));
  }

  private overwriteDevice(device: INode, content: string): void {
    const kept = fileTextToBytes(device.content);
    const written = fileTextToBytes(content);
    device.content = written.length >= kept.length ? content : bytesToFileText(concatBytes([written, kept.subarray(written.length)]));
    device.mtime = this.nowMs();
  }

  private charDeviceBytes(inode: INode, count: number): Uint8Array | null {
    switch (inode.deviceType) {
      case 'null': return new Uint8Array(0);
      case 'zero':
      case 'full': return new Uint8Array(count);
      case 'random':
      case 'urandom': {
        const bytes = new Uint8Array(count);
        for (let i = 0; i < count; i++) bytes[i] = Math.floor(Math.random() * 256);
        return bytes;
      }
      default: return null;
    }
  }

  readBytesAt(path: string, offset: number, count: number): Uint8Array | null {
    const remote = this.remoteFor(path);
    if (remote) {
      const text = remote.read(this.canonicalKey(path));
      return text === null ? null : fileTextToBytes(text).slice(offset, offset + count);
    }
    const inode = this.resolveInode(path);
    if (inode?.type === 'blockdev') return fileTextToBytes(inode.content).slice(offset, offset + count);
    if (inode?.type !== 'file') return null;
    if (inode.generator) return fileTextToBytes(inode.generator()).slice(offset, offset + count);
    const held = (bytesHeldBy(inode) ?? this.backedInBytes.get(inode))?.read();
    if (held !== undefined) return held.slice(offset, offset + count);
    if (inode.content.length === inode.size) return fileTextToBytes(inode.content.slice(offset, offset + count));
    return this.withOverwrites(path, offset, fileTextToBytes(inode.content).slice(offset, offset + count));
  }

  readPages(path: string): PagedBytes | null {
    const inode = this.remoteFor(path) ? null : this.resolveInode(path);
    const held = inode?.type === 'file' && inode.generator === undefined ? bytesHeldBy(inode) : undefined;
    if (held !== undefined) return held.pages();
    const bytes = this.readBytesAt(path, 0, Infinity);
    return bytes === null ? null : inPages(bytes);
  }

  writeBytesAt(path: string, offset: number, bytes: Uint8Array, uid: number, gid: number, umask: number): boolean {
    const current = this.readBytesAt(path, 0, Infinity) ?? new Uint8Array(0);
    const next = new Uint8Array(Math.max(current.length, offset + bytes.length));
    next.set(current);
    next.set(bytes, offset);
    return this.writeFileBytes(path, compactBytes(next), uid, gid, umask);
  }

  /** POSIX-ish write check on an existing file: root bypass, owner→
   *  user-w, group→group-w, other→other-w. Generated pseudo-files are
   *  treated as writable so /proc no-op writes still succeed. */
  checkAccess(
    inode: INode,
    mode: 'r' | 'w' | 'x',
    uid: number,
    gid: number,
    gids: number[] = [],
  ): boolean {
    if (uid === 0) return this.overridesPermissions(inode, mode);
    if (mode === 'w' && inode.generator && inode.writer === undefined) return true;
    const bit = mode === 'r' ? 4 : mode === 'w' ? 2 : 1;
    return grantedBits(inode, uid, new Set([gid, ...gids])).some((granted) => (granted & bit) !== 0);
  }

  private mediatorNow: () => AccessMediator | null = () => null;

  setMediator(mediator: () => AccessMediator | null): void { this.mediatorNow = mediator; }

  get mediator(): AccessMediator | null { return this.mediatorNow(); }

  private overridesPermissions(inode: INode, mode: 'r' | 'w' | 'x'): boolean {
    const { mediator } = this;
    if (mediator === null) return true;
    const bit = mode === 'r' ? 4 : mode === 'w' ? 2 : 1;
    if (grantedBits(inode, 0, new Set([0])).some((granted) => (granted & bit) !== 0)) return true;
    const searches = mode === 'r' || (mode === 'x' && inode.type === 'directory');
    return (searches && mediator.capable(CAP_DAC_READ_SEARCH, 'dac_read_search')) || mediator.capable(CAP_DAC_OVERRIDE, 'dac_override');
  }

  permits(path: string, mode: 'r' | 'w' | 'x', uid: number, gid: number, gids: readonly number[]): boolean | null {
    const inode = this.resolveInode(path);
    return inode === null ? null : this.checkAccess(inode, mode, uid, gid, [...gids]);
  }

  private canWriteFile(inode: INode, uid: number, gid: number, gids: readonly number[] = []): boolean {
    return this.checkAccess(inode, 'w', uid, gid, [...gids]);
  }

  deniedByProtectedCreate(path: string, inode: INode, uid: number): boolean {
    const knob = inode.type === 'file' ? 'protected_regular' : inode.type === 'fifo' ? 'protected_fifos' : null;
    if (knob === null || inode.uid === uid) return false;
    const level = Number(this.readFile(`/proc/sys/fs/${knob}`)?.trim() ?? '0');
    if (!(level > 0)) return false;
    const resolved = this.resolveParent(path);
    if (!resolved) return false;
    const directory = resolved[0];
    if ((directory.permissions & 0o1000) === 0) return false;
    const openedToOthers = level >= 2 ? 0o022 : 0o002;
    if ((directory.permissions & openedToOthers) === 0) return false;
    return inode.uid !== directory.uid;
  }

  protectedSymlinkRefuses(path: string, uid: number, followFinal = true): boolean {
    if (this.crossesNoSymlink(path)) return false;
    if (this.readFile('/proc/sys/fs/protected_symlinks')?.trim() !== '1') return false;
    return this.symlinkWalkRefuses(path, uid, followFinal, 20);
  }

  private crossesNoSymlink(path: string): boolean {
    const place = this.hasNoRemoteMount() ? PLACES.of(path) : null;
    if (place === null) return false;
    const directory = this.directoriesWithoutSymlink.get(place.directory) ?? this.directoryWithoutSymlink(place.directory);
    if (directory === null) return false;
    const child = this.inodes.get(directory.children.get(place.name) ?? 0);
    return child?.type !== 'symlink';
  }

  private directoryWithoutSymlink(path: string): INode | null {
    let reached = this.inodes.get(1)!;
    for (const part of pathComponents(path)) {
      const child = this.inodes.get(reached.children.get(part) ?? 0);
      if (child?.type !== 'directory') return null;
      reached = child;
    }
    this.directoriesWithoutSymlink.set(path, reached);
    return reached;
  }

  private symlinkWalkRefuses(path: string, uid: number, followFinal: boolean, depth: number): boolean {
    if (depth <= 0 || this.remoteFor(path)) return false;
    const parts = path.split('/').filter(Boolean);
    let directory = this.inodes.get(1)!;
    for (let index = 0; index < parts.length; index++) {
      const childId = directory.children.get(parts[index]);
      const child = childId === undefined ? undefined : this.inodes.get(childId);
      if (child === undefined) return false;
      const last = index === parts.length - 1;
      if (child.type === 'symlink' && (!last || followFinal)) {
        const shared = (directory.permissions & 0o1002) === 0o1002;
        if (shared && child.uid !== uid && directory.uid !== child.uid) return true;
        const target = this.linkedPath(child, `/${parts.slice(0, index).join('/')}`);
        if (this.symlinkWalkRefuses(target, uid, true, depth - 1)) return true;
        const resolved = this.resolveInode(target, true, depth - 1);
        if (last || resolved === null || resolved.type !== 'directory') return false;
        directory = resolved;
        continue;
      }
      if (last || child.type !== 'directory') return false;
      directory = child;
    }
    return false;
  }

  private canWriteInParent(parent: INode, uid: number, gid: number, gids: readonly number[] = []): boolean {
    return this.checkAccess(parent, 'w', uid, gid, [...gids]);
  }

  private sizeOfCopiedProgram(content: string): number | undefined {
    const program = programFileStoodFor(content);
    return program === null ? undefined : programSize(program);
  }

  /**
   * `declaredSizeBytes`, when given, overrides the inode's reported
   * `size` instead of the actual `content.length` — for callers that
   * track a real logical size out-of-band from the (much smaller or
   * empty) physical placeholder they store, e.g. RMAN backup pieces
   * whose true size can be gigabytes. `ls -l`/`du`/`stat` all read
   * `inode.size`, so this is the only override point needed.
   */
  writeFile(path: string, content: string, uid: number, gid: number, umask: number, append = false, declaredSizeBytes?: number, createParents = true, gids: readonly number[] = []): boolean {
    if (declaredSizeBytes === undefined && !append) declaredSizeBytes = this.sizeOfCopiedProgram(content);
    const remote = this.remoteFor(path);
    if (remote) {
      const key = this.canonicalKey(path);
      const previous = append ? remote.read(key) ?? '' : '';
      return remote.write(key, previous + content, uid, gid, 0o666 & ~umask, declaredSizeBytes);
    }

    const inode = this.resolveInode(path);
    this.refusedWrite = 'ENOSPC';
    if (this.sizeCeiling !== null && (inode === null || (inode.type === 'file' && inode.generator === undefined))) {
      return this.writeUpToCeiling(content, append ? inode?.size ?? 0 : 0, declaredSizeBytes, (kept, size) =>
        this.writeFile(path, kept, uid, gid, umask, append, size, createParents, gids)) === true;
    }

    if (this.protectedSymlinkRefuses(path, uid)) return false;
    // Handle special devices
    if (inode?.type === 'chardev') {
      return DEVICES_TAKING_ANY_WRITE.has(inode.deviceType) || (inode.deviceType === 'full' && content === '');
    }

    if (inode?.type === 'blockdev') {
      if (!this.canWriteFile(inode, uid, gid, gids)) return false;
      this.overwriteDevice(inode, content);
      return true;
    }

    if (inode?.type === 'file') {
      if (inode.generator) {
        const writer = inode.writer;
        if (writer === undefined) return true;
        if (!this.canWriteFile(inode, uid, gid, gids)) return false;
        return content === '' || writer(content);
      }
      if (this.isReadOnly(path)) return false;
      if (this.mayOpenForWrite(path, { append, truncate: !append }) !== null) return false;
      if (!this.canWriteFile(inode, uid, gid, gids)) return false;
      if (this.deniedByProtectedCreate(path, inode, uid)) return false;
      const nextSize = declaredSizeBytes
        ?? (append ? inode.size + fileTextByteLength(content) : fileTextByteLength(content));
      if (!this.fitsBytes(nextSize - inode.size, path)) return false; // ENOSPC
      const watched = this.isWatched(path);
      const previous = watched ? inode.content : '';
      if (append) {
        appendContent(inode, content);
      } else {
        inode.content = content;
        delete inode.overwrittenRanges;
      }
      this.resize(inode, nextSize);
      this.stampContent(inode);
      const current = append && watched ? inode.content : content;
      this.emitWrite({
        path: this.canonicalKey(path),
        previous,
        current,
        created: false,
        truncated: !append && previous.length > current.length,
      }, inode.id);
      return true;
    }

    if (!inode) {
      if (this.isReadOnly(path) || this.isVirtualTree(path)) return false;
      const lastSlash = path.lastIndexOf('/');
      if (lastSlash > 0) {
        const parentDir = path.substring(0, lastSlash);
        if (!this.exists(parentDir)) {
          if (!createParents) return false;
          this.mkdirp(parentDir, 0o755, uid, gid);
        }
      }
      // Create new file. A declared size is what the file OCCUPIES, so it
      // is what the volume has to have room for — checking only
      // `content.length` here would let `truncate -s 1G` fit on a full
      // disk, since its placeholder content is empty.
      const occupied = declaredSizeBytes ?? fileTextByteLength(content);
      if (!this.fitsBytes(occupied, path)) return false; // ENOSPC
      const perms = 0o666 & ~umask;
      const newInode = this.creatingWith(0o666, () => this.createFileAt(path, content, perms, uid, gid, gids, occupied));
      if (newInode !== null) {
        this.emitWrite({
          path: this.canonicalKey(path),
          previous: '',
          current: content,
          created: true,
          truncated: false,
        });
      }
      return newInode !== null;
    }

    return false;
  }

  writeTextOnDemand(path: string, text: TextOnDemand, uid: number, gid: number, umask: number, declaredSizeBytes: number | undefined): boolean {
    return this.writeHeldText(path, text, (inode, size) => holdText(inode, text, size), uid, gid, umask, declaredSizeBytes);
  }

  writePackedText(path: string, text: PackedText, uid: number, gid: number, umask: number, declaredSizeBytes = text.bytes): boolean {
    return this.writeHeldText(path, text, (inode, size) => holdPackedText(inode, text, size), uid, gid, umask, declaredSizeBytes);
  }

  readPackedTextsAhead(): Promise<void> {
    return readPackedAhead(this.inodes.values());
  }

  private writeHeldText(
    path: string, text: TextOnDemand, hold: (inode: ContentHolder, size: number) => void,
    uid: number, gid: number, umask: number, declaredSizeBytes: number | undefined,
  ): boolean {
    const plainly = declaredSizeBytes !== undefined && this.sizeCeiling === null && !this.remoteFor(path) && !this.isWatched(path);
    const existing = plainly ? this.resolveInode(path) : null;
    if (!plainly || (existing !== null && (existing.type !== 'file' || existing.generator !== undefined))) return this.writeFile(path, text.read(), uid, gid, umask, false, declaredSizeBytes);
    if (!this.writeFile(path, text.firstLine, uid, gid, umask, false, declaredSizeBytes)) return false;
    const written = existing ?? this.resolveInode(path);
    if (written !== null) hold(written, declaredSizeBytes);
    return true;
  }

  opensAsFile(path: string): boolean {
    const inode = this.remoteFor(path) ? null : this.resolveInode(path);
    return inode?.type === 'file' || this.readFile(path, false) !== null;
  }

  firstLineAt(path: string): string | null {
    const inode = this.remoteFor(path) ? null : this.resolveInode(path);
    if (inode?.type === 'file' && inode.generator === undefined) return firstLineOf(inode);
    return this.readFile(path)?.split('\n', 1)[0] ?? null;
  }

  private chownRefusal(owner: number, uid: number | null, gid: number | null, actor: AppendActor): string | null {
    if (actor.uid === 0) return null;
    if (uid !== null && uid !== owner) return 'Operation not permitted';
    if (gid !== null && gid !== actor.gid && !actor.gids.includes(gid)) return 'Operation not permitted';
    return actor.uid === owner ? null : 'Operation not permitted';
  }

  openAppend(path: string, creation: AppendCreation): AppendDescriptor | AppendFailure {
    const canonical = this.canonicalKey(path);
    const actor: AppendActor = creation.actor ?? { uid: 0, gid: 0, gids: [], umask: 0 };
    const notices: AppendNotice[] = [];
    if (this.remoteFor(path)) return { error: 'Operation not supported', notices };
    if (creation.followSymlinks === false && this.resolveInode(path, false)?.type === 'symlink') {
      return { error: 'Too many levels of symbolic links', notices };
    }
    let inode = this.resolveInode(path);
    if (inode === null) {
      if (this.isReadOnly(path)) return { error: 'Read-only file system', notices };
      const slash = canonical.lastIndexOf('/');
      const directory = slash <= 0 ? '/' : canonical.slice(0, slash);
      const parent = this.resolveInode(directory);
      if (parent === null) {
        if (!creation.createDirectories) return { error: 'No such file or directory', notices };
        const missing: string[] = [];
        let probe = directory;
        while (probe !== '/' && this.resolveInode(probe) === null) {
          missing.unshift(probe);
          probe = probe.slice(0, Math.max(probe.lastIndexOf('/'), 1));
        }
        const anchor = this.resolveInode(probe);
        if (anchor === null || anchor.type !== 'directory') return { error: 'Not a directory', notices, step: 'parents' };
        if (!this.checkAccess(anchor, 'w', actor.uid, actor.gid, [...actor.gids]) || !this.checkAccess(anchor, 'x', actor.uid, actor.gid, [...actor.gids])) {
          return { error: 'Permission denied', notices, step: 'parents' };
        }
        for (const created of missing) {
          if (!this.mkdir(created, creation.directoryMode & ~actor.umask & 0o7777, actor.uid, actor.gid)) {
            return { error: 'Permission denied', notices, step: 'parents' };
          }
          if (creation.directoryUid === null && creation.directoryGid === null) continue;
          const refusal = this.chownRefusal(actor.uid, creation.directoryUid, creation.directoryGid, actor);
          if (refusal !== null) {
            notices.push({ kind: 'directory-chown', path: created, reason: refusal });
            if (creation.failOnChownFailure === true) return { error: refusal, notices, step: 'parents' };
            continue;
          }
          const made = this.resolveInode(created);
          if (made !== null) {
            if (creation.directoryUid !== null) made.uid = creation.directoryUid;
            if (creation.directoryGid !== null) made.gid = creation.directoryGid;
          }
        }
      } else if (parent.type !== 'directory') {
        return { error: 'Not a directory', notices };
      } else if (!this.checkAccess(parent, 'w', actor.uid, actor.gid, [...actor.gids]) || !this.checkAccess(parent, 'x', actor.uid, actor.gid, [...actor.gids])) {
        return { error: 'Permission denied', notices };
      }
      if (!this.fitsInode()) return { error: 'No space left on device', notices };
      inode = this.creatingWith(creation.mode, () => this.createFileAt(canonical, '', creation.mode & ~actor.umask & 0o7777, 0, 0));
      if (inode === null) return { error: 'Permission denied', notices };
      inode.uid = actor.uid;
      inode.gid = actor.gid;
      if (creation.uid !== null || creation.gid !== null) {
        const refusal = this.chownRefusal(actor.uid, creation.uid, creation.gid, actor);
        if (refusal !== null) {
          notices.push({ kind: 'file-chown', path: canonical, reason: refusal });
          if (creation.failOnChownFailure === true) {
            this.emitWrite({ path: canonical, previous: '', current: '', created: true, truncated: false });
            return { error: refusal, notices, step: 'chown' };
          }
        } else {
          if (creation.uid !== null) inode.uid = creation.uid;
          if (creation.gid !== null) inode.gid = creation.gid;
        }
      }
      this.emitWrite({ path: canonical, previous: '', current: '', created: true, truncated: false });
    } else {
      if (inode.type === 'directory') return { error: 'Is a directory', notices };
      if (inode.type === 'file' && !this.checkAccess(inode, 'w', actor.uid, actor.gid, [...actor.gids])) {
        return { error: 'Permission denied', notices };
      }
    }
    const held = inode;
    const open = this.hold(held, canonical);
    return {
      path: canonical,
      notices,
      description: open.description,
      close: () => open.close(),
      get unlinked(): boolean { return held.linkCount <= 0; },
      append: (text: string): string | null => {
        if (held.type === 'chardev') return DEVICES_TAKING_ANY_WRITE.has(held.deviceType) ? null : held.deviceType === 'full' ? 'No space left on device' : 'Invalid argument';
        if (held.generator) {
          if (held.writer === undefined) return null;
          return held.writer(text) ? null : 'Invalid argument';
        }
        if (held.type === 'blockdev') {
          held.content = joinFileText(held.content, text);
          return null;
        }
        if (held.type !== 'file') return 'Invalid argument';
        if (this.isImmutable(held)) return 'Operation not permitted';
        const bytes = fileTextByteLength(text);
        if (!this.fitsBytes(bytes, canonical)) return 'No space left on device';
        if (this.isReadOnly(canonical)) return 'Read-only file system';
        const name = open.description.currentName();
        const watched = this.isWatched(name);
        const previous = watched ? held.content : '';
        appendContent(held, text);
        this.resize(held, held.size + bytes);
        this.stampContent(held);
        if (held.linkCount > 0) this.emitWrite({ path: name, previous, current: watched ? held.content : text, created: false, truncated: false }, held.id);
        return null;
      },
    };
  }

  /**
   * Register a symlink whose target STRING is produced on every read
   * (`ls -l`, `readlink`), while `target` stays the plain path used for
   * resolution. Idempotent: re-registering swaps the generator.
   */
  registerGeneratedSymlink(
    path: string, generator: () => string, uid = 0, gid = 0,
  ): void {
    const existing = this.resolveInode(path, false);
    if (existing && existing.type === 'symlink') {
      this.treeRearranged();
      existing.targetGenerator = generator;
      return;
    }
    // The stored target is the resolvable one: strip whatever suffix the
    // generator adds for display.
    const plain = generator().replace(/ \(deleted\)$/, '');
    if (!this.createSymlink(path, plain, uid, gid)) return;
    const node = this.resolveInode(path, false);
    this.treeRearranged();
    if (node) node.targetGenerator = generator;
  }

  /** What `ls -l` and `readlink` print for a symlink. */
  linkTarget(inode: INode): string {
    return inode.targetGenerator ? inode.targetGenerator() : inode.target;
  }

  /**
   * Le chemin qu'un lien engendre designe MAINTENANT. La resolution
   * utilisait le `target` fige a l'enregistrement, si bien que
   * `/proc/self` menait au PID capture ce jour-la — et, quand ce PID
   * n'existait pas encore, a rien du tout. Le suffixe d'affichage
   * `(deleted)` n'appartient qu'a `ls -l` et ne resout pas.
   */
  private resolutionTarget(inode: INode): string {
    const generated = inode.targetGenerator?.().replace(/ \(deleted\)$/, '');
    return generated && generated.length > 0 ? generated : inode.target;
  }

  /**
   * Subscribe to writes against `path`. The returned function detaches the
   * listener; it is safe to call more than once. Multiple subscribers per
   * path are supported — each receives every event.
   */
  onWrite(path: string, listener: VfsWriteListener): () => void {
    const key = this.canonicalKey(path);
    let set = this.writeListeners.get(key);
    if (!set) { set = new Set(); this.writeListeners.set(key, set); }
    set.add(listener);
    return () => {
      const s = this.writeListeners.get(key);
      if (!s) return;
      s.delete(listener);
      if (s.size === 0) this.writeListeners.delete(key);
    };
  }

  onRead(listener: VfsReadListener): () => void {
    this.readListeners.add(listener);
    return () => { this.readListeners.delete(listener); };
  }

  announceRead(path: string, granted: boolean): void {
    if (this.readListeners.size === 0) return;
    for (const listener of this.readListeners) listener(path, granted);
  }

  onDirectoryEvent(directory: string, listener: VfsDirectoryListener): (() => void) | null {
    const inode = this.resolveInode(directory);
    if (inode === null || inode.type !== 'directory') return null;
    const set = this.directoryListeners.get(inode.id) ?? new Set<VfsDirectoryListener>();
    set.add(listener);
    this.directoryListeners.set(inode.id, set);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.directoryListeners.get(inode.id) === set) this.directoryListeners.delete(inode.id);
    };
  }

  private entryOf(path: string, followFinalLink: boolean, depth = 20): [INode, string] | null {
    const parent = this.resolveParent(path);
    if (parent === null || !followFinalLink || depth <= 0) return parent;
    const childId = parent[0].children.get(parent[1]);
    const child = childId === undefined ? undefined : this.inodes.get(childId);
    if (child?.type !== 'symlink') return parent;
    const directory = '/' + path.split('/').filter(Boolean).slice(0, -1).join('/');
    return this.entryOf(this.linkedPath(child, directory), true, depth - 1);
  }

  private emitDirectoryEvent(path: string, kind: VfsDirectoryEventKind, followFinalLink = true): void {
    if (kind === 'attrib' && this.changeListeners.size > 0) this.emitChange({ kind, path: this.canonicalKey(path), inode: this.resolveInode(path, followFinalLink)?.id ?? 0 });
    if (this.directoryListeners.size === 0) return;
    const entry = this.entryOf(path, followFinalLink);
    if (entry === null) return;
    for (const listener of [...(this.directoryListeners.get(entry[0].id) ?? [])]) {
      try { listener(entry[1], kind); } catch { continue; }
    }
  }

  onChange(listener: (change: VfsChange) => void): () => void {
    this.changeListeners.add(listener);
    return () => { this.changeListeners.delete(listener); };
  }

  private emitChange(change: VfsChange): void {
    for (const listener of [...this.changeListeners]) {
      try { listener(change); }
      catch { continue; }
    }
  }

  writeFileBytes(path: string, bytes: BytesOnDemand, uid: number, gid: number, umask: number): boolean {
    const plainly = this.sizeCeiling === null && !this.remoteFor(path) && !this.isWatched(path) && !this.isReadOnly(path);
    const existing = this.resolveInode(path);
    const backing = existing === null ? undefined : this.backedInBytes.get(existing);
    if (plainly && backing === undefined && (existing === null || (existing.type === 'file' && existing.generator === undefined))) {
      if (!this.writeFile(path, '', uid, gid, umask, false, bytes.length)) return false;
      const written = this.resolveInode(path);
      if (written !== null) holdBytes(written, bytes);
      return written !== null;
    }
    const backed = plainly && existing !== null && this.canWriteFile(existing, uid, gid) ? backing : undefined;
    if (existing === null || backed === undefined) return this.writeFile(path, bytesToFileText(bytes.read()), uid, gid, umask, false, bytes.length);
    if (this.mayOpenForWrite(path, { append: false, truncate: true }) !== null) return false;
    if (!this.fitsBytes(bytes.length - existing.size, path)) return false;
    backed.write(bytes.read());
    delete existing.overwrittenRanges;
    this.resize(existing, bytes.length);
    this.stampContent(existing);
    this.emitWrite({ path: this.canonicalKey(path), previous: '', current: '', created: false, truncated: false }, existing.id);
    return true;
  }

  private isWatched(path: string): boolean {
    return this.writeListeners.size > 0 && this.writeListeners.has(this.canonicalKey(path));
  }

  /** Fan out a write event to every subscriber registered against `path`. */
  private emitWrite(event: VfsWriteEvent, inode?: number): void {
    if (!event.created && inode !== undefined) this.emitChange({ kind: 'modified', path: event.path, inode });
    this.emitDirectoryEvent(event.path, 'close-write');
    const set = this.writeListeners.get(event.path);
    if (!set || set.size === 0) return;
    for (const listener of set) {
      try { listener(event); }
      catch { continue; }
    }
  }

  /** Stable lookup key for the listener map; collapses `/a//b` → `/a/b`. */
  private canonicalKey(path: string): string {
    return path.includes('//') || path.endsWith('/') ? path.replace(/\/+/g, '/').replace(/\/$/, '') || '/' : path || '/';
  }

  deleteFile(path: string): boolean {
    const remote = this.remoteFor(path);
    if (remote) return remote.remove(this.canonicalKey(path));

    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;

    const childId = parentInode.children.get(basename);
    if (childId === undefined) return false;

    const child = this.inodes.get(childId);
    if (!child) return false;
    if (child.type === 'directory') return false;
    if (this.mayDelete(path) !== null) return false;

    parentInode.children.delete(basename);
    this.treeRearranged(child);
    this.stampContent(parentInode);

    child.linkCount--;
    child.ctime = this.nowMs();
    this.nameRemoved(child, path);
    if (child.linkCount <= 0) this.forget(child);
    this.emitChange({ kind: 'deleted', path: this.canonicalKey(path), directory: false });
    return true;
  }

  // ─── Directory Operations ──────────────────────────────────────────

  mkdir(path: string, permissions: number, uid: number, gid: number): boolean {
    const remote = this.remoteFor(path);
    if (remote) return remote.makeDirectory(this.canonicalKey(path), permissions, uid, gid);

    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;

    if (parentInode.children.has(basename)) return false;
    if (this.mayCreate(path) !== null) return false;
    if (!this.fitsInode()) return false; // ENOSPC — a directory is an inode too

    const requested = (permissions & 0o700) === 0o700 && (permissions & 0o077) !== 0 ? 0o777 : permissions;
    const dirInode = this.creatingWith(requested, () => this.allocChild(parentInode, 'directory', permissions, uid, gid));
    dirInode.children.set('.', dirInode.id);
    dirInode.children.set('..', parentInode.id);
    parentInode.children.set(basename, dirInode.id);
    parentInode.linkCount++;
    this.stampContent(parentInode);
    this.emitChange({ kind: 'created', path: this.canonicalKey(path), directory: true });
    this.emitDirectoryEvent(path, 'create', false);
    return true;
  }

  mkdirp(path: string, permissions: number, uid: number, gid: number): boolean {
    if (this.remoteFor(path) === null && this.exists(path)) return true;
    const parts = pathComponents(path);
    let currentPath = '';
    for (const part of parts) {
      currentPath += '/' + part;
      if (!this.exists(currentPath)) {
        if (!this.mkdir(currentPath, permissions, uid, gid)) return false;
      }
    }
    return true;
  }

  rmdir(path: string): boolean {
    const inode = this.resolveInode(path);
    if (!inode || inode.type !== 'directory') return false;

    // Check if empty (only . and ..)
    if (inode.children.size > 2) return false;
    if (this.mayDelete(path) !== null) return false;

    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;

    parentInode.children.delete(basename);
    this.treeRearranged();
    parentInode.linkCount--;
    this.stampContent(parentInode);
    this.release(inode);
    this.inodes.delete(inode.id);
    this.emitChange({ kind: 'deleted', path: this.canonicalKey(path), directory: true });
    return true;
  }

  rmrf(path: string): boolean {
    const inode = this.resolveInode(path);
    if (!inode) return false;

    if (inode.type !== 'directory') {
      return this.deleteFile(path);
    }

    // Recursively delete directory contents
    for (const [name, childId] of inode.children) {
      if (name === '.' || name === '..') continue;
      const childPath = path.replace(/\/$/, '') + '/' + name;
      const child = this.inodes.get(childId);
      if (child?.type === 'directory') {
        this.rmrf(childPath);
      } else {
        this.deleteFile(childPath);
      }
    }

    // Now remove the empty directory
    return this.rmdir(path);
  }

  listDirectory(path: string): DirEntry[] | null {
    const remote = this.remoteFor(path);
    if (remote) {
      const key = this.canonicalKey(path).replace(/\/+$/, '');
      const names = remote.list(key);
      if (!names) return null;
      const out: DirEntry[] = [];
      for (const name of names) {
        const child = this.remoteInode(remote, `${key}/${name}`);
        if (child) out.push({ name, inode: child });
      }
      return out;
    }

    const inode = this.resolveInode(path);
    if (!inode || inode.type !== 'directory') return null;

    const entries: DirEntry[] = [];
    for (const [name, childId] of inode.children) {
      const child = this.inodes.get(childId);
      if (child) {
        entries.push({ name, inode: child });
      }
    }
    return entries;
  }

  // ─── Link Operations ──────────────────────────────────────────────

  createSymlink(path: string, target: string, uid: number, gid: number, permissions = 0o777): boolean {
    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;

    if (parentInode.children.has(basename)) return false;
    if (this.mayCreate(path) !== null) return false;

    const inode = this.allocChild(parentInode, 'symlink', permissions, uid, gid);
    inode.target = target;
    this.resize(inode, fileTextByteLength(target));
    parentInode.children.set(basename, inode.id);
    this.stampContent(parentInode);
    this.emitChange({ kind: 'created', path: this.canonicalKey(path), directory: false });
    this.emitDirectoryEvent(path, 'create', false);
    return true;
  }

  createHardLink(path: string, targetPath: string): boolean {
    const targetInode = this.resolveInode(targetPath, false);
    if (!targetInode || targetInode.type === 'directory') return false;

    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;

    if (parentInode.children.has(basename)) return false;
    if (this.mayLink(targetPath, path) !== null) return false;

    parentInode.children.set(basename, targetInode.id);
    targetInode.linkCount++;
    targetInode.ctime = this.nowMs();
    this.stampContent(parentInode);
    this.emitDirectoryEvent(path, 'create', false);
    return true;
  }

  // ─── Permission Operations ────────────────────────────────────────

  chmod(path: string, mode: number): boolean {
    const inode = this.resolveInode(path);
    if (!inode) return false;
    if (this.maySetattr(path, 'attributes') !== null) return false;
    inode.permissions = mode;
    inode.ctime = this.nowMs();
    this.emitDirectoryEvent(path, 'attrib');
    return true;
  }

  setAcl(path: string, kind: 'access' | 'default', acl: Acl): string | null {
    const inode = this.resolveInode(path);
    if (inode === null) return strerror('ENOENT');
    const refused = this.maySetattr(path, 'attributes');
    if (refused !== null) return strerror(refused);
    if (kind === 'access') {
      const stored = storedForm(acl);
      inode.permissions = (inode.permissions & 0o7000) | stored.mode;
      if (stored.acl === undefined) delete inode.acl;
      else inode.acl = stored.acl;
    } else if (acl.length === 0) {
      delete inode.defaultAcl;
    } else {
      inode.defaultAcl = ordered(acl);
    }
    inode.ctime = this.nowMs();
    this.emitDirectoryEvent(path, 'attrib');
    return null;
  }

  chown(path: string, uid: number, gid?: number, follow = true): boolean {
    const inode = this.resolveInode(path, follow);
    if (!inode) return false;
    if (this.maySetattr(path, 'attributes', follow) !== null) return false;
    if (inode.fileCapabilities !== undefined) delete inode.fileCapabilities;
    inode.uid = uid;
    if (gid !== undefined) inode.gid = gid;
    inode.ctime = this.nowMs();
    this.emitDirectoryEvent(path, 'attrib');
    return true;
  }

  chgrp(path: string, gid: number): boolean {
    const inode = this.resolveInode(path);
    if (!inode) return false;
    if (this.maySetattr(path, 'attributes') !== null) return false;
    inode.gid = gid;
    inode.ctime = this.nowMs();
    this.emitDirectoryEvent(path, 'attrib');
    return true;
  }

  chownRecursive(path: string, uid: number, gid?: number): boolean {
    const inode = this.resolveInode(path);
    if (!inode) return false;
    this.chown(path, uid, gid);
    if (inode.type === 'directory') {
      for (const [name, childId] of inode.children) {
        if (name === '.' || name === '..') continue;
        const childPath = path.replace(/\/$/, '') + '/' + name;
        this.chownRecursive(childPath, uid, gid);
      }
    }
    return true;
  }

  // ─── Copy / Move Operations ───────────────────────────────────────

  rename(srcPath: string, dstPath: string): boolean {
    const remote = this.remoteFor(srcPath);
    if (remote && this.remoteFor(dstPath) === remote) {
      return remote.rename(this.canonicalKey(srcPath), this.canonicalKey(dstPath));
    }

    const srcParent = this.resolveParent(srcPath);
    if (!srcParent) return false;
    const [srcParentInode, srcBasename] = srcParent;

    const srcId = srcParentInode.children.get(srcBasename);
    if (srcId === undefined) return false;

    // If dst is a directory, move into it
    const dstInode = this.resolveInode(dstPath);
    let finalDst = dstPath;
    if (dstInode?.type === 'directory') {
      finalDst = dstPath.replace(/\/$/, '') + '/' + srcBasename;
    }

    const dstParent = this.resolveParent(finalDst);
    if (!dstParent) return false;
    const [dstParentInode, dstBasename] = dstParent;
    if (this.mayRename(srcPath, finalDst) !== null) return false;

    const from = this.canonicalKey(srcPath);

    // Remove from old parent
    srcParentInode.children.delete(srcBasename);
    this.treeRearranged(this.inodes.get(srcId));
    this.stampContent(srcParentInode);

    // If something exists at dst, remove it
    const existingId = dstParentInode.children.get(dstBasename);
    if (existingId !== undefined) {
      const existing = this.inodes.get(existingId);
      if (existing) {
        existing.linkCount--;
        this.nameRemoved(existing, finalDst);
        if (existing.linkCount <= 0) this.forget(existing);
      }
    }

    // Add to new parent
    dstParentInode.children.set(dstBasename, srcId);
    this.stampContent(dstParentInode);

    this.nameMoved(from, this.canonicalKey(finalDst));

    // Update .. reference if directory
    const srcNode = this.inodes.get(srcId);
    if (srcNode) srcNode.ctime = this.nowMs();
    if (srcNode?.type === 'directory') {
      srcNode.children.set('..', dstParentInode.id);
    }

    this.emitDirectoryEvent(finalDst, 'moved-to', false);
    this.emitChange({ kind: 'moved', from: this.canonicalKey(srcPath), path: this.canonicalKey(finalDst), directory: srcNode?.type === 'directory' });
    return true;
  }

  // ─── FIFO (Named Pipe) ────────────────────────────────────────────

  createFifo(path: string, permissions: number, uid: number, gid: number): boolean {
    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;

    if (parentInode.children.has(basename) || this.isImmutable(parentInode)) return false;

    const inode = this.allocChild(parentInode, 'fifo', permissions, uid, gid);
    parentInode.children.set(basename, inode.id);
    this.stampContent(parentInode);
    this.emitDirectoryEvent(path, 'create', false);
    return true;
  }

  createSocket(path: string, permissions: number, uid: number, gid: number): boolean {
    const parent = this.resolveParent(path);
    if (!parent) return false;
    const [parentInode, basename] = parent;
    if (parentInode.children.has(basename) || this.isImmutable(parentInode)) return false;
    const inode = this.allocChild(parentInode, 'socket', permissions, uid, gid);
    parentInode.children.set(basename, inode.id);
    this.stampContent(parentInode);
    this.emitDirectoryEvent(path, 'create', false);
    return true;
  }

  // ─── Search Operations ────────────────────────────────────────────

  /**
   * Recursively find files/directories matching criteria.
   */
  find(startPath: string, options: {
    name?: string;
    iname?: string;        // case-insensitive -name
    path?: string;         // glob against the full path
    ipath?: string;        // case-insensitive -path
    type?: FindType;
    empty?: boolean;
    user?: number;
    group?: number;
    timeTests?: readonly FindTimeTest[];
    /** Match {@link sizeSpec} — `{ op: '+'|'-'|'=', value: bytes }`. */
    size?: { op: '+' | '-' | '='; value: number };
    /** Maximum descent depth — startPath itself is depth 0. */
    maxdepth?: number;
    /** Minimum depth at which to start emitting hits. */
    mindepth?: number;
    /** If true, every individual predicate is logically negated (-not). */
    not?: boolean;
    perm?: { kind: 'exact' | 'all' | 'any'; mode: number };
    device?: number;
    mayList?: (path: string) => boolean;
    deviceOf?: (absPath: string) => number;
  } = {}): string[] {
    const results: string[] = [];
    this.walkFind(startPath, options, (path, inode, depth) => {
      const baseMatches = this.matchesFindCriteria(path, inode, options);
      const matches = options.not ? !baseMatches : baseMatches;
      if (matches && (options.mindepth === undefined || depth >= options.mindepth)) results.push(path);
    });
    return results;
  }

  walkFind(
    startPath: string,
    options: FindWalkOptions,
    visit: (path: string, inode: INode, depth: number, link: INode) => FindVisit,
  ): void {
    this.walkFindNode(startPath, 0, options, visit, { stopped: false, ancestors: new Map<number, string>() });
  }

  symlinkLoops(path: string): boolean {
    let current = path;
    for (let step = 0; step < 41; step++) {
      const node = this.resolveInode(current, false);
      if (node === null || node.type !== 'symlink') return false;
      const slash = current.lastIndexOf('/');
      current = this.linkedPath(node, slash <= 0 ? '/' : current.slice(0, slash));
    }
    return true;
  }

  private walkFindNode(
    path: string,
    depth: number,
    options: FindWalkOptions,
    visit: (path: string, inode: INode, depth: number, link: INode) => FindVisit,
    state: { stopped: boolean; ancestors: Map<number, string> },
  ): void {
    if (state.stopped) return;
    const remote = this.remoteFor(path);
    if (remote) {
      this.walkRemoteFindNode(remote, path, depth, options, visit, state);
      return;
    }
    const link = this.resolveInode(path, false);
    if (!link) return;
    let inode = link;
    const follow = options.follow === 'all' || (options.follow !== 'none' && depth === 0 && (options.follow === 'args' || options.follow === undefined));
    if (follow && link.type === 'symlink') {
      const target = this.resolveInode(path, true);
      if (target) inode = target;
      else if (this.symlinkLoops(path)) {
        options.onFailure?.(path, { reason: 'ELOOP' });
        return;
      }
    }
    if (options.maxdepth !== undefined && depth > options.maxdepth) return;
    if (options.deviceOf !== undefined && options.deviceOf(path) !== options.device) return;
    if (inode.type === 'directory' && state.ancestors.has(inode.id)) {
      options.onFailure?.(path, { sameLoopAs: state.ancestors.get(inode.id) as string });
      return;
    }

    let outcome: FindVisit;
    if (options.postOrder !== true) {
      outcome = visit(path, inode, depth, link);
      if (outcome === 'stop') { state.stopped = true; return; }
    }
    const descend = inode.type === 'directory' && outcome !== 'prune'
      && !(options.maxdepth !== undefined && depth + 1 > options.maxdepth);
    const listable = !descend || options.mayList === undefined || options.mayList(path);
    if (!listable) options.onFailure?.(path, { reason: 'EACCES' });
    if (descend && listable) {
      state.ancestors.set(inode.id, path);
      for (const [name] of inode.children) {
        if (name === '.' || name === '..') continue;
        this.walkFindNode(path.replace(/\/$/, '') + '/' + name, depth + 1, options, visit, state);
      }
      state.ancestors.delete(inode.id);
    }
    if (options.postOrder === true && !state.stopped && visit(path, inode, depth, link) === 'stop') state.stopped = true;
  }

  private remoteInodeOf(stat: RemoteMountStat, entries: readonly string[] = []): INode {
    return {
      id: stat.fileid, type: stat.type, permissions: stat.permissions, uid: stat.uid, gid: stat.gid,
      content: '', target: '', children: new Map(entries.map((name, index) => [name, index])),
      linkCount: stat.nlink, size: stat.size, mtime: stat.mtime, atime: stat.atime, ctime: stat.ctime,
    };
  }

  private walkRemoteFindNode(
    remote: RemoteMountPort,
    path: string,
    depth: number,
    options: FindWalkOptions,
    visit: (path: string, inode: INode, depth: number, link: INode) => FindVisit,
    state: { stopped: boolean; ancestors: Map<number, string> },
  ): void {
    const key = this.canonicalKey(path);
    const stat = remote.stat(key);
    if (!stat) return;
    if (options.maxdepth !== undefined && depth > options.maxdepth) return;
    const entries = stat.type === 'directory' ? remote.list(key) ?? [] : [];
    const inode = this.remoteInodeOf(stat, entries);
    let outcome: FindVisit;
    if (options.postOrder !== true) {
      outcome = visit(path, inode, depth, inode);
      if (outcome === 'stop') { state.stopped = true; return; }
    }
    const descend = stat.type === 'directory' && outcome !== 'prune'
      && !(options.maxdepth !== undefined && depth + 1 > options.maxdepth);
    const listable = !descend || options.mayList === undefined || options.mayList(path);
    if (!listable) options.onFailure?.(path, { reason: 'EACCES' });
    if (descend && listable) {
      for (const name of entries) this.walkFindNode(path.replace(/\/$/, '') + '/' + name, depth + 1, options, visit, state);
    }
    if (options.postOrder === true && !state.stopped && visit(path, inode, depth, inode) === 'stop') state.stopped = true;
  }

  matchesFindCriteria(path: string, inode: INode, options: any): boolean {
    if (options.type !== undefined) {
      const typeMap: Record<FindType, FileType> = {
        f: 'file', d: 'directory', l: 'symlink', p: 'fifo', s: 'socket', c: 'chardev', b: 'blockdev',
      };
      if (inode.type !== typeMap[options.type]) return false;
    }

    const basename = path.split('/').pop() || '';
    if (options.name !== undefined && !this.globMatch(basename, options.name)) return false;
    if (options.iname !== undefined
        && !this.globMatch(basename.toLowerCase(), options.iname.toLowerCase())) return false;
    if (options.path !== undefined && !this.globMatch(path, options.path)) return false;
    if (options.ipath !== undefined
        && !this.globMatch(path.toLowerCase(), options.ipath.toLowerCase())) return false;

    if (options.empty && inode.type === 'file' && inode.size > 0) return false;
    if (options.empty && inode.type === 'directory' && inode.children.size > 2) return false;

    if (options.perm !== undefined) {
      const bits = inode.permissions & 0o7777;
      const { kind, mode } = options.perm;
      if (kind === 'exact' && bits !== mode) return false;
      if (kind === 'all' && (bits & mode) !== mode) return false;
      if (kind === 'any' && mode !== 0 && (bits & mode) === 0) return false;
    }

    if (options.user !== undefined && inode.uid !== options.user) return false;
    if (options.group !== undefined && inode.gid !== options.group) return false;

    if (options.timeTests !== undefined && !this.matchesFindTimes(inode, options.timeTests)) return false;

    if (options.size !== undefined) {
      const fileSize = inode.size;
      const target = options.size.value;
      if (options.size.op === '+' && !(fileSize > target)) return false;
      if (options.size.op === '-' && !(fileSize < target)) return false;
      if (options.size.op === '=' && fileSize !== target) return false;
    }

    return true;
  }

  private matchesFindTimes(inode: INode, tests: readonly FindTimeTest[]): boolean {
    const now = this.nowMs();
    for (const test of tests) {
      const stamp = inode[test.field];
      if (test.kind === 'newer') {
        if (!(stamp > test.thanMs)) return false;
        continue;
      }
      const ageSeconds = Math.max(0, Math.floor(((test.originMs ?? now) - stamp) / 1000));
      const age = test.unit === 'day' ? Math.floor(ageSeconds / 86_400) : Math.ceil(ageSeconds / 60);
      if (test.op === '+' && !(age > test.n)) return false;
      if (test.op === '-' && !(age < test.n)) return false;
      if (test.op === '=' && age !== test.n) return false;
    }
    return true;
  }

  globMatch(text: string, pattern: string): boolean {
    return fnmatch(pattern, text);
  }

  globExpand(pattern: string, cwd: string, options: GlobOptions = {}, access: GlobAccess = UNRESTRICTED_GLOB): string[] {
    const resolve = (path: string): string => this.normalizePath(path === '' ? '.' : path, cwd);
    return globPaths({
      listNames: (directory) => {
        if (!access.mayList(resolve(directory))) return null;
        const remote = this.remoteFor(resolve(directory));
        if (remote) return remote.list(this.canonicalKey(resolve(directory)));
        const node = this.resolveInode(resolve(directory));
        return node?.type === 'directory' ? [...node.children.keys()].filter((name) => name !== '.' && name !== '..') : null;
      },
      existsNoFollow: (path) => access.mayReach(resolve(path)) && (this.existsNoFollow(resolve(path)) || this.exists(resolve(path))),
      isDirectory: (path) => this.getType(resolve(path)) === 'directory',
    }, pattern, options);
  }

  // ─── Utility ──────────────────────────────────────────────────────

  /**
   * Format permissions as rwx string (e.g., "-rwxr-xr-x").
   */
  formatPermissions(inode: INode): string {
    const typeChars: Record<FileType, string> = {
      file: '-', directory: 'd', symlink: 'l', fifo: 'p', chardev: 'c', blockdev: 'b', socket: 's'
    };
    let s = typeChars[inode.type] || '-';

    const perms = inode.permissions & 0o7777;
    const owner = (perms >> 6) & 7;
    const group = (perms >> 3) & 7;
    const other = perms & 7;
    const setuid = (perms >> 11) & 1;
    const setgid = (perms >> 10) & 1;
    const sticky = (perms >> 9) & 1;

    // Owner
    s += (owner & 4) ? 'r' : '-';
    s += (owner & 2) ? 'w' : '-';
    if (setuid) {
      s += (owner & 1) ? 's' : 'S';
    } else {
      s += (owner & 1) ? 'x' : '-';
    }

    // Group
    s += (group & 4) ? 'r' : '-';
    s += (group & 2) ? 'w' : '-';
    if (setgid) {
      s += (group & 1) ? 's' : 'S';
    } else {
      s += (group & 1) ? 'x' : '-';
    }

    // Other
    s += (other & 4) ? 'r' : '-';
    s += (other & 2) ? 'w' : '-';
    if (sticky) {
      s += (other & 1) ? 't' : 'T';
    } else {
      s += (other & 1) ? 'x' : '-';
    }

    return s;
  }

  /**
   * Get octal representation of permissions (3 or 4 digit).
   */
  formatOctalPermissions(inode: INode, width = 0): string {
    const perms = inode.permissions & 0o7777;
    return perms.toString(8).padStart(width, '0');
  }

  getInode(id: number): INode | undefined {
    return this.inodes.get(id);
  }

  getInodeCount(): number {
    return this.inodes.size;
  }

  /**
   * Check if a symlink target is broken (target doesn't exist).
   */
  isSymlinkBroken(path: string): boolean {
    const lstatNode = this.resolveInode(path, false);
    if (!lstatNode || lstatNode.type !== 'symlink') return false;
    return this.resolveInode(path, true) === null;
  }
}
