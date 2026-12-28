import { binaryStringToBytes, bytesToBinaryString, equalBytes } from '@/crypto/encoding';
import { md5 } from '@/crypto/hash/md5';
import { parseChmod } from './RsyncChmod';
import { NO_SUMS, blockSums, receiveDelta, sendSums } from './DeltaTransfer';
import { unsafeLink } from './FileList';
import { ITEM, isSignificant, type ItemContext } from './ItemLog';
import { strerror } from '@/network/core/Errno';
import { absenceAt, compareEntries, fullName, lstat, secondsOf, stat, type RsyncEntry, type RsyncStation } from './RsyncEntry';
import { RERR, RsyncExit, systemError, type RsyncRole } from './RsyncErrors';
import type { FilterRules } from './RsyncFilter';
import { parseSize, type RsyncSettings } from './RsyncOptions';
import type { RsyncOutput } from './RsyncOutput';
import { MSG, NDX_DONE, type RsyncPeer } from './RsyncPeer';
import type { RsyncStats } from './RsyncStats';
import { isErr } from '../ssh/Result';
import type { InodeFacts, SftpFileAttrs } from '../ssh/sftp/ISftpFileSystem';
import { sameAcl } from '@/network/devices/linux/acl/PosixAcl';
import { aclsDiffer, attributesDiffer } from './InodeExtras';
import { fillTemplate } from '@/network/devices/linux/TemporaryFile';

interface Destination {
  readonly directory: string;
  readonly only: string | null;
}

interface PendingFile {
  readonly entry: RsyncEntry;
  readonly path: string;
  readonly flags: number;
  readonly basis: Uint8Array | null;
  readonly previous: SftpFileAttrs | null;
}

interface LinkFollower {
  readonly entry: RsyncEntry;
  readonly index: number;
  readonly path: string;
  readonly existing: SftpFileAttrs | null;
}

interface LinkGroup {
  readonly name: string;
  readonly path: string;
  isDone: boolean;
  readonly followers: LinkFollower[];
}

interface Alternate {
  readonly level: 1 | 2 | 3;
  readonly path: string;
  readonly attributes: SftpFileAttrs;
}

type Shown = { readonly index: number; readonly show: () => void };

export interface ReceiverPlace {
  readonly station: RsyncStation;
  readonly settings: RsyncSettings;
  readonly filters: FilterRules;
  readonly peer: RsyncPeer;
  readonly output: RsyncOutput;
  readonly stats: RsyncStats;
  readonly role: RsyncRole;
  readonly serves: boolean;
  readonly wholeFiles: boolean;
  readonly context: (bytes: number) => ItemContext;
  readonly hidden?: (path: string, isDirectory: boolean) => boolean;
  deleted(entry: RsyncEntry): void;
}

const NOT_FOUND = strerror('ENOENT');

export class RsyncReceiver {
  private destination: Destination = { directory: '/', only: null };
  private readonly shown: Shown[] = [];
  private readonly pending = new Map<number, PendingFile>();
  private readonly skippedDirectories: string[] = [];
  private readonly missingDirectories = new Set<string>();
  private readonly succeeded: number[] = [];
  private readonly linkGroups = new Map<number, LinkGroup>();
  private delivered = 0;
  private deletions = 0;
  deletionsStopped = false;

  constructor(private readonly place: ReceiverPlace, private readonly entries: readonly RsyncEntry[], private readonly senderFailed: boolean) {}

  async run(typedDestination: string): Promise<void> {
    const { peer, settings } = this.place;
    this.destination = this.locate(typedDestination);
    const deletes = settings.delete && this.destination.only === null && this.mayDelete();
    if (deletes && (settings.deleteTiming === 'before')) this.entries.forEach((entry) => this.deleteExtraneous(entry, -1));
    this.entries.forEach((entry, index) => {
      if (this.skippedDirectories.some((directory) => entry.name.startsWith(`${directory}/`))) return;
      this.generate(entry, index);
      if (deletes && (settings.deleteTiming === null || settings.deleteTiming === 'during')) this.deleteExtraneous(entry, index);
    });
    peer.index(NDX_DONE);
    peer.flush();
    await this.collect();
    this.showUntil(this.entries.length);
    if (deletes && (settings.deleteTiming === 'after' || settings.deleteTiming === 'delay')) this.entries.forEach((entry) => this.deleteExtraneous(entry, -1));
    if (!settings.dryRun) this.settleDirectories();
    if (this.deletionsStopped) this.place.output.info(`Deletions stopped due to --max-delete limit (${this.deletions - (settings.maxDelete ?? 0)} skipped)`);
    for (const index of this.succeeded) peer.message(MSG.SUCCESS, String(index));
    peer.index(NDX_DONE);
    peer.flush();
    await peer.readIndex();
  }

