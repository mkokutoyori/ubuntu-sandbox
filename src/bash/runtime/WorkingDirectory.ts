import type { Environment } from './Environment';
import type { BuiltinIO, BuiltinResult } from './Builtins';
import { builtinCall } from './BuiltinOptions';
import { usageFailure } from './HelpBuiltin';
import { legalNumber } from './ExitStatus';
import { isShellOptionEnabled } from './ShellOptions';
import { strerror } from '@/network/core/Errno';

function indexIn(word: string): number | null {
  const value = legalNumber(word.slice(1));
  return value === null ? null : Number(value);
}

const DONE: BuiltinResult = { output: '', exitCode: 0 };
const SUCCEEDED = 0;

function failure(message: string): BuiltinResult {
  return { output: '', stderr: `bash: ${message}\n`, exitCode: 1 };
}

function currentDirectory(env: Environment): string {
  return env.get('PWD') ?? '/';
}

function joined(directory: string, name: string): string {
  return name.startsWith('/') ? name : `${directory.endsWith('/') ? directory : `${directory}/`}${name}`;
}

interface Arrival { readonly directory: string }
interface Refusal { readonly reason: string }

function refusalAt(path: string, io: BuiltinIO | undefined): string | null {
  if (io?.stat === undefined) return null;
  const entry = io.stat(path);
  if (!entry) return io.absenceOf?.(path) ?? strerror('ENOENT');
  if (entry.type !== 'directory') return strerror('ENOTDIR');
  return entry.searchable === false ? strerror('EACCES') : null;
}

function logicalPath(path: string, io: BuiltinIO | undefined, checksParents: boolean): Arrival | Refusal {
  const kept: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') { kept.push(part); continue; }
    const reason = checksParents ? refusalAt(`/${kept.join('/')}`, io) : null;
    if (reason !== null) return { reason };
    kept.pop();
  }
  return { directory: `/${kept.join('/')}` };
}

function arrive(name: string, physical: boolean, env: Environment, io: BuiltinIO | undefined): Arrival | Refusal {
  const absolute = joined(currentDirectory(env), name);
  const target = physical ? { directory: io?.physicalPath?.(absolute) ?? absolute } : logicalPath(absolute, io, !env.isDash());
  if ('reason' in target) return target;
  const reason = name === '' ? null : refusalAt(target.directory, io);
  return reason === null ? target : { reason };
}

function moveTo(directory: string, env: Environment): void {
  const previous = currentDirectory(env);
  if (env.get('OLDPWD') === undefined) env.export('OLDPWD', previous);
  else env.set('OLDPWD', previous);
  env.set('PWD', directory);
}

function* candidates(name: string, env: Environment): Generator<{ readonly path: string; readonly announced: boolean }> {
  const searched = env.get('CDPATH');
  if (name.startsWith('/') || searched === undefined || searched === '') {
    yield { path: name, announced: false };
    return;
  }
  for (const prefix of searched.split(':')) yield { path: joined(prefix === '' ? '.' : prefix, name), announced: prefix !== '' };
  yield { path: name, announced: false };
}

export function changeDirectory(args: readonly string[], env: Environment, io?: BuiltinIO): BuiltinResult {
  const { options, operands } = builtinCall('cd', args);
  const links = options.filter(({ letter }) => letter === 'L' || letter === 'P').at(-1);
  const physical = links === undefined ? isShellOptionEnabled(env, 'physical') : links.letter === 'P';
  if (operands.length > 1) return failure('cd: too many arguments');
  let name = operands[0];
  let printed = false;
  if (name === undefined) {
    const home = env.get('HOME');
    if (home === undefined) return failure('cd: HOME not set');
    name = home;
  } else if (name === '-') {
    const previous = env.get('OLDPWD');
    if (previous === undefined) return failure('cd: OLDPWD not set');
    name = previous;
    printed = true;
  }
  let reason = strerror('ENOENT');
  for (const candidate of candidates(name, env)) {
    const outcome = arrive(candidate.path, physical, env, io);
    if ('reason' in outcome) { reason = outcome.reason; continue; }
    moveTo(outcome.directory, env);
    const shown = candidate.announced ? outcome.directory : printed ? name : null;
    return shown === null ? DONE : { output: `${shown}\n`, exitCode: 0 };
  }
  const variable = operands.length === 1 && isShellOptionEnabled(env, 'cdable_vars') ? env.get(name) : undefined;
  if (variable !== undefined) {
    const outcome = arrive(variable, physical, env, io);
    if ('directory' in outcome) {
      moveTo(outcome.directory, env);
      return { output: `${variable}\n`, exitCode: 0 };
    }
    reason = outcome.reason;
  }
  return failure(`cd: ${name}: ${reason}`);
}

export function printDirectory(args: readonly string[], env: Environment, io?: BuiltinIO): BuiltinResult {
  const links = builtinCall('pwd', args).options.at(-1);
  const physical = links === undefined ? isShellOptionEnabled(env, 'physical') : links.letter === 'P';
  const directory = currentDirectory(env);
  return { output: `${physical ? io?.physicalPath?.(directory) ?? directory : directory}\n`, exitCode: 0 };
}

function politeDirectory(path: string, env: Environment): string {
  const home = env.get('HOME');
  if (home !== undefined && home !== '/' && home !== '' && (path === home || path.startsWith(`${home}/`))) return `~${path.slice(home.length)}`;
  return path;
}

interface Listing {
  readonly long?: boolean;
  readonly perLine?: boolean;
  readonly numbered?: boolean;
}

