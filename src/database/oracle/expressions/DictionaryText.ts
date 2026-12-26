import type { CaseExpr, CastExpr, Expression, FunctionCallExpr } from '../../engine/parser/ASTNode';
import { COMPARISONS, NEGATED } from '../plan/PredicateText';
import { constantOf } from '../plan/PlanConstant';

export interface DictionaryReading {
  isNumber(expr: Expression): boolean;
  readonly dateFormat?: string;
  ownerOf?(call: FunctionCallExpr): string | undefined;
}

const PRECEDENCE: Readonly<Record<string, number>> = { '||': 1, '+': 1, '-': 1, '*': 2, '/': 2 };
const ATOM = 3;
const TEXT_ARGUMENTS: Readonly<Record<string, readonly number[]>> = {
  UPPER: [0], LOWER: [0], INITCAP: [0], LENGTH: [0], LENGTHB: [0], ASCII: [0], SUBSTR: [0], SUBSTRB: [0], INSTR: [0, 1], LPAD: [0, 2], RPAD: [0, 2],
  LTRIM: [0, 1], RTRIM: [0, 1], TRIM: [0], REPLACE: [0, 1, 2], TRANSLATE: [0, 1, 2], SOUNDEX: [0],
};
const SUPPLIED_PACKAGE = /^(?:DBMS|UTL)_\w+$/i;
const PATTERN_FUNCTION = /^REGEXP_/;

const quoted = (name: string): string => `"${name.toUpperCase()}"`;
const spelled = (text: string): string => `'${text.replace(/'/g, "''")}'`;

export function withoutParentheses(expr: Expression): Expression {
  return expr.type === 'ParenExpr' ? withoutParentheses(expr.expr) : expr;
}

interface Grouping {
  readonly inside: 'AND' | 'OR' | null;
  readonly always: boolean;
}

export class DictionaryText {
  constructor(private readonly reading: DictionaryReading) {}

  of(expr: Expression): string | null {
    try {
      return this.value(expr);
    } catch (failure) {
      if (failure instanceof NoDictionaryText) return null;
      throw failure;
    }
  }

  ofCondition(expr: Expression): string | null {
    try {
      return this.condition(expr, false, { inside: null, always: false });
    } catch (failure) {
      if (failure instanceof NoDictionaryText) return null;
      throw failure;
    }
  }

  private value(written: Expression): string {
    const expr = withoutParentheses(written);
    const day = expr.type === 'Literal' || expr.type === 'FunctionCall' ? constantOf(expr)?.day ?? null : null;
    if (day !== null) return `TO_DATE(' ${day}', 'syyyy-mm-dd hh24:mi:ss')`;
    switch (expr.type) {
      case 'Identifier': return [expr.schema, expr.table, expr.name].filter((part): part is string => part !== undefined).map(quoted).join('.');
      case 'AttributeExpr': return `${this.value(expr.expr)}.${quoted(expr.attribute)}`;
      case 'Literal':
        if (expr.emptyString === true) return "''";
        if (expr.value === null || expr.dataType === 'null') return 'NULL';
        if (expr.dataType === 'string') return spelled(String(expr.value));
        if (expr.dataType === 'number') return expr.written ?? String(expr.value);
        throw new NoDictionaryText();
      case 'UnaryExpr':
        if (expr.operator === '-') return `(-${this.operand(expr.operand, ATOM)})`;
        if (expr.operator === '+') return this.value(expr.operand);
        throw new NoDictionaryText();
      case 'BinaryExpr': return this.operation(expr.operator, expr.left, expr.right);
      case 'FunctionCall': return this.call(expr);
      case 'CastExpr': return this.cast(expr);
      case 'CaseExpr': return this.choice(expr);
      default: throw new NoDictionaryText();
    }
  }

  private operation(operator: string, left: Expression, right: Expression): string {
    const rank = PRECEDENCE[operator];
    if (rank === undefined) throw new NoDictionaryText();
    const side = (expr: Expression, atLeast: number): string => (operator === '||' && this.reading.isNumber(withoutParentheses(expr)) ? this.asText(expr) : this.operand(expr, atLeast));
    return `${side(left, rank)}${operator}${side(right, rank + 1)}`;
  }

