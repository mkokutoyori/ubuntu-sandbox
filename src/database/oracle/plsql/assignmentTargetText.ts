import { writtenName } from '../naming/QuotedNames';
import type { Expr } from './PlsqlAst';

function dotted(expression: Expr): string | null {
  if (expression.kind === 'ident') return expression.name.toUpperCase();
  if (expression.kind !== 'member') return null;
  const object = dotted(expression.object);
  return object === null ? null : `${object}.${expression.name.toUpperCase()}`;
}

export function refusedTargetText(expression: Expr, bareCalls: ReadonlySet<string>, written?: string): string | null {
  switch (expression.kind) {
    case 'num': return written ?? String(expression.value);
    case 'str': return expression.value;
    case 'null': return ' NULL';
    case 'ident': {
      const name = expression.name.toUpperCase();
      return bareCalls.has(name) ? `${name}()` : writtenName(name);
    }
    case 'member': return dotted(expression);
    case 'call': {
      const given = expression.args.map(argument => refusedTargetText(argument.value, bareCalls, argument.written));
      return given.includes(null) ? null : `${expression.name.toUpperCase()}(${given.join(', ')})`;
    }
    case 'unary': {
      const operand = refusedTargetText(expression.operand, bareCalls);
      return operand === null ? null : `${expression.op}(${operand})`;
    }
    case 'binary': {
      const left = refusedTargetText(expression.left, bareCalls);
      const right = refusedTargetText(expression.right, bareCalls);
      return left === null || right === null ? null : `${expression.op}(${left}, ${right})`;
    }
    default: return null;
  }
}
