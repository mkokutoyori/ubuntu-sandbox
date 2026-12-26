import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import { IPTABLES_VERSION, type LinuxIptablesManager } from '../../LinuxIptablesManager';

export interface XtablesAnswer {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

export interface XtablesInput {
  readonly stdin: string | undefined;
  open(path: string): { readonly text: string } | { readonly refusal: string };
}

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'counters', letter: 'c', takesArgument: false }, { name: 'verbose', letter: 'v', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false }, { name: 'test', letter: 't', takesArgument: false },
  { name: 'help', letter: 'h', takesArgument: false }, { name: 'noflush', letter: 'n', takesArgument: false },
  { name: 'modprobe', letter: 'M', takesArgument: true }, { name: 'table', letter: 'T', takesArgument: true },
  { name: 'ipv4', letter: '4', takesArgument: false }, { name: 'ipv6', letter: '6', takesArgument: false },
  { name: 'wait', letter: 'w', takesArgument: false, optionalArgument: true },
  { name: 'wait-interval', letter: 'W', takesArgument: false, optionalArgument: true },
];

const usageOf = (program: string): string => [
  `Usage: ${program} [-c] [-v] [-V] [-t] [-h] [-n] [-T table] [-M command] [-4] [-6] [file]`,
  '\t   [ --counters ]', '\t   [ --verbose ]', '\t   [ --version]', '\t   [ --test ]', '\t   [ --help ]', '\t   [ --noflush ]',
  '\t   [ --table=<TABLE> ]', '\t   [ --modprobe=<command> ]', '\t   [ --ipv4 ]', '\t   [ --ipv6 ]',
].join('\n');

export function xtablesAnswer({ output, exitCode }: { readonly output: string; readonly exitCode: number }): XtablesAnswer {
  return exitCode === 0 ? { output, exitCode } : { output: '', stderr: output, exitCode };
}

export function runXtablesRestore(engine: LinuxIptablesManager, args: readonly string[], input: XtablesInput): XtablesAnswer {
  const program = engine.family === 6 ? 'ip6tables-restore' : 'iptables-restore';
  const fail = (stderr: string): XtablesAnswer => ({ output: '', stderr, exitCode: 1 });
  const operands: string[] = [];
  let [noflush, testing, counters, verbose] = [false, false, false, false];
  let only: string | undefined;
  let waited = false;
  for (const option of shortOptions(args, 'bcvVthnM:T:wW', LONG_OPTIONS)) {
    if (option.kind === 'operand') {
      if (!waited) operands.push(option.value);
      waited = false;
      continue;
    }
    waited = false;
    if (option.kind !== 'option') return fail(`${getoptDiagnostic(program, option)}\nTry \`${program} -h' for more information.`);
    switch (option.letter) {
      case 'V': return { output: `${program} v${IPTABLES_VERSION} (nf_tables)`, exitCode: 0 };
      case 'h': return { output: '', stderr: usageOf(program), exitCode: 0 };
      case 'c': counters = true; break;
      case 'v': verbose = true; break;
      case 't': testing = true; break;
      case 'n': noflush = true; break;
      case 'T': only = option.argument; break;
      case 'w': case 'W': waited = option.argument === undefined; break;
      case '4': case '6': return fail(`Try \`${program} -h' for more information.`);
      default: break;
    }
  }
  if (operands.length > 1) return fail('Unknown arguments found on commandline');
  let text = input.stdin ?? '';
  if (operands.length === 1) {
    const opened = input.open(operands[0]);
    if ('refusal' in opened) return fail(`Can't open ${operands[0]}: ${opened.refusal}`);
    text = opened.text;
  }
  const answer = xtablesAnswer(engine.executeRestore(text, { noflush, testing, counters, only }));
  if (!verbose || answer.exitCode !== 0) return answer;
  return { ...answer, output: text.split('\n').filter((line) => line.startsWith('#')).join('\n') };
}
