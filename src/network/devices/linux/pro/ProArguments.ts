import { PRO_HELP } from './ProTexts';

interface OptionSpec {
  readonly name: string;
  readonly takes?: 'word' | 'words';
  readonly choices?: readonly string[];
}

interface OperandSpec {
  readonly name: string;
  readonly arity: 'one' | 'optional' | 'many' | 'at-least-one';
  readonly choices?: readonly string[];
}

export interface VerbSpec {
  readonly options?: readonly OptionSpec[];
  readonly exclusive?: readonly string[];
  readonly operand?: OperandSpec;
  readonly verbs?: Readonly<Record<string, VerbSpec>>;
}

const FORMAT_CLI: OptionSpec = { name: '--format', takes: 'word', choices: ['cli', 'json'] };
const FORMAT_TABULAR: OptionSpec = { name: '--format', takes: 'word', choices: ['tabular', 'json', 'yaml'] };
const LISTS = ['--thirdparty', '--unavailable', '--esm-infra', '--esm-apps'];
const flags = (...names: readonly string[]): OptionSpec[] => names.map((name) => ({ name }));

export const PRO_VERBS: Readonly<Record<string, VerbSpec>> = {
  api: { options: [...flags('--show-progress'), { name: '--args', takes: 'words' }, { name: '--data', takes: 'word' }], operand: { name: 'endpoint', arity: 'one' } },
  attach: { options: [...flags('--no-auto-enable'), { name: '--attach-config', takes: 'word' }, FORMAT_CLI], operand: { name: 'token', arity: 'optional' } },
  'auto-attach': {},
  'collect-logs': { options: [{ name: '--output', takes: 'word' }] },
  cve: { operand: { name: 'cve', arity: 'one' } },
  cves: { options: flags('--unfixable', '--fixable') },
  config: {
    verbs: {
      show: { operand: { name: 'key', arity: 'optional' } }, set: { operand: { name: 'key_value_pair', arity: 'one' } }, unset: { operand: { name: 'key', arity: 'one' } },
    },
  },
  detach: { options: [...flags('--assume-yes'), FORMAT_CLI] },
  disable: { options: [...flags('--assume-yes', '--purge'), FORMAT_CLI], operand: { name: 'service', arity: 'at-least-one' } },
  enable: {
    options: [...flags('--access-only', '--assume-yes', '--auto', '--beta'), FORMAT_CLI, { name: '--variant', takes: 'word' }], operand: { name: 'service', arity: 'many' },
  },
  fix: { options: flags('--dry-run', '--no-related'), operand: { name: 'security_issue', arity: 'one' } },
  help: { options: [FORMAT_TABULAR, ...flags('--all')], operand: { name: 'service', arity: 'optional' } },
  refresh: { operand: { name: 'target', arity: 'optional', choices: ['contract', 'config', 'messages'] } },
  'security-status': { options: [{ name: '--format', takes: 'word', choices: ['json', 'yaml', 'text'] }, ...flags(...LISTS)], exclusive: LISTS },
  status: { options: [...flags('--wait'), FORMAT_TABULAR, { name: '--simulate-with-token', takes: 'word' }, ...flags('--all')] },
  system: { verbs: { 'reboot-required': {} } },
};

const SHORT: Readonly<Record<string, string>> = { '-o': '--output', '-h': '--help' };
const HELP_USAGE = `usage: pro help [-h] [--format {tabular,json,yaml}] [--all] [service]`;

export type ProRequest =
  | { readonly kind: 'help'; readonly text: string }
  | { readonly kind: 'version' }
  | { readonly kind: 'refused'; readonly text: string }
  | { readonly kind: 'run'; readonly verb: string; readonly options: ReadonlyMap<string, string>; readonly words: readonly string[]; readonly operands: readonly string[]; readonly debug: boolean };

export const helpOf = (verb: string): string => PRO_HELP[verb] ?? `${HELP_USAGE}\n`;
const usageOf = (verb: string): string => (verb === 'help' ? HELP_USAGE : helpOf(verb).split('\n\n')[0]);

