import { abbreviates, IprouteArguments } from './IprouteArguments';
import { failure, invalidArgument, IprouteError } from './IprouteFailure';
import { RULE_USAGE } from './IprouteUsage';
import type { AddressFamily, InetPrefix } from './InetPrefix';
import { routeTypeOf } from './RoutingNames';

export interface RuleWords {
  readonly inverted?: boolean;
  readonly from?: string;
  readonly to?: string;
  readonly priority?: number;
  readonly fwmark?: number;
  readonly table?: number;
  readonly suppressPrefixLength?: number;
}

export interface ParsedRule {
  readonly rule: RuleWords;
  readonly unsupported: readonly string[];
}

type TableLookup = (word: string) => number | null;

const selectorText = (prefix: InetPrefix): string | undefined =>
  (prefix.address === null || prefix.bits === 0 ? undefined : `${prefix.address}/${prefix.bits}`);

function readMark(args: IprouteArguments, unsupported: string[]): number {
  const [mark, mask] = args.take().split('/', 2);
  const value = new IprouteArguments([mark]).number('fwmark value is invalid\n');
  if (mask !== undefined && new IprouteArguments([mask]).number('fwmask value is invalid\n') !== 0xffffffff) unsupported.push('fwmark mask');
  return value;
}

const VALUED_WORDS: ReadonlySet<string> = new Set(['tos', 'dsfield', 'dev', 'iif', 'oif', 'uidrange', 'ipproto', 'sport', 'dport']);
const VALUED_ABBREVIATIONS = ['realms', 'protocol', 'tun_id', 'suppress_ifgroup'] as const;

function unsupportedSelector(word: string, args: IprouteArguments): boolean {
  if (word === 'l3mdev') return true;
  if (!VALUED_WORDS.has(word) && !VALUED_ABBREVIATIONS.some((full) => abbreviates(word, full))) return false;
  const value = args.take();
  if (word === 'uidrange' && !/^\d+-\d+$/.test(value)) throw invalidArgument('invalid UID range\n', value);
  if (word === 'sport' && !/^\d+(-\d+)?/.test(value)) throw invalidArgument('invalid port range\n', value);
  if (word === 'dport' && !/^\d+(-\d+)?/.test(value)) throw invalidArgument('invalid dport range\n', value);
  return true;
}

export function parseRuleChange(verb: 'add' | 'del', words: readonly string[], family: AddressFamily, tableOf: TableLookup): ParsedRule {
  if (words.length === 0) throw failure(`"ip rule ${verb}" requires arguments.`);
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let rule: RuleWords = {};
  while (args.remaining) {
    const word = args.take();
    if (word === 'not') rule = { ...rule, inverted: true };
    else if (word === 'from' || word === 'to') {
      const text = selectorText(args.inetPrefix(family));
      if (text !== undefined) rule = { ...rule, [word]: text };
    } else if (abbreviates(word, 'preference') || abbreviates(word, 'order') || abbreviates(word, 'priority')) {
      rule = { ...rule, priority: args.number('preference value is invalid\n') };
    } else if (word === 'fwmark') rule = { ...rule, fwmark: readMark(args, unsupported) };
    else if (abbreviates(word, 'table') || word === 'lookup') {
      const value = args.take();
      const table = tableOf(value);
      if (table === null) throw invalidArgument('invalid table ID\n', value);
      rule = { ...rule, table };
    } else if (word === 'sup_pl' || abbreviates(word, 'suppress_prefixlength')) {
      rule = { ...rule, suppressPrefixLength: args.number('suppress_prefixlength value is invalid\n', 0x7fffffff) };
    } else if (unsupportedSelector(word, args)) unsupported.push(word);
    else {
      const value = word === 'type' ? args.take() : word;
      if (abbreviates(value, 'help')) throw new IprouteError(RULE_USAGE);
      if (abbreviates(value, 'goto')) args.number('invalid target\n');
      else if (!abbreviates(value, 'nop') && routeTypeOf(value) === null) throw invalidArgument('Failed to parse rule type', value);
      if (routeTypeOf(value) !== 'unicast') unsupported.push(value);
    }
  }
  return { rule, unsupported };
}

export function parseRuleFilter(words: readonly string[], family: AddressFamily, tableOf: TableLookup): ParsedRule {
  const args = new IprouteArguments(words);
  const unsupported: string[] = [];
  let rule: RuleWords = {};
  while (args.remaining) {
    const word = args.take();
    if (abbreviates(word, 'preference') || abbreviates(word, 'order') || abbreviates(word, 'priority')) {
      rule = { ...rule, priority: args.number('preference value is invalid\n') };
    } else if (word === 'not') rule = { ...rule, inverted: true };
    else if (word === 'fwmark') rule = { ...rule, fwmark: readMark(args, unsupported) };
    else if (abbreviates(word, 'lookup') || abbreviates(word, 'table')) {
      const value = args.take();
      const table = tableOf(value);
      if (table === null) throw invalidArgument('table id value is invalid\n', value);
      rule = { ...rule, table };
    } else if (abbreviates(word, 'from') || abbreviates(word, 'src')) {
      const text = selectorText(args.inetPrefix(family === 'any' ? 'inet' : family));
      if (text !== undefined) rule = { ...rule, from: text };
    } else if (unsupportedSelector(word, args)) unsupported.push(word);
    else {
      const value = abbreviates(word, 'dst') || abbreviates(word, 'to') ? args.take() : word;
      const text = selectorText(new IprouteArguments([value]).inetPrefix(family === 'any' ? 'inet' : family));
      if (text !== undefined) rule = { ...rule, to: text };
    }
  }
  return { rule, unsupported };
}
