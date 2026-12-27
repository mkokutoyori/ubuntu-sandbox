import { gnuOptionSet } from '../GnuOptionGuard';
import { shortOptions } from '../commands/Getopt';

const DIAGNOSTIC_VERBS: ReadonlySet<string> = new Set([
  'enable', 'disable', 'reenable', 'preset', 'mask', 'unmask', 'link', 'revert', 'add-wants', 'add-requires', 'set-default',
]);

export const writesOnStandardError = (verb: string): boolean => DIAGNOSTIC_VERBS.has(verb);

export function verbFirst(args: readonly string[]): string[] {
  if (args[0] === undefined || !args[0].startsWith('-')) return [...args];
  const { optstring, long } = gnuOptionSet('systemctl');
  for (const item of shortOptions(args, optstring, long)) {
    if (item.kind === 'operand') return [item.value, ...args.slice(0, item.index), ...args.slice(item.index + 1)];
    if (item.kind !== 'option') break;
  }
  return [...args];
}
