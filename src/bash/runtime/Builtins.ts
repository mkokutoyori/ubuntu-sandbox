/**
 * Builtins — Built-in shell commands for the bash interpreter.
 *
 * Implements: echo, printf, cd, pwd, export, unset, set, local, read,
 * true, false, exit, return, break, continue, shift, type, source/.,
 * declare, readonly, let.
 *
 * NOTE: test/[ are NOT builtins here — they are delegated to the external
 * command executor (LinuxCommandExecutor) which has VFS access for -f, -d, etc.
 */

import type { Command } from '@/bash/parser/ASTNode';
import { Environment } from './Environment';
import { evaluateArithmetic } from './Expansion';
import type { AliasTable } from './AliasTable';
import type { StdinReader } from './StdinSource';
import { decodeBackslashEscapes } from './EscapeSequences';
import { formatPrintf } from './Printf';
import { runDeclaration } from './Declare';
import { runSet, runShopt } from './OptionBuiltins';
import { BASH_BUILTIN_NAMES, builtinEnable } from './EnableBuiltin';
import { builtinHelp, builtinUsage } from './HelpBuiltin';
import { runAlias, runUnalias } from './AliasBuiltins';
import { builtinCall } from './BuiltinOptions';
import { legalNumber } from './ExitStatus';
import { describeCaller, shiftPositional } from './FlowBuiltins';
import { runGetopts, GetoptsPosition } from './GetoptsBuiltin';
import { runTrap } from './TrapBuiltin';
import { runUnset } from './UnsetBuiltin';
import { changeDirectory, listDirectories, popDirectory, printDirectory, pushDirectory } from './WorkingDirectory';
import type { OptionResult } from './OptionBuiltins';
import type { DeclarationCommand } from './Declare';
import { runHistory, type HistoryBuiltinHost } from '@/bash/history/HistoryBuiltins';
import { restrictedBuiltin } from './RestrictedShell';

/** Minimal IO interface for builtins that need filesystem access. */
export interface BuiltinIO {
  resolvePath(path: string, cwd?: string): string;
  physicalPath?(path: string): string | null;
  wallClock?(): { nowMs(): number; format(pattern: string, epochMs: number, zone?: string): string };
  historyHost?(variable: (name: string) => string | undefined): HistoryBuiltinHost;
  stat?(path: string): { type: 'file' | 'directory'; searchable?: boolean } | null;
  absenceOf?(path: string): string;
}

export interface BuiltinResult {
  output: string;
  exitCode: number;
  stderr?: string;
  chunks?: ReadonlyArray<{ readonly fd: 1 | 2; readonly text: string }>;
}

function fail(message: string, exitCode = 1): BuiltinResult {
  return { output: '', stderr: `${message}\n`, exitCode };
}

const BUILTIN_NAMES = new Set([
  'echo', 'printf', 'cd', 'pwd', 'export', 'unset', 'set',
  'local', 'read', 'true', 'false', ':',
  'exit', 'logout', 'return', 'break', 'continue',
  'shift', 'source', '.', 'declare', 'typeset', 'readonly', 'let', 'shopt', 'builtin', 'hash', 'dirs', 'pushd', 'popd', 'compgen', 'times', 'caller',
  'eval', 'alias', 'unalias', 'getopts', 'trap', 'mapfile', 'readarray', 'enable', 'help', 'history', 'fc',
]);

export function isBuiltin(name: string): boolean {
  return BUILTIN_NAMES.has(name);
}

