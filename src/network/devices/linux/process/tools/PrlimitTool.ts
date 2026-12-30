import { smartTable, type SmartColumn } from '../../commands/Smartcols';
import type { LongOption } from '../../commands/Getopt';
import { RLIM_INFINITY, rlimitOf, setRlimit, type Rlimit, type RlimitResource } from '../../limits/ResourceLimits';
import { flagOption, HELP_AND_VERSION, ProcessTool, valuedOption, type ProcessToolHost, type ToolOutcome } from './ProcessTool';

interface LimitDescription {
  readonly name: string;
  readonly letter: string;
  readonly long: string;
  readonly help: string;
  readonly unit: string;
}

const DESCRIPTIONS: readonly LimitDescription[] = [
  { name: 'AS', letter: 'v', long: 'as', help: 'address space limit', unit: 'bytes' },
  { name: 'CORE', letter: 'c', long: 'core', help: 'max core file size', unit: 'bytes' },
  { name: 'CPU', letter: 't', long: 'cpu', help: 'CPU time', unit: 'seconds' },
  { name: 'DATA', letter: 'd', long: 'data', help: 'max data size', unit: 'bytes' },
  { name: 'FSIZE', letter: 'f', long: 'fsize', help: 'max file size', unit: 'bytes' },
  { name: 'LOCKS', letter: 'x', long: 'locks', help: 'max number of file locks held', unit: 'locks' },
  { name: 'MEMLOCK', letter: 'l', long: 'memlock', help: 'max locked-in-memory address space', unit: 'bytes' },
  { name: 'MSGQUEUE', letter: 'q', long: 'msgqueue', help: 'max bytes in POSIX mqueues', unit: 'bytes' },
  { name: 'NICE', letter: 'e', long: 'nice', help: 'max nice prio allowed to raise', unit: '' },
  { name: 'NOFILE', letter: 'n', long: 'nofile', help: 'max number of open files', unit: 'files' },
  { name: 'NPROC', letter: 'u', long: 'nproc', help: 'max number of processes', unit: 'processes' },
  { name: 'RSS', letter: 'm', long: 'rss', help: 'max resident set size', unit: 'bytes' },
  { name: 'RTPRIO', letter: 'r', long: 'rtprio', help: 'max real-time priority', unit: '' },
  { name: 'RTTIME', letter: 'y', long: 'rttime', help: 'timeout for real-time tasks', unit: 'microsecs' },
  { name: 'SIGPENDING', letter: 'i', long: 'sigpending', help: 'max number of pending signals', unit: 'signals' },
  { name: 'STACK', letter: 's', long: 'stack', help: 'max stack size', unit: 'bytes' },
];

interface LimitRequest {
  readonly description: LimitDescription;
  readonly wanted: { readonly soft: number | null; readonly hard: number | null } | null;
}

interface LimitRow {
  readonly description: LimitDescription;
  readonly limit: Rlimit;
}

const UNLIMITED = 'unlimited';
const RLIM_MAX = 2n ** 64n - 1n;
const shown = (value: number): string => (value === RLIM_INFINITY ? UNLIMITED : String(value));

const COLUMNS: ReadonlyArray<SmartColumn & { readonly value: (row: LimitRow) => string }> = [
  { name: 'DESCRIPTION', value: ({ description }) => description.help },
  { name: 'RESOURCE', value: ({ description }) => description.name },
  { name: 'SOFT', right: true, value: ({ limit }) => shown(limit.soft) },
  { name: 'HARD', right: true, value: ({ limit }) => shown(limit.hard) },
  { name: 'UNITS', value: ({ description }) => description.unit },
];
const DEFAULT_COLUMNS = [COLUMNS[1], COLUMNS[0], ...COLUMNS.slice(2)];

const RAW = 'R';
const NO_HEADINGS = 'N';
const VERBOSE = 'B';
const LONG_OPTIONS: readonly LongOption[] = [
  valuedOption('pid', 'p'), valuedOption('output', 'o'),
  ...DESCRIPTIONS.map(({ long, letter }) => ({ name: long, letter, takesArgument: false, optionalArgument: true })),
  ...HELP_AND_VERSION, flagOption('noheadings', NO_HEADINGS), flagOption('raw', RAW), flagOption('verbose', VERBOSE),
];

const USAGE = `
Usage:
 prlimit [options] [-p PID]
 prlimit [options] COMMAND

Show or change the resource limits of a process.

General Options:
 -p, --pid <pid>        process id
 -o, --output <list>    define which output columns to use
     --noheadings       don't print headings
     --raw              use the raw output format
     --verbose          verbose output
 -h, --help             display this help
 -V, --version          display version

Resources Options:
 -c, --core             maximum size of core files created
 -d, --data             maximum size of a process's data segment
 -e, --nice             maximum nice priority allowed to raise
 -f, --fsize            maximum size of files written by the process
 -i, --sigpending       maximum number of pending signals
 -l, --memlock          maximum size a process may lock into memory
 -m, --rss              maximum resident set size
 -n, --nofile           maximum number of open files
 -q, --msgqueue         maximum bytes in POSIX message queues
 -r, --rtprio           maximum real-time scheduling priority
 -s, --stack            maximum stack size
 -t, --cpu              maximum amount of CPU time in seconds
 -u, --nproc            maximum number of user processes
 -v, --as               size of virtual memory
 -x, --locks            maximum number of file locks
 -y, --rttime           CPU time in microseconds a process scheduled
                        under real-time scheduling

Available output columns:
 DESCRIPTION  resource description
    RESOURCE  resource name
        SOFT  soft limit
        HARD  hard limit (ceiling)
       UNITS  units

For more details see prlimit(1).
`;