  private operand(written: Expression, atLeast: number): string {
    const expr = withoutParentheses(written);
    const rank = expr.type === 'BinaryExpr' ? PRECEDENCE[expr.operator] ?? 0 : ATOM;
    return rank < atLeast ? `(${this.value(expr)})` : this.value(expr);
  }

  private asText(written: Expression): string {
    const expr = withoutParentheses(written);
    return this.reading.isNumber(expr) ? `TO_CHAR(${this.value(expr)})` : this.value(expr);
  }

  private call(expr: FunctionCallExpr): string {
    if (expr.over !== undefined || expr.withinGroup !== undefined || expr.keep !== undefined || expr.conversionDefault !== undefined) throw new NoDictionaryText();
    const name = expr.name.toUpperCase();
    const args = expr.args;
    if (name === 'EXTRACT') return `EXTRACT(${String((args[0] as { value?: unknown }).value)} FROM ${this.value(args[1])})`;
    if (name === 'TRIM' && args.length === 3) return this.trimmed(args);
    if (name === 'CONCAT' && args.length === 2) return this.operation('||', args[0], args[1]);
    if (name === 'NULLIF' && args.length === 2) return `CASE ${this.value(args[0])} WHEN ${this.value(args[1])} THEN NULL ELSE ${this.value(args[0])} END `;
    if (name === 'NVL' && args.length === 2) return `NVL(${this.value(args[0])},${this.alikeTo(args[0], args[1])})`;
    if ((name === 'TRUNC' || name === 'ROUND') && args.length === 2 && args[1].type === 'Literal' && args[1].dataType === 'string') return `${name}(${this.value(args[0])},'fm${String(args[1].value).toLowerCase()}')`;
    if (name === 'TO_NUMBER' && args.length > 0) return `TO_NUMBER(${[this.asText(args[0]), ...args.slice(1).map(arg => this.value(arg))].join(',')})`;
    if (name === 'TO_CHAR' && args.length === 1 && this.reading.dateFormat !== undefined && !this.reading.isNumber(args[0])) return `TO_CHAR(${this.value(args[0])},${spelled(this.reading.dateFormat)})`;
    const textual = name === 'DECODE' && args.length > 2 && !this.reading.isNumber(args[2]);
    const isResult = (position: number): boolean => position > 1 && (position % 2 === 0 || position === args.length - 1);
    const texts = args.map((arg, position) => (TEXT_ARGUMENTS[name]?.includes(position) || (textual && isResult(position)) ? this.asText(arg) : this.value(arg)));
    if (PATTERN_FUNCTION.test(name)) return ` ${name} (${texts.join(',')})`;
    const owner = this.reading.ownerOf?.(expr) ?? (expr.schema !== undefined && SUPPLIED_PACKAGE.test(expr.schema) ? `SYS.${expr.schema}` : expr.schema);
    const path = owner === undefined ? name : [...owner.split('.'), expr.name].map(quoted).join('.');
    return `${path}(${texts.join(',')})`;
  }

  private alikeTo(first: Expression, second: Expression): string {
    const literal = withoutParentheses(second);
    if (this.reading.isNumber(first) && literal.type === 'Literal' && literal.dataType === 'string' && String(literal.value).trim() !== '' && !Number.isNaN(Number(literal.value))) return String(Number(literal.value));
    return this.reading.isNumber(first) || !this.reading.isNumber(second) ? this.value(second) : this.asText(second);
  }

  private trimmed([source, characters, side]: readonly Expression[]): string {
    const from = String((side as { value?: unknown }).value);
    const removed = this.value(characters);
    if (from === 'BOTH') return removed === "' '" ? `TRIM(${this.asText(source)})` : `TRIM(${removed} FROM ${this.asText(source)})`;
    return `${from === 'LEADING' ? 'LTRIM' : 'RTRIM'}(${this.asText(source)}${removed === "' '" ? '' : `,${removed}`})`;
  }

  private cast(expr: CastExpr): string {
    if (expr.conversionDefault !== undefined || expr.validate !== undefined || expr.targetType.written === undefined) throw new NoDictionaryText();
    return `CAST(${this.value(expr.expr)} AS ${expr.targetType.written})`;
  }

