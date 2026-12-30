import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import { PSEUDO_FSTYPES } from '../../LinuxSystemCommands';
import { sizeToHumanString } from '../UtilLinuxSize';
import { parseFallocateSize } from './Fallocate';

const MOUNT_FAILED = 32;
const TRY_HELP = "Try 'fstrim --help' for more information.";
const VERSION = 'fstrim from util-linux 2.37.2';
const QUIET_UNSUPPORTED = 'Q';
const MOUNT_INFORMATION = '/proc/self/mountinfo';
const DISCARDING_FILESYSTEMS = new Set(['ext3', 'ext4', 'xfs', 'btrfs', 'f2fs', 'vfat']);

const USAGE = `
Usage:
 fstrim [options] <mount point>

Discard unused blocks on a mounted filesystem.

Options:
 -a, --all                trim mounted filesystems
 -A, --fstab              trim filesystems from /etc/fstab
 -I, --listed-in <list>   trim filesystems listed in specified files
 -o, --offset <num>       the offset in bytes to start discarding from
 -l, --length <num>       the number of bytes to discard
 -m, --minimum <num>      the minimum extent length to discard
 -v, --verbose            print number of discarded bytes
     --quiet-unsupported  suppress error messages if trim unsupported
 -n, --dry-run            does everything, but trim

 -h, --help               display this help
 -V, --version            display version

Arguments:
 <num> arguments may be followed by the suffixes for
   GiB, TiB, PiB, EiB, ZiB, and YiB (the "iB" is optional)

For more details see fstrim(8).`;

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'all', letter: 'a', takesArgument: false }, { name: 'fstab', letter: 'A', takesArgument: false }, { name: 'help', letter: 'h', takesArgument: false },
  { name: 'listed-in', letter: 'I', takesArgument: true }, { name: 'version', letter: 'V', takesArgument: false }, { name: 'offset', letter: 'o', takesArgument: true },
  { name: 'length', letter: 'l', takesArgument: true }, { name: 'minimum', letter: 'm', takesArgument: true }, { name: 'verbose', letter: 'v', takesArgument: false },
  { name: 'quiet-unsupported', letter: QUIET_UNSUPPORTED, takesArgument: false }, { name: 'dry-run', letter: 'n', takesArgument: false },
];

const SIZE_NAMES: Readonly<Record<string, string>> = { l: 'length', o: 'offset', m: 'minimum extent length' };
const EXCLUSIVE: Readonly<Record<string, string>> = { a: '--all', A: '--fstab', I: '--listed-in' };

interface Result {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

interface Trim {
  readonly verbose: boolean;
  readonly quietUnsupported: boolean;
  readonly dryRun: boolean;
  readonly offset: number;
  readonly length: number;
}

interface Filesystem {
  readonly target: string;
  readonly source: string;
}

const failure = (message: string, exitCode = 1): Result => ({ output: '', stderr: message, exitCode });

class Trimmer {
  readonly lines: string[] = [];
  readonly errors: string[] = [];

  constructor(private readonly ctx: LinuxCommandContext, private readonly request: Trim) {}

  trim(target: string, device: string | null): 'done' | 'unsupported' {
    const { vfs, mountTable } = this.ctx.executor;
    const path = vfs.realpath(target, '/') ?? target;
    const mount = mountTable.resolve(path);
    const suffix = device === null ? '' : ` on ${device}`;
    if (this.request.dryRun) {
      this.lines.push(`${target}: 0 B (dry run) trimmed${suffix}`);
      return 'done';
    }
    if (mount === undefined || !DISCARDING_FILESYSTEMS.has(mount.fstype)) return 'unsupported';
    const discarded = Math.min(Math.max(0, vfs.freeBytes(path) - this.request.offset), this.request.length);
    if (this.request.verbose) this.lines.push(`${target}: ${sizeToHumanString(discarded, { spaced: true, suffix: 'three-letter' })} (${discarded} bytes) trimmed${suffix}`);
    return 'done';
  }

