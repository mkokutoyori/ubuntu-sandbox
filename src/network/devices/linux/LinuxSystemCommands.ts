import { physicalMemoryBytes } from './system/PhysicalMemory';
import type { ShellContext } from './LinuxFileCommands';
import type { MemoryProfile, StorageDevice } from '../host/hardware';
import type { MountEntry } from './MountTable';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { expandShortOptionClusters } from './LinuxTextCommands';
import { shortOptions } from './commands/Getopt';
import { GNU_OPTION_SETS } from './GnuOptionGuard';
import { runDf } from './coreutils/DfCommand';
import type { CoreutilsRun } from './coreutils/CoreutilsKit';

export interface DfContext extends ShellContext {
  mounts: readonly MountEntry[];
  storage: readonly StorageDevice[];
}


/**
 * The `/` filesystem's size and inode count come from the VFS itself.
 *
 * They used to be constants here, so `df` reported a ceiling nothing
 * enforced: a lab could fill the disk and every write still succeeded.
 * The volume's capacity is the filesystem's own business — `df` reads
 * it (docs/PRD-Pannes.md §F9.1/§F9.2), which is also what lets a lab
 * shrink the volume and have BOTH the report and the next write agree.
 * The other rows (/boot, /u01, tmpfs) stay realistic constants: they
 * stand for mounts the simulator does not track yet.
 */
function rootCapacityKb(ctx: ShellContext): number {
  return Math.max(1, Math.floor(ctx.vfs.getCapacityBytes() / 1024));
}

/** Walk a directory tree and return cumulative file-byte total. */
function vfsDirectorySize(ctx: ShellContext, absPath: string): number {
  const node = ctx.vfs.lstat(absPath);
  if (!node) return 0;
  if (node.type === 'file') return node.size;
  if (node.type === 'symlink') return node.size; // link target string length
  // Directory — recurse.
  const entries = ctx.vfs.listDirectory(absPath);
  if (!entries) return 0;
  let total = 0;
  for (const { name, inode } of entries) {
    if (name === '.' || name === '..') continue;
    const childPath = absPath === '/' ? `/${name}` : `${absPath}/${name}`;
    if (inode.type === 'directory') {
      total += vfsDirectorySize(ctx, childPath);
    } else {
      total += inode.size;
    }
  }
  return total;
}

/** Format a kilobyte count as df-style human-readable string. */
function formatKbHuman(kb: number): string {
  if (kb < 1024) return `${kb}K`;
  const mb = kb / 1024;
  if (mb < 1024) return mb >= 10 ? `${Math.round(mb)}M` : `${mb.toFixed(1)}M`;
  const gb = mb / 1024;
  if (gb < 1024) return gb >= 10 ? `${Math.round(gb)}G` : `${gb.toFixed(1)}G`;
  const tb = gb / 1024;
  return tb >= 10 ? `${Math.round(tb)}T` : `${tb.toFixed(1)}T`;
}

/** Format a byte count as du-style human-readable string. */
function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  return formatKbHuman(Math.max(1, Math.round(bytes / 1024)));
}

export interface DfEntry { fs: string; type: string; sizeKb: number; usedKb: number; availKb: number; usePct: number; mount: string; inodesTotal: number; inodesUsed: number; }

/**
 * Les tailles declarees pour un systeme de fichiers pseudo. Un vrai `df`
 * les rend a zero bloc, et c'est pour cela qu'il les cache sans `-a`.
 */
const TMPFS_SIZES_KB: Readonly<Record<string, number>> = {
  '/dev/shm': 512000,
  '/run/lock': 5120,
};

/**
 * `mke2fs` alloue un inode tous les 16 Ko de systeme de fichiers
 * (`bytes-per-inode` du profil `default`), tandis que `tmpfs` en alloue
 * un par demi-page, soit un tous les 4 Ko. C'est ce rapport, et non une
 * table de comptes ecrits a la main, qui donne la colonne `Inodes`.
 */
