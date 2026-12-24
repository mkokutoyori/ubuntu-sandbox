import type { Statement } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS } from '../OracleConfig';
import { OracleLexer } from '../OracleLexer';
import { numberStorageLength } from '../functions/extendedFunctions';
import { OracleParser } from '../OracleParser';
import type { OracleExecutor } from '../OracleExecutor';
import { locateStatementError, type RelationCatalog } from '../commands/ErrorPosition';
import { sqlFunctionCode, sqlFunctionCodeOf } from '../cursor/sqlFunctionCode';
import { blockCompilationMessage } from './blockCompilationMessage';
import { terminatorRefusal } from './dynamicTerminator';
import { DynamicParseFailure, type ParsedDynamicSql, type StatementKind } from './DynamicSqlCursors';
import { compileAnonymousBlock } from './index';
import { blockWithVariables, replacePlaceholders } from './placeholders';
import type { PlsqlHost } from './PlsqlValue';
import { staticSqlFailure, type StaticSqlDictionary } from './StaticSqlCheck';

interface ParseContext {
  readonly host: PlsqlHost;
  readonly executor: OracleExecutor;
  readonly dictionary: StaticSqlDictionary;
  readonly relations: RelationCatalog;
}

const BLOCK = /^\s*(?:BEGIN|DECLARE|<<)/i;
const PLSQL_UNIT = /^\s*(CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:(?:NON)?EDITIONABLE\s+)?(PROCEDURE|FUNCTION|PACKAGE(?:\s+BODY)?|TRIGGER|TYPE(?:\s+BODY)?|LIBRARY)\b/i;

const DML: ReadonlySet<string> = new Set(['InsertStatement', 'UpdateStatement', 'DeleteStatement', 'MergeStatement']);
const RUN_AT_EXECUTION: ReadonlySet<string> = new Set(['CommitStatement', 'RollbackStatement', 'SavepointStatement', 'LockTableStatement', 'SetTransactionStatement', 'ExplainPlanStatement']);

function kindOf(statement: Statement): StatementKind {
  if (statement.type === 'SelectStatement') return 'query';
  if (DML.has(statement.type)) return 'dml';
  return RUN_AT_EXECUTION.has(statement.type) ? 'other' : 'immediate';
}

export function parseDynamicSql(text: string, context: ParseContext): ParsedDynamicSql {
  const { host, executor, dictionary, relations } = context;
  if (text.trim() === '') throw new DynamicParseFailure(ORACLE_ERRORS.ORA_00900, 0);
  if (BLOCK.test(text)) {
    const { source, variables } = blockWithVariables(text);
    const compiled = compileAnonymousBlock(source, host, new Set(variables.values()));
    if ('failure' in compiled) throw new DynamicParseFailure(blockCompilationMessage(compiled.failure) ?? compiled.failure.error?.message ?? ORACLE_ERRORS.ORA_00900, 0);
    return { kind: 'block', functionCode: sqlFunctionCodeOf('PL/SQL EXECUTE'), columns: [] };
  }
  const unit = PLSQL_UNIT.exec(text);
  if (unit !== null) {
    host.runSql(text, { text, binds: [] });
    return { kind: 'immediate', functionCode: sqlFunctionCodeOf(`${unit[1]} ${unit[2].replace(/\s+/g, ' ')}`.toUpperCase()), columns: [] };
  }
  const refused = terminatorRefusal(text);
  if (refused !== null) throw new DynamicParseFailure(refused, text.lastIndexOf(';'));
  let statement: Statement;
  try {
    statement = new OracleParser().parse(new OracleLexer().tokenize(text));
  } catch (error) {
    const { message, offset } = locateStatementError(text, text, error, relations);
    throw new DynamicParseFailure(message.startsWith(ORACLE_ERRORS.ORA_00900) ? ORACLE_ERRORS.ORA_00900 : message, offset ?? 0);
  }
  const located = <T>(run: () => T): T => {
    try {
      return run();
    } catch (error) {
      const { message, offset } = locateStatementError(text, text, error, relations);
      throw new DynamicParseFailure(message, offset ?? 0);
    }
  };
  const kind = kindOf(statement);
  if (kind === 'immediate') host.runSql(text, { text, binds: [] });
  const failure = kind === 'query' || kind === 'dml' ? staticSqlFailure(text, new Set(), new Map(), dictionary) : null;
  if (failure !== null) throw new DynamicParseFailure(failure.text, failure.offset);
  return { kind, functionCode: sqlFunctionCode(statement), columns: kind === 'query' ? located(() => describedQuery(text, executor)) : [] };
}

function namesData(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) return false;
  if ('type' in node && (node.type === 'Identifier' || node.type === 'FunctionCall')) return true;
  return Object.values(node).some(namesData);
}

function describedQuery(text: string, executor: OracleExecutor): ParsedDynamicSql['columns'] {
  const statement = new OracleParser().parse(new OracleLexer().tokenize(replacePlaceholders(text, () => 'NULL')));
  if (statement.type !== 'SelectStatement') return [];
  const described = executor.describeQuery(statement);
  return described.map((column, index) => {
    const item = statement.columns[statement.columns.length - described.length + index];
    if (item === undefined) return column;
    if (item.expr.type === 'Identifier') return item.expr.name.toUpperCase() === 'ROWID' ? { ...column, dataType: { ...column.dataType, nullable: false } } : column;
    if (column.dataType.name.toUpperCase() !== 'NUMBER' || column.dataType.precision !== undefined) return column;
    if (namesData(item.expr)) return { ...column, dataType: { ...column.dataType, scale: 0 } };
    const constant = executor.valueOfConstant(item.expr);
    return typeof constant === 'number' ? { ...column, internalLength: numberStorageLength(constant) } : column;
  });
}
