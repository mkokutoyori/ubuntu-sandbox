import type { LongOption } from '../Getopt';
import { parseLogLevel } from '../../journal/JournaldConfig';
import { parseBoolean } from '../../systemd/ConfigFiles';
import type { SystemdPalette } from '../../systemd/SystemdColors';
import { readOptions, ToolFailure, type Invocation } from './SystemdTool';

const PROGRAM = 'systemd-cat';
const LOG_INFO = 6;
const DEFAULT_COMMAND: readonly string[] = ['/bin/cat'];

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: '', takesArgument: false },
  { name: 'identifier', letter: 't', takesArgument: true },
  { name: 'priority', letter: 'p', takesArgument: true },
  { name: 'stderr-priority', letter: '', takesArgument: true },
  { name: 'level-prefix', letter: '', takesArgument: true },
];

export const SYSTEMD_CAT_VALUED_OPTIONS: ReadonlySet<string> = new Set(['-t', '-p', ...LONG_OPTIONS.filter(({ takesArgument }) => takesArgument).map(({ name }) => `--${name}`)]);

export interface JournalStreamRequest {
  readonly identifier: string;
  readonly priority: number;
  readonly levelPrefix: boolean;
}

export interface SystemdCatPlan {
  readonly stdout: JournalStreamRequest;
  readonly stderr: JournalStreamRequest | null;
  readonly command: readonly string[];
}

export function systemdCatHelp({ highlight, normal }: SystemdPalette): string {
  return `${PROGRAM} [OPTIONS...] COMMAND ...

${highlight}Execute process with stdout/stderr connected to the journal.${normal}

  -h --help                      Show this help
     --version                   Show package version
  -t --identifier=STRING         Set syslog identifier
  -p --priority=PRIORITY         Set priority value (0..7)
     --stderr-priority=PRIORITY  Set priority value (0..7) used for stderr
     --level-prefix=BOOL         Control whether level prefix shall be parsed

See the systemd-cat(1) man page for details.
`;
}

function levelOr(text: string, failure: string): number {
  const level = parseLogLevel(text);
  if (level === null) throw new ToolFailure(failure);
  return level;
}

export function planSystemdCat(args: readonly string[]): Exclude<Invocation, null> | SystemdCatPlan {
  let identifier = '';
  let priority = LOG_INFO;
  let stderrPriority: number | null = null;
  let levelPrefix = true;
  let command: readonly string[] = [];
  const invocation = readOptions(PROGRAM, args, '+ht:p:', LONG_OPTIONS, ({ letter, long, argument = '' }) => {
    if (letter === 't') identifier = argument;
    else if (letter === 'p') priority = levelOr(argument, 'Failed to parse priority value.');
    else if (long === 'stderr-priority') stderrPriority = levelOr(argument, 'Failed to parse stderr priority value.');
    else {
      const wanted = parseBoolean(argument);
      if (wanted === null) throw new ToolFailure(`Failed to parse boolean argument to --level-prefix=: ${argument}.`);
      levelPrefix = wanted;
    }
  }, (_, index) => {
    command = args.slice(index);
    return false;
  });
  if (invocation !== null) return invocation;
  return {
    stdout: { identifier, priority, levelPrefix },
    stderr: stderrPriority === null || stderrPriority === priority ? null : { identifier, priority: stderrPriority, levelPrefix },
    command: command.length === 0 ? DEFAULT_COMMAND : command,
  };
}

export function streamPreamble({ identifier, priority, levelPrefix }: JournalStreamRequest): string {
  return `${identifier}\n\n${priority}\n${levelPrefix ? 1 : 0}\n0\n0\n0\n`;
}
