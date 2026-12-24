import { quoteLocale } from '../../coreutils/CoreutilsKit';
import { setNice } from './SchedulingCalls';
import { ProcessTool, type ProcessToolHost, type ToolOutcome } from './ProcessTool';

const EXIT_CANCELED = 125;
const DEFAULT_ADJUSTMENT = 10;
const LOWEST_NICE = -20;
const HIGHEST_NICE = 19;

function adjustmentIn(args: readonly string[]): { readonly text: string | null; readonly command: readonly string[] } {
  const [first = '', second = ''] = args;
  if (first === '-n' || first === '--adjustment') return { text: second, command: args.slice(2) };
  const attached = /^(?:-n|--adjustment=)(.*)$/.exec(first) ?? /^-([-+]?\d+)$/.exec(first);
  if (attached !== null) return { text: attached[1], command: args.slice(1) };
  return { text: null, command: args[0] === '--' ? args.slice(1) : args };
}

export function runNice(args: readonly string[], host: ProcessToolHost): ToolOutcome {
  return ProcessTool.run('nice', (tool) => {
    const { text, command } = adjustmentIn(args);
    const adjustment = text === null ? DEFAULT_ADJUSTMENT : text.trim() === '' ? NaN : Number(text);
    if (Number.isNaN(adjustment)) tool.errx(`invalid adjustment ${quoteLocale(text ?? '')}`, EXIT_CANCELED);
    const process = host.own();
    if (command.length === 0) {
      if (text === null) return tool.print(`${process.nice}\n`);
      tool.warnx('a command must be given with an adjustment');
      return tool.tryHelp(EXIT_CANCELED);
    }
    const wanted = Math.max(LOWEST_NICE, Math.min(HIGHEST_NICE, process.nice + adjustment));
    const errno = setNice(host.uid, [process], wanted, host.renice);
    if (errno !== null) tool.warn('cannot set niceness', errno);
    return command;
  });
}
