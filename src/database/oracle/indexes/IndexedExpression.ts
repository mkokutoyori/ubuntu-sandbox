import type { Expression, FunctionCallExpr, SelectStatement } from '../../engine/parser/ASTNode';
import type { CellValue, ColumnMeta, IndexMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { OracleLexer } from '../OracleLexer';
import { OracleParser } from '../OracleParser';
import { withoutParentheses } from '../expressions/DictionaryText';

const PARSED_AT_MOST = 512;
const parsedTexts = new Map<string, Expression | null>();

export function expressionWrittenAs(text: string): Expression | null {
  const known = parsedTexts.get(text);
  if (known !== undefined) return known;
  let parsed: Expression | null = null;
  try {
    parsed = (new OracleParser().parse(new OracleLexer().tokenize(`SELECT ${text} FROM DUAL`)) as SelectStatement).columns[0].expr;
  } catch {
    parsed = null;
  }
  if (parsedTexts.size >= PARSED_AT_MOST) parsedTexts.delete(parsedTexts.keys().next().value as string);
  parsedTexts.set(text, parsed);
  return parsed;
}

export function everyNode(root: unknown, visit: (node: Expression) => void): void {
  if (root === null || typeof root !== 'object') return;
  if (Array.isArray(root)) { root.forEach(item => everyNode(item, visit)); return; }
  if ('type' in root) visit(root as Expression);
  for (const [key, value] of Object.entries(root)) if (key !== 'position') everyNode(value, visit);
}

export function lastOperandOffset(expr: Expression): number {
  let last = expr.position.offset;
  everyNode(expr, node => { if (node.type === 'Literal' || node.type === 'Identifier') last = Math.max(last, node.position?.offset ?? 0); });
  return last;
}

export const comparedOffset = (expr: Expression): number => withoutParentheses(expr).position.offset;

export function sameWhateverTheOrder(text: string): string {
  const ordered = (written: Expression): string => {
    const expr = withoutParentheses(written);
    if (expr.type !== 'BinaryExpr') return expr.type === 'Literal' ? `L${String(expr.value)}` : JSON.stringify(expr, (key, value) => (key === 'position' || key === 'written' ? undefined : value));
    const sides = [ordered(expr.left), ordered(expr.right)];
    if (expr.operator === '+' || expr.operator === '*') sides.sort();
    return `(${sides.join(expr.operator)})`;
  };
  const parsed = expressionWrittenAs(text);
  return parsed === null ? text : ordered(parsed);
}

const IMPURE: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'USERENV', 'DBTIMEZONE', 'SESSIONTIMEZONE', 'REGEXP_REPLACE']);

export function impureOffset(expr: Expression): number | null {
  let found: number | null = null;
  everyNode(expr, node => {
    if (found !== null) return;
    if ((node.type === 'FunctionCall' && node.schema === undefined || node.type === 'Identifier' && node.table === undefined) && IMPURE.has(node.name.toUpperCase())) found = node.position.offset;
    else if (node.type === 'FunctionCall' && node.schema === undefined && node.name.toUpperCase() === 'TO_DATE' && !namesAFourDigitYear(node)) found = node.args[0]?.position.offset ?? node.position.offset;
  });
  return found;
}

function namesAFourDigitYear(call: FunctionCallExpr): boolean {
  const format = call.args[1];
  return format !== undefined && (format.type !== 'Literal' || /YYYY|RRRR|SYEAR/i.test(String(format.value)));
}

export type RowExpression = (expr: Expression, row: StorageRow, columns: ColumnMeta[]) => CellValue;

interface ComputedKey {
  readonly inputs: readonly CellValue[];
  readonly key: readonly CellValue[];
}

export class IndexedKeys {
  private readonly computed = new WeakMap<IndexMeta, WeakMap<StorageRow, ComputedKey>>();

  constructor(private readonly evaluate: RowExpression) {}

  keyOf(index: IndexMeta, table: TableMeta, row: StorageRow): readonly CellValue[] {
    let known = this.computed.get(index);
    if (known === undefined) this.computed.set(index, known = new WeakMap());
    const remembered = known.get(row);
    if (remembered !== undefined && remembered.inputs.length === row.length && remembered.inputs.every((value, position) => value === row[position])) return remembered.key;
    const key = index.columns.map((column, position) => {
      const expression = index.expressions?.[position] ?? null;
      const parsed = expression === null ? null : expressionWrittenAs(expression);
      return (parsed === null ? row[table.columns.findIndex(({ name }) => name.toUpperCase() === column.toUpperCase())] : this.evaluate(parsed, row, table.columns)) ?? null;
    });
    known.set(row, { inputs: [...row], key });
    return key;
  }
}