  private choice(expr: CaseExpr): string {
    const otherwise = expr.elseClause === undefined ? '' : ` ELSE ${this.value(expr.elseClause)}`;
    const compared = expr.operand === undefined ? this.sameComparedValue(expr) : { operand: this.value(expr.operand), clauses: expr.whenClauses.map(({ when, then }) => ({ value: this.value(when), then })) };
    if (compared !== null) return `CASE ${compared.operand}${compared.clauses.map(({ value, then }) => ` WHEN ${value} THEN ${this.value(then)}`).join('')}${otherwise} END `;
    return `CASE ${expr.whenClauses.map(({ when, then }) => ` WHEN ${this.condition(when, false, { inside: null, always: true })} THEN ${this.value(then)}`).join('')}${otherwise} END `;
  }

  private sameComparedValue(expr: CaseExpr): { operand: string; clauses: { value: string; then: Expression }[] } | null {
    const clauses: { value: string; then: Expression }[] = [];
    let operand: string | null = null;
    for (const { when, then } of expr.whenClauses) {
      const test = withoutParentheses(when);
      const sides = test.type === 'BinaryExpr' && test.operator === '=' ? [[test.left, test.right]]
        : test.type === 'InExpr' && !test.negated && Array.isArray(test.values) ? test.values.map(value => [test.expr, value]) : null;
      if (sides === null) return null;
      for (const [left, right] of sides) {
        const [column, value] = withoutParentheses(left).type === 'Literal' ? [right, left] : [left, right];
        const text = this.value(column);
        if (operand !== null && operand !== text) return null;
        operand = text;
        clauses.push({ value: this.value(value), then });
      }
    }
    return operand === null ? null : { operand, clauses };
  }

  private condition(written: Expression, negated: boolean, grouping: Grouping): string {
    const expr = withoutParentheses(written);
    const either = (texts: readonly string[], isOr: boolean): string => {
      const text = texts.join(isOr ? ' OR ' : ' AND ');
      const alone = grouping.inside === (isOr ? 'OR' : 'AND') || (!grouping.always && (!isOr || grouping.inside === null));
      return texts.length > 1 && !alone ? `(${text})` : text;
    };
    switch (expr.type) {
      case 'BinaryExpr': {
        const operator = expr.operator.toUpperCase();
        if (operator === 'AND' || operator === 'OR') {
          const isOr = (operator === 'OR') !== negated;
          return either(this.sameOperator(expr, operator).map(part => this.condition(part, negated, { inside: isOr ? 'OR' : 'AND', always: grouping.always })), isOr);
        }
        const comparison = COMPARISONS[operator];
        if (comparison === undefined) throw new NoDictionaryText();
        return `${this.value(expr.left)}${negated ? NEGATED[comparison] : comparison}${this.value(expr.right)}`;
      }
      case 'UnaryExpr':
        if (expr.operator.toUpperCase() !== 'NOT') throw new NoDictionaryText();
        return this.condition(expr.operand, !negated, grouping);
      case 'IsNullExpr': return `${this.value(expr.expr)} IS ${expr.negated !== negated ? 'NOT ' : ''}NULL`;
      case 'LikeExpr': return `${this.value(expr.expr)}${expr.negated !== negated ? ' NOT' : ''} LIKE ${this.value(expr.pattern)}${expr.escape === undefined ? '' : ` ESCAPE ${this.value(expr.escape)}`}`;
      case 'BetweenExpr': {
        const outside = expr.negated !== negated;
        const tested = this.value(expr.expr);
        return either([`${tested}${outside ? '<' : '>='}${this.value(expr.low)}`, `${tested}${outside ? '>' : '<='}${this.value(expr.high)}`], outside);
      }
      case 'InExpr': {
        if (!Array.isArray(expr.values)) throw new NoDictionaryText();
        const outside = expr.negated !== negated;
        const tested = this.value(expr.expr);
        return either(expr.values.map(value => `${tested}${outside ? '<>' : '='}${this.value(value)}`), !outside);
      }
      case 'FunctionCall': return negated ? `NOT ${this.value(expr)}` : this.value(expr);
      default: throw new NoDictionaryText();
    }
  }

  private sameOperator(expr: Expression, operator: string): Expression[] {
    const inner = withoutParentheses(expr);
    return inner.type === 'BinaryExpr' && inner.operator.toUpperCase() === operator
      ? [...this.sameOperator(inner.left, operator), ...this.sameOperator(inner.right, operator)] : [expr];
  }
}

class NoDictionaryText extends Error {}
