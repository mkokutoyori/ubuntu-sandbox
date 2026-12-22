export interface StandardOutputFailure {
  readonly text: string;
  readonly status: number;
}

type Wording = (command: string, reason: string) => string;

const writeError: Wording = (command, reason) => `${command}: write error: ${reason}`;
const bareWriteError: Wording = (command) => `${command}: write error`;
const errorWriting: Wording = (command, reason) => `${command}: error writing 'standard output': ${reason}`;

const WORDINGS: ReadonlyMap<string, Wording> = new Map<string, Wording>([
  ['head', errorWriting], ['tail', errorWriting],
  ...['wc', 'du', 'free', 'md5sum', 'sha1sum', 'sha224sum', 'sha256sum', 'sha384sum', 'sha512sum', 'b2sum'].map((name) => [name, bareWriteError] as const),
  ['sed', (_, reason) => `sed: couldn't flush stdout: ${reason}`],
  ['sort', (_, reason) => `sort: fflush failed: 'standard output': ${reason}\nsort: write error`],
  ['find', (_, reason) => `find: 'standard output': ${reason}\nfind: write error`],
  ['diff', (_, reason) => `diff: standard output: ${reason}`],
  ['tar', (_, reason) => `tar: -: Cannot write: ${reason}\ntar: Error is not recoverable: exiting now`],
  ['gzip', (_, reason) => `\ngzip: stdout: ${reason}`],
  ['yes', (_, reason) => `yes: standard output: ${reason}`],
  ['dpkg', (_, reason) => `dpkg-query: error: error writing to '<standard output>': ${reason}`],
]);

const STATUSES: ReadonlyMap<string, number> = new Map([
  ['ls', 2], ['dir', 2], ['vdir', 2], ['grep', 2], ['egrep', 2], ['fgrep', 2], ['sort', 2], ['diff', 2], ['tar', 2], ['printenv', 2], ['dpkg', 2],
  ['expr', 3], ['sed', 4], ['env', 125],
]);

export function standardOutputFailure(command: string, reason: string): StandardOutputFailure {
  return { text: (WORDINGS.get(command) ?? writeError)(command, reason), status: STATUSES.get(command) ?? 1 };
}
