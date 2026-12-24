import { builtinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import type { Environment } from './Environment';
import { builtinUsage } from './HelpBuiltin';

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const EX_MISCERROR = 2;

export class GetoptsPosition {
  private argument = 0;
  private character = 0;

  resume(optind: number): { readonly argument: number; readonly character: number } | null {
    return this.character > 0 && this.argument === optind ? { argument: this.argument, character: this.character } : null;
  }

  within(argument: number, character: number): void {
    this.argument = argument;
    this.character = character;
  }

  finishedWord(): void {
    this.character = 0;
  }
}

export function runGetopts(args: readonly string[], env: Environment, position: GetoptsPosition): BuiltinResult {
  const [optstring, variable, ...explicit] = builtinCall('getopts', args).operands;
  if (variable === undefined) return { output: '', stderr: `getopts: usage: ${builtinUsage('getopts')}\n`, exitCode: 2 };
  const silent = optstring.startsWith(':');
  const specification = silent ? optstring.slice(1) : optstring;
  const words = explicit.length > 0 ? explicit : env.getPositionalArgs();
  let diagnostics = '';
  let spoken = '';

  const bind = (value: string): number => {
    if (!IDENTIFIER.test(variable)) {
      diagnostics += `bash: getopts: \`${variable}': not a valid identifier\n`;
      return 1;
    }
    try {
      env.set(variable, value);
      return 0;
    } catch (e) {
      diagnostics += `${e instanceof Error ? e.message : String(e)}\n`;
      return EX_MISCERROR;
    }
  };
  const finish = (exitCode: number): BuiltinResult => ({
    output: '', exitCode, ...(spoken === '' ? {} : { chunks: [{ fd: 2 as const, text: spoken }] }), ...(diagnostics === '' ? {} : { stderr: diagnostics }),
  });
  const complain = (message: string): void => { if (!silent && env.get('OPTERR') !== '0') spoken += `${env.get('0') ?? 'bash'}: ${message}\n`; };

  let optind = Number.parseInt(env.get('OPTIND') ?? '1', 10);
  if (!Number.isFinite(optind) || optind < 1) optind = 1;
  const resumed = position.resume(optind);
  const word = words[optind - 1];
  if (word === undefined || word === '--' || !word.startsWith('-') || word === '-') {
    position.finishedWord();
    env.set('OPTIND', String(word === '--' ? optind + 1 : Math.min(optind, words.length + 1)));
    env.unset('OPTARG');
    bind('?');
    return finish(1);
  }
  const at = resumed?.character ?? 1;
  const letter = word[at] ?? '';
  const last = at + 1 >= word.length;
  const found = letter === ':' ? -1 : specification.indexOf(letter);
  const advance = (count: number): void => {
    position.finishedWord();
    env.set('OPTIND', String(optind + count));
  };
  if (last) advance(1);
  else {
    position.within(optind, at + 1);
    env.set('OPTIND', String(optind));
  }
  if (found < 0) {
    complain(`illegal option -- ${letter}`);
    const status = bind('?');
    if (silent) env.set('OPTARG', letter);
    else env.unset('OPTARG');
    return finish(status);
  }
  if (specification[found + 1] !== ':') {
    env.unset('OPTARG');
    return finish(bind(letter));
  }
  if (!last) {
    advance(1);
    env.set('OPTARG', word.slice(at + 1));
    return finish(bind(letter));
  }
  const value = words[optind];
  if (value === undefined) {
    complain(`option requires an argument -- ${letter}`);
    const status = bind(silent ? ':' : '?');
    if (silent) env.set('OPTARG', letter);
    else env.unset('OPTARG');
    return finish(status);
  }
  advance(2);
  env.set('OPTARG', value);
  return finish(bind(letter));
}