export function executeBuiltin(
  name: string,
  args: string[],
  env: Environment,
  functions: Map<string, Command>,
  io?: BuiltinIO,
  stdin?: StdinReader,
  aliases?: AliasTable,
  readFd?: (fd: number) => StdinReader | undefined,
  getopts?: GetoptsPosition,
): BuiltinResult {
  switch (name) {
    case 'echo': return builtinEcho(args);
    case 'printf': return builtinPrintf(args, env, io);
    case 'pwd': return printDirectory(args, env, io);
    case 'cd': return env.isRestricted() ? fail(restrictedBuiltin(name)) : changeDirectory(args, env, io);
    case 'unset': return runUnset(args, env, functions);
    case 'true': return { output: '', exitCode: 0 };
    case 'false': return { output: '', exitCode: 1 };
    // `:` (colon) — the classic no-op; args are already expanded by the
    // time we get here, so any `${VAR:=default}`-style side effect has
    // already happened. Common in `case ... : ;;` no-op branches and
    // `while : ; do` infinite loops.
    case ':': return { output: '', exitCode: 0 };
    case 'shift': return shiftPositional(args, env);
    case 'dirs': return listDirectories(args, env);
    case 'pushd': return env.isRestricted() ? fail(restrictedBuiltin(name)) : pushDirectory(args, env, io);
    case 'popd': return popDirectory(args, env, io);
    case 'times': return { output: '0m0.000s 0m0.000s\n0m0.000s 0m0.000s\n', exitCode: 0 };
    case 'caller': return describeCaller(args, env);
    case 'read': return builtinRead(args, env, stdin, readFd);
    case 'set': return args.length === 0 ? declaration('declare', [], env, functions) : optionResult(runSet(args, env), env);
    case 'shopt': return optionResult(runShopt(args, env), env);
    case 'source': case '.': return args.length === 0 ? fail(`bash: ${name}: filename argument required\n${name}: usage: ${name} filename [arguments]`, 2) : { output: '', exitCode: 0 }; // handled at higher level
    case 'declare':
    case 'typeset':
    case 'local':
    case 'export':
    case 'readonly': return declaration(name, args, env, functions);
    case 'let': return builtinLet(args, env);
    case 'getopts': return runGetopts(args, env, getopts ?? new GetoptsPosition());
    case 'trap': return runTrap(args, env);
    case 'enable': return builtinEnable(args, env);
    case 'help': return builtinHelp(args);
    case 'history': {
      const host = io?.historyHost?.((variable) => env.get(variable));
      return host === undefined ? { output: '', exitCode: 0 } : runHistory(args, host);
    }
    case 'eval': return { output: '', exitCode: 0 }; // handled at higher level
    case 'alias': return runAlias(args, aliases);
    case 'unalias': return runUnalias(args, aliases);
    default: return { output: '', exitCode: 127 };
  }
}

// ─── echo ───────────────────────────────────────────────────────

function builtinEcho(args: string[]): BuiltinResult {
  let newline = true;
  let escapes = false;
  let start = 0;

  // Parse flags: -n, -e, -E, and combined forms like -ne, -en, -neE
  while (start < args.length) {
    const arg = args[start];
    if (arg.startsWith('-') && arg.length > 1 && /^-[neE]+$/.test(arg)) {
      for (let i = 1; i < arg.length; i++) {
        if (arg[i] === 'n') newline = false;
        else if (arg[i] === 'e') escapes = true;
        else if (arg[i] === 'E') escapes = false;
      }
      start++;
    } else {
      break;
    }
  }

  let text = args.slice(start).join(' ');
  if (escapes) {
    const processed = decodeBackslashEscapes(text, 'echo');
    text = processed.text;
    if (processed.stopped) newline = false;
  }

  return { output: text + (newline ? '\n' : ''), exitCode: 0 };
}

function optionResult(result: OptionResult, env: Environment): BuiltinResult {
  if (result.positional !== undefined) env.setPositionalArgs(result.positional);
  return { output: result.output, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr }) };
}

export function isShellBuiltinName(name: string): boolean {
  return BASH_BUILTIN_NAMES.includes(name);
}

export function isShellReservedWord(name: string): boolean {
  return BASH_KEYWORD_NAMES.includes(name);
}

export const BASH_KEYWORD_NAMES = [
  '!', '[[', ']]', 'case', 'coproc', 'do', 'done', 'elif', 'else', 'esac', 'fi', 'for', 'function', 'if', 'in', 'select',
  'then', 'time', 'until', 'while', '{', '}',
];

function declaration(name: string, args: string[], env: Environment, functions: Map<string, Command>): BuiltinResult {
  const result = runDeclaration(name as DeclarationCommand, args, env, functions);
  return { output: result.output, exitCode: result.exitCode, ...(result.stderr === '' ? {} : { stderr: result.stderr }) };
}

// ─── printf ───────────────────────────────────────────────────

