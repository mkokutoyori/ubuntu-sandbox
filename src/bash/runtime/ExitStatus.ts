import { TopLevelJump } from '@/bash/runtime/ParameterExpansion';

const EX_BADUSAGE = 2;
const INTMAX_LIMIT = 2n ** 63n;

export interface RequestedStatus {
  readonly status: number;
  readonly complaint: string | null;
}

export function legalNumber(text: string): bigint | null {
  const digits = /^\s*([+-]?)(\d+)\s*$/.exec(text);
  if (digits === null) return null;
  const magnitude = BigInt(digits[2]);
  const value = digits[1] === '-' ? -magnitude : magnitude;
  return value >= -INTMAX_LIMIT && value < INTMAX_LIMIT ? value : null;
}

export function requestedStatus(name: string, words: readonly string[], inherited: number): RequestedStatus {
  const operands = words[0] === '--' ? words.slice(1) : words;
  if (operands.length === 0) return { status: inherited, complaint: null };
  const value = legalNumber(operands[0]);
  if (value === null) return { status: EX_BADUSAGE, complaint: `bash: ${name}: ${operands[0]}: numeric argument required` };
  if (operands.length > 1) throw new TopLevelJump(`${name}: too many arguments`, 1);
  return { status: Number(BigInt.asUintN(8, value)), complaint: null };
}
