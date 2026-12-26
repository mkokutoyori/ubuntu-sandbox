import type { StaticCursor } from './staticSqlText';
import type { PlsqlCompilationError } from './unitSource';
import type { TypeRef, Block, CursorDecl, SubprogramDecl } from './PlsqlAst';
import { PlsqlException } from './PlsqlException';
import type { DateTimeKind } from './DateTimeValue';
import type { DynamicSqlCursors } from './DynamicSqlCursors';
import { DESCRIPTION_RECORD_TYPES } from './dynamicDescriptionTypes';
import type { OracleClockReading } from '../time/OracleHostClock';

export type Scalar = number | string | boolean | null | Date;

export class PlsqlRecord {
  fields: Map<string, Slot> = new Map();
  constructor(public typeName: string) {}
  clone(): PlsqlRecord {
    const r = new PlsqlRecord(this.typeName);
    for (const [k, slot] of this.fields) {
      r.fields.set(k, { type: slot.type, value: cloneValue(slot.value), constant: false });
    }
    return r;
  }
}

export type CollectionKey = number | string;

export class PlsqlCollection {
  entries: Map<CollectionKey, PlsqlValue> = new Map();
  initialized = true;
  constructor(
    public typeName: string,
    public form: 'table' | 'varray' | 'assoc',
    public limit: number | null = null,
    public stringKeys: boolean = false,
  ) {}

  count(): number { return this.entries.size; }

  key(value: PlsqlValue): CollectionKey {
    if (this.stringKeys) return String(value);
    const subscript = Number(value);
    return Math.sign(subscript) * Math.round(Math.abs(subscript));
  }

  sortedKeys(): CollectionKey[] {
    return [...this.entries.keys()].sort((a, b) => (typeof a === 'string' || typeof b === 'string' ? (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0) : a - b));
  }

  first(): CollectionKey | null {
    const k = this.sortedKeys();
    return k.length ? k[0] : null;
  }
  last(): CollectionKey | null {
    const k = this.sortedKeys();
    return k.length ? k[k.length - 1] : null;
  }
  next(n: CollectionKey): CollectionKey | null {
    for (const key of this.sortedKeys()) if (key > n) return key;
    return null;
  }
  prior(n: CollectionKey): CollectionKey | null {
    const k = this.sortedKeys();
    for (let idx = k.length - 1; idx >= 0; idx--) if (k[idx] < n) return k[idx];
    return null;
  }
  exists(n: CollectionKey): boolean { return this.entries.has(n); }

  clone(): PlsqlCollection {
    const c = new PlsqlCollection(this.typeName, this.form, this.limit, this.stringKeys);
    for (const [k, v] of this.entries) c.entries.set(k, cloneValue(v));
    return c;
  }
}

export type PlsqlValue = Scalar | PlsqlRecord | PlsqlCollection;

export function cloneValue(v: PlsqlValue): PlsqlValue {
  if (v instanceof PlsqlRecord) return v.clone();
  if (v instanceof PlsqlCollection) return v.clone();
  return v;
}

export interface Slot {
  type: TypeRef;
  value: PlsqlValue;
  constant: boolean;
  assignmentRefusal?: string;
}

export interface CursorRuntime {
  decl: CursorDecl | null;
  query: string;
  rows: Scalar[][] | null;
  columns: string[];
  position: number;
  isOpen: boolean;
  rowCount: number;
  failure?: unknown;
  drivesLoop?: boolean;
  columnMeta?: unknown[];
}

export function isCursorRuntime(value: unknown): value is CursorRuntime {
  return typeof value === 'object' && value !== null && 'isOpen' in value && 'rowCount' in value;
}

export interface RecordTypeDef {
  fields: { name: string; type: TypeRef; init: import('./PlsqlAst').Expr | null }[];
}
export interface CollectionTypeDef {
  form: 'table' | 'varray';
  element: TypeRef;
  indexed: boolean;
  stringKeys?: boolean;
  limit: number | null;
}

const indexedTable = (name: string, ...args: number[]): CollectionTypeDef => ({ form: 'table', element: { name, args }, indexed: true, limit: null });

