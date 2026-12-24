import type { Environment } from './Environment';
import {
  SET_OPTIONS, SHOPT_OPTIONS, isReadOnlyShellOption, isShellOptionEnabled, setShellOption,
} from './ShellOptions';
import { builtinCall } from './BuiltinOptions';
import { builtinUsage } from './HelpBuiltin';

const SET_USAGE = `set: usage: ${builtinUsage('set')}\n`;

export interface OptionResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly positional?: string[];
}

export function optionColumn(name: string, enabled: boolean): string {
  return `${name.padEnd(15)}\t${enabled ? 'on' : 'off'}\n`;
}

function listSetOptions(env: Environment, reusable: boolean): string {
  return SET_OPTIONS.map((option) => {
    const enabled = isShellOptionEnabled(env, option.name);
    return reusable ? reusableOptionLine(option.name, enabled, true) : optionColumn(option.name, enabled);
  }).join('');
}

export function runSet(args: readonly string[], env: Environment): OptionResult {
  let output = '';
  let stderr = '';
  let exitCode = 0;
  let index = 0;
  let positional: string[] | undefined;
  const apply = (name: string, enable: boolean): void => {
    if (!SET_OPTIONS.some((option) => option.name === name)) {
      stderr += `bash: set: ${name}: invalid option name\n`;
      exitCode = 2;
      return;
    }
    setShellOption(env, 'SHELLOPTS', name, enable);
  };
  while (index < args.length) {
    const arg = args[index];
    if (arg === '--') {
      positional = args.slice(index + 1) as string[];
      break;
    }
    if (arg === '-') {
      setShellOption(env, 'SHELLOPTS', 'xtrace', false);
      setShellOption(env, 'SHELLOPTS', 'verbose', false);
      if (index + 1 < args.length) positional = args.slice(index + 1) as string[];
      break;
    }
    if (arg === '+') {
      index++;
      continue;
    }
    if (!/^[-+]./.test(arg)) {
      positional = args.slice(index) as string[];
      break;
    }
    const enable = arg[0] === '-';
    for (let position = 1; position < arg.length; position++) {
      const letter = arg[position];
      if (letter === 'o') {
        const name = args[index + 1];
        if (name === undefined || /^[-+]/.test(name)) {
          output += listSetOptions(env, !enable);
          continue;
        }
        apply(name, enable);
        index++;
        continue;
      }
      if (letter === 'r') {
        if (enable) env.restrict(false);
        else if (env.isRestricted()) return { output, stderr: `${stderr}bash: set: +r: invalid option\n${SET_USAGE}`, exitCode: 1 };
        continue;
      }
      const option = SET_OPTIONS.find((candidate) => candidate.letter === letter);
      if (option === undefined) {
        stderr += `bash: set: ${arg[0]}${letter}: invalid option\n${SET_USAGE}`;
        return { output, stderr, exitCode: 2 };
      }
      apply(option.name, enable);
    }
    index++;
  }
  return { output, stderr, exitCode, positional };
}

export function runShopt(args: readonly string[], env: Environment): OptionResult {
  const { letters, operands: names } = builtinCall('shopt', args);
  if (letters.has('s') && letters.has('u')) {
    return { output: '', stderr: 'bash: shopt: cannot set and unset shell options simultaneously\n', exitCode: 1 };
  }
  const mode = letters.has('s') ? 's' : letters.has('u') ? 'u' : null;
  const quiet = letters.has('q');
  const reusable = letters.has('p');
  const setStyle = letters.has('o');
  const table = setStyle ? SET_OPTIONS.map((option) => option.name) : SHOPT_OPTIONS.map((option) => option.name);
  const variable = setStyle ? 'SHELLOPTS' : 'BASHOPTS';
  const known = new Set(table);
  let output = '';
  let stderr = '';
  let exitCode = 0;
  if (names.length === 0) {
    for (const name of table) {
      const enabled = isShellOptionEnabled(env, name);
      if (mode === 's' && !enabled) continue;
      if (mode === 'u' && enabled) continue;
      if (!quiet) output += reusable ? reusableOptionLine(name, enabled, setStyle) : optionColumn(name, enabled);
    }
    return { output, stderr, exitCode };
  }
  for (const name of names) {
    if (!known.has(name)) {
      stderr += `bash: shopt: ${name}: invalid ${setStyle ? 'option name' : 'shell option name'}\n`;
      if (!setStyle || mode === null) exitCode = 1;
      continue;
    }
    if (mode !== null) {
      if (!isReadOnlyShellOption(name)) setShellOption(env, variable, name, mode === 's');
      continue;
    }
    const enabled = isShellOptionEnabled(env, name);
    if (!enabled) exitCode = 1;
    if (!quiet) output += reusable ? reusableOptionLine(name, enabled, setStyle) : optionColumn(name, enabled);
  }
  return { output, stderr, exitCode };
}

export function reusableOptionLine(name: string, enabled: boolean, setStyle: boolean): string {
  return setStyle ? `set ${enabled ? '-' : '+'}o ${name}\n` : `shopt -${enabled ? 's' : 'u'} ${name}\n`;
}
