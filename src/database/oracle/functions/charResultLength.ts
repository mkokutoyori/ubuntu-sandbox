import type { Expression } from '../../engine/parser/ASTNode';

export interface CharResult { length: number; fixed: boolean }

export interface ColumnShape { charLength: number | null; temporal: boolean }

export type ColumnLength = (name: string) => ColumnShape | null;

const SAME_AS_FIRST = new Set(['UPPER', 'LOWER', 'INITCAP', 'TRIM', 'LTRIM', 'RTRIM', 'REVERSE', 'NULLIF', 'FIRST_VALUE', 'LAST_VALUE', 'LAG', 'LEAD', 'MIN', 'MAX', 'ANY_VALUE']);
const BYTES_PER_CHAR = 4;
const MAX_VARCHAR2 = 4000;

function literalNumber(expr: Expression | undefined): number | null {
  if (expr === undefined) return null;
  if (expr.type === 'UnaryExpr' && (expr.operator === '-' || expr.operator === '+')) {
    const inner = literalNumber(expr.operand);
    return inner === null ? null : expr.operator === '-' ? -inner : inner;
  }
  return expr.type === 'Literal' && expr.dataType === 'number' ? Number(expr.value) : null;
}

function literalString(expr: Expression | undefined): string | null {
  return expr !== undefined && expr.type === 'Literal' && expr.dataType === 'string' && typeof expr.value === 'string' ? expr.value : null;
}

function clamp(length: number): number {
  return Math.min(MAX_VARCHAR2, Math.max(1, length));
}

export function charResultOf(expr: Expression, columnLength: ColumnLength): CharResult | null {
  const lengthOf = (e: Expression | undefined): number | null => (e === undefined ? null : charResultOf(e, columnLength)?.length ?? null);
  switch (expr.type) {
    case 'ParenExpr': return charResultOf(expr.expr, columnLength);
    case 'Literal': {
      const text = literalString(expr);
      return text === null ? null : { length: Math.max(1, text.length), fixed: true };
    }
    case 'Identifier': {
      if (!expr.table && expr.name.toUpperCase() === 'USER') return { length: 128, fixed: false };
      const length = columnLength(expr.name)?.charLength ?? null;
      return length === null ? null : { length, fixed: false };
    }
    case 'BinaryExpr': {
      if (expr.operator !== '||') return null;
      const left = charResultOf(expr.left, columnLength);
      const right = charResultOf(expr.right, columnLength);
      return left && right ? { length: clamp(left.length + right.length), fixed: left.fixed && right.fixed } : null;
    }
    case 'CastExpr': {
      const target = expr.targetType.name.toUpperCase();
      return (target === 'VARCHAR2' || target === 'CHAR') && expr.targetType.precision !== undefined ? { length: expr.targetType.precision, fixed: false } : null;
    }
    case 'CaseExpr': {
      const branches = [...expr.whenClauses.map(w => w.then), ...(expr.elseClause ? [expr.elseClause] : [])];
      return widest(branches.map(b => charResultOf(b, columnLength)));
    }
    case 'FunctionCall': return functionResult(expr.name.toUpperCase(), expr.args, lengthOf, columnLength);
    default: return null;
  }
}

function widest(results: (CharResult | null)[]): CharResult | null {
  const known = results.filter((r): r is CharResult => r !== null);
  if (known.length === 0 || known.length !== results.filter(r => r !== null).length) return null;
  return { length: Math.max(...known.map(r => r.length)), fixed: false };
}

