import { errnoNumber, strerror, type Errno } from '@/network/core/Errno';
import type { DiskPartition } from '@/network/devices/host/hardware/StorageDevice';
import { partitionUuid } from '@/network/devices/host/hardware/partitionUuid';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import type { VfsPath } from '../../VfsPath';
import { formatLocalTime, parseDateSpec } from '../../system/SystemInfo';
import { EXT_FILESYSTEMS, settingsOf } from '../../ext4/Ext4Volumes';
import {
  geometryOf, groupLines, groupTableLines, journalLines, superblockLines,
  type ErrorsBehavior, type SuperblockFacts, type SuperblockNames,
} from '../../ext4/Superblock';

const RELEASE = '1.46.5 (30-Dec-2021)';
const LONGEST_LABEL = 16;
const MOST_MOUNTS = 16000;
const BAD_MAGIC = 'Bad magic number in super-block';
const BAD_MAGIC_STATUS = 19;
const SHORT_READ = 'Attempt to read block from filesystem resulted in short read';
const SHORT_READ_STATUS = 36;
const SUPERBLOCK_END = 2048;
const NO_SUPERBLOCK = "Couldn't find valid filesystem superblock.\n";
const ERRORS: Readonly<Record<string, ErrorsBehavior>> = { continue: 1, 'remount-ro': 2, panic: 3 };

interface Result { output: string; stderr?: string; interleaved?: string; exitCode: number }

type Opened = { readonly partition: DiskPartition; readonly facts: SuperblockFacts } | { readonly refusal: string; readonly status: number };

const createdMsOf = (ctx: LinuxCommandContext): number => ctx.executor.vfs.resolveInode('/usr')?.mtime ?? 0;

function openErrno(path: VfsPath): Errno | null {
  if (!path.exists()) return path.absenceErrno();
  if (path.isDirectory()) return 'EISDIR';
  return path.canRead() ? null : 'EACCES';
}

const untuned = (program: string, device: string, refusal: string): string =>
  `${program}: ${refusal} while trying to open ${device}\n${refusal === BAD_MAGIC ? '' : NO_SUPERBLOCK}`;

function openVolume(ctx: LinuxCommandContext, device: string): Opened {
  const { executor } = ctx;
  const partitions = executor.hardware.storage.flatMap((disk) => disk.partitions);
  const tag = /^(LABEL|UUID)=(.*)$/.exec(device);
  const path = tag === null ? executor.vfs.normalizePath(device, executor.getCwd()) : '';
  const partition = partitions.find((part) => (tag === null ? `/dev/${part.name}` === path : tag[1] === 'LABEL' ? part.label === tag[2] : partitionUuid(part) === tag[2]));
  const errno = openErrno(executor.pathAsCurrentUser(partition === undefined ? path : `/dev/${partition.name}`));
  if (errno !== null) return { refusal: strerror(errno), status: errnoNumber(errno) };
  if (partition === undefined && executor.vfs.resolveInode(path)!.size < SUPERBLOCK_END) return { refusal: SHORT_READ, status: SHORT_READ_STATUS };
  if (partition === undefined || !EXT_FILESYSTEMS.has(partition.fsType)) return { refusal: BAD_MAGIC, status: BAD_MAGIC_STATUS };
  const nowMs = executor.serviceMgr.nowUsec() / 1000;
  const createdMs = createdMsOf(ctx);
  const mount = executor.mountTable.list().find((entry) => entry.source === `/dev/${partition.name}` && !entry.isBind)?.target ?? '';
  const isRoot = mount === '/';
  return {
    partition,
    facts: {
      sizeBytes: partition.sizeBytes, uuid: partitionUuid(partition), label: partition.label, lastMountedOn: mount, createdMs,
      freeBytes: isRoot ? executor.vfs.freeBytes('/') : partition.sizeBytes - (mount === '' ? 0 : executor.vfs.bytesUnder(mount)),
      usedInodes: isRoot ? executor.vfs.usedInodes() : 11,
      mountedMs: executor.lifecycle.bootedAt()?.getTime() ?? createdMs, writtenMs: nowMs, settings: settingsOf(partition, createdMs),
    },
  };
}

function namesOf(ctx: LinuxCommandContext): SuperblockNames {
  const { userMgr, serviceMgr } = ctx.executor;
  return {
    user: (uid) => userMgr.getAllUsers().find((account) => account.uid === uid)?.username ?? null,
    group: (gid) => userMgr.getGroupByGid(gid)?.name ?? null,
    ctime: (ms) => formatLocalTime('%c', ms, serviceMgr.zone()),
  };
}

const DUMPE2FS_USAGE = 'Usage: dumpe2fs [-bfghimxV] [-o superblock=<num>] [-o blocksize=<num>] device\n';

const bannerFirst = (stderr: string, output: string, exitCode: number): Result => ({ output, stderr, interleaved: stderr + output, exitCode });