  result(exitCode: number): Result {
    return { output: this.lines.join('\n'), exitCode, ...(this.errors.length === 0 ? {} : { stderr: this.errors.join('\n') }) };
  }
}

function filesystemsIn(ctx: LinuxCommandContext, file: string): Filesystem[] | null {
  const { vfs, mountTable } = ctx.executor;
  const mounted = mountTable.list().filter((entry) => !PSEUDO_FSTYPES.has(entry.fstype) && entry.source.startsWith('/') && !entry.isBind);
  if (file === MOUNT_INFORMATION) return mounted.map(({ target, source }) => ({ target, source }));
  const text = vfs.readFile(file);
  if (text === null) return null;
  const targets = text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#')).map((line) => line.split(/\s+/)[1]);
  if (targets.length === 0) return null;
  return mounted.filter((entry) => targets.includes(entry.target) || entry.target === '/').map(({ target, source }) => ({ target, source }));
}

function trimAll(ctx: LinuxCommandContext, trimmer: Trimmer, request: Trim, tables: string): Result {
  const { vfs, mountTable } = ctx.executor;
  for (const file of tables.split(':')) {
    const listed = filesystemsIn(ctx, file);
    if (listed === null) continue;
    const seen = new Set<string>();
    for (const { target, source } of [...listed].reverse()) {
      if (seen.has(source) || !mountTable.has(target) || vfs.isReadOnly(target)) continue;
      seen.add(source);
      if (trimmer.trim(target, source) === 'unsupported' && !request.quietUnsupported) trimmer.errors.push(`fstrim: ${target}: the discard operation is not supported`);
    }
    return trimmer.result(0);
  }
  return trimmer.result(MOUNT_FAILED);
}

function runFstrim(ctx: LinuxCommandContext, args: string[]): Result {
  let tables: string | null = null;
  let chosen: string | null = null;
  const flags = new Set<string>();
  const sizes: Record<string, number> = { o: 0, l: Number.MAX_SAFE_INTEGER, m: 0 };
  const operands: string[] = [];
  for (const item of shortOptions(args, 'AahI:l:m:no:Vv', LONG_OPTIONS)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return failure(`${getoptDiagnostic('fstrim', item)}\n${TRY_HELP}`);
    const { letter } = item;
    if (letter in EXCLUSIVE) {
      if (chosen !== null && chosen !== letter) return failure('fstrim: mutually exclusive arguments: --fstab --listed-in --all');
      chosen = letter;
      tables = letter === 'I' ? item.argument ?? '' : letter === 'A' ? '/etc/fstab' : MOUNT_INFORMATION;
    } else if (letter in SIZE_NAMES) {
      const size = parseFallocateSize(item.argument ?? '');
      if (size === null) return failure(`fstrim: failed to parse ${SIZE_NAMES[letter]}: '${item.argument}'`);
      sizes[letter] = size;
    } else if (letter === 'h') return { output: USAGE, exitCode: 0 };
    else if (letter === 'V') return { output: VERSION, exitCode: 0 };
    else flags.add(letter);
  }
  if (tables === null && operands.length === 0) return failure('fstrim: no mountpoint specified');
  if (operands.length > (tables === null ? 1 : 0)) return failure(`fstrim: unexpected number of arguments\n${TRY_HELP}`);
  const request: Trim = { verbose: flags.has('v'), quietUnsupported: flags.has(QUIET_UNSUPPORTED), dryRun: flags.has('n'), offset: sizes.o, length: sizes.l };
  const trimmer = new Trimmer(ctx, request);
  if (tables !== null) return ctx.executor.userMgr.currentUid === 0 ? trimAll(ctx, trimmer, request, tables) : trimmer.result(0);
  const [target] = operands;
  const path = ctx.executor.vfs.normalizePath(target, ctx.executor.getCwd());
  const type = ctx.executor.vfs.getType(path);
  if (type === null) return failure(`fstrim: stat of ${target} failed: ${ctx.executor.vfs.absenceOf(path)}`);
  if (type !== 'directory') return failure(`fstrim: ${target}: not a directory`);
  if (ctx.executor.userMgr.currentUid !== 0) return failure(`fstrim: ${target}: FITRIM ioctl failed: Operation not permitted`);
  if (trimmer.trim(path, null) === 'done') return trimmer.result(0);
  if (request.quietUnsupported) return trimmer.result(0);
  return failure(`fstrim: ${target}: the discard operation is not supported`);
}

export const fstrimCommand: LinuxCommand = {
  name: 'fstrim',
  package: 'util-linux',
  binaryPath: '/sbin/fstrim',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'fstrim [options] <mount point>',
  help: 'Discard unused blocks on a mounted filesystem.',
  run: (ctx, args) => runFstrim(ctx, args).output,
  runWithStatusSync: (ctx, args) => runFstrim(ctx, args),
};
