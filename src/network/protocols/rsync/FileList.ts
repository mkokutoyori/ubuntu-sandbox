import { binaryStringToBytes } from '@/crypto/encoding';
import { AclReader, AclWriter, AttributesReader, AttributesWriter } from './InodeExtras';
import { md5 } from '@/crypto/hash/md5';
import { strerror } from '@/network/core/Errno';
import { absenceAt, compareEntries, fullName, kindOfMode, lstat, modeOf, secondsOf, stat, type RsyncEntry, type RsyncStation } from './RsyncEntry';
import { RERR, RsyncExit, systemError, type RsyncRole } from './RsyncErrors';
import type { FilterRules } from './RsyncFilter';
import type { RsyncSettings } from './RsyncOptions';
import type { RsyncPeer } from './RsyncPeer';

const XMIT = { TOP_DIR: 1, SAME_MODE: 2, EXTENDED: 4, SAME_UID: 8, SAME_GID: 16, SAME_NAME: 32, LONG_NAME: 64, SAME_TIME: 128, NO_CONTENT_DIR: 256, HARD_LINKED: 512, HARD_LINK_FIRST: 4096, SAME_ACCESS_TIME: 16384 } as const;

export interface FileListReport {
  info(line: string): void;
  transferError(line: string): void;
}

export function unsafeLink(target: string, name: string): boolean {
  if (target === '' || target.startsWith('/')) return true;
  let depth = name.split('/').length - 1;
  for (const part of target.split('/')) {
    if (part === '..') { depth--; if (depth < 0) return true; } else if (part !== '.' && part !== '') depth++;
  }
  return false;
}

export class FileListBuilder {
  private readonly entries = new Map<string, RsyncEntry>();

  constructor(
    private readonly station: RsyncStation, private readonly settings: RsyncSettings, private readonly filters: FilterRules,
    private readonly role: RsyncRole, private readonly report: FileListReport, private readonly hidden: (path: string, isDirectory: boolean) => boolean = () => false,
  ) {}

  build(args: readonly string[]): RsyncEntry[] {
    for (const argument of args) this.addArgument(argument);
    const sorted = [...this.entries.values()].sort(compareEntries);
    return this.settings.pruneEmptyDirectories ? withoutEmptyDirectories(sorted) : sorted;
  }

  private addArgument(argument: string): void {
    const cleaned = argument.replace(/\/{2,}/g, '/');
    const takesContents = /(^|\/)\.{0,2}$/.test(cleaned) && cleaned !== '';
    const absolute = this.station.fs.normalizePath(cleaned, this.station.cwd);
    if (this.settings.relativePaths) { this.addRelative(cleaned, absolute.replace(/\/\.$/, ''), takesContents); return; }
    const slash = cleaned.lastIndexOf('/');
    if (slash > 0 && !this.enters(cleaned.slice(0, slash))) return;
    const name = takesContents ? '.' : absolute.slice(absolute.lastIndexOf('/') + 1);
    this.addTop(name, absolute, argument);
  }

  private enters(directory: string): boolean {
    const path = this.station.fs.normalizePath(directory, this.station.cwd);
    const found = stat(this.station, path);
    if (found?.type === 'directory') return true;
    const reason = found === null ? absenceAt(this.station, path) : strerror('ENOTDIR');
    this.report.transferError(systemError(this.role, `change_dir ${fullName(this.station, directory)} failed`, reason));
    return false;
  }

  private addRelative(typed: string, absolute: string, takesContents: boolean): void {
    const marker = typed.indexOf('/./');
    const kept = (marker < 0 ? typed : typed.slice(marker + 3)).replace(/^(\.?\/)+/, '').replace(/\/\.?$/, '');
    if (kept.split('/').includes('..')) throw new RsyncExit(RERR.SYNTAX, 'flist.c(2314)', [`found ".." dir in relative path: ${kept}`]);
    const name = kept === '' ? '.' : kept;
    const parts = name.split('/');
    if (this.settings.impliedDirectories) {
      for (let depth = 1; depth < parts.length; depth++) {
        const directory = parts.slice(0, depth).join('/');
        const path = absolute.slice(0, absolute.length - parts.slice(depth).join('/').length - 1);
        if (!this.entries.has(directory)) this.add(directory, path, false);
      }
    }
    this.addTop(name, absolute, typed, takesContents);
  }

  private startDevice = 0;

  private staysOnDevice(path: string, isDirectory: boolean): boolean {
    return !isDirectory || this.settings.oneFileSystem === 0 || this.station.fs.inodeFacts?.(path)?.device === this.startDevice;
  }

