import type { CellValue } from '../../engine/storage/BaseStorage';
import { OracleError } from '../../engine/types/DatabaseError';
import { oracleErrorCode } from '../OracleConfig';
import type { TriggerEvent } from './SystemTrigger';

export interface ServerErrorEntry { readonly code: number; readonly message: string }

export interface SystemEvent {
  readonly event: TriggerEvent;
  readonly objectOwner?: string | null;
  readonly objectName?: string | null;
  readonly objectType?: string | null;
  readonly clientIp?: string | null;
  readonly errors?: readonly ServerErrorEntry[];
}

export interface EventFunctionSource {
  readonly event: SystemEvent | null;
  readonly loginUser: string;
  readonly instanceNumber: number;
  readonly databaseName: string;
}

const errorAt = (source: EventFunctionSource, position: CellValue): ServerErrorEntry | undefined =>
  source.event?.errors?.[Number(position ?? 1) - 1];

const EVENT_FUNCTIONS: Readonly<Record<string, { returns: string; answer: (source: EventFunctionSource, args: readonly CellValue[]) => CellValue }>> = {
  ORA_SYSEVENT: { returns: 'VARCHAR2', answer: source => source.event?.event ?? null },
  ORA_LOGIN_USER: { returns: 'VARCHAR2', answer: source => source.loginUser },
  ORA_DICT_OBJ_NAME: { returns: 'VARCHAR2', answer: source => source.event?.objectName ?? null },
  ORA_DICT_OBJ_OWNER: { returns: 'VARCHAR2', answer: source => source.event?.objectOwner ?? null },
  ORA_DICT_OBJ_TYPE: { returns: 'VARCHAR2', answer: source => source.event?.objectType ?? null },
  ORA_INSTANCE_NUM: { returns: 'NUMBER', answer: source => source.instanceNumber },
  ORA_DATABASE_NAME: { returns: 'VARCHAR2', answer: source => source.databaseName },
  ORA_CLIENT_IP_ADDRESS: { returns: 'VARCHAR2', answer: source => source.event?.clientIp ?? null },
  ORA_SERVER_ERROR: { returns: 'NUMBER', answer: (source, args) => errorAt(source, args[0])?.code ?? 0 },
  ORA_SERVER_ERROR_DEPTH: { returns: 'NUMBER', answer: source => source.event?.errors?.length ?? 0 },
  ORA_SERVER_ERROR_MSG: { returns: 'VARCHAR2', answer: (source, args) => errorAt(source, args[0])?.message ?? null },
};

export const EVENT_FUNCTION_NAMES: readonly string[] = Object.keys(EVENT_FUNCTIONS);

export class ErrorTriggerRefusal extends OracleError {
  constructor(readonly refusal: string, readonly original: Error) {
    super(oracleErrorCode(refusal), `${refusal}\n${original.message}`);
  }
}

export function eventFunction(name: string): typeof EVENT_FUNCTIONS[string] | undefined {
  return Object.prototype.hasOwnProperty.call(EVENT_FUNCTIONS, name) ? EVENT_FUNCTIONS[name] : undefined;
}

export function serverErrorStack(text: string): ServerErrorEntry[] {
  return [...text.matchAll(/^ORA-(\d{5}):.*$/gm)].map(line => ({ code: Number(line[1]), message: line[0] }));
}

const SILENT_ERRORS: ReadonlySet<number> = new Set([1034, 1403, 1422, 1423, 4030]);

export const firesServerError = (errors: readonly ServerErrorEntry[]): boolean => errors.length > 0 && !SILENT_ERRORS.has(errors[0].code);

const OUTSIDE_SCHEMAS: ReadonlySet<string> = new Set(['USER', 'ROLE', 'PROFILE', 'TABLESPACE', 'DIRECTORY', 'DATABASE LINK', 'CONTEXT', 'DISKGROUP']);
const DICTIONARY_TYPES: Readonly<Record<string, string>> = { 'MATERIALIZED VIEW': 'SNAPSHOT', 'MATERIALIZED VIEW LOG': 'SNAPSHOT LOG', 'ANY ROLE': 'ROLE' };
const TABLE_ACTIONS: Readonly<Record<string, TriggerEvent>> = { COMMENT: 'COMMENT', RENAME: 'RENAME', ANALYZE: 'ANALYZE' };

export function schemaObjectEvent(action: string, owner: string | null, name: string | null): SystemEvent | null {
  const tableAction = TABLE_ACTIONS[action];
  if (tableAction !== undefined) return { event: tableAction, objectOwner: owner, objectName: name, objectType: 'TABLE' };
  const verb = /^(CREATE|ALTER|DROP|TRUNCATE) (.+)$/.exec(action);
  if (verb === null || verb[2] === 'SYSTEM' || verb[2] === 'DATABASE' || verb[2] === 'RESOURCE COST') return null;
  const objectType = DICTIONARY_TYPES[verb[2]] ?? verb[2];
  return { event: verb[1] as TriggerEvent, objectOwner: OUTSIDE_SCHEMAS.has(objectType) ? null : owner, objectName: name, objectType };
}

const STORED_CODE_DDL = /^(CREATE|DROP)\s+(?:OR\s+REPLACE\s+)?(?:EDITIONABLE\s+|NONEDITIONABLE\s+)?(PROCEDURE|FUNCTION|PACKAGE\s+BODY|PACKAGE|TRIGGER|TYPE\s+BODY|TYPE)\s+(?:"?([\w$#]+)"?\s*\.\s*)?"?([\w$#]+)"?/i;

export function storedCodeEvent(sql: string, currentSchema: string): SystemEvent | null {
  const written = STORED_CODE_DDL.exec(sql);
  if (written === null) return null;
  return {
    event: written[1].toUpperCase() as TriggerEvent, objectType: written[2].toUpperCase().replace(/\s+/g, ' '),
    objectOwner: (written[3] ?? currentSchema).toUpperCase(), objectName: written[4].toUpperCase(),
  };
}