function builtinPrintf(args: string[], env: Environment, io?: BuiltinIO): BuiltinResult {
  const call = builtinCall('printf', args);
  const target = call.argumentOf('v') ?? null;
  if (target !== null && !/^[A-Za-z_][A-Za-z0-9_]*(\[.+\])?$/s.test(target)) return fail(`bash: printf: \`${target}': not a valid identifier`, 2);
  const [format, ...values] = call.operands;
  if (format === undefined) return fail(`printf: usage: ${builtinUsage('printf')}`, 2);
  const clock = io?.wallClock === undefined ? undefined : {
    nowMs: () => io.wallClock!().nowMs(),
    format: (pattern: string, epochMs: number) => io.wallClock!().format(pattern, epochMs, env.getExported().TZ),
  };
  const result = formatPrintf(format, values, clock);
  const errors = result.errors.map((message) => `bash: printf: ${message}\n`).join('');
  if (target !== null) {
    try { assignScalar(env, target, result.output); } catch (e) {
      return fail(e instanceof Error ? e.message : String(e), 1);
    }
    return { output: '', exitCode: result.status, ...(errors === '' ? {} : { stderr: errors }) };
  }
  return { output: result.output, exitCode: result.status, ...(errors === '' ? {} : { stderr: errors }) };
}

function assignScalar(env: Environment, reference: string, value: string): void {
  const element = /^([A-Za-z_][A-Za-z0-9_]*)\[(.+)\]$/.exec(reference);
  if (element === null) {
    env.set(reference, value);
    return;
  }
  const [, name, subscript] = element;
  if (env.isAssoc(name)) {
    env.setAssocElement(name, subscript, value);
    return;
  }
  env.setArrayElement(name, Number(evaluateArithmetic(subscript, env)), value);
}

// ─── read ───────────────────────────────────────────────────────

interface ReadCharacter {
  readonly character: string;
  readonly escaped: boolean;
}

const IFS_WHITESPACE = ' \t\n';

function splitRecord(characters: readonly ReadCharacter[], ifs: string, names: number): string[] {
  const isDelimiter = (c: ReadCharacter): boolean => !c.escaped && ifs.includes(c.character);
  const isWhitespace = (c: ReadCharacter): boolean => isDelimiter(c) && IFS_WHITESPACE.includes(c.character);
  const text = (from: number, to: number): string => characters.slice(from, to).map((c) => c.character).join('');
  const fields: string[] = [];
  let position = 0;
  while (position < characters.length && isWhitespace(characters[position])) position++;
  for (let index = 0; index < names; index++) {
    if (index === names - 1) {
      let end = characters.length;
      while (end > position && isWhitespace(characters[end - 1])) end--;
      const delimiters = characters.slice(position, end).filter(isDelimiter).length;
      if (delimiters === 1 && end > position && isDelimiter(characters[end - 1]) && !isWhitespace(characters[end - 1])) end--;
      fields.push(text(position, end));
      break;
    }
    const start = position;
    while (position < characters.length && !isDelimiter(characters[position])) position++;
    fields.push(text(start, position));
    while (position < characters.length && isWhitespace(characters[position])) position++;
    if (position < characters.length && isDelimiter(characters[position]) && !isWhitespace(characters[position])) {
      position++;
      while (position < characters.length && isWhitespace(characters[position])) position++;
    }
  }
  return fields;
}

function splitWords(characters: readonly ReadCharacter[], ifs: string): string[] {
  const words: string[] = [];
  const isDelimiter = (c: ReadCharacter): boolean => !c.escaped && ifs.includes(c.character);
  const isWhitespace = (c: ReadCharacter): boolean => isDelimiter(c) && IFS_WHITESPACE.includes(c.character);
  let position = 0;
  while (position < characters.length && isWhitespace(characters[position])) position++;
  while (position < characters.length) {
    let word = '';
    while (position < characters.length && !isDelimiter(characters[position])) word += characters[position++].character;
    words.push(word);
    while (position < characters.length && isWhitespace(characters[position])) position++;
    if (position < characters.length && isDelimiter(characters[position]) && !isWhitespace(characters[position])) {
      position++;
      while (position < characters.length && isWhitespace(characters[position])) position++;
    }
  }
  return words;
}

const INT_LIMIT = 2n ** 31n;
const READABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(\[.+\])?$/s;