export function parseProArguments(args: readonly string[]): ProRequest {
  const words = [...args];
  let path = '';
  let spec: VerbSpec = { verbs: PRO_VERBS };
  let debug = false;
  const options = new Map<string, string>();
  const listed: string[] = [];
  const operands: string[] = [];
  const refuse = (message: string): ProRequest => ({ kind: 'refused', text: `${usageOf(path)}\n${`pro ${path}`.trimEnd()}: error: ${message}\n` });
  const unknown: string[] = [];
  while (words.length > 0) {
    const word = words.shift()!;
    if (word.startsWith('-') && word.length > 1) {
      const equals = word.indexOf('=');
      const typed = SHORT[word] ?? (equals < 0 ? word : word.slice(0, equals));
      const known = [{ name: '--help' }, ...(path === '' ? flags('--debug', '--version') : []), ...(spec.options ?? [])] as readonly OptionSpec[];
      const candidates = known.filter(({ name }) => name === typed);
      const matches = candidates.length > 0 ? candidates : known.filter(({ name }) => typed.startsWith('--') && name.startsWith(typed));
      if (matches.length > 1) return refuse(`ambiguous option: ${word} could match ${matches.map(({ name }) => name).join(', ')}`);
      if (matches.length === 0) {
        unknown.push(word);
        continue;
      }
      const [option] = matches;
      if (option.name === '--help') return { kind: 'help', text: helpOf(path) };
      if (option.name === '--version') return { kind: 'version' };
      if (option.name === '--debug') { debug = true; continue; }
      if (option.takes === 'words') {
        while (words.length > 0 && !words[0].startsWith('-')) listed.push(words.shift()!);
        options.set(option.name, '');
        continue;
      }
      if (option.takes === undefined) {
        if (equals >= 0) return refuse(`argument ${option.name}: ignored explicit argument '${word.slice(equals + 1)}'`);
        const rival = spec.exclusive?.includes(option.name) === true ? spec.exclusive.find((name) => name !== option.name && options.has(name)) : undefined;
        if (rival !== undefined) return refuse(`argument ${option.name}: not allowed with argument ${rival}`);
        options.set(option.name, '1');
        continue;
      }
      const value = equals >= 0 ? word.slice(equals + 1) : words[0] === undefined || words[0].startsWith('-') ? undefined : words.shift();
      if (value === undefined) return refuse(`argument ${option.name}: expected one argument`);
      if (option.choices !== undefined && !option.choices.includes(value)) {
        return refuse(`argument ${option.name}: invalid choice: '${value}' (choose from ${option.choices.map((choice) => `'${choice}'`).join(', ')})`);
      }
      options.set(option.name, value);
    } else if (spec.verbs !== undefined) {
      const next = spec.verbs[word];
      if (next === undefined) {
        return refuse(`argument ${path === '' ? '<command>' : 'command'}: invalid choice: '${word}' (choose from ${Object.keys(spec.verbs).map((choice) => `'${choice}'`).join(', ')})`);
      }
      path = `${path} ${word}`.trimStart();
      spec = next;
    } else {
      const { operand } = spec;
      const room = operand !== undefined && (operand.arity === 'many' || operand.arity === 'at-least-one' || operands.length === 0);
      if (!room) unknown.push(word);
      else if (operand?.choices !== undefined && !operand.choices.includes(word)) {
        return refuse(`argument ${operand.name}: invalid choice: '${word}' (choose from ${operand.choices.map((choice) => `'${choice}'`).join(', ')})`);
      } else operands.push(word);
    }
  }
  if (path === '') return refuse('the following arguments are required: <command>');
  if (operands.length === 0 && (spec.operand?.arity === 'one' || spec.operand?.arity === 'at-least-one')) return refuse(`the following arguments are required: ${spec.operand.name}`);
  if (unknown.length > 0) return { kind: 'refused', text: `${usageOf('')}\npro: error: unrecognized arguments: ${unknown.join(' ')}\n` };
  return { kind: 'run', verb: path, options, words: listed, operands, debug };
}
