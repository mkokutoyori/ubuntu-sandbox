import { builtinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import type { Environment } from './Environment';
import { legalNumber } from './ExitStatus';
import type { StdinReader } from './StdinSource';

const DEFAULT_QUANTUM = 5000;
const UNSIGNED_INT_LIMIT = 2n ** 32n;
const INT_LIMIT = 2n ** 31n;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export type LineCallback = { readonly command: string; readonly index: number; readonly line: string };

function refusal(name: string, message: string, exitCode = 1): BuiltinResult {
  return { output: '', stderr: `bash: ${name}: ${message}\n`, exitCode };
}

export function* runMapfile(
  name: string, args: readonly string[], env: Environment,
  descriptor: (fd: number) => StdinReader | undefined,
): Generator<LineCallback, BuiltinResult, void> {
  const { options, operands } = builtinCall(name, args);
  let delimiter = '\n';
  let fd = 0;
  let goal = 0;
  let origin: number | null = null;
  let skipped = 0;
  let quantum = DEFAULT_QUANTUM;
  let callback: string | null = null;
  let chops = false;
  for (const { letter, argument } of options) {
    const word = argument ?? '';
    const value = legalNumber(word);
    const outside = value === null || value < 0n || value >= UNSIGNED_INT_LIMIT;
    if (letter === 't') chops = true;
    else if (letter === 'd') delimiter = word === '' ? '\0' : word[0];
    else if (letter === 'C') callback = word;
    else if (letter === 'u') {
      if (value === null || value < 0n || value >= INT_LIMIT) return refusal(name, `${word}: invalid file descriptor specification`);
      fd = Number(value);
      if (fd > 2 && descriptor(fd) === undefined) return refusal(name, `${fd}: invalid file descriptor: Bad file descriptor`);
    } else if (letter === 'n' || letter === 's') {
      if (outside) return refusal(name, `${word}: invalid line count`);
      if (letter === 'n') goal = Number(value);
      else skipped = Number(value);
    } else if (letter === 'O') {
      if (outside) return refusal(name, `${word}: invalid array origin`);
      origin = Number(value);
    } else if (letter === 'c') {
      if (outside || value === 0n) return refusal(name, `${word}: invalid callback quantum`);
      quantum = Number(value);
    }
  }
  const target = operands[0] ?? 'MAPFILE';
  if (target === '') return refusal(name, 'empty array variable name', 2);
  if (!IDENTIFIER.test(target)) return refusal(name, `\`${target}': not a valid identifier`);
  if (env.isReadonly(target)) return { output: '', stderr: `bash: ${target}: readonly variable\n`, exitCode: 1 };
  if (env.isAssoc(target)) return refusal(name, `${target}: not an indexed array`);
  if (origin === null) env.setArray(target, []);
  const source = descriptor(fd);
  for (let count = 0; count < skipped && source?.readRecord(delimiter) != null; count++);
  for (let count = 1, index = origin ?? 0; goal === 0 || count <= goal; count++, index++) {
    const record = source?.readRecord(delimiter) ?? null;
    if (record === null) break;
    const line = chops || !record.terminated || delimiter === '\0' ? record.text : record.text + delimiter;
    if (callback !== null && count % quantum === 0) yield { command: callback, index, line };
    env.setArrayElement(target, index, line);
  }
  return { output: '', exitCode: 0 };
}
