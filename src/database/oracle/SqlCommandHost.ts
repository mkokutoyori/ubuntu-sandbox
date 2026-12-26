import type { NamedTypeState } from './metadata/TypeCompilation';
import type { CompoundTriggerRun } from './plsql';
import type { TimingPoint } from './triggers/CompoundTrigger';
import type { ShutdownStatement } from '../engine/parser/ASTNode';
import type { ColumnDataType } from '../engine/catalog/DataType';
import type { ResultSet } from '../engine/executor/ResultSet';
import type { SystemTrigger } from './triggers/SystemTrigger';
import type { SystemEvent } from './triggers/systemEvents';
import type { BaseExecutor } from '../engine/executor/BaseExecutor';
import type { CellValue, StorageRow, ColumnMeta, TriggerMeta } from '../engine/storage/BaseStorage';
import type { ExecutionContext } from '../engine/executor/BaseExecutor';
import type { KillOutcome, SessionTermination, TerminationError } from './security/SessionTermination';
import type {
  LockTableStatement, CreateFlashbackArchiveStatement, DropFlashbackArchiveStatement,
  PluggableDatabaseStatement, CreateTypeStatement, AlterTableAction,
  AlterSessionStatement,
} from '../engine/parser/ASTNode';

export type AlterTableStorageAction = Extract<AlterTableAction,
  { action: 'FLASHBACK_ARCHIVE' | 'NO_FLASHBACK_ARCHIVE' | 'INMEMORY' | 'NO_INMEMORY' }>;

export interface TriggerFiring {
  readonly trigger: TriggerMeta;
  readonly event: 'INSERT' | 'UPDATE' | 'DELETE';
  readonly columns: readonly ColumnMeta[];
  readonly oldRow: StorageRow | null;
  readonly newRow: StorageRow | null;
  readonly updatedColumns?: readonly string[];
  readonly point: TimingPoint;
  readonly compound?: CompoundTriggerRun;
}

export interface DbLinkCaller {
  readonly sid: number;
  readonly currentUser: string;
}

export interface SqlCommandHost {
  namesStoredUnit(schema: string, name: string): boolean;
  connectionLostError(sid: number): TerminationError;
  auditShutdown(sessionSid: number, mode: ShutdownStatement['mode']): void;
  recordSysOperation(sessionSid: number, text: string, commandType: number, returncode: number): void;
  withDdlTriggers(executor: BaseExecutor, sql: string, describe: () => readonly SystemEvent[], run: () => ResultSet): ResultSet;
  compileSystemTrigger(trigger: SystemTrigger): boolean;
  openCompoundTrigger(executor: BaseExecutor, trigger: TriggerMeta): CompoundTriggerRun | undefined;
  runTrigger(executor: BaseExecutor, firing: TriggerFiring): StorageRow | null;
  compileTrigger(trigger: TriggerMeta): Array<{ line: number; position: number; text: string }>;
  execLockTable(stmt: LockTableStatement, ctx: ExecutionContext): ResultSet;
  execAlterCompile(stmt: import('../engine/parser/ASTNode').AlterCompileStatement, ctx: ExecutionContext): ResultSet;
  execCreateFlashbackArchive(stmt: CreateFlashbackArchiveStatement, ctx: ExecutionContext): ResultSet;
  execDropFlashbackArchive(stmt: DropFlashbackArchiveStatement, ctx: ExecutionContext): ResultSet;
  execPluggableDatabase(stmt: PluggableDatabaseStatement, ctx: ExecutionContext): ResultSet;
  typeState(writtenName: string, schema: string): NamedTypeState;
  execCreateType(stmt: CreateTypeStatement, ctx: ExecutionContext): ResultSet;
  execAlterTableStorage(schema: string, table: string, action: AlterTableStorageAction): ResultSet;
  execAlterSession(stmt: AlterSessionStatement, ctx: ExecutionContext, sid: number): ResultSet;
  runFgaHandler(executor: BaseExecutor, handlerSchema: string, handlerModule: string, objectSchema: string, objectName: string, policyName: string): void;
  /** SQL→PL/SQL bridge: evaluate a stored FUNCTION used in a SQL expression. */
  hasStoredFunction(executor: BaseExecutor, name: string): boolean;
  storedFunctionReturnType(executor: BaseExecutor, name: string): string | undefined;
  collectionTypeReturnedBy(executor: BaseExecutor, name: string): string | undefined;
  execScalarFunctionCall(executor: BaseExecutor, qualifiedName: string, args: CellValue[], argNames?: (string | null)[]): { handled: boolean; value: CellValue };
  /**
   * Cross-link row source: materialise `schema.table@dbLink` by opening
   * a session on the remote database as the link's CONNECT TO user and
   * running the SELECT there (remote privileges apply). Throws the real
   * error ladder: ORA-02019 unknown link, TNS errors from resolution,
   * ORA-01017 bad link credentials, ORA-00942 unknown remote table.
   */
  fetchDbLinkRows(caller: DbLinkCaller, dbLink: string, schema: string | undefined, table: string):
    { rows: CellValue[][]; columns: { name: string; dataType: ColumnDataType }[] };
  /**
   * DML against `table@dbLink`: executed on the remote database as the
   * link user, inside a remote transaction that stays open until the
   * LOCAL transaction settles (two-phase-commit approximation).
   */
  execDbLinkDml(caller: DbLinkCaller, dbLink: string,
    stmt: import('../engine/parser/ASTNode').Statement): ResultSet;
  /** COMMIT/ROLLBACK every remote transaction opened through a link. */
  settleDbLinkTransactions(mode: 'COMMIT' | 'ROLLBACK', sid: number): void;
  /**
   * Re-read a file-backed external table's location file(s) into its
   * backing storage rows (read-on-query). No-op for ordinary tables.
   * The requesting user must hold READ on the directory (ORA-29913).
   */
  reloadExternalTable(schema: string, table: string, requestingUser: string): void;
  killSession(sid: number, serial: number, termination: SessionTermination, requesterSid: number): KillOutcome;
}
