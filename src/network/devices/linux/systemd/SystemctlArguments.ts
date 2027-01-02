import { gnuOptionSet } from '../GnuOptionGuard';
import { shortOptions, type ShortOption } from '../commands/Getopt';

const DIAGNOSTIC_VERBS: ReadonlySet<string> = new Set([
  'enable', 'disable', 'reenable', 'preset', 'mask', 'unmask', 'link', 'revert', 'add-wants', 'add-requires', 'set-default',
]);

export const writesOnStandardError = (verb: string): boolean => DIAGNOSTIC_VERBS.has(verb);

type OptionItem = Extract<ShortOption, { kind: 'option' }>;
type OperandItem = Extract<ShortOption, { kind: 'operand' }>;

export interface SystemctlWords {
  readonly operands: readonly OperandItem[];
  readonly options: readonly OptionItem[];
}

export function systemctlWords(args: readonly string[]): SystemctlWords {
  const { optstring, long } = gnuOptionSet('systemctl');
  const items = [...shortOptions(args, optstring, long)];
  return {
    operands: items.filter((item): item is OperandItem => item.kind === 'operand'),
    options: items.filter((item): item is OptionItem => item.kind === 'option'),
  };
}

export const operandsAfterVerb = (args: readonly string[]): string[] => systemctlWords(args).operands.slice(1).map(({ value }) => value);

export const listedValues = ({ options }: SystemctlWords, name: string, letter?: string): string[] => options
  .filter((option) => option.long === name || (option.long === undefined && option.letter === letter))
  .flatMap(({ argument }) => (argument ?? '').split(',').filter(Boolean));

export function verbFirst(args: readonly string[]): string[] {
  if (args[0] === undefined || !args[0].startsWith('-')) return [...args];
  const { optstring, long } = gnuOptionSet('systemctl');
  for (const item of shortOptions(args, optstring, long)) {
    if (item.kind === 'operand') return [item.value, ...args.slice(0, item.index), ...args.slice(item.index + 1)];
    if (item.kind !== 'option') break;
  }
  return [...args];
}