const DBMS_SQL_COLLECTION_TYPES: Readonly<Record<string, CollectionTypeDef>> = {
  VARCHAR2A: indexedTable('VARCHAR2', 32767), VARCHAR2S: indexedTable('VARCHAR2', 256), NUMBER_TABLE: indexedTable('NUMBER'), VARCHAR2_TABLE: indexedTable('VARCHAR2', 4000),
  DATE_TABLE: indexedTable('DATE'), CLOB_TABLE: indexedTable('CLOB'), BLOB_TABLE: indexedTable('BLOB'), BFILE_TABLE: indexedTable('BFILE'),
  BINARY_FLOAT_TABLE: indexedTable('BINARY_FLOAT'), BINARY_DOUBLE_TABLE: indexedTable('BINARY_DOUBLE'),
  DESC_TAB: indexedTable('DBMS_SQL.DESC_REC'), DESC_TAB2: indexedTable('DBMS_SQL.DESC_REC2'), DESC_TAB3: indexedTable('DBMS_SQL.DESC_REC3'), DESC_TAB4: indexedTable('DBMS_SQL.DESC_REC4'),
};

const ofPackage = <T>(name: string, members: Readonly<Record<string, T>>): Record<string, T> =>
  Object.fromEntries(Object.entries(members).flatMap(([member, definition]) => [[`${name}.${member}`, definition], [`SYS.${name}.${member}`, definition]]));

const recordOf = (...fields: [string, string, ...number[]][]): RecordTypeDef => ({ fields: fields.map(([name, type, ...args]) => ({ name, type: { name: type, args }, init: null })) });

const HTTP_RECORD_TYPES: Readonly<Record<string, RecordTypeDef>> = {
  REQ: recordOf(['URL', 'VARCHAR2', 32767], ['METHOD', 'VARCHAR2', 64], ['HTTP_VERSION', 'VARCHAR2', 64], ['PRIVATE_HNDL', 'PLS_INTEGER']),
  RESP: recordOf(['STATUS_CODE', 'PLS_INTEGER'], ['REASON_PHRASE', 'VARCHAR2', 256], ['HTTP_VERSION', 'VARCHAR2', 64], ['PRIVATE_HNDL', 'PLS_INTEGER']),
};

const PREDEFINED_RECORD_TYPES: Readonly<Record<string, RecordTypeDef>> = {
  ...ofPackage('DBMS_SQL', DESCRIPTION_RECORD_TYPES),
  ...ofPackage('UTL_HTTP', HTTP_RECORD_TYPES),
};

const PREDEFINED_COLLECTION_TYPES: Readonly<Record<string, CollectionTypeDef>> = {
  ...ofPackage('DBMS_SQL', DBMS_SQL_COLLECTION_TYPES),
  'DBMS_OUTPUT.CHARARR': { form: 'table', element: { name: 'VARCHAR2', args: [32767] }, indexed: true, limit: null },
  ...Object.fromEntries(['ODCINUMBERLIST', 'SYS.ODCINUMBERLIST'].map(name => [name, { form: 'varray', element: { name: 'NUMBER', args: [] }, indexed: false, limit: 32767 } as CollectionTypeDef])),
  ...Object.fromEntries(['ODCIVARCHAR2LIST', 'SYS.ODCIVARCHAR2LIST'].map(name => [name, { form: 'varray', element: { name: 'VARCHAR2', args: [4000] }, indexed: false, limit: 32767 } as CollectionTypeDef])),
  ...Object.fromEntries(['ODCIDATELIST', 'SYS.ODCIDATELIST'].map(name => [name, { form: 'varray', element: { name: 'DATE', args: [] }, indexed: false, limit: 32767 } as CollectionTypeDef])),
};

export class Scope {
  vars: Map<string, Slot> = new Map();
  cursors: Map<string, CursorRuntime> = new Map();
  exceptions: Map<string, { code: number; named?: boolean }> = new Map();
  recordTypes: Map<string, RecordTypeDef> = new Map();
  collectionTypes: Map<string, CollectionTypeDef> = new Map();
  subtypes: Map<string, TypeRef> = new Map();
  cursorDecls: Map<string, CursorDecl> = new Map();
  subprograms: Map<string, SubprogramDecl> = new Map();