function builtinRead(args: string[], env: Environment, input?: StdinReader, readFd?: (fd: number) => StdinReader | undefined): BuiltinResult {
  let raw = false;
  let arrayName: string | null = null;
  let delimiter = '\n';
  let limit: number | null = null;
  let exact = false;
  let timeout: number | null = null;
  let fd = 0;
  let prompt = '';
  const names: string[] = [];
  const call = builtinCall('read', args);
  names.push(...call.operands);
  for (const { letter, argument } of call.options) {
    const value = argument ?? '';
    const number = legalNumber(value);
    if (letter === 'r') raw = true;
    else if (letter === 'a') arrayName = value;
    else if (letter === 'd') delimiter = value === '' ? '\0' : value[0];
    else if (letter === 'p') prompt = value;
    else if (letter === 'n' || letter === 'N') {
      if (number === null || number < 0n || number >= INT_LIMIT) return fail(`bash: read: ${value}: invalid number`);
      limit = Number(number);
      exact = letter === 'N';
    } else if (letter === 't') {
      if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(value) || Number(value) < 0) return fail(`bash: read: ${value}: invalid timeout specification`);
      timeout = Number(value);
    } else if (letter === 'u') {
      if (number === null || number < 0n || number >= INT_LIMIT) return fail(`bash: read: ${value}: invalid file descriptor specification`);
      fd = Number(number);
      if (fd > 2 && readFd?.(fd) === undefined) return fail(`bash: read: ${fd}: invalid file descriptor: Bad file descriptor`);
    }
  }
  if (names.length > 0 && !READABLE_NAME.test(names[0])) return fail(`bash: read: \`${names[0]}': not a valid identifier`);
  const source = fd === 0 ? input : readFd?.(fd);
  if (timeout === 0) return { output: '', exitCode: source?.ready() === true ? 0 : 1 };
  if (source?.failure !== undefined) return fail(`bash: read: read error: ${fd}: ${source.failure}`);

  const characters: ReadCharacter[] = [];
  let terminated = false;
  let sawInput = false;
  if (source !== undefined && limit !== null) {
    const chunk = source.readCharacters(limit);
    if (chunk !== null) {
      sawInput = true;
      for (const character of chunk) {
        if (!exact && character === delimiter) { terminated = true; break; }
        characters.push({ character, escaped: false });
      }
      terminated = terminated || (chunk.length === limit);
    }
  } else if (source !== undefined) {
    for (;;) {
      const record = source.readRecord(delimiter);
      if (record === null) break;
      sawInput = true;
      let continued = false;
      for (let index = 0; index < record.text.length; index++) {
        const character = record.text[index];
        if (!raw && character === '\\') {
          if (index + 1 < record.text.length) { characters.push({ character: record.text[++index], escaped: true }); continue; }
          if (record.terminated && delimiter === '\n') { continued = true; continue; }
        }
        characters.push({ character, escaped: false });
      }
      terminated = record.terminated;
      if (!continued) break;
    }
  }
  const status = terminated ? 0 : 1;
  const ifs = env.get('IFS') ?? ' \t\n';
  const failures: string[] = [];
  const store = (action: () => void): void => {
    try { action(); } catch (e) { failures.push(e instanceof Error ? e.message : String(e)); }
  };
  const assign = (name: string, value: string): void => {
    if (failures.length > 0) return;
    if (!READABLE_NAME.test(name)) failures.push(`bash: read: \`${name}': not a valid identifier`);
    else store(() => assignScalar(env, name, value));
  };
  if (!sawInput && source === undefined) {
    for (const name of names.length > 0 ? names : ['REPLY']) assign(name, '');
    return { output: prompt, exitCode: 1 };
  }
  if (arrayName !== null) {
    const words = splitWords(characters, ifs);
    if (READABLE_NAME.test(arrayName)) store(() => env.setArray(arrayName as string, words));
    else failures.push(`bash: read: \`${arrayName}': not a valid identifier`);
  } else if (names.length === 0) {
    store(() => env.set('REPLY', characters.map((c) => c.character).join('')));
  } else {
    const fields = splitRecord(characters, ifs, names.length);
    names.forEach((name, index) => assign(name, fields[index] ?? ''));
  }
  const errors = failures.map((message) => `${message}\n`).join('');
  return { output: '', exitCode: failures.length > 0 ? 1 : status, ...(errors === '' ? {} : { stderr: errors }) };
}

// ─── let ────────────────────────────────────────────────────────

function builtinLet(args: string[], env: Environment): BuiltinResult {
  const expressions = args[0] === '--' ? args.slice(1) : args;
  if (expressions.length === 0) return fail('bash: let: expression expected');
  let result = '0';
  for (const expression of expressions) {
    try {
      result = evaluateArithmetic(expression, env);
    } catch (e) {
      return fail(`bash: let: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { output: '', exitCode: result === '0' ? 1 : 0 };
}
