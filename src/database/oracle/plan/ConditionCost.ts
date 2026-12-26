import type { Expression } from '../../engine/parser/ASTNode';
import { withImpliedConversions, type ColumnType } from './ImpliedConversions';
import { conjunctsOf, disjunctsOf } from './PredicateText';
import { runtimeValueOf } from './RuntimeValue';
import { columnReference, comparisonsOf, conjunctionSelectivity, type ColumnLookup } from './Selectivity';

const COMPARISON = 50;
const NULL_TEST = 20;
const PATTERN = 100;
const ARITHMETIC = 50;
const DATE_ARITHMETIC = 450;
const TEMPORAL_CONVERSION = 250;
const USUAL_CALL = 100;
const CALLS: Readonly<Record<string, number>> = { INTERNAL_FUNCTION: 0, LENGTH: 50, TRUNC: 250, SYS_CONTEXT: 250, TO_TIMESTAMP: 250, SYS_EXTRACT_UTC: 500 };

const holdsMoment = (expr: Expression): boolean => runtimeValueOf(expr)?.isMoment === true || (expr.type === 'BinaryExpr' && (holdsMoment(expr.left) || holdsMoment(expr.right)));

function operandCost(expr: Expression): number {
  switch (expr.type) {
    case 'ParenExpr': return operandCost(expr.expr);
    case 'Identifier': return runtimeValueOf(expr)?.evaluation ?? 0;
    case 'FunctionCall': return (CALLS[expr.name.toUpperCase()] ?? USUAL_CALL) + expr.args.reduce((sum, argument) => sum + operandCost(argument), 0);
    case 'BinaryExpr': return (holdsMoment(expr) ? DATE_ARITHMETIC : ARITHMETIC) + operandCost(expr.left) + operandCost(expr.right);
    default: return 0;
  }
}

export function asSeparateBounds(part: Expression): Expression[] {
  if (part.type === 'ParenExpr') return conjunctsOf(part).length > 1 ? conjunctsOf(part).flatMap(asSeparateBounds) : [part];
  if (part.type !== 'BetweenExpr' || part.negated) return [part];
  const { position, expr: left } = part;
  return [{ type: 'BinaryExpr', position, operator: '>=', left, right: part.low }, { type: 'BinaryExpr', position, operator: '<=', left, right: part.high }];
}

export class ConditionCost {
  constructor(private readonly lookup: ColumnLookup, private readonly columnType: ColumnType) {}

  inEvaluationOrder(parts: readonly Expression[]): readonly Expression[] {
    const separate = parts.flatMap(asSeparateBounds);
    const rank = new Map(separate.map(part => [part, this.of(part) / Math.max(Number.EPSILON, 1 - this.share([part]))]));
    return separate.sort((left, right) => rank.get(left)! - rank.get(right)!);
  }

  ofAll(ordered: readonly Expression[]): number {
    return ordered.reduce((sum, part, at) => sum + this.of(part) * this.share(ordered.slice(0, at)), 0);
  }

  private share(parts: readonly Expression[]): number {
    return parts.length === 0 ? 1 : conjunctionSelectivity(parts, this.lookup);
  }

  private of(part: Expression): number {
    const together = conjunctsOf(part);
    if (together.length > 1) return this.ofAll(together);
    const either = disjunctsOf(part);
    if (either.length > 1) return this.ofFirstAccepted(either);
    if (part.type === 'ParenExpr') return this.of(part.expr);
    if (part.type === 'InExpr' && Array.isArray(part.values) && part.values.length > 1) {
      const { expr: left, position } = part;
      return this.ofFirstAccepted(part.values.map(right => ({ type: 'BinaryExpr', position, operator: '=', left, right })));
    }
    if (part.type === 'IsNullExpr') return NULL_TEST + operandCost(part.expr);
    const converted = withImpliedConversions(part, this.columnType);
    if (converted.type === 'LikeExpr') return PATTERN + operandCost(converted.expr) + operandCost(converted.pattern);
    if (converted.type === 'BinaryExpr') return COMPARISON + operandCost(converted.left) + operandCost(converted.right) + this.temporalConversion(converted);
    return COMPARISON;
  }

  private ofFirstAccepted(either: readonly Expression[]): number {
    return either.reduce(({ cost, left }, part) => ({ cost: cost + this.of(part) * left, left: left * (1 - this.share([part])) }), { cost: 0, left: 1 }).cost;
  }

  private temporalConversion(part: Expression): number {
    const mixed = comparisonsOf(part).some(({ subject, value }) => {
      const column = columnReference(subject)?.column;
      if (column === undefined) return false;
      const type = this.columnType(column);
      return (type === 'TIMESTAMP' && runtimeValueOf(value)?.text === 'SYSDATE@!') || (type === 'DATE' && value.type === 'BindVariable');
    });
    return mixed ? TEMPORAL_CONVERSION : 0;
  }
}
