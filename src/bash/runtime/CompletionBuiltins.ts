import type { Command } from '@/bash/parser/ASTNode';
import { fnmatch } from '@/network/devices/linux/fs/Glob';
import type { AliasTable } from './AliasTable';
import { builtinCall, type BuiltinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import type { Environment } from './Environment';
import { HELP_TOPICS } from './BuiltinHelpTopics';
import { builtinUsage } from './HelpBuiltin';
import { shellQuote } from './ParameterExpansion';
import { SET_OPTIONS, SHOPT_OPTIONS } from './ShellOptions';
import { signalListing } from './Signals';

const OPTIONS = ['bashdefault', 'default', 'dirnames', 'filenames', 'noquote', 'nosort', 'nospace', 'plusdirs'] as const;
type CompletionOption = typeof OPTIONS[number];

const LETTER_OF_ACTION: Readonly<Record<string, string>> = {
  alias: 'a', builtin: 'b', command: 'c', directory: 'd', export: 'e', file: 'f', group: 'g', job: 'j', keyword: 'k', service: 's',
  user: 'u', variable: 'v',
};
const LONG_ACTIONS = ['arrayvar', 'binding', 'disabled', 'enabled', 'function', 'helptopic', 'hostname', 'running', 'setopt', 'shopt', 'signal', 'stopped'];
const ACTIONS: readonly string[] = [...Object.keys(LETTER_OF_ACTION), ...LONG_ACTIONS];

const GENERATION_ORDER = [
  'alias', 'arrayvar', 'binding', 'builtin', 'disabled', 'enabled', 'export', 'function', 'helptopic', 'hostname', 'job', 'keyword',
  'running', 'setopt', 'shopt', 'signal', 'stopped', 'variable', 'command', 'file', 'user', 'group', 'service', 'directory',
];

const SPECIAL_NAMES: ReadonlyArray<readonly [string, string]> = [['D', '-D'], ['E', '-E'], ['I', '-I']];
const NEEDS_QUOTING = /[ \t\n'"\\|&;()<>!{}*[?\]^$`]/;
const INVALID_FUNCTION_NAME = /[\s()<>;&|$'"`\\]|^\d*$/;

export interface CompletionSpec {
  readonly actions: ReadonlySet<string>;
  readonly options: Set<CompletionOption>;
  readonly pattern?: string;
  readonly words?: string;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly filter?: string;
  readonly command?: string;
  readonly functionName?: string;
}

export type CompletionSpecs = Map<string, CompletionSpec>;

export type CompletionSource = 'command' | 'file' | 'directory' | 'user' | 'group' | 'service' | 'hostname' | 'job' | 'running' | 'stopped';

export interface CompletionShell {
  readonly env: Environment;
  readonly functions: ReadonlyMap<string, Command>;
  readonly aliases: AliasTable;
  readonly keywords: readonly string[];
  readonly builtins: readonly string[];
  names(source: CompletionSource, word: string): readonly string[];
  glob(pattern: string): readonly string[];
}

function refused(name: string, message: string, exitCode: number): BuiltinResult {
  return { output: '', stderr: `bash: ${name}: ${message}\n`, exitCode };
}

function usage(name: string): BuiltinResult {
  return { output: '', stderr: `${name}: usage: ${builtinUsage(name)}\n`, exitCode: 2 };
}

function isOption(name: string): name is CompletionOption {
  return (OPTIONS as readonly string[]).includes(name);
}

function specOf(name: string, call: BuiltinCall): CompletionSpec | BuiltinResult {
  const actions = new Set<string>();
  const options = new Set<CompletionOption>();
  for (const { letter, argument } of call.options) {
    if (name === 'compgen' && 'rpDEI'.includes(letter)) {
      const failure = usage(name);
      return { ...failure, stderr: `bash: ${name}: -${letter}: invalid option\n${failure.stderr}` };
    }
    const simple = Object.keys(LETTER_OF_ACTION).find((action) => LETTER_OF_ACTION[action] === letter);
    if (simple !== undefined) actions.add(simple);
    else if (letter === 'o') {
      if (!isOption(argument ?? '')) return refused(name, `${argument}: invalid option name`, 2);
      options.add(argument as CompletionOption);
    } else if (letter === 'A') {
      if (!ACTIONS.includes(argument ?? '')) return refused(name, `${argument}: invalid action name`, 2);
      actions.add(argument as string);
    } else if (letter === 'F' && INVALID_FUNCTION_NAME.test(argument ?? '')) {
      return refused(name, `\`${argument}': not a valid identifier`, 2);
    }
  }
  return {
    actions, options, pattern: call.argumentOf('G'), words: call.argumentOf('W'), prefix: call.argumentOf('P'), suffix: call.argumentOf('S'),
    filter: call.argumentOf('X'), command: call.argumentOf('C'), functionName: call.argumentOf('F'),
  };
}

function isFailure(outcome: CompletionSpec | BuiltinResult): outcome is BuiltinResult {
  return 'exitCode' in outcome;
}

function commandName(name: string): string {
  if (SPECIAL_NAMES.some(([, flag]) => flag === name)) return name;
  return name === '' ? "''" : NEEDS_QUOTING.test(name) ? shellQuote(name) : name;
}

function describeSpec(name: string, spec: CompletionSpec): string {
  const parts = OPTIONS.filter((option) => spec.options.has(option)).map((option) => `-o ${option}`);
  for (const action of Object.keys(LETTER_OF_ACTION)) if (spec.actions.has(action)) parts.push(`-${LETTER_OF_ACTION[action]}`);
  for (const action of LONG_ACTIONS) if (spec.actions.has(action)) parts.push(`-A ${action}`);
  const quoted: ReadonlyArray<readonly [string, string | undefined]> = [
    ['-G', spec.pattern], ['-W', spec.words], ['-P', spec.prefix], ['-S', spec.suffix], ['-X', spec.filter], ['-C', spec.command],
  ];
  for (const [flag, value] of quoted) if (value !== undefined) parts.push(`${flag} ${shellQuote(value)}`);
  if (spec.functionName !== undefined) parts.push(`-F ${spec.functionName}`);
  return `complete ${[...parts, commandName(name)].join(' ')}\n`;
}

function forEachName(name: string, names: readonly string[], specs: CompletionSpecs, act: (word: string, spec: CompletionSpec) => string): BuiltinResult {
  let output = '';
  let stderr = '';
  for (const word of names) {
    const spec = specs.get(word);
    if (spec === undefined) stderr += `bash: ${name}: ${word}: no completion specification\n`;
    else output += act(word, spec);
  }
  return { output, exitCode: stderr === '' ? 0 : 1, ...(stderr === '' ? {} : { stderr }) };
}

function namedBy(call: BuiltinCall): readonly string[] {
  const special = SPECIAL_NAMES.find(([letter]) => call.letters.has(letter));
  return special === undefined ? call.operands : [special[1]];
}

export function runComplete(args: readonly string[], specs: CompletionSpecs): BuiltinResult {
  const call = builtinCall('complete', args);
  const spec = specOf('complete', call);
  if (isFailure(spec)) return spec;
  const names = namedBy(call);
  if (call.letters.has('p') || (names.length === 0 && call.options.length === 0)) {
    return forEachName('complete', names.length === 0 ? [...specs.keys()] : names, specs, describeSpec);
  }
  if (call.letters.has('r')) {
    if (names.length === 0) specs.clear();
    return forEachName('complete', names, specs, (word) => { specs.delete(word); return ''; });
  }
  if (names.length === 0) return usage('complete');
  for (const word of names) specs.set(word, spec);
  return { output: '', exitCode: 0 };
}

export function producesFileNames(spec: CompletionSpec): boolean {
  return spec.options.has('filenames') || spec.options.has('dirnames') || spec.options.has('plusdirs') || spec.pattern !== undefined
    || spec.actions.has('file') || spec.actions.has('directory');
}

export function runCompopt(args: readonly string[], specs: CompletionSpecs, current: { readonly command: string; readonly spec: CompletionSpec } | null = null): BuiltinResult {
  const call = builtinCall('compopt', args);
  const changes: Array<readonly [CompletionOption, boolean]> = [];
  for (const { letter, argument, sign } of call.options) {
    if (letter !== 'o') continue;
    if (!isOption(argument ?? '')) return refused('compopt', `${argument}: invalid option name`, 2);
    changes.push([argument as CompletionOption, sign !== '+']);
  }
  const applied = (word: string, spec: CompletionSpec): string => {
    if (changes.length === 0) return `compopt ${OPTIONS.map((option) => `${spec.options.has(option) ? '-' : '+'}o ${option}`).join(' ')} ${commandName(word)}\n`;
    for (const [option, enabled] of changes) {
      if (enabled) spec.options.add(option);
      else spec.options.delete(option);
    }
    return '';
  };
  const names = namedBy(call);
  if (names.length === 0 && current !== null) return forEachName('compopt', [current.command], new Map([[current.command, current.spec]]), applied);
  if (names.length === 0) return refused('compopt', 'not currently executing completion function', 1);
  return forEachName('compopt', names, specs, applied);
}

export function compgenSpec(args: readonly string[]): { readonly spec: CompletionSpec; readonly word: string } | BuiltinResult {
  const call = builtinCall('compgen', args);
  if (call.options.length === 0) return { output: '', exitCode: 0 };
  const spec = specOf('compgen', call);
  return isFailure(spec) ? spec : { spec, word: call.operands[0] ?? '' };
}

function namesOfAction(action: string, word: string, shell: CompletionShell): readonly string[] {
  const { env } = shell;
  switch (action) {
    case 'alias': return shell.aliases.list().map((alias) => alias.name);
    case 'arrayvar': return env.visibleNames().filter((name) => env.getArray(name) !== undefined || env.isAssoc(name));
    case 'binding': return [];
    case 'builtin': return shell.builtins;
    case 'disabled': return shell.builtins.filter((name) => env.isBuiltinDisabled(name));
    case 'enabled': return shell.builtins.filter((name) => !env.isBuiltinDisabled(name));
    case 'export': return Object.keys(env.getExported()).sort();
    case 'function': return [...shell.functions.keys()].sort();
    case 'helptopic': return HELP_TOPICS.map(({ name }) => name);
    case 'keyword': return shell.keywords;
    case 'setopt': return SET_OPTIONS.map(({ name }) => name);
    case 'shopt': return SHOPT_OPTIONS.map(({ name }) => name);
    case 'signal': return ['EXIT', ...signalListing().match(/SIG[A-Z0-9+-]+/g) ?? [], 'DEBUG', 'ERR', 'RETURN'];
    case 'variable': return [...new Set([...env.visibleNames(), ...env.dynamicNames()])].sort();
    case 'command': return [
      ...shell.aliases.list().map((alias) => alias.name), ...shell.keywords, ...shell.functions.keys(), ...shell.builtins, ...shell.names('command', word),
    ];
    default: return shell.names(action as CompletionSource, word);
  }
}

export function generateCompletions(spec: CompletionSpec, word: string, wordlist: readonly string[], reply: readonly string[], shell: CompletionShell): string[] {
  const starting = (names: readonly string[]): string[] => names.filter((name) => name.startsWith(word));
  const directories = (): string[] => starting(shell.names('directory', word));
  const { filter, prefix = '', suffix = '' } = spec;
  let matches = GENERATION_ORDER.filter((action) => spec.actions.has(action)).flatMap((action) => starting(namesOfAction(action, word, shell)));
  if (spec.pattern !== undefined) matches.push(...shell.glob(spec.pattern));
  matches.push(...starting(wordlist), ...reply);
  if (filter !== undefined) {
    const kept = filter.startsWith('!');
    const pattern = (kept ? filter.slice(1) : filter).replace(/\\&|&/g, (found) => (found === '&' ? word : '&'));
    matches = matches.filter((match) => fnmatch(pattern, match, { extglob: true }) === kept);
  }
  matches = matches.map((match) => `${prefix}${match}${suffix}`);
  if (matches.length === 0 && spec.options.has('dirnames')) return directories();
  if (spec.options.has('plusdirs')) matches.push(...directories());
  if (matches.length === 0 && (spec.options.has('default') || spec.options.has('bashdefault'))) return starting(shell.names('file', word));
  return matches;
}
