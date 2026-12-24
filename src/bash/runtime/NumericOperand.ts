import { legalNumber } from './ExitStatus';
import { TopLevelJump } from './ParameterExpansion';

export type NumericOperand =
  | { readonly count: bigint; readonly word: string | undefined }
  | { readonly complaint: string };

export function numericOperand(name: string, words: readonly string[]): NumericOperand {
  const operands = words[0] === '--' ? words.slice(1) : words;
  const [word] = operands;
  if (word === undefined) return { count: 1n, word };
  const count = legalNumber(word);
  if (count === null) return { complaint: `bash: ${name}: ${word}: numeric argument required` };
  if (operands.length > 1) throw new TopLevelJump(`${name}: too many arguments`, 1);
  return { count, word };
}