const EXT_BYTES_PER_INODE = 16384;
const TMPFS_BYTES_PER_INODE = 4096;

export function tmpfsCapacityKb(entry: MountEntry, files: { readFile(path: string): string | null }): number {
  const size = [...entry.options].find((option) => option.startsWith('size='));
  const match = size === undefined ? null : /^size=(\d+)k$/.exec(size);
  if (match !== null) return Number(match[1]);
  return TMPFS_SIZES_KB[entry.target] ?? Math.floor(physicalMemoryBytes(files) / 1024 / 2 / 4) * 4;
}

function inodeCapacityOf(fstype: string, sizeKb: number): number {
  const perInode = fstype === 'tmpfs' ? TMPFS_BYTES_PER_INODE : EXT_BYTES_PER_INODE;
  return Math.max(1, Math.floor((sizeKb * 1024) / perInode));
}

function dfRow(
  ctx: DfContext, entry: MountEntry, partSizeKb: number | undefined,
): DfEntry {
  const base = { fs: entry.source, type: entry.fstype, mount: entry.target };
  if (entry.target === '/') {
    const sizeKb = rootCapacityKb(ctx);
    const usedKb = Math.max(1, Math.ceil(ctx.vfs.usedBytes() / 1024));
    const availKb = Math.max(0, sizeKb - usedKb);
    return {
      ...base, sizeKb, usedKb, availKb,
      usePct: Math.min(100, Math.ceil((usedKb / Math.max(1, sizeKb)) * 100)),
      inodesTotal: Math.max(1, ctx.vfs.getInodeCapacity()),
      inodesUsed: ctx.vfs.usedInodes(),
    };
  }
  const remote = /^nfs/.test(entry.fstype) ? ctx.vfs.remoteSpaceOf(entry.target) : null;
  if (remote !== null) {
    const sizeKb = Math.floor(remote.totalBytes / 1024);
    const availKb = Math.floor(remote.freeBytes / 1024);
    const usedKb = Math.max(0, sizeKb - availKb);
    return {
      ...base, sizeKb, usedKb, availKb,
      usePct: sizeKb === 0 ? 0 : Math.min(100, Math.ceil((usedKb / sizeKb) * 100)),
      inodesTotal: remote.totalFiles,
      inodesUsed: Math.max(0, remote.totalFiles - remote.freeFiles),
    };
  }
  const declaredTmpfsKb = entry.fstype === 'tmpfs' ? tmpfsCapacityKb(entry, ctx.vfs) : undefined;
  const sizeKb = partSizeKb ?? declaredTmpfsKb ?? TMPFS_SIZES_KB[entry.target] ?? 0;
  const tmpfsUsedKb = entry.fstype === 'tmpfs' ? Math.ceil(ctx.vfs.bytesUnder(entry.target) / 4096) * 4 : 0;
  const usedKb = partSizeKb !== undefined
    ? Math.ceil(ctx.vfs.bytesUnder(entry.target) / 1024)
    : (entry.target === '/run/lock' && sizeKb > 0 ? Math.max(4, tmpfsUsedKb) : tmpfsUsedKb);
  const usePct = sizeKb === 0 ? 0 : Math.min(100, Math.ceil((usedKb / sizeKb) * 100));
  const inodesTotal = inodeCapacityOf(entry.fstype, sizeKb);
  return {
    ...base, sizeKb, usedKb, availKb: Math.max(0, sizeKb - usedKb), usePct,
    inodesTotal,
    inodesUsed: Math.max(1, ctx.vfs.inodesUnder(entry.target)),
  };
}

function partitionSizesKb(storage: readonly StorageDevice[]): Map<string, number> {
  const byDevice = new Map<string, number>();
  for (const disk of storage) {
    for (const part of disk.partitions) {
      byDevice.set(`/dev/${part.name}`, Math.floor(part.sizeBytes / 1024));
    }
  }
  return byDevice;
}