function functionResult(
  name: string, args: Expression[], lengthOf: (e: Expression | undefined) => number | null, columnLength: ColumnLength,
): CharResult | null {
  const firstResult = args[0] === undefined ? null : charResultOf(args[0], columnLength);
  const first = firstResult?.length ?? null;
  const unit = firstResult?.fixed ? 1 : BYTES_PER_CHAR;
  if (SAME_AS_FIRST.has(name)) {
    const result = args[0] === undefined ? null : charResultOf(args[0], columnLength);
    return result === null ? null : { length: result.length, fixed: result.fixed };
  }
  switch (name) {
    case 'NVL': case 'COALESCE': return widest(args.map(a => charResultOf(a, columnLength)));
    case 'NVL2': return widest(args.slice(1).map(a => charResultOf(a, columnLength)));
    case 'CONCAT': {
      const second = lengthOf(args[1]);
      return first !== null && second !== null ? { length: clamp(first + second), fixed: false } : null;
    }
    case 'DECODE': {
      const results = args.filter((_, i) => (i >= 2 && i % 2 === 0) || (args.length % 2 === 0 && i === args.length - 1 && i >= 3));
      return widest(results.map(r => charResultOf(r, columnLength)));
    }
    case 'SUBSTR': {
      const start = literalNumber(args[1]);
      const count = args[2] === undefined ? null : literalNumber(args[2]);
      if (first === null || start === null) return null;
      const available = start < 0 ? Math.min(first, -start) : Math.max(0, first - Math.max(start, 1) + 1);
      const chars = count === null ? available : Math.min(count, available);
      return { length: clamp(chars * unit), fixed: false };
    }
    case 'LPAD': case 'RPAD': {
      const width = literalNumber(args[1]);
      return width === null ? null : { length: clamp(width * unit), fixed: false };
    }
    case 'REPLACE': {
      if (first === null) return null;
      return { length: clamp(args.length < 3 ? first : first * 2), fixed: false };
    }
    case 'TRANSLATE': case 'REGEXP_SUBSTR': return first === null ? null : { length: clamp(first * unit), fixed: false };
    case 'RAWTOHEX': return first === null ? null : { length: clamp(first * 2), fixed: false };
    case 'TO_CHAR': {
      const format = literalString(args[1]);
      const temporal = args[0] !== undefined && isTemporal(args[0], columnLength);
      if (args.length === 1) {
        const digits = literalNumber(args[0]);
        return { length: temporal ? 18 : digits === null ? 40 : String(digits).length, fixed: false };
      }
      if (format === null) return null;
      const length = temporal ? dateFormatLength(format) : numberFormatLength(format);
      return length === null ? null : { length, fixed: false };
    }
    case 'SYS_CONTEXT': return { length: 256, fixed: false };
    case 'CHR': return { length: 1, fixed: false };
    case 'SOUNDEX': return { length: 4, fixed: false };
    case 'USER': return { length: 128, fixed: false };
    case 'LISTAGG': return { length: MAX_VARCHAR2, fixed: false };
    default: return null;
  }
}

function isTemporal(expr: Expression, columnLength: ColumnLength): boolean {
  if (expr.type === 'ParenExpr') return isTemporal(expr.expr, columnLength);
  if (expr.type === 'Identifier') {
    const name = expr.name.toUpperCase();
    if (!expr.table && ['SYSDATE', 'CURRENT_DATE', 'SYSTIMESTAMP', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP'].includes(name)) return true;
    return columnLength(expr.name)?.temporal ?? false;
  }
  if (expr.type === 'Literal') return expr.dataType === 'date' || expr.dataType === 'timestamp';
  if (expr.type === 'FunctionCall') return ['TRUNC', 'ROUND', 'ADD_MONTHS', 'LAST_DAY', 'NEXT_DAY', 'TO_DATE'].includes(expr.name.toUpperCase()) && (expr.name.toUpperCase() === 'TO_DATE' || ['ADD_MONTHS', 'LAST_DAY', 'NEXT_DAY'].includes(expr.name.toUpperCase()) || (expr.args[0] !== undefined && isTemporal(expr.args[0], columnLength)));
  return false;
}

const DATE_ELEMENTS: [string, number][] = [['MONTH', 36], ['YYYY', 4], ['HH24', 2], ['HH12', 2], ['MON', 12], ['DAY', 36], ['YY', 2], ['MM', 2], ['DD', 2], ['HH', 2], ['MI', 2], ['SS', 2], ['DY', 12]];

function dateFormatLength(format: string): number | null {
  let rest = format.toUpperCase();
  let total = 0;
  while (rest.length > 0) {
    const element = DATE_ELEMENTS.find(([name]) => rest.startsWith(name));
    if (element) { total += element[1]; rest = rest.slice(element[0].length); continue; }
    if (/^[A-Z]/.test(rest)) return null;
    total += 1;
    rest = rest.slice(1);
  }
  return Math.min(MAX_VARCHAR2, Math.max(1, total));
}

function numberFormatLength(format: string): number | null {
  const bare = format.toUpperCase().replace(/^FM/, '');
  return /^[09GDL.,$S]+$/.test(bare) ? bare.length + 1 : null;
}
