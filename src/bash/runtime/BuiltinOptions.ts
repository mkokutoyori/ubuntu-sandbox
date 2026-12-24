import { helpOptionAnswer, usageFailure, type HelpResult } from './HelpBuiltin';
import { internalGetopt, type ParsedOption } from './InternalGetopt';

const DECLARE_OPTIONS = '+acfgilnprtuxAFGI';
const ATTRIBUTE_OPTIONS = 'aAfnp';
const COMPLETION_OPTIONS = 'abcdefgjko:prsuvA:G:W:P:S:X:F:C:DEI';
const NO_OPTIONS = '';

const OPTION_STRINGS: Readonly<Record<string, string>> = {
  '.': NO_OPTIONS, alias: 'p', bind: 'lvpVPsSXf:q:u:m:r:x:', builtin: NO_OPTIONS, caller: NO_OPTIONS, cd: 'eLP', command: 'pvV',
  compgen: COMPLETION_OPTIONS, complete: COMPLETION_OPTIONS, compopt: '+o:DEI', declare: DECLARE_OPTIONS, disown: 'ahr',
  enable: 'adnpsf:', eval: NO_OPTIONS, exec: 'cla:', export: ATTRIBUTE_OPTIONS, fc: ':e:lnrs', getopts: NO_OPTIONS, hash: 'dlp:rt',
  help: 'dms', history: 'acd:npsrw', jobs: 'lpnxrs', local: DECLARE_OPTIONS, mapfile: 'd:u:n:O:tC:c:s:', printf: 'v:', pwd: 'LP',
  read: 'ersa:d:i:n:p:t:u:N:', readarray: 'd:u:n:O:tC:c:s:', readonly: ATTRIBUTE_OPTIONS, shopt: 'psuoq', source: NO_OPTIONS,
  suspend: 'f', times: NO_OPTIONS, trap: 'lp', type: 'afptP', typeset: DECLARE_OPTIONS,
  ulimit: 'SHaR;c;d;e;f;i;l;m;n;p;q;r;s;t;u;v;x;', umask: 'Sp', unalias: 'a', unset: 'fnv', wait: 'fnp:',
};

const HELP_ONLY: ReadonlySet<string> = new Set([
  'bg', 'break', 'continue', 'dirs', 'exit', 'fg', 'kill', 'let', 'logout', 'popd', 'pushd', 'return', 'set', 'shift',
]);

const OBSOLETE_TYPE_OPTIONS: Readonly<Record<string, string>> = {
  '-type': '-t', '--type': '-t', '-path': '-p', '--path': '-p', '-all': '-a', '--all': '-a',
};

export interface BuiltinCall {
  readonly options: readonly ParsedOption[];
  readonly operands: string[];
  readonly letters: ReadonlySet<string>;
  argumentOf(letter: string): string | undefined;
}

const HISTORY_NUMBER = /^-?\d+$/;

export function splitAtHistoryNumber(words: readonly string[]): { readonly before: readonly string[]; readonly from: readonly string[] } {
  const at = words.findIndex((word) => HISTORY_NUMBER.test(word));
  return at < 0 ? { before: words, from: [] } : { before: words.slice(0, at), from: words.slice(at) };
}

function normalized(name: string, args: readonly string[]): readonly string[] {
  if (name === 'fc') return splitAtHistoryNumber(args).before;
  if (name !== 'type') return args;
  const end = args.findIndex((word) => !word.startsWith('-'));
  return args.map((word, index) => (end >= 0 && index > end ? word : OBSOLETE_TYPE_OPTIONS[word] ?? word));
}

export function builtinOptionFailure(name: string, args: readonly string[]): HelpResult | null {
  if (HELP_ONLY.has(name)) return args[0] === '--help' ? helpOptionAnswer(name) : null;
  const optstring = OPTION_STRINGS[name];
  if (optstring === undefined) return null;
  const outcome = internalGetopt(normalized(name, args), optstring);
  if (outcome.kind === 'help') return helpOptionAnswer(name);
  return outcome.kind === 'error' ? usageFailure(name, outcome.message) : null;
}

export function builtinCall(name: string, args: readonly string[]): BuiltinCall {
  const outcome = internalGetopt(normalized(name, args), OPTION_STRINGS[name] ?? NO_OPTIONS);
  const options = outcome.kind === 'options' ? outcome.options : [];
  return {
    options,
    operands: outcome.kind === 'options' ? [...outcome.operands] : [],
    letters: new Set(options.map((option) => option.letter)),
    argumentOf: (letter) => options.filter((option) => option.letter === letter).at(-1)?.argument ?? undefined,
  };
}
