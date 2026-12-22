import { ArithmeticError } from '@/bash/errors/BashError';
import { BashRuntimeError } from '@/bash/runtime/ParameterExpansion';

const INTEGER = /^\s*[-+]?(?:0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)?\s*$/;

function refuse(expression: string, reason: string): never {
  throw new ArithmeticError(reason, undefined, { expression, reason });
}

export function dashArithmetic(text: string, valueOf: (name: string) => string | undefined): string {
  if (/,/.test(text) || /(?<![\w.])0[0-7]*[89]/.test(text) || /\d#/.test(text)) refuse(text, 'syntax error in expression');
  if (/\*\*/.test(text) || /(?:\+\+|--)\s*(?:$|[^\w\s(+\-~!])/.test(text)) refuse(text, 'operand expected');
  for (const match of text.matchAll(/(?<![\w])[A-Za-z_]\w*(?!\w)(?!\s*=(?!=))/g)) {
    const value = valueOf(match[0]);
    if (value !== undefined && !INTEGER.test(value)) throw new BashRuntimeError(`Illegal number: ${value}`);
  }
  return text.replace(/\+(?=\+)/g, '+ ').replace(/-(?=-)/g, '- ');
}
