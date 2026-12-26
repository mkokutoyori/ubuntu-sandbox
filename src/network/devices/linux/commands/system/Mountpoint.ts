import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';

const NOT_A_MOUNTPOINT = 32;
const LONG: readonly LongOption[] = [
  { name: 'quiet', letter: 'q', takesArgument: false }, { name: 'nofollow', letter: 'N', takesArgument: false }, { name: 'fs-devno', letter: 'd', takesArgument: false },
  { name: 'devno', letter: 'x', takesArgument: false }, { name: 'help', letter: 'h', takesArgument: false }, { name: 'version', letter: 'V', takesArgument: false },
];
const TRY_HELP = "Try 'mountpoint --help' for more information.\n";
const HELP = [
  '', 'Usage:', ' mountpoint [-qd] /path/to/directory', ' mountpoint -x /dev/device', '', 'Check whether a directory or file is a mountpoint.', '', 'Options:',
  " -q, --quiet        quiet mode - don't print anything", '     --nofollow     do not follow symlink', ' -d, --fs-devno     print maj:min device number of the filesystem',
  ' -x, --devno        print maj:min device number of the block device', '', ' -h, --help         display this help', ' -V, --version      display version', '', 'For more details see mountpoint(1).',
].join('\n');

interface Answer { output: string; stderr?: string; exitCode: number }

function mountpoint({ executor }: LinuxCommandContext, args: string[]): Answer {
  const chosen = new Set<string>();
  const operands: string[] = [];
  for (const item of shortOptions(args, 'qdxhV', LONG)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return { output: '', stderr: `${getoptDiagnostic('mountpoint', item)}\n${TRY_HELP}`, exitCode: 1 };
    if (item.letter === 'h') return { output: HELP, exitCode: 0 };
    if (item.letter === 'V') return { output: 'mountpoint from util-linux 2.37.2', exitCode: 0 };
    chosen.add(item.letter);
  }
  if (operands.length !== 1) return { output: '', stderr: `mountpoint: bad usage\n${TRY_HELP}`, exitCode: 1 };
  if (chosen.has('N') && chosen.has('x')) return { output: '', stderr: 'mountpoint: --devno and --nofollow are mutually exclusive\n', exitCode: 1 };
  const quiet = chosen.has('q');
  const [path] = operands;
  const { vfs, mountTable } = executor;
  const absolute = vfs.normalizePath(path, executor.getCwd());
  const link = vfs.resolveInode(absolute, false);
  const inode = chosen.has('N') ? link : vfs.resolveInode(absolute);
  if (inode === null) return { output: '', exitCode: 1, ...(quiet ? {} : { stderr: `mountpoint: ${path}: No such file or directory\n` }) };
  if (chosen.has('x')) {
    if (inode.type === 'blockdev' && inode.rdev !== undefined) return { output: `${inode.rdev.major}:${inode.rdev.minor}`, exitCode: 0 };
    return { output: '', exitCode: NOT_A_MOUNTPOINT, ...(quiet ? {} : { stderr: `mountpoint: ${path}: not a block device\n` }) };
  }
  const mount = chosen.has('N') && inode.type === 'symlink' ? undefined : mountTable.find(vfs.realpath(absolute) ?? absolute);
  if (!mount) return { output: quiet ? '' : `${path} is not a mountpoint`, exitCode: NOT_A_MOUNTPOINT };
  const { major, minor } = mountTable.deviceShownFor(mount);
  return { output: chosen.has('d') ? `${major}:${minor}` : quiet ? '' : `${path} is a mountpoint`, exitCode: 0 };
}

export const mountpointCommand: LinuxCommand = {
  name: 'mountpoint', package: 'util-linux', needsNetworkContext: true, ownsHelpOption: true, manSection: 1,
  usage: 'mountpoint [-d|-q] directory|file', help: 'see if a directory or file is a mountpoint',
  run: (ctx, args) => mountpoint(ctx, args).output, runWithStatusSync: mountpoint,
};