/**
 * Ce que `df` rend, DERIVE de la table de montage — celle que `mount`,
 * `findmnt` et `/proc/mounts` lisent deja — et des tailles de partition
 * de l'inventaire materiel, celui que `lsblk` et `blkid` lisent. Une
 * machine n'a qu'un agencement de disques ; l'ecrire ici une seconde
 * fois etait ce qui faisait annoncer par `df` un disque que la machine
 * n'avait pas.
 */
function dfTable(ctx: DfContext): DfEntry[] {
  const sizes = partitionSizesKb(ctx.storage);
  return ctx.mounts
    .filter((e) => !PSEUDO_FSTYPES.has(e.fstype))
    .map((e) => dfRow(ctx, e, sizes.get(e.source)));
}

export const PSEUDO_FSTYPES = new Set([
  'proc', 'sysfs', 'devtmpfs', 'devpts', 'cgroup', 'cgroup2', 'securityfs',
]);

export function filesystemRowFor(ctx: DfContext, absolutePath: string): DfEntry {
  const sizes = partitionSizesKb(ctx.storage);
  let best: MountEntry | undefined;
  for (const entry of ctx.mounts) {
    const covers = entry.target === '/' || absolutePath === entry.target || absolutePath.startsWith(`${entry.target}/`);
    if (covers && (best === undefined || entry.target.length >= best.target.length)) best = entry;
  }
  return dfRow(ctx, best ?? ctx.mounts[0], best === undefined ? undefined : sizes.get(best.source));
}

function dfTableAll(ctx: DfContext): DfEntry[] {
  const sizes = partitionSizesKb(ctx.storage);
  return ctx.mounts.map((e) => dfRow(ctx, e, sizes.get(e.source)));
}

function mountedFromDevice(ctx: DfContext, path: string): string | null {
  if (ctx.vfs.getType(path) !== 'blockdev') return null;
  const device = ctx.vfs.realpath(path);
  const targets = ctx.mounts.filter((entry) => entry.source === device).map((entry) => entry.target);
  return targets.sort((x, y) => x.length - y.length)[0] ?? null;
}

export function cmdDf(ctx: DfContext, args: string[]): CoreutilsRun {
  return runDf({
    filesystems: (showAll) => (showAll ? dfTableAll(ctx) : dfTable(ctx)),
    filesystemOf: (path) => {
      const absolute = ctx.vfs.normalizePath(path, ctx.cwd);
      return filesystemRowFor(ctx, mountedFromDevice(ctx, absolute) ?? absolute);
    },
    absence: (path) => {
      const absolute = ctx.vfs.normalizePath(path, ctx.cwd);
      return ctx.vfs.exists(absolute) ? null : ctx.vfs.absenceOf(absolute);
    },
  }, args);
}

export { runDu } from './DuCommand';

/**
 * `free` — report memory usage. Rendered from the host's {@link MemoryProfile}
 * so it stays coherent with `/proc/meminfo` and the hardware inventory.
 */
export function cmdFree(args: string[], memory: MemoryProfile): string {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-c' || a === '--count') {
      const v = args[++i];
      if (!v || !/^\d+$/.test(v) || parseInt(v, 10) < 1) {
        return `free: invalid count value '${v ?? ''}'`;
      }
      continue;
    }
    if (a === '-s' || a === '--seconds') {
      const v = args[++i];
      if (!v || !/^\d+(?:\.\d+)?$/.test(v)) {
        return `free: invalid seconds value '${v ?? ''}'`;
      }
      continue;
    }
  }
  const human = args.includes('-h') || args.includes('--human-readable');
  const wide = args.includes('-w') || args.includes('--wide');
  const total = args.includes('-t') || args.includes('--total');
  let unit: 'b' | 'k' | 'm' | 'g' = 'k';
  if (args.includes('-b') || args.includes('--bytes')) unit = 'b';
  else if (args.includes('-m') || args.includes('--mega') || args.includes('--mebi')) unit = 'm';
  else if (args.includes('-g') || args.includes('--giga') || args.includes('--gibi')) unit = 'g';
  return memory.toFree(human, wide, unit, total);
}

