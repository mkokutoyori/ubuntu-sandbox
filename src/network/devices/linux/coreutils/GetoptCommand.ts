import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { Streams, type CoreutilsRun } from './CoreutilsKit';

const PROGRAM = 'getopt';
const GETOPT_EXIT_CODE = 1;
const PARAMETER_EXIT_CODE = 2;
const TEST_EXIT_CODE = 4;
const OWN_SHORT_OPTIONS = '+ao:l:n:qQs:TuhV';
const flag = (name: string, letter: string, takesArgument = false): LongOption => ({ name, letter, takesArgument });
const OWN_LONG_OPTIONS: readonly LongOption[] = [
  flag('options', 'o', true), flag('longoptions', 'l', true), flag('quiet', 'q'), flag('quiet-output', 'Q'), flag('shell', 's', true),
  flag('test', 'T'), flag('unquoted', 'u'), flag('help', 'h'), flag('alternative', 'a'), flag('name', 'n', true), flag('version', 'V'),
];

const HELP = [
  '', 'Usage:', ' getopt <optstring> <parameters>', ' getopt [options] [--] <optstring> <parameters>',
  ' getopt [options] -o|--options <optstring> [options] [--] <parameters>', '', 'Parse command options.', '', 'Options:',
  ' -a, --alternative             allow long options starting with single -',
  ' -l, --longoptions <longopts>  the long options to be recognized',
  ' -n, --name <progname>         the name under which errors are reported',
  ' -o, --options <optstring>     the short options to be recognized',
  ' -q, --quiet                   disable error reporting by getopt(3)',
  ' -Q, --quiet-output            no normal output',
  ' -s, --shell <shell>           set quoting conventions to those of <shell>',
  ' -T, --test                    test for getopt(1) version',
  ' -u, --unquoted                do not quote the output', '',
  ' -h, --help                    display this help',
  ' -V, --version                 display version', '', 'For more details see getopt(1).', '',
].join('\n');
const VERSION = 'getopt from util-linux 2.37.2\n';

type Quoting = 'bash' | 'tcsh' | 'none';

interface Request {
  readonly optstring: string;
  readonly longOptions: readonly LongOption[];
  readonly name: string;
  readonly quoting: Quoting;
  readonly quietErrors: boolean;
  readonly quietOutput: boolean;
  readonly alternative: boolean;
}

const SHELL_QUOTING: ReadonlyMap<string, Quoting> = new Map([['bash', 'bash'], ['sh', 'bash'], ['tcsh', 'tcsh'], ['csh', 'tcsh']]);

function normalized(argument: string, quoting: Quoting): string {
  if (quoting === 'none') return ` ${argument}`;
  const escaped = quoting === 'bash' ? argument.replace(/'/g, "'\\''") : argument.replace(/[\\!\n\s']/g, (character) => {
    switch (character) {
      case '\\': return '\\\\';
      case '\n': return '\\n';
      default: return `'\\${character}'`;
    }
  });
  return ` '${escaped}'`;
}

function longOptionsIn(list: string): LongOption[] | null {
  const options: LongOption[] = [];
  for (const word of list.split(/[, \t\n]+/).filter(Boolean)) {
    const name = word.replace(/::?$/, '');
    if (name === '') return null;
    options.push({ name, letter: '', takesArgument: /[^:]:$/.test(word), optionalArgument: word.endsWith('::') });
  }
  return options;
}

function asLongOptions(parameters: readonly string[], request: Request): readonly string[] {
  if (!request.alternative) return parameters;
  return parameters.map((word) => {
    if (!/^-[^-]/.test(word)) return word;
    const name = word.slice(1).split('=')[0];
    const known = request.longOptions.some((option) => option.name.startsWith(name));
    return known && (word.length > 2 || !request.optstring.includes(word[1])) ? `-${word}` : word;
  });
}

