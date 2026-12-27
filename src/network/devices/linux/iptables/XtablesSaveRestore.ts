import { getoptDiagnostic, shortOptions, type GetoptFailure, type LongOption } from '../commands/Getopt';
import { IPTABLES_VERSION, type IptablesSaveStamp, type LinuxIptablesManager } from '../LinuxIptablesManager';
import { XtablesReporter } from './XtablesFailure';

export interface XtablesFilePort {
  readonly privileged: boolean;
  readonly stamp: IptablesSaveStamp;
  readonly stdin: string;
  readFile(name: string): { readonly text: string } | { readonly error: string };
  writeFile(name: string, text: string): string | null;
}

export interface XtablesOutcome {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const switches = (...names: readonly (readonly [string, string])[]): LongOption[] =>
  names.map(([name, letter]) => ({ name, letter, takesArgument: false }));
const valued = (...names: readonly (readonly [string, string])[]): LongOption[] =>
  names.map(([name, letter]) => ({ name, letter, takesArgument: true }));

const SAVE_OPTSTRING = 'bcdt:M:f:V';
const SAVE_LONG_OPTIONS = [...switches(['counters', 'c'], ['version', 'V'], ['dump', 'd']), ...valued(['table', 't'], ['modprobe', 'M'], ['file', 'f'])];
const RESTORE_OPTSTRING = 'bcvVthnM:T:wW';
const RESTORE_LONG_OPTIONS = [
  ...switches(['counters', 'c'], ['verbose', 'v'], ['version', 'V'], ['test', 't'], ['help', 'h'], ['noflush', 'n'], ['ipv4', '4'], ['ipv6', '6'],
    ['wait', 'w'], ['wait-interval', 'W']),
  ...valued(['modprobe', 'M'], ['table', 'T']),
];
const NOT_IMPLEMENTED = '-b/--binary option is not implemented';
const LEFTOVERS = 'Unknown arguments found on commandline';

const said = (output: string): XtablesOutcome => ({ output, stderr: '', exitCode: 0 });
const refused = (...lines: readonly string[]): XtablesOutcome => ({ output: '', stderr: lines.join('\n'), exitCode: 1 });
const isFailure = (token: { readonly kind: string }): token is GetoptFailure => token.kind !== 'option' && token.kind !== 'operand';

const restoreUsage = (program: string): string => [
  `Usage: ${program} [-c] [-v] [-V] [-t] [-h] [-n] [-T table] [-M command] [-4] [-6] [file]`,
  ...['[ --counters ]', '[ --verbose ]', '[ --version]', '[ --test ]', '[ --help ]', '[ --noflush ]', '[ --table=<TABLE> ]',
    '[ --modprobe=<command> ]', '[ --ipv4 ]', '[ --ipv6 ]'].map((line) => `\t   ${line}`),
].join('\n');

export function runXtablesSave(engine: LinuxIptablesManager, args: readonly string[], port: XtablesFilePort): XtablesOutcome {
  const program = engine.saveProgram();
  const notices: string[] = [];
  const operands: string[] = [];
  let table: string | undefined;
  let counters = false;
  let file: string | null = null;
  for (const token of shortOptions(args, SAVE_OPTSTRING, SAVE_LONG_OPTIONS)) {
    if (token.kind === 'operand') operands.push(token.value);
    else if (isFailure(token)) return refused(...notices, getoptDiagnostic(program, token), `Look at manual page \`${program}.8' for more information.`);
    else {
      switch (token.letter) {
        case 'b': notices.push(NOT_IMPLEMENTED); break;
        case 'c': counters = true; break;
        case 't': table = token.argument; break;
        case 'f': {
          file = token.argument!;
          const problem = port.writeFile(file, '');
          if (problem !== null) return refused(...notices, `Failed to open file, error: ${problem}`);
          break;
        }
        case 'V': return said(`${program} v${IPTABLES_VERSION} (nf_tables)`);
        default: break;
      }
    }
  }
  if (operands.length > 0) return refused(...notices, LEFTOVERS);
  if (!port.privileged) {
    const { output, exitCode } = new XtablesReporter(program, engine.family, IPTABLES_VERSION).notRoot();
    return { output: '', stderr: [...notices, output].join('\n'), exitCode };
  }
  if (table !== undefined && !engine.isTable(table)) return refused(...notices, `Table \`${table}' does not exist`);
  const text = engine.executeSave(port.stamp, { table, counters });
  if (file !== null) port.writeFile(file, `${text}\n`);
  return { output: file === null ? text : '', stderr: notices.join('\n'), exitCode: 0 };
}

export function runXtablesRestore(engine: LinuxIptablesManager, args: readonly string[], port: XtablesFilePort): XtablesOutcome {
  const program = engine.restoreProgram();
  const operands: string[] = [];
  const chosen = new Set<string>();
  let onlyTable: string | undefined;
  let waitsForNumber = false;
  for (const token of shortOptions(args, RESTORE_OPTSTRING, RESTORE_LONG_OPTIONS)) {
    if (token.kind === 'operand') {
      if (!waitsForNumber) operands.push(token.value);
      waitsForNumber = false;
      continue;
    }
    if (isFailure(token)) return refused(getoptDiagnostic(program, token), `Try \`${program} -h' for more information.`);
    waitsForNumber = token.letter === 'w' || token.letter === 'W';
    if (token.letter === 'V') return said(`${program} v${IPTABLES_VERSION} (nf_tables)`);
    if (token.letter === 'h') return { output: '', stderr: restoreUsage(program), exitCode: 0 };
    if (token.letter === '4' || token.letter === '6') return refused(`Try \`${program} -h' for more information.`);
    if (token.letter === 'T') onlyTable = token.argument;
    chosen.add(token.letter);
  }
  if (operands.length > 1) return refused(LEFTOVERS);
  const input = operands.length === 0 ? { text: port.stdin } : port.readFile(operands[0]);
  if ('error' in input) return refused(`Can't open ${operands[0]}: ${input.error}`);
  const { output, exitCode } = engine.executeRestore(input.text, {
    noflush: chosen.has('n'), counters: chosen.has('c'), testing: chosen.has('t'), onlyTable, privileged: port.privileged,
  });
  const notices = chosen.has('b') ? [NOT_IMPLEMENTED] : [];
  const comments = chosen.has('v') ? input.text.split('\n').filter((line) => line.startsWith('#')).join('\n') : '';
  return { output: comments, stderr: [...notices, ...(output === '' ? [] : [output])].join('\n'), exitCode };
}
