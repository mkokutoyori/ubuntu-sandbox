import { BreakSignal, ContinueSignal } from '@/bash/errors/BashError';
import { builtinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import type { Environment } from './Environment';
import { legalNumber } from './ExitStatus';
import { TopLevelJump } from './ParameterExpansion';
import { usageFailure } from './HelpBuiltin';
import { numericOperand } from './NumericOperand';
import { isShellOptionEnabled } from './ShellOptions';

const TOP_LEVEL_ABORT_STATUS = 128;

function complaint(message: string): BuiltinResult {
  return { output: '', stderr: `${message}\n`, exitCode: 1 };
}

export interface LoopDeparture {
  readonly signal: BreakSignal | ContinueSignal;
  readonly complaint: string | null;
}

export function loopDeparture(name: 'break' | 'continue', args: readonly string[], depth: number): LoopDeparture {
  const operand = numericOperand(name, args);
  if ('complaint' in operand) throw new TopLevelJump(operand.complaint.replace(/^bash: /, ''), TOP_LEVEL_ABORT_STATUS);
  if (operand.count <= 0n) return { signal: new BreakSignal(depth), complaint: `bash: ${name}: ${operand.word}: loop count out of range` };
  const levels = Math.min(Number(operand.count), depth);
  return { signal: name === 'break' ? new BreakSignal(levels) : new ContinueSignal(levels), complaint: null };
}

export function shiftPositional(args: readonly string[], env: Environment): BuiltinResult {
  const operand = numericOperand('shift', args);
  if ('complaint' in operand) return complaint(operand.complaint);
  const current = env.getPositionalArgs();
  const outOfRange = `bash: shift: ${operand.word === undefined ? '' : `${operand.word}: `}shift count out of range`;
  if (operand.count < 0n) return complaint(outOfRange);
  if (operand.count > BigInt(current.length)) {
    return isShellOptionEnabled(env, 'shift_verbose') ? complaint(outOfRange) : { output: '', exitCode: 1 };
  }
  if (operand.count > 0n) env.setPositionalArgs(current.slice(Number(operand.count)));
  return { output: '', exitCode: 0 };
}

export function describeCaller(args: readonly string[], env: Environment): BuiltinResult {
  const lines = env.getArray('BASH_LINENO') ?? [];
  const sources = env.getArray('BASH_SOURCE') ?? [];
  if (env.getArray('FUNCNAME') === undefined || lines.length === 0 || sources.length === 0) return { output: '', exitCode: 1 };
  const [word] = builtinCall('caller', args).operands;
  if (word === undefined) return { output: `${lines[0]} ${sources[1] ?? 'NULL'}\n`, exitCode: 0 };
  const frame = legalNumber(word);
  if (frame === null) return usageFailure('caller', `${word}: invalid number`);
  const index = Number(frame);
  const functions = env.getArray('FUNCNAME') ?? [];
  if (lines[index] === undefined || sources[index + 1] === undefined || functions[index + 1] === undefined) return { output: '', exitCode: 1 };
  return { output: `${lines[index]} ${functions[index + 1]} ${sources[index + 1]}\n`, exitCode: 0 };
}