function readNumber(text: string): { readonly value: number; readonly rest: string } | null {
  const digits = /^\s*([-+]?)(\d+)/.exec(text);
  if (digits === null) return null;
  const magnitude = BigInt(digits[2]);
  if (magnitude > RLIM_MAX) return null;
  const value = digits[1] === '-' ? BigInt.asUintN(64, -magnitude) : magnitude;
  return { value: value === RLIM_MAX ? RLIM_INFINITY : Number(value), rest: text.slice(digits[0].length) };
}

function wholeNumber(text: string): number | null {
  if (text === UNLIMITED) return RLIM_INFINITY;
  const read = readNumber(text);
  return read === null || read.rest !== '' ? null : read.value;
}

function parseRange(argument: string): LimitRequest['wanted'] {
  const text = argument.startsWith('=') ? argument.slice(1) : argument;
  if (text.startsWith(':')) {
    const hard = wholeNumber(text.slice(1));
    return hard === null ? null : { soft: null, hard };
  }
  const first = text.startsWith(UNLIMITED) ? { value: RLIM_INFINITY, rest: text.slice(UNLIMITED.length) } : readNumber(text);
  if (first === null) return null;
  if (first.rest === ':') return { soft: first.value, hard: null };
  if (!first.rest.startsWith(':')) return { soft: first.value, hard: first.value };
  const hard = wholeNumber(first.rest.slice(1));
  return hard === null ? null : { soft: first.value, hard };
}

const resourceOf = ({ name }: LimitDescription): RlimitResource => name.toLowerCase() as RlimitResource;

export function runPrlimit(args: readonly string[], host: ProcessToolHost): ToolOutcome {
  return ProcessTool.run('prlimit', (tool) => {
    const letters = DESCRIPTIONS.map(({ letter }) => `${letter}::`).join('');
    const { options, operands } = tool.options(args, `+${letters}p:o:vVh`, LONG_OPTIONS, USAGE);
    const requests: LimitRequest[] = [];
    let pid = 0;
    let columns = DEFAULT_COLUMNS as typeof COLUMNS;
    const flags = new Set<string>();
    for (const { letter, argument, given } of options) {
      const description = DESCRIPTIONS.find((candidate) => candidate.letter === letter);
      if (description !== undefined) {
        const wanted = given ? parseRange(argument) : null;
        if (given && wanted === null) tool.errx(`failed to parse ${description.name} limit`);
        requests.push({ description, wanted });
      } else if (letter === 'p') {
        if (pid !== 0) tool.errx('option --pid may be specified only once');
        pid = tool.int32(argument, 'invalid PID argument');
      } else if (letter === 'o') columns = tool.columns(argument, COLUMNS);
      else flags.add(letter);
    }
    if (operands.length > 0 && pid !== 0) tool.errx('options --pid and COMMAND are mutually exclusive');
    if (requests.length === 0) requests.push(...DESCRIPTIONS.map((description) => ({ description, wanted: null })));
    const process = pid === 0 ? host.own() : host.find(pid);
    const reachable = (failure: string): NonNullable<typeof process> => {
      if (process === undefined) return tool.err(failure, 'ESRCH');
      return host.uid === 0 || process.uid === host.uid ? process : tool.err(failure, 'EPERM');
    };
    const rows: LimitRow[] = [];
    for (const { description, wanted } of requests) {
      const { name } = description;
      const resource = resourceOf(description);
      if (wanted === null) {
        rows.push({ description, limit: { ...rlimitOf(reachable(`failed to get the ${name} resource limit`).rlimits, resource) } });
        continue;
      }
      const before = wanted.soft !== null && wanted.hard !== null ? null : rlimitOf(reachable(`failed to get old ${name} limit`).rlimits, resource);
      const limit = { soft: wanted.soft ?? before!.soft, hard: wanted.hard ?? before!.hard };
      if (limit.soft > limit.hard) tool.errx(`the soft limit ${name} cannot exceed the hard limit`);
      if (flags.has(VERBOSE)) tool.print(`New ${name} limit for pid ${process?.pid ?? pid}: <${shown(limit.soft)}:${shown(limit.hard)}>\n`);
      const failure = `failed to set the ${name} resource limit`;
      const errno = setRlimit(reachable(failure).rlimits, resource, limit, host.uid === 0);
      if (errno !== null) tool.err(failure, errno);
    }
    if (rows.length > 0) {
      tool.print(smartTable(columns, rows.map((row) => columns.map(({ value }) => value(row))), { raw: flags.has(RAW), headings: !flags.has(NO_HEADINGS) }));
    }
    if (operands.length > 0) return operands;
  });
}