  private mayDelete(): boolean {
    if (!this.senderFailed || this.place.settings.ignoreErrors) return true;
    this.place.output.info('IO error encountered -- skipping file deletion');
    return false;
  }

  private locate(typed: string): Destination {
    const { station, settings, output } = this.place;
    const wanted = typed === '' ? '.' : typed;
    const path = station.fs.normalizePath(wanted, station.cwd);
    const found = stat(station, path);
    const trailing = wanted.endsWith('/');
    const several = this.entries.length > 1;
    if (found?.type === 'directory') return { directory: path, only: null };
    if (found !== null) {
      if (several) throw new RsyncExit(RERR.FILESELECT, 'main.c(753)', ['ERROR: destination must be a directory when copying more than 1 file']);
      if (this.entries[0]?.kind === 'directory') throw new RsyncExit(RERR.FILESELECT, 'main.c(759)', ['ERROR: cannot overwrite non-directory with a directory']);
      if (trailing) throw new RsyncExit(RERR.SYNTAX, 'main.c(777)', ['ERROR: destination path is not a directory']);
    }
    const absence = found === null ? absenceAt(station, path) : null;
    if (absence !== null && absence !== NOT_FOUND) {
      const typedPath = wanted.startsWith('/') ? wanted : `${station.cwd === '/' ? '' : station.cwd}/${wanted}`;
      throw new RsyncExit(RERR.FILESELECT, 'main.c(765)', [systemError(this.place.role, `ERROR: cannot stat destination "${typedPath}"${station.module === null ? '' : ` (in ${station.module})`}`, absence)]);
    }
    const parent = path.slice(0, path.lastIndexOf('/')) || '/';
    if (settings.mkpath && found === null) this.makePath(several || trailing ? path : parent);
    if (several || trailing) {
      if (!settings.dryRun && !settings.mkpath) {
        const made = station.fs.mkdir(path);
        if (!made.ok) throw new RsyncExit(RERR.FILEIO, 'main.c(784)', [systemError(this.place.role, `mkdir ${fullName(station, path)} failed`, this.refusalAt(path))]);
      }
      if (settings.infoLevel('name') > 0) output.info(`created directory ${wanted.replace(/\/$/, '')}`);
      this.missingDirectories.add(settings.dryRun ? '' : '.');
      if (!settings.dryRun) this.applyMode(path, 0o777 & ~station.umask);
      return { directory: path, only: null };
    }
    if (stat(station, parent)?.type !== 'directory') {
      throw new RsyncExit(RERR.FILESELECT, 'main.c(822)', [systemError(this.place.role, `change_dir#3 ${fullName(station, parent)} failed`, this.refusalAt(path))]);
    }
    return { directory: parent, only: path.slice(path.lastIndexOf('/') + 1) };
  }

  private refusalAt(path: string): string {
    const parent = path.slice(0, path.lastIndexOf('/')) || '/';
    const found = stat(this.place.station, parent);
    return found === null ? absenceAt(this.place.station, parent) : found.type !== 'directory' ? 'Not a directory' : 'Permission denied';
  }

  private makePath(path: string): void {
    const parts = path.split('/').filter(Boolean);
    for (let depth = 1; depth <= parts.length; depth++) {
      const directory = `/${parts.slice(0, depth).join('/')}`;
      if (stat(this.place.station, directory) === null) this.place.station.fs.mkdir(directory);
    }
  }

  private pathOf(name: string): string {
    const { directory, only } = this.destination;
    if (only !== null) return `${directory === '/' ? '' : directory}/${only}`;
    return name === '.' ? directory : `${directory === '/' ? '' : directory}/${name}`;
  }

  private present(path: string, name: string): SftpFileAttrs | null {
    const { station, settings } = this.place;
    if (this.missingDirectories.has('')) return null;
    if (settings.dryRun && [...this.missingDirectories].some((directory) => directory !== '.' && name.startsWith(`${directory}/`))) return null;
    const found = lstat(station, path);
    if (found?.type === 'symlink' && settings.keepDirlinks) {
      const target = stat(station, path);
      if (target?.type === 'directory') return target;
    }
    return found;
  }

  private show(index: number, action: () => void): void {
    if (index < 0) action();
    else this.shown.push({ index, show: action });
  }

  private showUntil(index: number): void {
    while (this.shown.length > 0 && this.shown[0].index <= index) this.shown.shift()!.show();
  }

