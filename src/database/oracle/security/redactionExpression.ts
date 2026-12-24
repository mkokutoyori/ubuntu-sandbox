import type { Expression, FunctionCallExpr, SelectStatement } from '../../engine/parser/ASTNode';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { OracleLexer } from '../OracleLexer';
import { OracleParser } from '../OracleParser';

export const SESSION_ROLES_NAMESPACE = 'SYS_SESSION_ROLES';

const BUILT_IN_NAMESPACES: ReadonlySet<string> = new Set(['USERENV', SESSION_ROLES_NAMESPACE]);
const NODE_TYPES_OF_QUERIES: ReadonlySet<string> = new Set(['SubqueryExpr', 'ExistsExpr', 'SelectStatement']);

function parsedCondition(expression: string): Expression | string {
  try {
    const statement = new OracleParser().parse(new OracleLexer().tokenize(`SELECT 1 FROM DUAL WHERE ${expression}`)) as SelectStatement;
    return statement.where ?? ORACLE_ERRORS.ORA_00936;
  } catch (error) {
    return error instanceof OracleError && /^ORA-/.test(error.message) ? error.message.split('\n')[0] : ORACLE_ERRORS.ORA_00936;
  }
}

function faultOfCall(call: FunctionCallExpr, namespaceExists: (namespace: string) => boolean): string | null {
  const name = call.name.toUpperCase();
  if (call.schema !== undefined) return oracleError(ORACLE_ERRORS.ORA_28088, `SYS.${call.schema.toUpperCase()}.${name}`);
  if (name !== 'SYS_CONTEXT') return oracleError(ORACLE_ERRORS.ORA_28087, name);
  const namespace = call.args[0];
  if (namespace?.type !== 'Literal') return null;
  const written = String(namespace.value).toUpperCase();
  return BUILT_IN_NAMESPACES.has(written) || namespaceExists(written) ? null : oracleError(ORACLE_ERRORS.ORA_28089, written);
}

function faultWithin(node: unknown, namespaceExists: (namespace: string) => boolean): string | null {
  if (node === null || typeof node !== 'object') return null;
  if (!Array.isArray(node)) {
    const typed = node as { type?: string };
    if (typed.type !== undefined && NODE_TYPES_OF_QUERIES.has(typed.type)) return oracleError(ORACLE_ERRORS.ORA_28087, 'Nested Select');
    if (typed.type === 'Identifier') {
      const { name, table } = node as { name: string; table?: string };
      return table === undefined
        ? oracleError(ORACLE_ERRORS.ORA_00904, name.toUpperCase())
        : oracleError(ORACLE_ERRORS.ORA_28088, `SYS.${table.toUpperCase()}.${name.toUpperCase()}`);
    }
    if (typed.type === 'FunctionCall') {
      const fault = faultOfCall(node as FunctionCallExpr, namespaceExists);
      if (fault !== null) return fault;
    }
  }
  for (const child of Object.values(node)) {
    const fault = faultWithin(child, namespaceExists);
    if (fault !== null) return fault;
  }
  return null;
}

export function redactionExpressionFault(expression: string, namespaceExists: (namespace: string) => boolean): string | null {
  const condition = parsedCondition(expression);
  return typeof condition === 'string' ? condition : faultWithin(condition, namespaceExists);
}