function listing(env: Environment, { long, perLine, numbered }: Listing = {}): BuiltinResult {
  const entries = env.wholeDirectoryStack().map((entry) => (long ? entry : politeDirectory(entry, env)));
  if (numbered) return { output: entries.map((entry, index) => `${String(index).padStart(2)}  ${entry}\n`).join(''), exitCode: 0 };
  return { output: `${entries.join(perLine ? '\n' : ' ')}\n`, exitCode: 0 };
}

function badNumber(name: string, word: string): BuiltinResult {
  return usageFailure(name, `${word}: invalid number`);
}

function badIndex(name: string, stack: readonly string[], word: string): BuiltinResult {
  return failure(stack.length === 0 ? `${name}: directory stack empty` : `${name}: ${word}: directory stack index out of range`);
}

export function listDirectories(args: readonly string[], env: Environment): BuiltinResult {
  const flags = new Set<string>();
  let selected: { readonly word: string; readonly index: number } | null = null;
  const stack = env.wholeDirectoryStack();
  for (const word of args) {
    if (/^-[lcvp]$/.test(word)) { flags.add(word[1]); continue; }
    if (word === '--') break;
    if (word[0] !== '+' && word[0] !== '-') return usageFailure('dirs', `${word}: invalid option`);
    const count = indexIn(word);
    if (count === null) return badNumber('dirs', word);
    selected = { word: word.slice(1), index: word[0] === '+' ? count : stack.length - 1 - count };
  }
  if (flags.has('c')) {
    env.directoryStack().length = 0;
    return DONE;
  }
  const shape = { long: flags.has('l'), perLine: flags.has('p'), numbered: flags.has('v') };
  if (selected === null) return listing(env, shape);
  const entry = stack[selected.index];
  if (entry === undefined) return badIndex('dirs', stack.slice(1), selected.word);
  const shown = shape.long ? entry : politeDirectory(entry, env);
  return { output: `${shape.numbered ? `${String(selected.index).padStart(2)}  ` : ''}${shown}\n`, exitCode: 0 };
}

export function pushDirectory(args: readonly string[], env: Environment, io?: BuiltinIO): BuiltinResult {
  const stack = env.directoryStack();
  const current = currentDirectory(env);
  const plain = args[0] === '--';
  let words = plain ? args.slice(1) : args;
  if (words.length === 0) {
    if (stack.length === 0) return failure('pushd: no other directory');
    const top = stack[0];
    stack[0] = current;
    return enter(top, env, io);
  }
  let stays = false;
  let rotation: number | null = null;
  while (!plain && words.length > 0) {
    const word = words[0];
    if (word === '-n') stays = true;
    else if (word === '--') { words = words.slice(1); break; }
    else if (word === '-' || (word[0] !== '+' && word[0] !== '-')) break;
    else {
      const count = indexIn(word);
      if (count === null) return badNumber('pushd', word);
      rotation = word[0] === '-' ? stack.length - count : count;
      if (rotation > stack.length || rotation < 0) return badIndex('pushd', stack, word);
    }
    words = words.slice(1);
  }
  if (rotation !== null) {
    const whole = [current, ...stack];
    const rotated = [...whole.slice(rotation), ...whole.slice(0, rotation)];
    stack.splice(0, stack.length, ...rotated.slice(1));
    return stays ? DONE : enter(rotated[0], env, io);
  }
  if (words.length === 0) return DONE;
  if (stays) {
    stack.unshift(words[0]);
    return listing(env);
  }
  const moved = changeDirectory(plain ? args : words, env, io);
  if (moved.exitCode !== SUCCEEDED) return { ...moved, stderr: moved.stderr?.replace(/^bash: cd: /, 'bash: pushd: ') };
  stack.unshift(current);
  return { output: moved.output + listing(env).output, exitCode: 0 };
}

export function popDirectory(args: readonly string[], env: Environment, io?: BuiltinIO): BuiltinResult {
  const stack = env.directoryStack();
  let stays = false;
  let chosen: { readonly word: string; readonly count: number } | null = null;
  for (const word of args) {
    if (word === '-n') { stays = true; continue; }
    if (word === '--' || word === '') break;
    if (word[0] !== '+' && word[0] !== '-') return usageFailure('popd', `${word}: invalid argument`);
    const count = indexIn(word);
    if (count === null) return badNumber('popd', word);
    chosen = { word, count };
  }
  const count = chosen?.count ?? 0;
  const position = chosen?.word[0] === '-' ? stack.length - count : count;
  if (Math.abs(count) > stack.length || stack.length === 0) return badIndex('popd', stack, chosen?.word ?? '');
  if (position === 0) {
    if (!stays) {
      const moved = changeDirectory(['--', stack[0]], env, io);
      if (moved.exitCode !== SUCCEEDED) return { ...moved, stderr: moved.stderr?.replace(/^bash: cd: /, 'bash: popd: ') };
    }
    stack.shift();
  } else {
    if (position < 0 || position > stack.length) return badIndex('popd', stack, chosen?.word ?? '');
    stack.splice(position - 1, 1);
  }
  return listing(env);
}

function enter(directory: string, env: Environment, io: BuiltinIO | undefined): BuiltinResult {
  const moved = changeDirectory(['--', directory], env, io);
  return moved.exitCode === SUCCEEDED ? listing(env) : { ...moved, stderr: moved.stderr?.replace(/^bash: cd: /, 'bash: pushd: ') };
}
