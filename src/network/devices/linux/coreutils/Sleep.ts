import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { docsResult, quoteLocale } from './CoreutilsKit';
import { parseDuration } from './Duration';

export interface SleepResult {
  output: string;
  exitCode: number;
  seconds: number;
}

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'H', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
];

const TRY_HELP = "Try 'sleep --help' for more information.";

function refused(lines: readonly string[]): SleepResult {
  return { output: [...lines, TRY_HELP].join('\n'), exitCode: 1, seconds: 0 };
}

export function runSleep(args: readonly string[]): SleepResult {
  const operands: string[] = [];
  for (const word of shortOptions(args, '', LONG_OPTIONS)) {
    if (word.kind === 'operand') operands.push(word.value);
    else if (word.kind === 'option') return { output: docsResult('sleep', word.letter === 'H' ? 'help' : 'version').stdout, exitCode: 0, seconds: 0 };
    else return refused([getoptDiagnostic('sleep', word)]);
  }
  if (operands.length === 0) return refused(['sleep: missing operand']);
  const durations = operands.map((operand) => ({ operand, seconds: parseDuration(operand) }));
  const bad = durations.filter(({ seconds }) => seconds === null);
  if (bad.length > 0) return refused(bad.map(({ operand }) => `sleep: invalid time interval ${quoteLocale(operand)}`));
  return { output: '', exitCode: 0, seconds: durations.reduce((total, { seconds }) => total + (seconds ?? 0), 0) };
}