  private report(entry: RsyncEntry, index: number, flags: number, hardLink?: string, immediately = false): void {
    const { peer, serves, output, settings, stats } = this.place;
    if (serves) {
      if (!isSignificant(flags) && settings.infoLevel('name') < 2 && settings.formatItemizes < 2 && !hardLink) return;
      peer.index(index);
      peer.short(flags);
      if (hardLink !== undefined) peer.text(hardLink);
    } else stats.countItem(entry, flags);
    this.show(immediately ? -1 : index, () => output.item(entry, flags, { ...this.place.context(0), hardLink }));
    if (!isSignificant(flags) && settings.infoLevel('name') > 1 && settings.formatItemizes === 0) this.show(index, () => output.info(`${entry.name}${entry.kind === 'directory' ? '/' : ''} is uptodate`));
  }

  private wantedMode(entry: RsyncEntry, existing: SftpFileAttrs | null): number {
    const { settings, station } = this.place;
    if (entry.kind === 'symlink') return 0o777;
    let mode = entry.permissions;
    if (!settings.perms) {
      if (existing !== null && (existing.type === 'directory') === (entry.kind === 'directory')) {
        mode = existing.mode & 0o7777;
        if (settings.executability && entry.kind === 'file') mode = (entry.permissions & 0o111) === 0 ? mode & ~0o111 : (mode & 0o111) === 0 ? mode | ((mode & 0o444) >> 2) : mode;
      } else mode = entry.permissions & 0o777 & ~station.umask;
    }
    return settings.chmod === null ? mode : parseChmod(settings.chmod, mode, entry.kind === 'directory', station.umask);
  }

  private owners(entry: RsyncEntry, existing: SftpFileAttrs | null): { uid: number; gid: number } {
    const { settings, station } = this.place;
    const uid = settings.owner && station.isRoot ? this.mappedOwner(entry.uid, 'user') : existing?.uid ?? -1;
    const gid = settings.group && station.isRoot ? this.mappedOwner(entry.gid, 'group') : existing?.gid ?? -1;
    return { uid, gid };
  }

  private mappedOwner(id: number, kind: 'user' | 'group'): number {
    const { settings, station } = this.place;
    const { accounts } = station;
    const [chownUser, chownGroup] = (settings.chown ?? '').split(':');
    const forced = kind === 'user' ? chownUser : chownGroup ?? '';
    const rules = forced !== '' ? `*:${forced}` : kind === 'user' ? settings.usermap : settings.groupmap;
    const name = kind === 'user' ? accounts.userName(id) : accounts.groupName(id);
    for (const rule of (rules ?? '').split(',')) {
      const [from, to] = rule.split(':');
      const range = /^(\d+)(?:-(\d+))?$/.exec(from);
      const matches = from === '*' || (range !== null ? id >= Number(range[1]) && id <= Number(range[2] ?? range[1]) : from !== '' && from === name);
      if (matches && to !== undefined) return /^\d+$/.test(to) ? Number(to) : (kind === 'user' ? accounts.userId(to) : accounts.groupId(to)) ?? id;
    }
    return id;
  }

  private differences(entry: RsyncEntry, existing: SftpFileAttrs, base: number, path = this.pathOf(entry.name)): number {
    const { settings, station } = this.place;
    let flags = base;
    if (entry.kind === 'file' && existing.size !== entry.size) flags |= ITEM.SIZE;
    const keepsTime = settings.times && !(entry.kind === 'directory' && (settings.omitDirectoryTimes || (settings.backup && settings.backupDirectory === null)));
    if (keepsTime ? this.timeDiffers(existing, entry) : (base & (ITEM.TRANSFER | ITEM.LOCAL_CHANGE)) !== 0) flags |= ITEM.TIME;
    if (entry.kind !== 'symlink' && this.wantedMode(entry, existing) !== (existing.mode & 0o7777)) flags |= ITEM.PERMS;
    const owners = this.owners(entry, existing);
    if (owners.uid !== existing.uid) flags |= ITEM.OWNER;
    if (owners.gid !== existing.gid) flags |= ITEM.GROUP;
    if (!settings.acls && settings.attributes === 0 && settings.accessTimes === 0) return flags;
    const facts = station.fs.inodeFacts?.(path) ?? null;
    if (facts === null) return flags;
    if (settings.accessTimes > 0 && entry.kind === 'file' && Math.floor(facts.accessedAt / 1000) !== entry.accessSeconds) flags |= ITEM.ACCESS_TIME;
    if (this.aclDiffers(entry, facts)) flags |= ITEM.ACL;
    if (this.attributesDiffer(entry, facts)) flags |= ITEM.ATTRIBUTES;
    return flags;
  }

  private aclDiffers(entry: RsyncEntry, facts: InodeFacts): boolean {
    if (!this.place.settings.acls || entry.accessAcl === undefined) return false;
    return aclsDiffer(entry.accessAcl, facts.accessAcl) || (entry.kind === 'directory' && !sameAcl(entry.defaultAcl ?? [], facts.defaultAcl));
  }