function runDumpe2fs(ctx: LinuxCommandContext, args: string[]): Result {
  const banner = `dumpe2fs ${RELEASE}\n`;
  const chosen = new Set<string>();
  const operands: string[] = [];
  for (const item of shortOptions(args, 'bfghimxVo:', [])) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return { output: '', stderr: `${banner}${getoptDiagnostic('dumpe2fs', item)}\n${DUMPE2FS_USAGE}`, exitCode: 1 };
    if (item.letter === 'V') return { output: '', stderr: `${banner}\tUsing EXT2FS Library version 1.46.5\n`, exitCode: 0 };
    chosen.add(item.letter);
  }
  if (operands.length !== 1) return { output: '', stderr: banner + DUMPE2FS_USAGE, exitCode: 1 };
  const opened = openVolume(ctx, operands[0]);
  if ('refusal' in opened) return bannerFirst(`${banner}dumpe2fs: ${opened.refusal} while trying to open ${operands[0]}\n`, NO_SUPERBLOCK, opened.status);
  if (chosen.has('m')) return { output: '', stderr: `${banner}dumpe2fs: MMP feature not enabled.\n`, exitCode: 2 };
  const { facts } = opened;
  const lines = chosen.has('b') ? [] : chosen.has('g') ? ['', ...groupTableLines(facts)]
    : [...superblockLines(facts, namesOf(ctx)), ...journalLines(facts), ...(chosen.has('h') ? [''] : ['', ...groupLines(facts)])];
  return bannerFirst(banner, lines.length === 0 ? '' : `${lines.join('\n')}\n`, 0);
}

const TUNE2FS_USAGE = [
  'Usage: tune2fs [-c max_mounts_count] [-e errors_behavior] [-f] [-g group]', '\t[-i interval[d|m|w]] [-j] [-J journal_options] [-l]',
  '\t[-m reserved_blocks_percent] [-o [^]mount_options[,...]]', '\t[-r reserved_blocks_count] [-u user] [-C mount_count]',
  '\t[-L volume_label] [-M last_mounted_dir]', '\t[-O [^]feature[,...]] [-Q quota_options]', '\t[-E extended-option[,...]] [-T last_check_time] [-U UUID]',
  '\t[-I new_inode_size] [-z undo_file] device', '',
].join('\n');

const INTERVAL_UNITS: Readonly<Record<string, number>> = { s: 1, '': 86400, d: 86400, w: 7 * 86400, m: 30 * 86400 };
const UNTUNED = new Set(['E', 'I', 'J', 'M', 'O', 'Q', 'U', 'j', 'o', 's', 'z']);

type Change = (opened: Extract<Opened, { partition: DiskPartition }>) => string;

function changeOf(ctx: LinuxCommandContext, letter: string, value: string): Change | string {
  const { userMgr, serviceMgr } = ctx.executor;
  const number = (): number | null => (/^\d+$/.test(value) ? Number(value) : null);
  switch (letter) {
    case 'c': {
      const count = value === 'random' ? 20 + Math.floor(Math.random() * 20) : /^-?\d+$/.test(value) ? Number(value) : null;
      if (count === null || Math.abs(count) > MOST_MOUNTS) return `bad mounts count - ${value}`;
      return ({ facts }) => `Setting maximal mount count to ${facts.settings.maximumMountCount = count === 0 ? -1 : count}`;
    }
    case 'C': {
      const count = number();
      if (count === null || count > MOST_MOUNTS) return `bad mounts count - ${value}`;
      return ({ facts }) => `Setting current mount count to ${facts.settings.mountCount = count}`;
    }
    case 'e': {
      const behavior = ERRORS[value];
      if (behavior === undefined) return `bad error behavior - ${value}`;
      return ({ facts }) => `Setting error behavior to ${facts.settings.errors = behavior}`;
    }
    case 'g': {
      const gid = number() ?? userMgr.getGroup(value)?.gid;
      if (gid === undefined) return `bad gid/group name - ${value}`;
      return ({ facts }) => `Setting reserved blocks gid to ${facts.settings.reservedGid = gid}`;
    }
    case 'u': {
      const uid = number() ?? userMgr.getUser(value)?.uid;
      if (uid === undefined) return `bad uid/user name - ${value}`;
      return ({ facts }) => `Setting reserved blocks uid to ${facts.settings.reservedUid = uid}`;
    }
    case 'i': {
      const match = /^(\d+)([sdwm]?)$/i.exec(value);
      if (match === null) return `bad interval - ${value}`;
      const seconds = Number(match[1]) * INTERVAL_UNITS[match[2].toLowerCase()];
      return ({ facts }) => `Setting interval between checks to ${facts.settings.intervalSeconds = seconds} seconds`;
    }
    case 'm': {
      const ratio = /^\d+(\.\d*)?$/.test(value) ? Number(value) : null;
      if (ratio === null || ratio > 50) return `bad reserved block ratio - ${value}`;
      return ({ facts }) => {
        facts.settings.reservedBlocks = Math.floor((geometryOf(facts.sizeBytes).blocks * ratio) / 100);
        return `Setting reserved blocks percentage to ${ratio}% (${facts.settings.reservedBlocks} blocks)`;
      };
    }
    case 'r': {
      const count = number();
      if (count === null) return `bad reserved blocks count - ${value}`;
      return ({ facts }) => `Setting reserved blocks count to ${facts.settings.reservedBlocks = count}`;
    }
    case 'T': {
      const stamp = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?$/.exec(value);
      const nowMs = serviceMgr.nowUsec() / 1000;
      const at = value === 'now' ? nowMs
        : stamp === null ? null : parseDateSpec(`${stamp[1]}-${stamp[2]}-${stamp[3]} ${stamp[4] ?? '00'}:${stamp[5] ?? '00'}:${stamp[6] ?? '00'}`, nowMs, serviceMgr.zone())?.getTime() ?? null;
      if (at === null) return `Couldn't parse date/time specifier: ${value}`;
      return ({ facts }) => {
        facts.settings.lastCheckedMs = at;
        return `Setting time filesystem last checked to ${namesOf(ctx).ctime(at)}\n`;
      };
    }
    default: return ({ partition }) => { partition.label = value.slice(0, LONGEST_LABEL); return ''; };
  }
}