function writeParsed(parameters: readonly string[], request: Request, streams: Streams): void {
  const words = asLongOptions(parameters, request);
  const inOrder = request.optstring.startsWith('-');
  const accepted = inOrder ? request.optstring.slice(1) : request.optstring;
  const silent = request.quietErrors || /^[+-]?:/.test(request.optstring);
  const separator = words.indexOf('--');
  let options = '';
  let operands = '';
  for (const item of shortOptions(words, accepted, request.longOptions)) {
    if (item.kind === 'operand') {
      if (inOrder && (separator < 0 || item.index < separator)) options += normalized(item.value, request.quoting);
      else operands += normalized(item.value, request.quoting);
    } else if (item.kind !== 'option') {
      streams.exitCode = GETOPT_EXIT_CODE;
      if (!silent) streams.diagnostic(getoptDiagnostic(request.name, item));
    } else if (item.long !== undefined) {
      const declared = request.longOptions.find((option) => option.name === item.long);
      options += ` --${item.long}${declared?.takesArgument || declared?.optionalArgument ? normalized(item.argument ?? '', request.quoting) : ''}`;
    } else {
      const takesArgument = accepted[accepted.indexOf(item.letter) + 1] === ':';
      options += ` -${item.letter}${takesArgument ? normalized(item.argument ?? '', request.quoting) : ''}`;
    }
  }
  if (!request.quietOutput) streams.stdout(`${options} --${operands}\n`);
}

export function runGetopt(args: readonly string[], environment: Readonly<Record<string, string>>): CoreutilsRun {
  const streams = new Streams();
  const refuse = (message: string | null): CoreutilsRun => {
    if (message !== null) streams.diagnostic(`${PROGRAM}: ${message}`);
    streams.diagnostic(`Try '${PROGRAM} --help' for more information.`);
    streams.exitCode = PARAMETER_EXIT_CODE;
    return streams.result();
  };
  const compatible = environment.GETOPT_COMPATIBLE !== undefined;
  if (args.length === 0) {
    if (!compatible) return refuse('missing optstring argument');
    streams.stdout(' --\n');
    return streams.result();
  }
  const posix = (optstring: string): string => (!optstring.startsWith('+') && environment.POSIXLY_CORRECT !== undefined ? `+${optstring}` : optstring);
  if (!args[0].startsWith('-') || compatible) {
    writeParsed(args.slice(1), {
      optstring: args[0].replace(/^[-+]+/, ''), longOptions: [], name: PROGRAM, quoting: 'none', quietErrors: false, quietOutput: false, alternative: false,
    }, streams);
    return streams.result();
  }
  let optstring: string | null = null;
  const longOptions: LongOption[] = [];
  let name = PROGRAM;
  let quoting: Quoting = 'bash';
  const given = new Set<string>();
  let parameters: readonly string[] = [];
  for (const item of shortOptions(args, OWN_SHORT_OPTIONS, OWN_LONG_OPTIONS)) {
    if (item.kind === 'operand') { parameters = args.slice(item.index); break; }
    if (item.kind !== 'option') {
      streams.diagnostic(getoptDiagnostic(PROGRAM, item));
      return refuse(null);
    }
    const value = item.argument ?? '';
    switch (item.letter) {
      case 'o': optstring = posix(value); break;
      case 'n': name = value; break;
      case 'l': {
        const added = longOptionsIn(value);
        if (added === null) return refuse('empty long option after -l or --long argument');
        longOptions.push(...added);
        break;
      }
      case 's': {
        const shell = SHELL_QUOTING.get(value);
        if (shell === undefined) return refuse('unknown shell after -s or --shell argument');
        quoting = shell;
        break;
      }
      case 'T': streams.exitCode = TEST_EXIT_CODE; return streams.result();
      case 'h': streams.stdout(HELP); return streams.result();
      case 'V': streams.stdout(VERSION); return streams.result();
      default: given.add(item.letter);
    }
  }
  if (optstring === null) {
    if (parameters.length === 0) return refuse('missing optstring argument');
    optstring = posix(parameters[0]);
    parameters = parameters.slice(1);
  }
  writeParsed(parameters, {
    optstring, longOptions, name, quoting: given.has('u') ? 'none' : quoting,
    quietErrors: given.has('q'), quietOutput: given.has('Q'), alternative: given.has('a'),
  }, streams);
  return streams.result();
}