  constructor(public parent: Scope | null = null) {}

  child(): Scope { return new Scope(this); }

  declareVar(name: string, slot: Slot): void {
    this.vars.set(name.toUpperCase(), slot);
  }

  findSubprogram(name: string): { decl: SubprogramDecl; scope: Scope } | undefined {
    return walkScopes(this, s => {
      const d = s.subprograms.get(name.toUpperCase());
      return d ? { decl: d, scope: s } : undefined;
    });
  }

  findSlot(name: string): Slot | undefined {
    return walkScopes(this, s => s.vars.get(name.toUpperCase()));
  }

  findCursor(name: string): CursorRuntime | undefined {
    return walkScopes(this, s => {
      const key = name.toUpperCase();
      const held = s.cursors.get(key);
      if (held !== undefined) return held;
      const value = s.vars.get(key)?.value as unknown;
      return isCursorRuntime(value) ? value : undefined;
    });
  }

  findCursorDecl(name: string): CursorDecl | undefined {
    return walkScopes(this, s => s.cursorDecls.get(name.toUpperCase()));
  }

  findSubtype(name: string): TypeRef | undefined {
    return walkScopes(this, s => s.subtypes.get(name.toUpperCase()));
  }

  findException(name: string): { code: number; named?: boolean } | undefined {
    return walkScopes(this, s => s.exceptions.get(name.toUpperCase()));
  }

  findRecordType(name: string): RecordTypeDef | undefined {
    return walkScopes(this, s => s.recordTypes.get(name.toUpperCase())) ?? PREDEFINED_RECORD_TYPES[name.toUpperCase()];
  }

  findCollectionType(name: string): CollectionTypeDef | undefined {
    return walkScopes(this, s => s.collectionTypes.get(name.toUpperCase())) ?? PREDEFINED_COLLECTION_TYPES[name.toUpperCase()];
  }
}

function walkScopes<T>(start: Scope, pick: (s: Scope) => T | undefined): T | undefined {
  let scope: Scope | null = start;
  while (scope) {
    const found = pick(scope);
    if (found !== undefined) return found;
    scope = scope.parent;
  }
  return undefined;
}

export class ExitSignal {
  constructor(public label: string | null) {}
}
export class ContinueSignal {
  constructor(public label: string | null) {}
}
export class ReturnSignal {
  constructor(public value: PlsqlValue) {}
}
export class GotoSignal {
  constructor(public label: string) {}
}

export interface StoredUnitLike {
  schema: string;
  name: string;
  type: 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE BODY' | 'TRIGGER';
  parameters: { name: string; mode: 'IN' | 'OUT' | 'IN OUT'; dataType: string; defaultValue?: string }[];
  returnType?: string;
  body: string;
  sourceLines?: string[];
  authid?: 'CURRENT_USER' | 'DEFINER';
}