  private addTop(name: string, path: string, typed: string, forced = false): void {
    this.startDevice = this.settings.oneFileSystem === 0 ? 0 : this.station.fs.inodeFacts?.(path)?.device ?? 0;
    const found = this.hidden(path.replace(/^\//, ''), false) ? null : this.attributes(name, path);
    if (found === null) {
      if (this.settings.missingArguments !== 'fail') return;
      this.report.transferError(systemError(this.role, `link_stat ${fullName(this.station, typed)} failed`, absenceAt(this.station, path)));
      return;
    }
    if (found.kind === 'directory' && this.settings.transfersDirectories === 0) {
      this.report.info(`skipping directory ${name}`);
      return;
    }
    if (name !== '.' && this.excluded(name, found.kind === 'directory')) return;
    const enters = found.kind === 'directory' && (this.settings.recurse || forced || name === '.' || this.settings.listOnly || (this.settings.directories > 0 && typed.endsWith('/')));
    this.entries.set(name, { ...found, withContents: enters });
    if (enters) this.addDirectory(name, path);
  }

  private excluded(name: string, isDirectory: boolean): boolean {
    return this.filters.verdict(name, isDirectory, 'sender', (directory, file) => this.mergeFile(directory, file)) === 'exclude';
  }

  private readonly roots = new Map<string, string>();

  private mergeFile(directory: string, file: string): string | null {
    const root = this.roots.get(directory) ?? (directory === '' ? this.roots.get('.') : undefined);
    if (root === undefined) return null;
    const read = this.station.fs.readFile(`${root}/${file}`);
    return read.ok ? read.value : null;
  }

  private attributes(name: string, path: string): RsyncEntry | null {
    const { settings, station } = this;
    let found = lstat(station, path);
    if (found === null) return null;
    let link: string | null = null;
    if (found.type === 'symlink') {
      const read = station.fs.readSymlink?.(path);
      link = read?.ok === true ? read.value : '';
      const target = stat(station, path);
      const follows = settings.copyLinks || (settings.copyUnsafeLinks && unsafeLink(link, name)) || (settings.copyDirlinks && target?.type === 'directory') || (name === '.');
      if (follows) {
        if (target === null) {
          this.report.transferError(`symlink has no referent: ${fullName(station, path)}`);
          return null;
        }
        found = target;
        link = null;
      }
    }
    const kind = found.type;
    return {
      name, kind, permissions: found.mode & 0o7777, size: kind === 'symlink' ? binaryStringToBytes(link ?? '').length : kind === 'directory' ? 4096 : found.size, seconds: secondsOf(found),
      ...this.extras(path, kind),
      uid: found.uid, gid: found.gid, link, source: path, withContents: false, sum: settings.checksum && kind === 'file' ? this.sumOf(path) : null,
    };
  }

  private extras(path: string, kind: RsyncEntry['kind']): Pick<RsyncEntry, 'inode' | 'accessSeconds' | 'accessAcl' | 'defaultAcl' | 'attributes'> {
    const { hardLinks, acls, attributes, accessTimes } = this.settings;
    if (!hardLinks && !acls && attributes === 0 && accessTimes === 0) return {};
    const facts = this.station.fs.inodeFacts?.(path) ?? null;
    if (facts === null) return {};
    return {
      ...(hardLinks && kind !== 'directory' && facts.links > 1 ? { inode: `${facts.device}:${facts.inode}` } : {}), accessSeconds: Math.floor(facts.accessedAt / 1000),
      accessAcl: facts.accessAcl, defaultAcl: facts.defaultAcl, attributes: facts.attributes,
    };
  }

  private sumOf(path: string): Uint8Array {
    const read = this.station.fs.readFile(path);
    return md5(read.ok ? binaryStringToBytes(read.value) : new Uint8Array(0));
  }

  private add(name: string, path: string, withContents: boolean): RsyncEntry | null {
    const found = this.attributes(name, path);
    if (found === null || this.entries.has(name)) return found;
    this.entries.set(name, { ...found, withContents });
    return found;
  }

  private addDirectory(name: string, path: string): void {
    this.roots.set(name, path);
    const listed = this.station.fs.listDirectory(path);
    if (!listed.ok) {
      this.report.transferError(systemError(this.role, `opendir ${fullName(this.station, path)} failed`, 'Permission denied'));
      return;
    }
    for (const { name: child } of listed.value) {
      if (child === '.' || child === '..') continue;
      const childName = name === '.' ? child : `${name}/${child}`;
      const childPath = `${path === '/' ? '' : path}/${child}`;
      const type = this.station.fs.getEntryType(childPath);
      if (this.hidden(childPath.replace(/^\//, ''), type === 'directory')) continue;
      if (this.excluded(childName, type === 'directory')) continue;
      const stays = this.staysOnDevice(childPath, type === 'directory');
      if (!stays && this.settings.oneFileSystem > 1) {
        if (this.settings.infoLevel('mount') > 0) this.report.info(`[${this.role}] skipping mount-point dir ${childName}`);
        continue;
      }
      const added = this.add(childName, childPath, this.settings.recurse && stays);
      if (added?.kind === 'directory' && this.settings.recurse && stays) this.addDirectory(childName, childPath);
    }
  }
}

function withoutEmptyDirectories(entries: readonly RsyncEntry[]): RsyncEntry[] {
  const needed = new Set<string>(['.']);
  for (const { name, kind } of entries) {
    if (kind === 'directory') continue;
    const parts = name.split('/');
    for (let depth = 1; depth < parts.length; depth++) needed.add(parts.slice(0, depth).join('/'));
  }
  return entries.filter(({ name, kind }) => kind !== 'directory' || needed.has(name));
}

function sendExtras(entry: RsyncEntry, mode: number, settings: RsyncSettings, acls: AclWriter, attributes: AttributesWriter): void {
  if (settings.acls && entry.kind !== 'symlink') {
    acls.write('access', entry.accessAcl ?? [], mode);
    if (entry.kind === 'directory') acls.write('default', entry.defaultAcl ?? [], mode);
  }
  if (settings.attributes > 0) attributes.write(entry.attributes ?? new Map());
}

export function sendFileList(peer: RsyncPeer, entries: readonly RsyncEntry[], settings: RsyncSettings, station: RsyncStation, failed: boolean): number {
  const start = peer.written;
  let previous: RsyncEntry | null = null;
  const sentUsers = new Set<number>();
  const sentGroups = new Set<number>();
  const firstLinks = new Map<string, number>();
  const acls = new AclWriter(peer, station.accounts, settings.numericIds);
  const attributes = new AttributesWriter(peer);
  for (const [index, entry] of entries.entries()) {
    const first = entry.inode === undefined ? undefined : firstLinks.get(entry.inode);
    if (entry.inode !== undefined && first === undefined) firstLinks.set(entry.inode, index);
    const mode = modeOf(entry);
    let flags = entry.kind === 'directory' ? (entry.withContents ? XMIT.TOP_DIR : XMIT.NO_CONTENT_DIR) : 0;
    if (previous !== null && modeOf(previous) === mode) flags |= XMIT.SAME_MODE;
    if (!settings.owner || previous?.uid === entry.uid) flags |= XMIT.SAME_UID;
    if (!settings.group || previous?.gid === entry.gid) flags |= XMIT.SAME_GID;
    if (previous?.seconds === entry.seconds) flags |= XMIT.SAME_TIME;
    if (settings.accessTimes > 0 && previous?.accessSeconds === entry.accessSeconds) flags |= XMIT.SAME_ACCESS_TIME;
    if (entry.inode !== undefined) flags |= XMIT.HARD_LINKED | (first === undefined ? XMIT.HARD_LINK_FIRST : 0);
    let common = 0;
    while (previous !== null && common < 255 && common < entry.name.length && entry.name[common] === previous.name[common]) common++;
    if (common > 0) flags |= XMIT.SAME_NAME;
    peer.number(flags === 0 ? XMIT.EXTENDED : flags);
    if (common > 0) peer.byte(common);
    peer.text(entry.name.slice(common));
    previous = entry;
    if (first !== undefined) {
      peer.number(first);
      sendExtras(entry, mode, settings, acls, attributes);
      continue;
    }
    peer.number(entry.size, 3);
    if ((flags & XMIT.SAME_TIME) === 0) peer.number(entry.seconds, 4);
    if ((flags & XMIT.SAME_MODE) === 0) peer.int(mode);
    if (settings.accessTimes > 0 && entry.kind !== 'directory' && (flags & XMIT.SAME_ACCESS_TIME) === 0) peer.number(entry.accessSeconds ?? 0, 4);
    if ((flags & XMIT.SAME_UID) === 0) {
      peer.number(entry.uid);
      if (!sentUsers.has(entry.uid)) peer.text(settings.numericIds ? '' : station.accounts.userName(entry.uid) ?? '');
      sentUsers.add(entry.uid);
    }
    if ((flags & XMIT.SAME_GID) === 0) {
      peer.number(entry.gid);
      if (!sentGroups.has(entry.gid)) peer.text(settings.numericIds ? '' : station.accounts.groupName(entry.gid) ?? '');
      sentGroups.add(entry.gid);
    }
    if (entry.kind === 'symlink' && settings.links) peer.text(entry.link ?? '');
    if (settings.checksum && entry.kind === 'file') peer.bytes(entry.sum ?? new Uint8Array(16));
    sendExtras(entry, mode, settings, acls, attributes);
  }
  peer.number(0);
  peer.number(failed ? 1 : 0);
  peer.flush();
  return peer.written - start;
}

export async function receiveFileList(peer: RsyncPeer, settings: RsyncSettings, station: RsyncStation): Promise<{ entries: RsyncEntry[]; failed: boolean; bytes: number }> {
  const start = peer.read;
  const entries: RsyncEntry[] = [];
  const users = new Map<number, number>();
  const groups = new Map<number, number>();
  const mapped = async (id: number, known: Map<number, number>, localId: (name: string) => number | null): Promise<number> => {
    const already = known.get(id);
    if (already !== undefined) return already;
    const name = await peer.readText();
    known.set(id, name === '' ? id : localId(name) ?? id);
    return known.get(id)!;
  };
  const acls = new AclReader(peer, station.accounts);
  const attributes = new AttributesReader(peer);
  const extras = async (kind: RsyncEntry['kind'], mode: number): Promise<Partial<RsyncEntry>> => ({
    ...(settings.acls && kind !== 'symlink' ? { accessAcl: await acls.read('access', mode), defaultAcl: kind === 'directory' ? await acls.read('default', mode) : [] } : {}),
    ...(settings.attributes > 0 ? { attributes: await attributes.read() } : {}),
  });
  let previous: RsyncEntry | null = null;
  for (;;) {
    const flags = await peer.readNumber();
    if (flags === 0) break;
    const common = (flags & XMIT.SAME_NAME) === 0 ? 0 : await peer.readByte();
    const name = `${previous?.name.slice(0, common) ?? ''}${await peer.readText()}`;
    if (name.startsWith('/') || name.split('/').includes('..')) throw new RsyncExit(RERR.PROTOCOL, 'flist.c(753)', [`ABORTING due to unsafe pathname from sender: ${name}`]);
    if ((flags & (XMIT.HARD_LINKED | XMIT.HARD_LINK_FIRST)) === XMIT.HARD_LINKED) {
      const leader = await peer.readNumber();
      const first = entries[leader];
      if (first === undefined) throw new RsyncExit(RERR.PROTOCOL, 'flist.c(777)', [`hard-link reference out of range: ${leader} (${entries.length})`]);
      const linked: RsyncEntry = { ...first, name, leader, ...await extras(first.kind, modeOf(first)) };
      entries.push(linked);
      previous = linked;
      continue;
    }
    const size = await peer.readNumber(3);
    const seconds: number = (flags & XMIT.SAME_TIME) === 0 ? await peer.readNumber(4) : previous?.seconds ?? 0;
    const mode: number = (flags & XMIT.SAME_MODE) === 0 ? await peer.readInt() : previous === null ? 0 : modeOf(previous);
    const accessSeconds: number | undefined = settings.accessTimes === 0 || kindOfMode(mode) === 'directory' || (flags & XMIT.SAME_ACCESS_TIME) !== 0 ? previous?.accessSeconds : await peer.readNumber(4);
    const uid: number = (flags & XMIT.SAME_UID) === 0 ? await mapped(await peer.readNumber(), users, (user) => station.accounts.userId(user)) : previous?.uid ?? 0;
    const gid: number = (flags & XMIT.SAME_GID) === 0 ? await mapped(await peer.readNumber(), groups, (group) => station.accounts.groupId(group)) : previous?.gid ?? 0;
    const kind = kindOfMode(mode) ?? 'file';
    const entry: RsyncEntry = {
      name, kind, size, seconds, permissions: mode & 0o7777, uid, gid, link: kind === 'symlink' && settings.links ? await peer.readText() : null,
      sum: settings.checksum && kind === 'file' ? await peer.take(16) : null, source: '', withContents: (flags & XMIT.TOP_DIR) !== 0,
      ...(accessSeconds === undefined ? {} : { accessSeconds }), ...((flags & XMIT.HARD_LINK_FIRST) === 0 ? {} : { leader: entries.length }), ...await extras(kind, mode),
    };
    entries.push(entry);
    previous = entry;
  }
  const failed = (await peer.readNumber()) !== 0;
  return { entries, failed, bytes: peer.read - start };
}
