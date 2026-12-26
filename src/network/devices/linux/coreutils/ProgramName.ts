const NAMES_ITSELF_AS_TYPED: ReadonlySet<string> = new Set([
  'arch', 'b2sum', 'base32', 'base64', 'basename', 'basenc', 'cat', 'chcon', 'chgrp', 'chmod', 'chown', 'chroot', 'cksum', 'comm', 'cp', 'csplit', 'cut', 'date', 'dd', 'df', 'dir', 'dircolors',
  'dirname', 'du', 'echo', 'env', 'expand', 'expr', 'factor', 'fmt', 'fold', 'groups', 'head', 'hostid', 'id', 'install', 'join', 'link', 'ln', 'logname', 'ls', 'md5sum', 'mkdir', 'mkfifo',
  'mknod', 'mktemp', 'mv', 'nice', 'nl', 'nohup', 'nproc', 'numfmt', 'od', 'paste', 'pathchk', 'pinky', 'pr', 'printenv', 'printf', 'ptx', 'pwd', 'readlink', 'realpath', 'rm', 'rmdir', 'runcon',
  'seq', 'sha1sum', 'sha224sum', 'sha256sum', 'sha384sum', 'sha512sum', 'shred', 'shuf', 'sleep', 'sort', 'split', 'stat', 'stdbuf', 'stty', 'sum', 'sync', 'tac', 'tail', 'tee', 'test',
  'timeout', 'touch', 'tr', 'truncate', 'tsort', 'tty', 'uname', 'unexpand', 'uniq', 'unlink', 'users', 'vdir', 'wc', 'who', 'whoami', 'yes',
  'cmp', 'diff', 'find', 'free', 'getent', 'grep', 'sed', 'strings', 'tar', 'xargs',
]);
const POINTS_TO_ITS_HELP_BY_BASE_NAME: ReadonlySet<string> = new Set(['grep']);

interface Diagnosed {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
  readonly interleaved?: string;
}

export const programOf = (typed: string): string => typed.slice(typed.lastIndexOf('/') + 1);

function renamedLine(line: string, program: string, typed: string): string {
  if (line.startsWith(`${program}: `)) return `${typed}${line.slice(program.length)}`;
  const pointsToHelp = !POINTS_TO_ITS_HELP_BY_BASE_NAME.has(program) && line === `Try '${program} --help' for more information.`;
  return pointsToHelp ? `Try '${typed} --help' for more information.` : line;
}

const renamed = (text: string, program: string, typed: string): string => text.split('\n').map((line) => renamedLine(line, program, typed)).join('\n');

function renamedAmongOutput(interleaved: string, stderr: string, program: string, typed: string): string {
  let shown = '';
  let cursor = 0;
  for (const line of stderr.split('\n')) {
    const at = line === '' ? -1 : interleaved.indexOf(line, cursor);
    if (at < 0) continue;
    shown += interleaved.slice(cursor, at) + renamedLine(line, program, typed);
    cursor = at + line.length;
  }
  return shown + interleaved.slice(cursor);
}

export function diagnosedAsTyped<T extends Diagnosed>(typed: string, result: T): T {
  const program = programOf(typed);
  if (program === typed || result.exitCode === 0 && (result.stderr ?? '') === '' || !NAMES_ITSELF_AS_TYPED.has(program)) return result;
  if (result.stderr === undefined) return { ...result, output: renamed(result.output, program, typed) };
  return {
    ...result,
    stderr: renamed(result.stderr, program, typed),
    ...(result.interleaved === undefined ? {} : { interleaved: renamedAmongOutput(result.interleaved, result.stderr, program, typed) }),
  };
}
