import { fileTextToBytes } from '@/crypto/encoding';
import type { Errno } from '@/network/core/Errno';
import { globPaths, type GlobFileSystem } from '../fs/Glob';
import { openJournal } from './format/JournalView';
import { JournalFile } from './JournalFileSet';
import { planVacuum, type VacuumCandidate } from './JournalVacuum';
import type { JournalFileInfo, VacuumResult, VacuumSpec } from './JournalctlTool';
import type { JournalRecord } from './JournalRecord';

export type NodeKind = { readonly kind: 'regular' | 'directory' | 'other' } | { readonly errno: Errno };

export interface JournalDisk extends GlobFileSystem {
  absolute(path: string): string;
  open(path: string): NodeKind;
  read(path: string): string;
  remove(path: string): void;
}

export interface TypeFilter {
  readonly system: boolean;
  readonly userUid: number | null;
}

export interface OpenedJournal {
  readonly files: JournalFileInfo[];
  readonly records: JournalRecord[];
  readonly errors: ReadonlyMap<Errno, string>;
  readonly directories: readonly string[];
}

export type OpenOutcome = { readonly ok: true; readonly journal: OpenedJournal } | { readonly ok: false; readonly errno: Errno };

const SEARCH_PATHS = ['/run/log/journal', '/var/log/journal', '/var/log/journal/remote'];
const MACHINE_DIRECTORY = /^[0-9a-fA-F]{32}$|^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;
const ARCHIVED_NAME = /@([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{16})\.journal$/i;
const CORRUPTED_NAME = /@([0-9a-f]{16})-[0-9a-f]{16}\.journal~$/i;

const join = (directory: string, name: string): string => `${directory.replace(/\/+$/, '')}/${name}`;
const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function hasTypePrefix(prefix: string, name: string): boolean {
  return name === `${prefix}.journal` || name === `${prefix}.journal~` || name.startsWith(`${prefix}@`);
}

function isWanted(filter: TypeFilter, name: string): boolean {
  if (!name.endsWith('.journal') && !name.endsWith('.journal~')) return false;
  if (!filter.system && filter.userUid === null) return true;
  return (filter.system && hasTypePrefix('system', name)) || (filter.userUid !== null && hasTypePrefix(`user-${filter.userUid}`, name));
}

function compareRecords(a: JournalRecord, b: JournalRecord): number {
  if (a.bootId === b.bootId && a.xorHash === b.xorHash && a.monotonicUsec === b.monotonicUsec && a.realtimeUsec === b.realtimeUsec && a.seqnumId === b.seqnumId && a.seqnum === b.seqnum) return 0;
  if (a.seqnumId === b.seqnumId && a.seqnum !== b.seqnum) return a.seqnum - b.seqnum;
  if (a.bootId === b.bootId && a.monotonicUsec !== b.monotonicUsec) return a.monotonicUsec - b.monotonicUsec;
  if (a.realtimeUsec !== b.realtimeUsec) return a.realtimeUsec - b.realtimeUsec;
  const left = BigInt(`0x${a.xorHash}`);
  const right = BigInt(`0x${b.xorHash}`);
  return left < right ? -1 : left > right ? 1 : 0;
}

function interleave(sources: readonly (readonly JournalRecord[])[]): JournalRecord[] {
  const heads = sources.map(() => 0);
  const merged: JournalRecord[] = [];
  for (;;) {
    let next: JournalRecord | null = null;
    sources.forEach((source, index) => {
      const candidate = source[heads[index]];
      if (candidate !== undefined && (next === null || compareRecords(candidate, next) < 0)) next = candidate;
    });
    if (next === null) return merged;
    const chosen: JournalRecord = next;
    merged.push(chosen);
    sources.forEach((source, index) => {
      while (source[heads[index]] !== undefined && compareRecords(source[heads[index]], chosen) === 0) heads[index]++;
    });
  }
}

class JournalOpener {
  private readonly opened = new Map<string, JournalFile>();
  private readonly directories: string[] = [];
  private readonly errors = new Map<Errno, string>();

  constructor(private readonly disk: JournalDisk) {}

  addFile(path: string): Errno | null {
    return this.recorded(this.openFile(path), path);
  }

  addDirectory(path: string, filter: TypeFilter, isRoot: boolean): Errno | null {
    return this.recorded(this.enumerate(path, filter, isRoot), path);
  }

  private openFile(path: string): Errno | null {
    const absolute = this.disk.absolute(path);
    const node = this.disk.open(absolute);
    if ('errno' in node) return node.errno;
    if (node.kind !== 'regular') return node.kind === 'directory' ? 'EISDIR' : 'EBADFD';
    if (this.opened.has(path)) return null;
    const bytes = fileTextToBytes(this.disk.read(absolute));
    const header = openJournal(bytes);
    if (!header.ok) return header.errno;
    this.opened.set(path, JournalFile.opened({ path, fileId: '', seqnumId: '', machineId: '' }, bytes));
    return null;
  }

  private enumerate(path: string, filter: TypeFilter, isRoot: boolean): Errno | null {
    const absolute = this.disk.absolute(path);
    const node = this.disk.open(absolute);
    if ('errno' in node) return node.errno;
    if (node.kind !== 'directory') return 'ENOTDIR';
    this.directories.push(path);
    for (const name of this.disk.listNames(absolute) ?? []) {
      const child = join(path, name);
      if (this.disk.isDirectory(join(absolute, name))) {
        if (isRoot && MACHINE_DIRECTORY.test(name)) this.addDirectory(child, filter, false);
      } else if (isWanted(filter, name)) this.addFile(child);
    }
    return null;
  }

  result(): OpenedJournal {
    const files = [...this.opened.values()];
    return { files: files.map((file) => file.info()), records: interleave(files.map((file) => file.records)), errors: this.errors, directories: this.directories };
  }

  private recorded(errno: Errno | null, path: string): Errno | null {
    if (errno !== null && !this.errors.has(errno)) this.errors.set(errno, path);
    return errno;
  }
}

export function openJournalFiles(disk: JournalDisk, patterns: readonly string[]): OpenOutcome {
  const opener = new JournalOpener(disk);
  for (const path of patterns.flatMap((pattern) => globPaths(disk, pattern, { noCheck: true, marksDirectories: true }))) {
    const errno = opener.addFile(path);
    if (errno !== null) return { ok: false, errno };
  }
  return { ok: true, journal: opener.result() };
}

export function openJournalDirectory(disk: JournalDisk, directory: string, filter: TypeFilter): OpenOutcome {
  const opener = new JournalOpener(disk);
  const errno = opener.addDirectory(directory, filter, true);
  return errno === null ? { ok: true, journal: opener.result() } : { ok: false, errno };
}

export function openJournalRoot(disk: JournalDisk, root: string, filter: TypeFilter): OpenOutcome {
  const opener = new JournalOpener(disk);
  for (const path of SEARCH_PATHS.map((searched) => join(disk.absolute(root), searched.slice(1)))) {
    const node = disk.open(path);
    if ('errno' in node && node.errno === 'ENOENT') continue;
    opener.addDirectory(path, filter, true);
  }
  return { ok: true, journal: opener.result() };
}

function candidateOf(path: string, file: JournalFileInfo): VacuumCandidate | null {
  const archived = ARCHIVED_NAME.exec(path);
  const corrupted = archived === null ? CORRUPTED_NAME.exec(path) : null;
  if (archived === null && corrupted === null) return null;
  const named = parseInt(archived?.[3] ?? (corrupted as RegExpExecArray)[1], 16);
  return {
    name: baseName(path), usage: file.diskUsageBytes, realtime: file.entries > 0 ? Math.min(named, file.headRealtime) : named,
    seqnumId: archived?.[1].toLowerCase() ?? '', seqnum: archived === null ? 0 : parseInt(archived[2], 16), empty: file.entries === 0,
  };
}

export function vacuumOpenedJournal(disk: JournalDisk, journal: OpenedJournal, spec: VacuumSpec, nowUsec: number): VacuumResult[] {
  return journal.directories.map((directory) => {
    const inside = journal.files.filter((file) => file.path === join(directory, baseName(file.path)));
    const archived = inside.flatMap((file) => candidateOf(file.path, file) ?? []);
    const active = { files: inside.length - archived.length, usage: 0 };
    const plan = planVacuum(archived, active, { maxUse: spec.size, maxFiles: spec.files, maxRetentionUsec: spec.time }, nowUsec);
    for (const entry of plan.deleted) disk.remove(disk.absolute(join(directory, entry.name)));
    return { directory, deleted: plan.deleted.map(({ name, usage, empty }) => ({ name, bytes: usage, empty })), freedBytes: plan.freed };
  });
}