  private attributesDiffer(entry: RsyncEntry, facts: InodeFacts): boolean {
    const { settings, station } = this.place;
    return settings.attributes > 0 && station.isRoot && entry.kind === 'file' && attributesDiffer(entry.attributes ?? new Map(), facts.attributes);
  }

  private timeDiffers(existing: SftpFileAttrs, entry: RsyncEntry): boolean {
    return Math.abs(secondsOf(existing) - entry.seconds) > this.place.settings.modifyWindow;
  }

  private generate(entry: RsyncEntry, index: number): void {
    const { settings, output } = this.place;
    const path = this.pathOf(entry.name);
    const existing = this.present(path, entry.name);
    if (this.place.hidden?.(path.replace(/^\//, ''), entry.kind === 'directory') === true) {
      output.transferError(`ERROR: daemon refused to receive ${entry.kind === 'directory' ? 'directory' : 'file'} "${entry.name}"`);
      if (entry.kind === 'directory') this.skippedDirectories.push(entry.name);
      return;
    }
    if (settings.existing && existing === null) {
      if (entry.kind === 'directory') this.skippedDirectories.push(entry.name);
      if (settings.infoLevel('skip') > 0) output.info(`not creating new ${entry.kind === 'directory' ? 'directory' : 'file'} "${entry.name}"`);
      return;
    }
    if (settings.ignoreExisting && existing !== null && !(entry.kind === 'directory' && existing.type === 'directory')) {
      if (settings.infoLevel('skip') > 0) output.info(`${entry.name} exists`);
      return;
    }
    if (entry.kind === 'directory') { this.generateDirectory(entry, index, path, existing); return; }
    if (settings.hardLinks && this.joinsLeader(entry, index, path, existing)) return;
    if (entry.kind === 'symlink') {
      if (!settings.links) { output.info(`skipping non-regular file "${entry.name}"`); return; }
      this.generateLink(entry, index, path, existing);
      return;
    }
    const maximum = settings.maximumSize === null ? null : parseSize(settings.maximumSize);
    const minimum = settings.minimumSize === null ? null : parseSize(settings.minimumSize);
    const skipped = maximum !== null && entry.size > maximum ? 'is over max-size' : minimum !== null && entry.size < minimum ? 'is under min-size'
      : settings.update && existing?.type === 'file' && entry.seconds - secondsOf(existing) <= settings.modifyWindow && entry.seconds !== secondsOf(existing) ? 'is newer' : null;
    if (skipped !== null) {
      if (settings.infoLevel('skip') > 0) output.info(`${entry.name} ${skipped}`);
      return;
    }
    this.generateFile(entry, index, path, existing);
  }

  private joinsLeader(entry: RsyncEntry, index: number, path: string, existing: SftpFileAttrs | null): boolean {
    if (entry.leader === undefined || entry.leader === index) return false;
    const group = this.linkGroups.get(entry.leader);
    if (group === undefined) return false;
    const follower = { entry, index, path, existing };
    if (group.isDone) this.linkTo(group, follower);
    else group.followers.push(follower);
    return true;
  }

  private leads(entry: RsyncEntry, path: string, isDone: boolean): void {
    if (entry.leader === undefined || !this.place.settings.hardLinks) return;
    const group = this.linkGroups.get(entry.leader) ?? { name: entry.name, path, isDone, followers: [] };
    this.linkGroups.set(entry.leader, group);
    if (!isDone) return;
    group.isDone = true;
    group.followers.splice(0).forEach((follower) => this.linkTo(group, follower, true));
  }

  private linkTo(group: LinkGroup, { entry, index, path, existing }: LinkFollower, immediately = false): void {
    const { settings, station, output } = this.place;
    const linked = existing !== null && this.isSameInode(path, group.path);
    const flags = existing === null ? ITEM.LOCAL_CHANGE | ITEM.HARD_LINK | ITEM.IS_NEW : this.differences(entry, existing, ITEM.HARD_LINK) | ITEM.LOCAL_CHANGE;
    if (!linked && !settings.dryRun) {
      if (existing !== null && !this.remove(path, existing)) return;
      if (station.fs.createHardLink?.(path, group.path).ok !== true) {
        output.transferError(systemError('generator', `link ${fullName(station, path)} => ${group.name} failed`, this.refusalAt(path)));
        return;
      }
      this.succeeded.push(index);
    }
    this.report(entry, index, flags, linked ? '' : group.name, immediately);
  }

  private isSameInode(left: string, right: string): boolean {
    const { fs } = this.place.station;
    const one = fs.inodeFacts?.(left) ?? null;
    const other = fs.inodeFacts?.(right) ?? null;
    return one !== null && other !== null && one.inode === other.inode && one.device === other.device;
  }

  private alternateOf(entry: RsyncEntry): Alternate | null {
    const { settings, station } = this.place;
    let best: Alternate | null = null;
    for (const directory of settings.alternates?.directories ?? []) {
      const root = station.fs.normalizePath(directory, this.destination.directory);
      const path = entry.name === '.' ? root : `${root === '/' ? '' : root}/${entry.name}`;
      const attributes = lstat(station, path);
      if (attributes === null || attributes.type !== entry.kind) continue;
      const isSame = entry.kind === 'directory' || (entry.kind === 'symlink' ? this.pointsTo(path, entry.link ?? '') : this.isUnchanged(entry, path, attributes));
      const level = !isSame ? 1 : this.differences(entry, attributes, 0, path) === 0 ? 3 : 2;
      if (level > (best?.level ?? 0)) best = { level, path, attributes };
      if (level === 3) break;
    }
    return best;
  }

  private pointsTo(path: string, target: string): boolean {
    const read = this.place.station.fs.readSymlink?.(path);
    return read?.ok === true && read.value === target;
  }

  private takenFromAlternate(entry: RsyncEntry, index: number, path: string, existing: SftpFileAttrs | null): boolean {
    const { settings, station, output } = this.place;
    if (settings.alternates === null || (existing !== null && settings.alternates.kind === 'copy')) return false;
    const found = this.alternateOf(entry);
    if (found === null) return false;
    const { kind } = settings.alternates;
    if (found.level === 3 && kind !== 'copy') {
      if (existing !== null && kind === 'link' && this.isSameInode(path, found.path)) return false;
      if (existing !== null && !settings.dryRun && !station.fs.deleteFile(path).ok) return false;
      if (kind === 'link' && !settings.dryRun && station.fs.createHardLink?.(path, found.path).ok !== true) return false;
      if (kind === 'link') this.leads(entry, path, true);
      this.report(entry, index, kind === 'link' ? ITEM.LOCAL_CHANGE | ITEM.HARD_LINK : 0, kind === 'link' ? '' : undefined);
      return true;
    }
    if (existing !== null || found.level < 2) return false;
    if (!settings.dryRun) {
      const read = station.fs.readFile(found.path);
      if (!read.ok || !station.fs.writeFile(path, read.value).ok) return false;
      this.applyAttributes(path, entry, null);
    }
    this.report(entry, index, this.differences(entry, found.attributes, ITEM.LOCAL_CHANGE, found.path));
    if (found.level === 3 && settings.infoLevel('name') > 1 && settings.formatItemizes === 0) output.info(`${entry.name} is uptodate`);
    this.leads(entry, path, true);
    return true;
  }

  private generateDirectory(entry: RsyncEntry, index: number, path: string, found: SftpFileAttrs | null): void {
    const { settings, output, station } = this.place;
    let existing = found;
    if (existing !== null && existing.type !== 'directory') {
      if (!settings.dryRun && !this.remove(path, existing)) return;
      existing = null;
    }
    const created = existing === null || (entry.name === '.' && this.missingDirectories.has('.'));
    const alternate = created ? this.alternateOf(entry) : null;
    if (alternate !== null && alternate.level < 3) this.report(entry, index, this.differences(entry, alternate.attributes, ITEM.LOCAL_CHANGE, alternate.path));
    else if (alternate === null) this.report(entry, index, created || existing === null ? ITEM.LOCAL_CHANGE | ITEM.IS_NEW : this.differences(entry, existing, 0));
    if (existing !== null) return;
    if (settings.dryRun) { this.missingDirectories.add(entry.name); return; }
    const parent = path.slice(0, path.lastIndexOf('/')) || '/';
    if (settings.relativePaths && stat(station, parent) === null) this.makePath(parent);
    if (station.fs.mkdir(path).ok) { this.applyMode(path, this.wantedMode(entry, null) | 0o700); return; }
    output.transferError(systemError('generator', `recv_generator: mkdir ${fullName(station, path)} failed`, this.refusalAt(path)));
    output.error('*** Skipping any contents from this failed directory ***');
    this.skippedDirectories.push(entry.name);
  }

  private generateLink(entry: RsyncEntry, index: number, path: string, existing: SftpFileAttrs | null): void {
    const { settings, output, station } = this.place;
    const target = entry.link ?? '';
    if (settings.safeLinks && unsafeLink(target, entry.name)) {
      if (settings.infoLevel('symsafe') > 0) output.info(`ignoring unsafe symlink "${entry.name}" -> "${target}"`);
      return;
    }
    if (existing?.type === 'symlink' && this.pointsTo(path, target)) {
      this.report(entry, index, this.differences(entry, existing, 0));
      if (!settings.dryRun) this.applyAttributes(path, entry, existing);
      this.leads(entry, path, true);
      return;
    }
    const alternate = existing === null ? this.alternateOf(entry) : null;
    if (alternate?.level === 3 && settings.alternates?.kind === 'compare') return;
    if (alternate?.level === 3 && settings.alternates?.kind === 'link') {
      if (!settings.dryRun) station.fs.createHardLink?.(path, alternate.path);
      this.leads(entry, path, true);
      return;
    }
    const flags = alternate !== null ? this.differences(entry, alternate.attributes, ITEM.LOCAL_CHANGE | ITEM.CHANGE, alternate.path) : existing?.type === 'symlink' ? this.differences(entry, existing, ITEM.LOCAL_CHANGE | ITEM.CHANGE) : ITEM.LOCAL_CHANGE | ITEM.CHANGE | ITEM.IS_NEW;
    if (!settings.dryRun) {
      if (existing !== null && !this.remove(path, existing)) return;
      const made = station.fs.createSymlink?.(path, target);
      if (made?.ok !== true) {
        output.transferError(systemError('generator', `symlink ${fullName(station, path)} -> "${target}" failed`, this.refusalAt(path)));
        return;
      }
      this.applyAttributes(path, entry, null);
      this.succeeded.push(index);
    }
    if (alternate?.level !== 3) this.report(entry, index, flags);
    this.leads(entry, path, true);
  }

  private generateFile(entry: RsyncEntry, index: number, path: string, found: SftpFileAttrs | null): void {
    const { settings, station, peer } = this.place;
    let existing = found;
    if (existing !== null && existing.type !== 'file') {
      if (!settings.dryRun && !this.remove(path, existing)) return;
      existing = null;
    }
    if (this.takenFromAlternate(entry, index, path, existing)) return;
    if (existing !== null && this.isUnchanged(entry, path, existing)) {
      const flags = this.differences(entry, existing, 0);
      if (!settings.dryRun) this.applyAttributes(path, entry, existing);
      this.report(entry, index, flags);
      if (!settings.dryRun) this.succeeded.push(index);
      this.leads(entry, path, true);
      return;
    }
    if (settings.append > 0 && existing !== null && existing.size >= entry.size) return;
    const base = ITEM.TRANSFER | (settings.checksum ? ITEM.CHANGE : 0);
    const flags = existing === null ? base | ITEM.IS_NEW : this.differences(entry, existing, base);
    let basis: Uint8Array | null = null;
    const alternate = existing === null ? this.alternateOf(entry) : null;
    const basisPath = alternate?.path ?? path;
    if (!settings.dryRun && !this.place.wholeFiles && (existing ?? alternate?.attributes ?? null) !== null && (existing ?? alternate?.attributes)?.size !== 0) {
      const read = station.fs.readFile(basisPath);
      if (read.ok) basis = binaryStringToBytes(read.value);
      else this.place.output.error(systemError('generator', `failed to open ${fullName(station, path)}, continuing`, 'Permission denied'));
    }
    this.pending.set(index, { entry, path, flags, basis, previous: existing });
    peer.index(index);
    peer.short(flags);
    if (!settings.dryRun) sendSums(peer, basis === null ? NO_SUMS : blockSums(basis, settings.blockSize));
    this.leads(entry, path, settings.dryRun);
  }

  private isUnchanged(entry: RsyncEntry, path: string, existing: SftpFileAttrs): boolean {
    const { settings, station } = this.place;
    if (existing.size !== entry.size) return false;
    if (settings.checksum) {
      const read = station.fs.readFile(path);
      return read.ok && entry.sum !== null && equalBytes(md5(binaryStringToBytes(read.value)), entry.sum);
    }
    return settings.sizeOnly || (!settings.ignoreTimes && !this.timeDiffers(existing, entry));
  }

  private async collect(): Promise<void> {
    const { peer, settings, output, stats } = this.place;
    for (;;) {
      const index = await peer.readIndex();
      if (index === NDX_DONE) return;
      await peer.readShort();
      const file = this.pending.get(index);
      if (file === undefined) throw new RsyncExit(RERR.PROTOCOL, 'receiver.c(585)', [`Invalid file index: ${index} (0 - ${this.entries.length - 1}) [receiver]`]);
      this.pending.delete(index);
      this.showUntil(index);
      if (!this.place.serves) stats.countItem(file.entry, file.flags);
      if (settings.dryRun) { output.item(file.entry, file.flags, this.place.context(0)); continue; }
      const before = peer.read;
      const { bytes, intact } = await receiveDelta(peer, file.basis, settings.compress, stats.data);
      output.item(file.entry, file.flags, this.place.context(peer.read - before));
      if (!intact) {
        output.transferError(`ERROR: ${file.entry.name} failed verification -- update discarded.`);
        continue;
      }
      if (this.store(file, bytesToBinaryString(bytes))) {
        this.succeeded.push(index);
        this.leads(file.entry, file.path, true);
      }
      this.delivered++;
      output.progress(file.entry.size, this.delivered, this.entries.length - index - 1, this.entries.length);
    }
  }

  private store({ entry, path, previous }: PendingFile, content: string): boolean {
    const { settings, station, output } = this.place;
    const { fs } = station;
    const cut = path.lastIndexOf('/');
    if (settings.inplace || settings.append > 0) {
      if (!fs.writeFile(path, content).ok) {
        output.transferError(systemError('receiver', `open ${fullName(station, path)} failed`, 'Permission denied'));
        return false;
      }
      this.applyAttributes(path, entry, previous);
      return true;
    }
    const temporary = `${path.slice(0, cut)}/${fillTemplate(`.${path.slice(cut + 1)}.XXXXXX`)}`;
    const written = fs.writeFile(temporary, content);
    if (isErr(written)) {
      const { error } = written;
      const reason = error.kind === 'IO_ERROR' && /No space/.test(error.message) ? 'No space left on device' : this.refusalAt(path);
      output.transferError(systemError('receiver', `mkstemp ${fullName(station, temporary)} failed`, reason));
      return false;
    }
    this.applyAttributes(temporary, entry, previous, true);
    if (previous !== null && settings.backup) this.backUp(path, entry.name);
    if (lstat(station, path) !== null) fs.deleteFile(path);
    const renamed = fs.rename(temporary, path);
    if (!renamed.ok) output.transferError(systemError('receiver', `rename ${fullName(station, temporary)} -> "${entry.name}"`, 'Permission denied'));
    return renamed.ok;
  }

  private backUp(path: string, name: string): void {
    const { settings, station, output } = this.place;
    const { backupDirectory, backupSuffix } = settings;
    const target = backupDirectory === null ? `${path}${backupSuffix}` : `${station.fs.normalizePath(backupDirectory, this.destination.directory)}/${name}${backupSuffix}`;
    this.makePath(target.slice(0, target.lastIndexOf('/')) || '/');
    if (lstat(station, target) !== null) station.fs.deleteFile(target);
    if (station.fs.rename(path, target).ok && settings.infoLevel('backup') > 0) output.info(`backed up ${name} to ${backupDirectory === null ? `${name}${backupSuffix}` : `${backupDirectory}/${name}${backupSuffix}`}`);
  }

  private applyMode(path: string, mode: number): void {
    this.place.station.fs.setPermissions(path, mode);
  }

  private applyAttributes(path: string, entry: RsyncEntry, existing: SftpFileAttrs | null, renewed = false): void {
    const { settings, station } = this.place;
    const now = renewed ? null : existing;
    const { uid, gid } = this.owners(entry, existing);
    const current = lstat(station, path);
    if (current !== null && station.isRoot && ((uid >= 0 && uid !== current.uid) || (gid >= 0 && gid !== current.gid))) station.fs.setOwner(path, uid < 0 ? current.uid : uid, gid < 0 ? current.gid : gid);
    if (entry.kind === 'symlink') return;
    this.applyExtras(path, entry);
    const mode = this.wantedMode(entry, existing);
    if (now === null || (now.mode & 0o7777) !== mode) this.applyMode(path, mode);
    if (settings.times && (now === null || secondsOf(now) !== entry.seconds)) station.fs.setTimes?.(path, { atime: (settings.accessTimes > 0 ? entry.accessSeconds ?? station.nowSeconds() : station.nowSeconds()) * 1000, mtime: entry.seconds * 1000 });
  }

  private applyExtras(path: string, entry: RsyncEntry): void {
    const { settings, station, output } = this.place;
    if (!settings.acls && settings.attributes === 0) return;
    const facts = station.fs.inodeFacts?.(path) ?? null;
    if (facts === null) return;
    if (this.attributesDiffer(entry, facts)) station.fs.setAttributes?.(path, entry.attributes ?? new Map());
    if (!this.aclDiffers(entry, facts)) return;
    if (station.fs.setAcl?.(path, 'access', entry.accessAcl ?? [])?.ok !== true) output.transferError(systemError('generator', `set_acl: sys_acl_set_file(${this.nameOf(path)}, ACL_TYPE_ACCESS)`, 'Operation not permitted'));
    if (entry.kind === 'directory') station.fs.setAcl?.(path, 'default', entry.defaultAcl ?? []);
  }

  private settleDirectories(): void {
    const { settings, station } = this.place;
    for (const entry of [...this.entries].reverse()) {
      if (entry.kind !== 'directory' || this.skippedDirectories.includes(entry.name)) continue;
      const path = this.pathOf(entry.name);
      const existing = stat(station, path);
      if (existing === null) continue;
      this.applyExtras(path, entry);
      const { uid, gid } = this.owners(entry, existing);
      if (uid !== existing.uid || gid !== existing.gid) station.fs.setOwner(path, uid, gid);
      const mode = this.wantedMode(entry, existing);
      if (mode !== (existing.mode & 0o7777)) this.applyMode(path, mode);
      const omitted = settings.omitDirectoryTimes || (settings.backup && settings.backupDirectory === null);
      if (settings.times && !omitted) station.fs.setTimes?.(path, { atime: station.nowSeconds() * 1000, mtime: entry.seconds * 1000 });
    }
  }

  private remove(path: string, existing: SftpFileAttrs): boolean {
    const { station, output, settings } = this.place;
    if (existing.type === 'directory') {
      const listed = station.fs.listDirectory(path);
      const children = listed.ok ? listed.value.filter(({ name }) => name !== '.' && name !== '..') : [];
      if (children.length > 0 && !settings.force && !settings.delete) {
        output.info(`cannot delete non-empty directory: ${this.nameOf(path)}`);
        output.transferError(`could not make way for new regular file: ${this.nameOf(path)}`);
        return false;
      }
      for (const child of children) this.remove(`${path}/${child.name}`, child);
      return station.fs.rmdir(path).ok;
    }
    const removed = station.fs.deleteFile(path).ok;
    if (!removed) output.transferError(systemError('generator', `delete_file: unlink(${this.nameOf(path)}) failed`, 'Permission denied'));
    return removed;
  }

  private nameOf(path: string): string {
    const { directory } = this.destination;
    return path.startsWith(`${directory}/`) ? path.slice(directory.length + 1) : path;
  }

  private deleteExtraneous(entry: RsyncEntry, index: number): void {
    const { station } = this.place;
    if (entry.kind !== 'directory' || !entry.withContents) return;
    const known = new Set(this.entries.map(({ name }) => name));
    const directory = this.pathOf(entry.name);
    if (this.present(directory, entry.name) === null) return;
    const listed = station.fs.listDirectory(directory);
    if (!listed.ok) return;
    const extraneous = listed.value.filter(({ name }) => name !== '.' && name !== '..').map((found) => ({ found, name: entry.name === '.' ? found.name : `${entry.name}/${found.name}` }))
      .filter(({ name }) => !known.has(name));
    extraneous.sort((a, b) => compareEntries({ name: b.name, kind: b.found.type }, { name: a.name, kind: a.found.type }));
    for (const { found, name } of extraneous) this.deleteItem(name, found, index);
  }

  private isProtected(name: string, isDirectory: boolean): boolean {
    const { station, filters } = this.place;
    return filters.verdict(name, isDirectory, 'receiver', (directory, file) => {
      const read = station.fs.readFile(`${this.pathOf(directory === '' ? '.' : directory)}/${file}`);
      return read.ok ? read.value : null;
    }) === 'exclude';
  }

  private deleteItem(name: string, found: SftpFileAttrs, index: number): boolean {
    const { station, settings, output } = this.place;
    const isDirectory = found.type === 'directory';
    const path = this.pathOf(name);
    if (this.isProtected(name, isDirectory) || this.place.hidden?.(path.replace(/^\//, ''), isDirectory) === true) return false;
    let emptied = true;
    if (isDirectory) {
      const listed = station.fs.listDirectory(path);
      const children = (listed.ok ? listed.value : []).filter((child) => child.name !== '.' && child.name !== '..').map((child) => ({ child, name: `${name}/${child.name}` }));
      children.sort((a, b) => compareEntries({ name: b.name, kind: b.child.type }, { name: a.name, kind: a.child.type }));
      for (const { child, name: childName } of children) if (!this.deleteItem(childName, child, index)) emptied = false;
      if (!emptied) {
        this.show(index, () => output.info(`cannot delete non-empty directory: ${name}`));
        return false;
      }
    }
    this.deletions++;
    if (settings.maxDelete !== null && this.deletions > Math.max(0, settings.maxDelete)) { this.deletionsStopped = true; return false; }
    if (!settings.dryRun) {
      if (settings.backup && !isDirectory) this.backUp(path, name);
      else if (!(isDirectory ? station.fs.rmdir(path) : station.fs.deleteFile(path)).ok) {
        output.transferError(systemError('generator', `delete_file: ${isDirectory ? 'rmdir' : 'unlink'}(${name}) failed`, 'Permission denied'));
        return false;
      }
    }
    const entry: RsyncEntry = {
      name, kind: found.type, permissions: found.mode & 0o7777, size: found.size, seconds: secondsOf(found), uid: found.uid, gid: found.gid, link: null, sum: null, source: '', withContents: false,
    };
    this.show(this.place.serves ? -1 : index, () => this.place.deleted(entry));
    return true;
  }
}
