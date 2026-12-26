import { strerror } from '@/network/core/Errno';

interface StreamFailure {
  readonly text: string;
  readonly exitCode: number;
}

interface FailedCommand {
  readonly output: string;
  readonly stderr: string;
  readonly interleaved: string;
  readonly exitCode: number;
}

const BAD_DESCRIPTOR = 'Bad file descriptor';

interface Reader {
  readonly message: (reason: string, argv: readonly string[]) => string;
  readonly exitCode?: number;
  readonly onClose?: string;
  readonly silent?: boolean;
  readonly opensNull?: boolean;
  readonly afterOutput?: boolean;
  readonly shapeOnClose?: (output: string) => string;
}

const singleSpaced = (output: string): string => output.replace(/^ +/, '').replace(/ +/g, ' ');

const diffTrouble = (reason: string, argv: readonly string[]): string => {
  const other = argv.slice(1).find((word) => !word.startsWith('-'));
  return reason === BAD_DESCRIPTOR || other === undefined ? `diff: -: ${reason}` : `diff: -/${commandName(other)}: ${strerror('ENOENT')}`;
};

const GAWK_NAMES = ['awk', 'gawk', 'nawk'];
const DIGESTS = ['md5sum', 'sha1sum', 'sha224sum', 'sha256sum', 'sha384sum', 'sha512sum', 'b2sum'];
const DASH_NAMED = ['paste', 'fold', 'expand', 'unexpand', 'comm', 'split', 'cksum', 'sum'];

const READERS: ReadonlyMap<string, Reader> = new Map<string, Reader>([
  ['cat', { message: (reason) => `cat: -: ${reason}`, onClose: 'cat: closing standard input', afterOutput: true }],
  ['wc', { message: (reason) => `wc: 'standard input': ${reason}`, onClose: 'wc: -', shapeOnClose: singleSpaced }],
  ['head', { message: (reason) => `head: error reading 'standard input': ${reason}`, onClose: 'head: -' }],
  ['tail', {
    message: (reason) => `tail: ${reason === BAD_DESCRIPTOR ? 'cannot fstat' : 'error reading'} 'standard input': ${reason}`, onClose: 'tail: -',
  }],
  ['sort', { message: (reason) => `sort: ${reason === BAD_DESCRIPTOR ? 'stat' : 'read'} failed: -: ${reason}`, exitCode: 2 }],
  ['grep', { message: (reason) => `grep: (standard input): ${reason}`, exitCode: 2 }],
  ['sed', { message: (reason) => `sed: read error on stdin: ${reason}`, exitCode: 4 }],
  ...GAWK_NAMES.map((name): [string, Reader] => [name, { message: () => `${name}: warning: command line argument \`-' is a directory: skipped`, exitCode: 0, opensNull: true }]),
  ['tr', { message: (reason) => `tr: read error: ${reason}` }],
  ['cut', { message: (reason) => `cut: -: ${reason}`, onClose: 'cut: -' }],
  ['uniq', { message: (reason) => `uniq: error reading '-': ${reason}` }],
  ['base64', { message: (reason) => `base64: read error: ${reason}` }],
  ['od', { message: (reason) => `od: 'standard input': ${reason}`, onClose: 'od: standard input' }],
  ['nl', { message: (reason) => `nl: -: ${reason}`, onClose: 'nl: -' }],
  ['tac', { message: (reason) => `tac: 'standard input': read error: ${reason === BAD_DESCRIPTOR ? reason : 'Invalid argument'}`, onClose: 'tac: -' }],
  ['bash', { message: (reason) => `bash: error reading input file: ${reason}`, exitCode: 2 }],
  ['tee', { message: (reason) => `tee: read error: ${reason}`, onClose: 'tee: standard input' }],
  ['shuf', { message: (reason) => `shuf: read error: ${reason}`, silent: true }],
  ['gzip', { message: (reason) => `gzip: stdin: ${reason}`, silent: true }],
  ['diff', { message: diffTrouble, exitCode: 2, silent: true }],
  ['cmp', { message: (reason) => `cmp: -: ${reason}`, exitCode: 2, silent: true }],
  ['dd', { message: (reason) => `dd: error reading 'standard input': ${reason}`, onClose: "dd: closing input file 'standard input'", shapeOnClose: () => '' }],
  ['fmt', { message: () => 'fmt: read error', silent: true }],
  ['xargs', { message: (reason) => `xargs: error closing file${reason === BAD_DESCRIPTOR ? `: ${reason}` : ''}`, silent: true }],
  ...DIGESTS.map((name): [string, Reader] => [name, { message: (reason) => `${name}: -: ${reason}`, onClose: `${name}: standard input`, silent: true }]),
  ...DASH_NAMED.map((name): [string, Reader] => [name, { message: (reason) => `${name}: -: ${reason}`, onClose: `${name}: -`, silent: true }]),
]);

const CLOSED_OUTPUT: ReadonlyMap<string, StreamFailure> = new Map([
  ['ls', { text: `ls: write error: ${BAD_DESCRIPTOR}`, exitCode: 2 }],
  ['grep', { text: `grep: write error: ${BAD_DESCRIPTOR}`, exitCode: 2 }],
  ['cat', { text: `cat: standard output: ${BAD_DESCRIPTOR}`, exitCode: 1 }],
  ['sed', { text: `sed: couldn't close stdout: ${BAD_DESCRIPTOR}`, exitCode: 4 }],
  ['sort', { text: `sort: fflush failed: 'standard output': ${BAD_DESCRIPTOR}\nsort: write error`, exitCode: 2 }],
]);

export function commandName(command: string): string {
  return command.slice(command.lastIndexOf('/') + 1);
}

export function unreadableInput(argv: readonly string[], reason: string, ran: { readonly output: string; readonly stderr?: string }): FailedCommand | null {
  const name = commandName(argv[0]);
  const reader = READERS.get(name);
  if (reader === undefined || (reason === BAD_DESCRIPTOR && (name === 'bash' || reader.opensNull === true))) return null;
  const closed = reason === BAD_DESCRIPTOR;
  const message = `${reader.message(reason, argv)}\n`;
  const closing = closed && reader.onClose !== undefined ? `${reader.onClose}: ${BAD_DESCRIPTOR}\n` : '';
  const output = reader.silent === true ? '' : closed && reader.shapeOnClose !== undefined ? reader.shapeOnClose(ran.output) : ran.output;
  const others = reader.silent === true || output !== ran.output ? '' : ran.stderr ?? '';
  return {
    output, stderr: message + closing + others, exitCode: reader.exitCode ?? 1,
    interleaved: (reader.afterOutput === true ? output + message : message + output) + closing + others,
  };
}

export function closedOutput(command: string, builtin: boolean): StreamFailure | null {
  const name = commandName(command);
  if (READERS.get(name)?.opensNull === true) return null;
  return CLOSED_OUTPUT.get(name) ?? { text: `${builtin ? 'bash: ' : ''}${name}: write error: ${BAD_DESCRIPTOR}`, exitCode: 1 };
}

export { BAD_DESCRIPTOR };