export interface PlsqlHost {
  metadataText?(name: import('../metadata/MetadataApi').MetadataFunction, args: import('../../engine/storage/BaseStorage').CellValue[]): import('../../engine/storage/BaseStorage').CellValue;
  sliceSpent?(): boolean;
  sleepFor?(seconds: number): (() => boolean) | undefined;
  openUnfetched?(sql: string, cursor?: StaticCursor): void;
  runSql(sql: string, cursor?: StaticCursor): {
    rows: Scalar[][];
    columns: string[];
    isQuery: boolean;
    affectedRows?: number;
    message?: string;
    columnMeta?: unknown[];
  };
  runSqlReturning?(sql: string, cursor?: StaticCursor): { affectedRows: number; returned: Scalar[][] };
  putLine(text: string): void;
  takeOutputLines?(count: number): string[];
  setOutputBuffer?(enabled: boolean, limit?: number): void;
  formatDate?(date: Date): string;
  parseDateTime?(text: string, kind: DateTimeKind): string;
  numberText?(value: number): string;
  put(text: string): void;
  isServerOutput(): boolean;
  currentSchema(): string;
  sessionUser(): string;
  messageInSessionLanguage?(message: string): string;
  collectionType?(name: string): CollectionTypeDef | undefined;
  objectType?(name: string): RecordTypeDef | undefined;
  compilationErrors?(program: Block, source: string, hostBinds: ReadonlySet<string>): readonly PlsqlCompilationError[];
  statementColumns?(sql: string): ReadonlySet<string>;
  columnListOffsets?(sql: string): ReadonlySet<number>;
  schemaExists?(name: string): boolean;
  objectVisible?(qualifier: string | null, name: string): boolean;
  oracleClock(): OracleClockReading;
  lookupUnit(name: string): StoredUnitLike | undefined;
  withRightsOf?<T>(owner: string, run: () => T): T;
  /**
   * Resolve a user-defined package by name ("PKG" or "SCHEMA.PKG").
   * Returns undefined when no such package is visible to the caller —
   * the interpreter then falls back to its other resolution paths.
   */
  packageSubtype?(name: string): TypeRef | undefined;
  resolvePackage?(name: string): import('./PackageUnit').PackageRuntimeHandle | undefined;
  callBuiltin(name: string, argumentsText: string, callingUnit: string | null, assignOutput: import('../packages/PackageRegistry').PackageOutputAssignment): boolean;
  /** Server-side file I/O backing the UTL_FILE package, when available. */
  utlFile?: UtlFileApi;
  utlNetwork?: import('../network/UtlNetworkEngine').UtlNetworkEngine;
  session?: import('../packages/DbmsSessionPackage').SessionApi;
  jobQueue?: import('../packages/DbmsJobPackage').JobQueueApi;
  advisor?: import('../packages/DbmsSqltunePackage').AdvisorApi;
  space?: import('../packages/DbmsSpacePackage').SpaceApi;
  schedulerCalendar?: import('../packages/SchedulerCalendarPackage').SchedulerCalendarApi;
  dynamicSql?: DynamicSqlCursors;
  returnResult?(cursor: CursorRuntime): void;
  columnType?(dottedName: string): TypeRef | null;
  runBulkRow?<T>(repeats: boolean, run: () => T): T;
  beginAutonomousScope?(): void;
  endAutonomousScope?(): void;
}

export type UtlFileCharset = 'CHAR' | 'NCHAR';

export interface UtlFileOpened {
  readonly id: number;
  readonly datatype: number;
  readonly byteMode: boolean;
}

export interface UtlFileAttributes {
  readonly exists: boolean;
  readonly length: number | null;
  readonly blockSize: number | null;
}

export interface UtlFileApi {
  fopen(location: string | null, filename: string | null, openMode: string | null, maxLineSize: number | null, charset: UtlFileCharset): UtlFileOpened;
  getLine(id: number | null, length: number | null, charset: UtlFileCharset): string;
  put(id: number | null, text: string, charset: UtlFileCharset): void;
  putf(id: number | null, text: string, charset: UtlFileCharset): void;
  putLine(id: number | null, text: string, autoflush: boolean, charset: UtlFileCharset): void;
  newLine(id: number | null, count: number): void;
  putRaw(id: number | null, bytes: Uint8Array, autoflush: boolean): void;
  getRaw(id: number | null, length: number | null): Uint8Array;
  fflush(id: number | null): void;
  fseek(id: number | null, absolute: number | null, relative: number | null): void;
  fgetpos(id: number | null): number;
  fclose(id: number | null): void;
  fcloseAll(): void;
  fremove(location: string | null, filename: string | null): void;
  frename(sourceLocation: string | null, sourceFile: string | null, targetLocation: string | null, targetFile: string | null, overwrite: boolean): void;
  fcopy(sourceLocation: string | null, sourceFile: string | null, targetLocation: string | null, targetFile: string | null, startLine: number | null, endLine: number | null): void;
  fgetattr(location: string | null, filename: string | null): UtlFileAttributes;
}

export function isTrue(v: PlsqlValue): boolean {
  return v === true;
}

export function raisePredefinedByName(_name: string): never {
  throw new PlsqlException('PROGRAM_ERROR', 6501, 'ORA-06501: PL/SQL: program error');
}

export { Block };
