import type { ColumnDataType } from '../../engine/catalog/DataType';
import { isCharacterType } from '../../engine/catalog/DataType';
import type { Expression, FunctionCallExpr, LiteralExpr } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';
import { withoutParentheses } from '../expressions/DictionaryText';
import { tokenizeDateFormat } from '../functions/dateFormatModel';
import { everyNode } from '../indexes/IndexedExpression';
import { sysPackageAccess } from '../naming/SysPackages';
import { dateTimeKindOf } from '../plsql/DateTimeValue';

export interface CheckConditionScope {
  typeOf(expr: Expression): ColumnDataType;
  assertImplicitDate(text: string): void;
  isAggregate(call: FunctionCallExpr): boolean;
}

const VARYING_VALUES: ReadonlySet<string> = new Set([
  'SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'USERENV', 'SESSIONTIMEZONE', 'DBTIMEZONE',
]);
const ROW_NUMBERS: ReadonlySet<string> = new Set(['ROWNUM', 'LEVEL']);
const COMPARISONS: ReadonlySet<string> = new Set(['=', '!=', '<>', '^=', '<', '>', '<=', '>=']);
const DATE_ARGUMENTS: Readonly<Record<string, readonly number[]>> = { ADD_MONTHS: [0], LAST_DAY: [0], MONTHS_BETWEEN: [0, 1], NEXT_DAY: [0], NEW_TIME: [0] };
const FULL_YEARS: ReadonlySet<string> = new Set(['YYYY', 'SYYYY', 'RRRR', 'IYYY', 'YEAR', 'SYEAR']);
const MONTHS: ReadonlySet<string> = new Set(['MM', 'MON', 'MONTH', 'RM', 'DDD']);

const isNull = (expr: Expression): boolean => expr.type === 'Literal' && expr.dataType === 'null';
const textOf = (expr: Expression | undefined): string | undefined =>
  (expr?.type === 'Literal' && (expr as LiteralExpr).dataType === 'string' ? String((expr as LiteralExpr).value) : undefined);

const namesFixedDay = (format: string): boolean => {
  const elements = tokenizeDateFormat(format).flatMap(token => (token.kind === 'element' ? [token.name] : []));
  return elements.includes('J') || (elements.some(name => FULL_YEARS.has(name)) && elements.some(name => MONTHS.has(name)));
};

export class CheckConditionRules {
  constructor(private readonly scope: CheckConditionScope) {}

  assert(condition: Expression): void {
    everyNode(condition, node => this.assertNode(node));
  }

  private assertNode(node: Expression): void {
    switch (node.type) {
      case 'Identifier':
        if (node.table === undefined) this.assertName(node, node.name.toUpperCase());
        else if (sysPackageAccess(node.table.toUpperCase()) !== null) throw oracleFailureAt(node.position.offset, ORACLE_ERRORS.ORA_00904, `${node.table}"."${node.name}`.toUpperCase());
        return;
      case 'SequenceExpr':
        throw oracleFailureAt(node.position.offset, ORACLE_ERRORS.ORA_00904, `${node.sequenceName}"."${node.operation}`.toUpperCase());
      case 'UnaryExpr':
        if (node.operator === 'PRIOR') throw oracleFailureAt(node.position.offset, ORACLE_ERRORS.ORA_00976);
        return;
      case 'BinaryExpr':
        if (COMPARISONS.has(node.operator)) this.assertCompared(node.left, node.right);
        return;
      case 'BetweenExpr':
        this.assertCompared(node.expr, node.low);
        this.assertCompared(node.expr, node.high);
        return;
      case 'InExpr':
        if (Array.isArray(node.values)) node.values.forEach(value => this.assertCompared(node.expr, value));
        return;
      case 'CastExpr':
        if (dateTimeKindOf(node.targetType.name) === 'DATE') this.assertNoTextAsDate(node.expr);
        return;
      case 'FunctionCall':
        if (node.schema !== undefined) throw oracleFailureAt(node.position.offset, ORACLE_ERRORS.ORA_00904, `${node.schema}"."${node.name}`.toUpperCase());
        this.assertCall(node, node.name.toUpperCase());
        return;
      default:
    }
  }

  private assertName(node: Expression, name: string): void {
    if (ROW_NUMBERS.has(name)) throw oracleFailureAt(node.position.offset, ORACLE_ERRORS.ORA_00976);
    if (VARYING_VALUES.has(name)) this.refuseVarying(node);
  }

  private assertCall(call: FunctionCallExpr, name: string): void {
    if (this.scope.isAggregate(call)) throw oracleFailureAt(call.position.offset, ORACLE_ERRORS.ORA_00934);
    this.assertName(call, name);
    if (name === 'TO_DATE') this.assertFixedDate(call, position => this.refuseVarying(call.args[position]));
    if (name === 'TO_TIMESTAMP') this.assertFixedDate(call, () => { throw oracleFailureAt(call.position.offset, ORACLE_ERRORS.ORA_30075); });
    if (name === 'NVL' && call.args.length === 2 && this.kindOf(call.args[0]) === 'DATE') this.assertNoTextAsDate(call.args[1]);
    for (const position of DATE_ARGUMENTS[name] ?? []) if (call.args[position] !== undefined) this.assertNoTextAsDate(call.args[position]);
  }

  private assertFixedDate(call: FunctionCallExpr, refuse: (position: number) => void): void {
    const [value, format] = call.args;
    if (value === undefined) return;
    if (format === undefined) {
      if (!/\d{4}/.test(textOf(value) ?? '')) refuse(0);
      return;
    }
    const written = textOf(format);
    if (written === undefined) refuse(1);
    else if (!namesFixedDay(written)) refuse(0);
  }

  private assertCompared(left: Expression, right: Expression): void {
    this.assertAgainst(left, right);
    this.assertAgainst(right, left);
  }

  private assertAgainst(dated: Expression, other: Expression): void {
    const kind = this.kindOf(dated);
    if (kind === null) return;
    const type = this.scope.typeOf(other);
    const { offset } = withoutParentheses(other).position;
    if (kind === 'DATE' && isNull(other)) this.refuseVarying(other);
    if (dateTimeKindOf(type.name) !== null || isNull(other)) return;
    if (!isCharacterType(type)) {
      if (type.name === 'NUMBER') throw oracleFailureAt(withoutParentheses(dated).position.offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, 'NUMBER', kind);
      return;
    }
    if (kind === 'TIMESTAMP WITH TIME ZONE') throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_30075);
    if (kind !== 'DATE') return;
    const text = textOf(other);
    if (text !== undefined) this.scope.assertImplicitDate(text);
    this.refuseVarying(other);
  }

  private assertNoTextAsDate(expr: Expression): void {
    if (isCharacterType(this.scope.typeOf(expr))) this.refuseVarying(expr);
  }

  private kindOf(expr: Expression): ReturnType<typeof dateTimeKindOf> {
    return dateTimeKindOf(this.scope.typeOf(expr).name);
  }

  private refuseVarying(expr: Expression): never {
    throw oracleFailureAt(withoutParentheses(expr).position.offset, ORACLE_ERRORS.ORA_02436);
  }
}