function runTune2fs(ctx: LinuxCommandContext, args: string[]): Result {
  const banner = `tune2fs ${RELEASE}\n`;
  const refuse = (message: string): Result => ({ output: banner, stderr: message, exitCode: 1 });
  const changes: Change[] = [];
  const operands: string[] = [];
  let lists = false;
  let label: string | null = null;
  let reserved: number | null = null;
  for (const item of shortOptions(args, 'c:e:fg:i:jlm:o:r:s:u:C:E:I:J:L:M:O:T:U:z:Q:', [])) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return refuse(`${getoptDiagnostic('tune2fs', item)}\n${TUNE2FS_USAGE}`);
    const value = item.argument ?? '';
    if (item.letter === 'l') { lists = true; continue; }
    if (item.letter === 'f') continue;
    if (UNTUNED.has(item.letter)) return refuse(`tune2fs: the simulated volume cannot be changed with -${item.letter}\n`);
    const change = changeOf(ctx, item.letter, value);
    if (typeof change === 'string') return refuse(`tune2fs: ${change}\n${TUNE2FS_USAGE}`);
    if (item.letter === 'L') label = value;
    if (item.letter === 'r') reserved = Number(value);
    changes.push(change);
  }
  if (operands.length !== 1 || (changes.length === 0 && !lists)) return refuse(TUNE2FS_USAGE);
  const opened = openVolume(ctx, operands[0]);
  if ('refusal' in opened) return { output: banner, stderr: untuned('tune2fs', operands[0], opened.refusal), exitCode: 1 };
  if (reserved !== null && reserved > geometryOf(opened.facts.sizeBytes).blocks / 2) return refuse(`tune2fs: reserved blocks count is too big (${reserved})\n`);
  const lines = changes.map((change) => change(opened)).filter((line) => line !== '');
  if (lists) lines.push(...superblockLines(opened.facts, namesOf(ctx)));
  const warning = label !== null && label.length > LONGEST_LABEL ? 'Warning: label too long, truncating.\n' : undefined;
  return { output: `${[banner.trimEnd(), ...lines].join('\n')}\n`, exitCode: 0, ...(warning === undefined ? {} : { stderr: warning }) };
}

function runE2label(ctx: LinuxCommandContext, args: string[]): Result {
  if (args.length < 1 || args.length > 2) return { output: '', stderr: 'Usage: e2label device [newlabel]\n', exitCode: 1 };
  const opened = openVolume(ctx, args[0]);
  if ('refusal' in opened) return { output: '', stderr: untuned('e2label', args[0], opened.refusal), exitCode: 1 };
  if (args.length === 1) return { output: `${opened.partition.label}\n`, exitCode: 0 };
  opened.partition.label = args[1].slice(0, LONGEST_LABEL);
  return { output: '', exitCode: 0, ...(args[1].length > LONGEST_LABEL ? { stderr: 'Warning: label too long, truncating.\n' } : {}) };
}

const tool = (name: string, usage: string, help: string, run: (ctx: LinuxCommandContext, args: string[]) => Result): LinuxCommand => ({
  name, package: 'e2fsprogs', needsNetworkContext: true, ownsHelpOption: true, manSection: 8, usage, help,
  run: (ctx, args) => run(ctx, args).output, runWithStatusSync: run,
});

export const dumpe2fsCommand = tool('dumpe2fs', 'dumpe2fs [-bfghimxV] device', 'dump ext2/ext3/ext4 filesystem information', runDumpe2fs);
export const tune2fsCommand = tool('tune2fs', 'tune2fs [-l] [-c max-mount-counts] [-i interval] device', 'adjust tunable filesystem parameters on ext2/ext3/ext4 filesystems', runTune2fs);
export const e2labelCommand = tool('e2label', 'e2label device [volume-label]', 'Change the label on an ext2/ext3/ext4 filesystem', runE2label);
