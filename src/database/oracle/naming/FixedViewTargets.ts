import type { Statement } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS } from '../OracleConfig';

export interface WrittenTarget {
  readonly schema: string | undefined;
  readonly name: string;
}

export interface Requester {
  readonly isSys: boolean;
  readonly inSysSchema: boolean;
  readonly readsTheView: boolean;
}

export interface FixedViewRefusal {
  readonly template: string;
  readonly offset: number;
}

type Refused = readonly [template: string, before: RegExp | null];

const START: RegExp | null = null;
const FIXED_NAME = /^(?:G?V|X)\$/;

const SELECT_ONLY = ORACLE_ERRORS.ORA_02030;
const MISSING = ORACLE_ERRORS.ORA_00942;
const A_VIEW = ORACLE_ERRORS.ORA_01702;

export function isFixedViewName(name: string): boolean {
  return FIXED_NAME.test(name.toUpperCase());
}

export function writtenTarget(statement: Statement): WrittenTarget | null {
  switch (statement.type) {
    case 'GrantStatement':
    case 'RevokeStatement': return statement.objectName === undefined ? null : { schema: statement.objectSchema, name: statement.objectName };
    case 'AuditStatement':
    case 'NoauditStatement': return statement.onObject === undefined ? null : { schema: statement.onObject.schema, name: statement.onObject.name };
    case 'CreateTriggerStatement': return { schema: statement.tableSchema, name: statement.tableName };
    case 'CommentStatement': return { schema: statement.schema, name: statement.tableName };
    case 'LockTableStatement': return { schema: statement.schema, name: statement.table };
    case 'CreateIndexStatement': return statement.cluster === undefined ? { schema: statement.tableSchema, name: statement.table } : null;
    case 'AnalyzeStatement': return statement.target === 'TABLE' ? { schema: statement.schema, name: statement.name } : null;
    case 'CreateSynonymStatement': return statement.isPublic ? null : { schema: statement.schema, name: statement.name };
    case 'CreateTableStatement':
    case 'CreateViewStatement':
    case 'DropTableStatement':
    case 'DropViewStatement':
    case 'AlterTableStatement':
    case 'TruncateTableStatement': return { schema: statement.schema, name: statement.name };
    default: return null;
  }
}

function refusedToSysSchema(kind: Statement['type'], isSys: boolean): Refused | null {
  switch (kind) {
    case 'GrantStatement':
    case 'RevokeStatement':
    case 'AuditStatement':
    case 'NoauditStatement':
    case 'CreateTriggerStatement': return [SELECT_ONLY, /\bon\s+/i];
    case 'CommentStatement': return [SELECT_ONLY, /\bon\s+(?:table|column)\s+/i];
    case 'LockTableStatement':
    case 'DropTableStatement': return [SELECT_ONLY, /\btable\s+/i];
    case 'DropViewStatement':
    case 'AlterTableStatement': return [SELECT_ONLY, START];
    case 'TruncateTableStatement':
    case 'AnalyzeStatement': return [isSys ? A_VIEW : MISSING, /\btable\s+/i];
    case 'CreateIndexStatement': return [isSys ? A_VIEW : MISSING, /\bon\s+/i];
    case 'CreateSynonymStatement': return isSys ? [SELECT_ONLY, START] : null;
    case 'CreateViewStatement': return isSys ? [ORACLE_ERRORS.ORA_00999, /\bview\s+/i] : null;
    case 'CreateTableStatement': return isSys ? [ORACLE_ERRORS.ORA_00955, /\btable\s+/i] : null;
    default: return null;
  }
}

function refusedThroughSynonym(kind: Statement['type'], readsTheView: boolean): Refused | null {
  switch (kind) {
    case 'GrantStatement':
    case 'AuditStatement':
    case 'NoauditStatement': return [readsTheView ? ORACLE_ERRORS.ORA_01031 : MISSING, /\bon\s+/i];
    case 'RevokeStatement': return [ORACLE_ERRORS.ORA_01927, START];
    case 'CreateTriggerStatement': return [readsTheView ? ORACLE_ERRORS.ORA_25001 : MISSING, /\bon\s+/i];
    case 'CommentStatement': return [readsTheView ? ORACLE_ERRORS.ORA_01031 : MISSING, /\bon\s+(?:table|column)\s+/i];
    case 'LockTableStatement': return [SELECT_ONLY, /\btable\s+/i];
    case 'CreateIndexStatement': return [readsTheView ? A_VIEW : MISSING, /\bon\s+/i];
    case 'AnalyzeStatement': return [readsTheView ? A_VIEW : MISSING, /\btable\s+/i];
    default: return null;
  }
}

function offsetOfTarget(sql: string, before: RegExp | null, qualified: boolean): number {
  if (before === null) return 0;
  const found = before.exec(sql);
  if (found === null) return 0;
  const start = found.index + found[0].length;
  return qualified ? sql.indexOf('.', start) + 1 : start;
}

export function fixedViewRefusal(kind: Statement['type'], target: WrittenTarget, requester: Requester, sql: string): FixedViewRefusal | null {
  const refused = requester.inSysSchema ? refusedToSysSchema(kind, requester.isSys) : refusedThroughSynonym(kind, requester.readsTheView);
  if (refused === null) return null;
  const [template, before] = refused;
  return { template, offset: offsetOfTarget(sql, before, target.schema !== undefined) };
}
