import type { ColumnDataType } from '../../engine/catalog/DataType';
import type { Expression, SelectStatement } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { XML_CALLS } from './XmlFunctions';

export interface XmlOperandViolation { readonly message: string; readonly offset: number }

const COMPARISONS: ReadonlySet<string> = new Set(['=', '!=', '<>', '<', '>', '<=', '>=']);
const callsXml = new WeakMap<object, boolean>();

function anywhere(node: unknown, found: (expression: Expression) => boolean): boolean {
  if (Array.isArray(node)) return node.some(item => anywhere(item, found));
  if (node === null || typeof node !== 'object') return false;
  return found(node as Expression) || Object.entries(node).some(([key, value]) => key !== 'position' && anywhere(value, found));
}

function mentionsXml(statement: SelectStatement): boolean {
  let known = callsXml.get(statement);
  if (known === undefined) callsXml.set(statement, known = anywhere([statement.columns, statement.where, statement.orderBy, statement.groupBy], ({ type, ...rest }) => type === 'FunctionCall' && XML_CALLS.has(String((rest as { name?: string }).name))));
  return known;
}

export function xmlOperandViolation(statement: SelectStatement, columns: ReadonlyArray<{ readonly dataType: ColumnDataType }>, typeOf: (expression: Expression) => ColumnDataType): XmlOperandViolation | null {
  if (!mentionsXml(statement) && !columns.some(({ dataType }) => dataType.baseType === 'XMLTYPE')) return null;
  const isXml = (expression: Expression): boolean => typeOf(expression).baseType === 'XMLTYPE';
  const ordered = [...(statement.orderBy ?? []).map(item => item.expr), ...(statement.distinct ? statement.columns.map(item => item.expr) : [])].find(isXml);
  if (statement.groupBy?.some(isXml) === true) return { message: ORACLE_ERRORS.ORA_22950, offset: 0 };
  if (ordered !== undefined) return { message: ORACLE_ERRORS.ORA_22950, offset: ordered.type === 'FunctionCall' ? ordered.args[0]?.position.offset ?? 0 : 0 };
  let violation: XmlOperandViolation | null = null;
  anywhere([statement.columns, statement.where], expression => {
    if (expression.type === 'FunctionCall' && (['MAX', 'MIN'].includes(expression.name) || expression.distinct === true) && expression.args[0] !== undefined && isXml(expression.args[0])) {
      violation = { message: ORACLE_ERRORS.ORA_22950, offset: 0 };
    } else if (expression.type === 'BinaryExpr' && COMPARISONS.has(expression.operator) && isXml(expression.left) && isXml(expression.right)) {
      violation = { message: ORACLE_ERRORS.ORA_22950, offset: 0 };
    } else if (expression.type === 'BinaryExpr' && COMPARISONS.has(expression.operator) && isXml(expression.left) && !isXml(expression.right)) {
      violation = { message: oracleError(ORACLE_ERRORS.ORA_00932_EXPRESSION, 'ANYDATA', 'CHAR'), offset: expression.right.position.offset };
    } else if (expression.type === 'FunctionCall' && expression.name === 'TO_CHAR' && expression.args[0] !== undefined && isXml(expression.args[0])) {
      violation = { message: oracleError(ORACLE_ERRORS.ORA_00932_EXPRESSION, 'NUMBER', 'ANYDATA'), offset: 0 };
    }
    return violation !== null;
  });
  return violation;
}
