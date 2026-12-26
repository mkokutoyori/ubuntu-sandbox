/**
 * OracleDatabase — Main orchestrator that wires together all Oracle components.
 *
 * Provides a single entry point for SQL execution, combining:
 *   - OracleInstance (state machine, background processes)
 *   - OracleStorage (tables, tablespaces, DUAL)
 *   - OracleCatalog (users, roles, privileges, dictionary views)
 *   - OracleLexer + OracleParser (SQL parsing)
 *   - OracleExecutor (statement execution)
 */

import { NATIVE_COLUMN_TYPES, ODCI_COLLECTION_TYPES, PLSQL_ONLY_TYPES } from './metadata/NativeTypes';
import { typeCompilationErrors, type NamedTypeState } from './metadata/TypeCompilation';
import { dependentTables, dependentTypes, forgetType, type TypeName } from './metadata/TypeDependencies';
import { isNlsParameter, NlsSettings } from './nls/NlsSettings';
import { messageTranslatorOf } from './nls/MessageLanguage';
import { offsetMinutesAt } from '@/network/core/time/TimeZoneRegistry';
import { formatOracleOffset } from './time/OracleTimeZone';
import type { JobQueueApi } from './packages/DbmsJobPackage';
import { JobQueue } from './scheduler/JobQueue';
import { hostOffsetSpec, hostTimestampTzText, hostZoneOf, hostWallDate, hostNowDate, hostNowMs, withHostClock } from './time/OracleHostClock';

import { IDLE_INSTANCE_ORACLE_PID, OracleInstance } from './OracleInstance';
import { installPlanTable } from './plan/PlanTable';
import { mountedRefusesChange, standbyRefusesStatement, readOnlyRefusal } from './dataguard/StandbyWriteGuard';
import { idleInstanceRefuses, mountedRefusesQuery, unmountedRefusesQuery } from './MountedStateGuard';
import type { ActiveSessionInfo } from './security/SessionLimitTracker';
import {
  lostContactError, PLAN_IDLE_LIMIT_TERMINATION, refusedTerminationAlertEntry, terminationAlertEntries, terminationError,
  type KillOutcome, type SessionTermination, type TerminationError, type TerminationRequester,
} from './security/SessionTermination';
import {
  parseOracleTimeZone, timeZoneRefusal, type OracleTimeZoneSpec,
} from './time/OracleTimeZone';
import { OracleStorage } from './OracleStorage';
import { parseDatafileImage } from './storage/DatafileImage';
import { OracleCatalog, UNIFIED_AUDIT_OWNER, type AuditRecordContext, type DependentsScope, type LogoffStatistics, type PackageMemberRow } from './OracleCatalog';
import { sysOperationsAudited, type OsAuditProcess } from './security/audit/OsAuditTrail';
import { sysAuditRecord, type SysAuditFields } from './security/audit/OsAuditFile';
import {
  INSTANCE_STARTED, mountStep, openStep, SGA_SHOWN, shutdownSteps, type LifecycleStep, type StartupOutcome,
} from './security/audit/InstanceLifecycleAudit';
import type { ShutdownStatement } from '../engine/parser/ASTNode';

const UNKNOWN_TERMINAL = 'UNKNOWN';
const OUTSIDE_THE_INSTANCE: Pick<OsAuditProcess, 'orapid' | 'image' | 'beforeMount'> = { orapid: IDLE_INSTANCE_ORACLE_PID, image: '', beforeMount: true };
import { UnifiedAuditSession } from './security/audit/unified/UnifiedAuditSession';
import { mandatorilyAuditedPackageOwner } from './security/audit/unified/UnifiedAuditTarget';
import { auditActionNumber } from './security/audit/classic/AuditActionCatalog';
import { OracleLexer } from './OracleLexer';
import { OracleParser } from './OracleParser';
import type { DbLinkCaller, SqlCommandHost, TriggerFiring } from './SqlCommandHost';
import type { ClientProgram } from '@/network/equipment/HostCapabilities';
import type {
  LockTableStatement, CreateFlashbackArchiveStatement, DropFlashbackArchiveStatement,
  PluggableDatabaseStatement, CreateTypeStatement, AlterSessionStatement, ColumnTarget,
} from '../engine/parser/ASTNode';
import { FgaManager } from './security/audit/fga/FgaManager';
import { AuditManagement } from './security/audit/management/AuditManagement';
import { OracleExecutor } from './OracleExecutor';
import {
  openDbLinkSession, type DbLinkSession,
} from './DbLinkSession';
import type { OracleNetSession } from '@/network/oracle-net/OracleNetClient';
import { SecurityEngine } from './security/SecurityEngine';
import type { SitePasswordFunction } from './security/PasswordVerifier';
import { provisionPredefinedProfiles } from './security/classicProfiles';
import { DEFAULT_OS_CONTEXT, type OsSecurityContext } from './security/types';
import { ADMINISTRATIVE_AUDIT_SESSION_ID, OracleSession, connectAuthenticationType, type AdministrativeRole, type AuthenticationMethod } from './security/OracleSession';

export type ConnectTransport = 'beq' | 'tcp';

/**
 * Credentials presented for an `AS SYSDBA` / `AS SYSOPER` connection.
 * The authentication path depends on the transport:
 *  - `beq` (local `sqlplus / as sysdba`) → OS authentication (dba group);
 *  - `tcp` (remote / Oracle Net) → password-file authentication.
 */
const FIRST_USER_SID = 13;

export type DbLinkResolver = (connectString: string, client: ClientProgram) =>
  | { ok: true; db: OracleDatabase; session?: OracleNetSession }
  | { ok: false; error: string };

export interface AdminConnectAuth {
  username?: string;
  password?: string;
  transport?: ConnectTransport;
  followsStartup?: boolean;
}
import type { ExecutionContext } from '../engine/executor/BaseExecutor';
import type { ColumnMeta, ResultSet, Row } from '../engine/executor/ResultSet';
import type { ColumnDataType } from '../engine/catalog/DataType';
import { isReservedName } from '../engine/parser/ReservedWords';
import { missingRelation, oracleFailure, oracleFailureAt } from './OracleFailure';
import { isUnterminatedString, type Token } from '../engine/lexer/Token';
import { dependencyRows } from './views/dba_dependencies';
import { effectiveParameterValue, paramType } from './views/_params';
import { DDL_LOGGING_PARAMETER, loggedDdlText } from './alert/DdlLog';
import { isInitializationParameter, requireAcceptableSessionValue, requireWellFormedSettings } from './session/SessionSettings';
import { requirePermittedValue } from './parameterValidValues';
import { ORACLE_CONFIG, ORACLE_ERRORS, oracleError, oracleErrorCode, missingFileOsLines, osAdditionalInformation, osErrorLines } from './OracleConfig';
import { getDefaultScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import { ParserError } from '../engine/parser/ParserError';
import { SYS_PACKAGE_NAMES, sysPackageAccess } from './naming/SysPackages';
import { PUBLIC_PACKAGE_NAMES, PUBLIC_SYS_TYPE_NAMES } from './naming/SysPublicNames';
import { locateStatementError } from './commands/ErrorPosition';
import { relationCatalogOf } from './commands/RelationColumns';
import type { DatabaseDuplicationPort, DatabaseFileRequest, ShippedDatabaseFile } from './ShippedDatabaseFile';
import type { MountedDatabaseDescription } from '@/adapters/OracleDatabaseDuplication';
import { emptyResult } from '../engine/executor/ResultSet';
import { withExactNames, withWrittenNames, writtenName } from './naming/QuotedNames';
import { through, settle } from '../engine/executor/Continuation';
import { ANONYMOUS_BLOCK_COMMAND_TYPE, CALL_COMMAND_TYPE, anonymousBlockOfExecute } from './cursor/cursorLifecycle';
import type { OracleDatabaseConfig } from '../engine/types/DatabaseConfig';
import { isPrivateTable, refusePrivatePrefix } from './temporary/PrivateTemporaryTables';
import type { CellValue, StorageRow, TriggerMeta } from '../engine/storage/BaseStorage';
import type { BaseExecutor } from '../engine/executor/BaseExecutor';
import { SodEvaluator } from './security/audit/SodEvaluator';
import { DormantAccountAnalyzer } from './security/audit/DormantAccountAnalyzer';
import { FraudScenarioSimulator } from './security/audit/FraudScenarioSimulator';
import { builtinPackageRegistry } from './packages';
import type { PackageOutputAssignment } from './packages/PackageRegistry';
import { runDataPumpJob } from './datapump/DataPumpJob';
import { UtlFileEngine } from './UtlFileEngine';
import { UtlNetworkEngine, type ServerNetwork } from './network/UtlNetworkEngine';
import { DynamicSqlCursors, type DynamicSqlServices } from './plsql/DynamicSqlCursors';
import { DbmsOutputBuffer } from './plsql/DbmsOutputBuffer';
import { DBMS_SQL_CONSTANTS, DBMS_SQL_MEMBERS, isDynamicSqlFunction } from './plsql/DbmsSqlPackage';
import { blockCompilationMessage } from './plsql/blockCompilationMessage';
import { parseDynamicSql } from './plsql/parseDynamicSql';
import { boundBlock } from './plsql/placeholders';
import { PSEUDO_NAMES, type OwnPackage } from './plsql/SemanticNames';
import type { FormalArgument } from './plsql/StaticSqlCheck';
import { PlsqlCollection, PlsqlRecord } from './plsql/PlsqlValue';
import type { UtlFileApi } from './plsql/PlsqlValue';
import { elementTypeOf, findUserType, sizedType, type ElementType, type UserType } from './functions/TypeElements';
import { OracleError } from '../engine/types/DatabaseError';
import { tokenizeDateFormat, tokenizeDateInputFormat, withFractionDigits } from './functions/dateFormatModel';
import { coerceDateValue, DEFAULT_TIMESTAMP_FORMAT, instantMsOf, parseDateText, parseTimestampText } from './functions/dateSupport';
import { implicitCharacterText } from './functions/numberFormatModel';
import { dateTimeKindOf, DateTimeValue, type DateTimeKind } from './plsql/DateTimeValue';
import { CATALOGUED_EVENT_ORDER, SystemTrigger, type TriggerEvent, type TriggerTiming } from './triggers/SystemTrigger';
import { proxyMayActivate, type ProxyGrant } from './security/ProxyAuthorization';
import { ErrorTriggerRefusal, EVENT_FUNCTION_NAMES, eventFunction, firesServerError, serverErrorStack, storedCodeEvent, type SystemEvent } from './triggers/systemEvents';
import { captureFields } from './triggers/memento';
import { ConsumerGroupSwitcher } from './resource/ConsumerGroupSwitcher';
import { PlanGenerator } from './plan/PlanGenerator';
import { PlsqlException, findPredefinedException } from './plsql/PlsqlException';
import { openCompoundTrigger, runAnonymousBlockSteps, runBlockWithVariables, PlsqlInterpreter, type CompoundTriggerRun, type PlsqlRunOutcome } from './plsql';
import type { PlsqlHost, StoredUnitLike, Scalar, PackageSection, PackageRuntimeHandle, PackageSessionState } from './plsql';
import type { StaticCursor } from './plsql/staticSqlText';
import { compilePackageSection, declarationNames } from './plsql';
import type { Declaration, TypeRef } from './plsql/PlsqlAst';
import { renderDateFormat } from './functions/dateFormatModel';
import { builtinPackageArguments, builtinPackageCallFault, requireBuiltinSqlFunction } from './packages/BuiltinPackageCalls';
import { compileStoredUnit, absoluteLineOf, staticSqlErrors, anonymousBlockErrors, badBindErrors, compilationErrors, invalidCallErrors, missingSpecificationErrors, packageNameErrors, type RelationCheck, semanticErrors } from './plsql/unitSource';
import { followSynonyms, relationVisible, tableColumnNames } from './naming/SynonymResolution';
import { parseCompoundTrigger, parsePlsql, PREDEFINED_NOT_NULL_SUBTYPES } from './plsql/PlsqlParser';
import type { PlsqlCompilationError } from './plsql/unitSource';
import { PlsqlLexParseError, withStandardLiterals } from './plsql/PlsqlLexer';
import { blockCalling, CALL_COLUMN_SHIFT, calledRoutine } from './triggers/CallTrigger';
import { CorrelationNames, lineAndColumn } from './triggers/CorrelationNames';
import { asAnalysedBlock, declaredTimingPoints, sectionErrors } from './triggers/CompoundTrigger';
import { storedErrorText } from './plsql/ExpectedSymbols';

import { SchedulerManager } from './scheduler/SchedulerManager';
import { FlashbackArchive, FlashbackArchiveTablespace } from './flashback/FlashbackArchive';
import { InMemorySegment } from './resultcache/InMemoryManager';
import type { UserActivityTracker } from './security/audit/UserActivityTracker';
import { IdleSessionMonitor } from './security/audit/IdleSessionMonitor';
import { isOffHours } from './security/audit/SecurityPolicyConfig';
import type { OracleConnectionTracedPayload } from './events';
import { typeRefText } from './commands/DescribedType';
import type { DescribedSubprogram } from './commands/DescribeObject';

/** Runtime state for an explicit PL/SQL cursor */
export interface CursorState {
  query: string;
  params?: { name: string; type: string }[];
  rows: CellValue[][] | null;
  columns: string[];
  position: number; // -1 = before first row
  isOpen: boolean;
}

function authenticatedByOperatingSystem(auth: AdminConnectAuth | undefined, osCtx: OsSecurityContext): boolean {
  return auth?.transport !== 'tcp' && (osCtx === DEFAULT_OS_CONTEXT || osCtx.isDbaGroup);
}

function administrativeAuditUser(auth: AdminConnectAuth | undefined, osCtx: OsSecurityContext): string {
  return authenticatedByOperatingSystem(auth, osCtx) ? '/' : (auth?.username || 'SYS').toUpperCase();
}

export interface ConnectionInfo {
  username: string;
  schema: string;
  connectedAt: Date;
  sid: number;
  serial: number;
  /** Administrative role of the session — drives the LOGOFF audit record. */
  role?: 'NORMAL' | AdministrativeRole;
  /** Authentication method recorded at logon (PASSWORD/EXTERNAL/SYSDBA/…). */
  authMethod?: AuthenticationMethod;
  /** OS identity captured at logon, replayed in the LOGOFF trace. */
  osCtx?: OsSecurityContext;
  transport?: ConnectTransport;
  auditUser?: string;
  executor?: OracleExecutor;
}

/** Stored PL/SQL unit (procedure, function, or package) */
const EVENT_WORDS = CATALOGUED_EVENT_ORDER.map(event => event.replace(' ', '\\s+')).join('|');
const SYSTEM_TRIGGER_HEADER = new RegExp(
  `^CREATE\\s+(OR\\s+REPLACE\\s+)?(?:EDITIONABLE\\s+|NONEDITIONABLE\\s+)?TRIGGER\\s+(?:"?([\\w$#\\uE000-\\uEFFF]+)"?\\s*\\.\\s*)?"?([\\w$#\\uE000-\\uEFFF]+)"?\\s+(BEFORE|AFTER)\\s+`
  + `((?:${EVENT_WORDS})(?:\\s+OR\\s+(?:${EVENT_WORDS}))*)\\s+ON\\s+((?:PLUGGABLE\\s+)?DATABASE|SCHEMA|"?([\\w$#\\uE000-\\uEFFF]+)"?\\.SCHEMA)\\s+([\\s\\S]*)$`, 'i');
const TRIGGER_PREDICATES = ['INSERTING', 'UPDATING', 'DELETING'];
const TRIGGER_OPTION = /^(?:ENABLE|DISABLE|FOLLOWS\s+[\w$#".]+(?:\s*,\s*[\w$#".]+)*)\b\s*/i;

const parsesOutsideSql = (event: SystemEvent): boolean =>
  !(event.objectType === 'TRIGGER' && event.event === 'DROP') && !event.objectType!.startsWith('TYPE') || (event.objectType === 'TYPE' && event.event === 'DROP');

function namePosition(sql: string, name: string | null): number | undefined {
  if (name === null) return undefined;
  const at = new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${name.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])(?!"?\\s*\\.)`, 'i').exec(sql)?.index;
  return at !== undefined && sql[at - 1] === '"' ? at - 1 : at;
}

function splitWhenClause(body: string): { condition: string | null; body: string } {
  const when = /^WHEN\s*\(/i.exec(body);
  if (when === null) return { condition: null, body };
  let depth = 0;
  let end = when[0].length - 1;
  for (; end < body.length; end++) {
    if (body[end] === '(') depth++;
    else if (body[end] === ')' && --depth === 0) break;
  }
  return { condition: body.slice(when[0].length, end), body: body.slice(end + 1).trim() };
}

function triggerSource(names: CorrelationNames, text: string): string {
  return names.withPlaceholders(text.replace(/\bUPDATING\s*\(\s*'(\w+)'\s*\)/gi, (_whole, column: string) => `TRG_UPDATING_${column.toUpperCase()}`));
}

function bareTriggerBody(text: string): string {
  const body = text.trim().replace(/^FOR\s+EACH\s+ROW\s*/i, '');
  return body.replace(/^REFERENCING\b[\s\S]*?(?=\bFOR\s+EACH\s+ROW\b|\bWHEN\b|\bCOMPOUND\b|\bDECLARE\b|\bBEGIN\b|\bCALL\b)/i, '').replace(/^FOR\s+EACH\s+ROW\s*/i, '');
}

export interface StoredPLSQLUnit {
  schema: string;
  name: string;
  type: 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE BODY' | 'TRIGGER';
  parameters: Array<{ name: string; mode: 'IN' | 'OUT' | 'IN OUT'; dataType: string; defaultValue?: string }>;
  returnType?: string; // For functions only
  authid?: 'CURRENT_USER' | 'DEFINER';
  deterministic?: boolean;
  pipelined?: boolean;
  parallelEnable?: boolean;
  resultCache?: boolean;
  body: string; // Full PL/SQL source
  sourceLines: string[]; // Source split by lines (for DBA_SOURCE)
  created: Date;
  status: 'VALID' | 'INVALID';
}

/**
 * A user-defined package: spec and body compiled through the real
 * PL/SQL parser. `version` increments on every redefinition so that
 * per-session instantiation state can be discarded (ORA-04068).
 */
interface UserPackage {
  versionWithoutBody?: number;
  schema: string;
  name: string;
  version: number;
  spec: PackageSection;
  body: PackageSection | null;
  /** Members declared in the spec — the package's public surface. */
  publicNames: Set<string>;
}

const COMPILED_WITH_ERRORS = /^Warning: .* with compilation errors\./;
const DEFAULT_DATE_FORMAT = 'DD-MON-RR';

function dateTimeCell(value: CellValue, type: ColumnDataType): Scalar {
  const kind = dateTimeKindOf(type.name);
  return (kind === null || value === null ? value : DateTimeValue.ofCell(value, kind)?.withPrecision(type.precision) ?? value) as Scalar;
}

function withDateTimes(result: Pick<ResultSet, 'columns' | 'rows'>): Scalar[][] {
  const kinds = result.columns.map(column => dateTimeKindOf(column.dataType?.name ?? ''));
  if (kinds.every(kind => kind === null)) return result.rows as Scalar[][];
  return result.rows.map(row => row.map((cell, index) => {
    const kind = kinds[index];
    return (kind === null || kind === undefined || cell === null ? cell : DateTimeValue.ofCell(cell, kind)?.withPrecision(result.columns[index].dataType.precision) ?? cell) as Scalar;
  }));
}

const elementReference = (element: ElementType): TypeRef => ({
  name: element.name,
  args: element.precision === undefined ? [] : element.scale === undefined ? [element.precision] : [element.precision, element.scale],
});

const MAX_TRIGGER_DEPTH = 50;

const CREATED_UNIT_NAME = /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:PROCEDURE|FUNCTION|PACKAGE(?:\s+BODY)?|TRIGGER)\s+(?:[\w$#]+\s*\.\s*)?([\w$#]+)/i;

function refuseReservedUnitName(statement: string): void {
  const written = CREATED_UNIT_NAME.exec(statement);
  if (written !== null && isReservedName(written[1].toUpperCase())) throw oracleFailureAt(written[0].length - written[1].length, /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?TRIGGER\b/i.test(statement) ? ORACLE_ERRORS.ORA_04070 : ORACLE_ERRORS.ORA_04050);
}

const CALL_TRIGGER = /^CREATE\s+(?:OR\s+REPLACE\s+)?TRIGGER\b(?:(?!\b(?:BEGIN|DECLARE)\b)[\s\S])*?\bCALL\s/i;
const CODE_UNIT_WITH_TERMINATOR = /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TRIGGER|PROCEDURE|FUNCTION|PACKAGE)\b[\s\S]*\bEND\s*(?:"?[\w$#\uE000-\uEFFF]+"?\s*)?;$/i;
const NONEDITIONABLE_UNIT = /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?NONEDITIONABLE\s+(?!VIEW\b)/i;
const EDITION_CLAUSE_OF_CODE_UNIT = /^(\s*CREATE\s+(?:OR\s+REPLACE\s+)?)(?:NON)?EDITIONABLE\s+((?:PROCEDURE|FUNCTION|PACKAGE|TRIGGER|TYPE)\b)/i;
function refuseTrailingWord(statement: string, from: number): void {
  const stray = /^\s+[^\s;]/.exec(statement.slice(from));
  if (stray !== null) throw oracleFailureAt(from + stray[0].length - 1, ORACLE_ERRORS.ORA_00933);
}

const QUOTED_CODE_UNIT_NAME = /^(\s*(?:CREATE\s+(?:OR\s+REPLACE\s+)?|DROP\s+|ALTER\s+)(?:PROCEDURE|FUNCTION|PACKAGE(?:\s+BODY)?)\s+)((?:[\w$#\uE000-\uEFFF]+|"[A-Z\uE000-\uEFFF][A-Z0-9_$#\uE000-\uEFFF]*")(?:\s*\.\s*(?:[\w$#\uE000-\uEFFF]+|"[A-Z\uE000-\uEFFF][A-Z0-9_$#\uE000-\uEFFF]*"))?)/i;

function withPlainUnitHeader(sql: string): string {
  return sql.replace(QUOTED_CODE_UNIT_NAME, (_whole, create: string, name: string) => create + name.replace(/"/g, ''));
}

export const INSTANCE_DOWN_LINES = [ORACLE_ERRORS.ORA_01034, ORACLE_ERRORS.ORA_27101, ...missingFileOsLines(4376), osAdditionalInformation(1135834575)];
const LOGON_WITHOUT_SESSION = ['Process ID: 0', 'Session ID: 0 Serial number: 0'];

const ENUMERATED_SESSION_PARAMETERS: ReadonlySet<string> = new Set(['OPTIMIZER_MODE', 'CURSOR_SHARING', 'STATISTICS_LEVEL']);

const MVIEW_REFRESH_UNKNOWN_TRACE = [['DBMS_SNAPSHOT_KKXRCA', 3020], ['DBMS_IREFRESH', 186], ['DBMS_ISNAPSHOT', 189], ['DBMS_SNAPSHOT_KKXRCA', 2852], ['DBMS_SNAPSHOT_KKXRCA', 3263], ['DBMS_SNAPSHOT_KKXRCA', 3295], ['DBMS_SNAPSHOT', 16]]
  .map(([unit, line]) => `ORA-06512: at "SYS.${unit}", line ${line}`).join('\n');

export type SessionEnding = 'LOGOFF' | 'LOGOFF BY CLEANUP';

export class OracleDatabase implements SqlCommandHost {
  readonly instance: OracleInstance;
  readonly storage: OracleStorage;
  readonly catalog: OracleCatalog;
  readonly securityEngine: SecurityEngine;
  private lexer: OracleLexer;
  private connections: Map<number, ConnectionInfo> = new Map();
  private readonly severedConnections = new WeakMap<OracleExecutor, TerminationError>();
  // SIDs 1-4 are reserved for simulated background processes (PMON/SMON/DBW0/LGWR)
  private sidCounter: number = FIRST_USER_SID;
  /** Stored PL/SQL units (procedures, functions, packages) */
  private storedUnits: Map<string, StoredPLSQLUnit> = new Map();
  /** User-defined packages, keyed "SCHEMA.NAME". */
  private userPackages: Map<string, UserPackage> = new Map();
  /** Per-session (per-executor) package instantiation state. */
  private packageSessionStates: WeakMap<object, Map<string, PackageSessionState>> = new WeakMap();
  /** Last unit compiled in this session — what SHOW ERRORS reports on. */

  /** Live OracleSession objects keyed by SID — the dictionary feeds
   *  V$SESSION, SYS_CONTEXT('USERENV', …) and DBMS_SESSION. */
  private sessions: Map<number, OracleSession> = new Map();

  /**
   * Build the instance-identity payload OracleSession needs.
   * Reads live values from `OracleInstance` parameters so renaming /
   * relocation is automatically reflected.
   */
  private buildInstanceIdentity(): {
    instanceId: number; instanceName: string;
    dbName: string; dbUniqueName: string; dbDomain: string; serverHost: string; oracleHome: string;
  } {
    const dbName = this.instance.getParameter('db_name') ?? 'orcl';
    return {
      instanceId: 1,
      instanceName: dbName,
      dbName,
      dbUniqueName: this.instance.getParameter('db_unique_name') ?? dbName,
      dbDomain: this.instance.getParameter('db_domain') ?? 'localdomain',
      serverHost: this.instance.hostName(),
      oracleHome: ORACLE_CONFIG.HOME,
    };
  }

  /** Open OracleSession + register in the sessions map. */
  private openSession(args: {
    sid: number; serial: number; username: string; schema?: string;
    osCtx: OsSecurityContext; authenticationMethod: AuthenticationMethod;
    type?: 'USER' | 'BACKGROUND'; authenticatedIdentity?: string;
    transport?: ConnectTransport; proxyUser?: string; auditSessionId?: number; unifiedAudit?: UnifiedAuditSession;
  }): OracleSession {
    const user = this.catalog.getUser(args.username.toUpperCase());
    const session = new OracleSession({
      sid: args.sid,
      serial: args.serial,
      username: args.username,
      schema: args.schema,
      osContext: args.osCtx,
      authenticationMethod: args.authenticationMethod,
      type: args.type,
      authenticatedIdentity: args.authenticatedIdentity ?? user?.externalName,
      proxyUser: args.proxyUser,
      auditSessionId: args.auditSessionId,
      unifiedAudit: args.unifiedAudit,
      transport: args.transport,
      instance: this.buildInstanceIdentity(),
    });
    session.timeZone = hostOffsetSpec(this.instance.hostClock());
    session.nls.open(name => this.instance.getParameter(name), args.osCtx.nls);
    session.setEnabledRoles(this.resolveDefaultRoles(args.username.toUpperCase()));
    this.sessions.set(args.sid, session);
    session.onApplicationIdentityChange(() => this.consumerGroupSwitcher.remap(args.sid));
    if (args.type !== 'BACKGROUND') {
      this.instance.spawnServerProcess({
        sessionSid: args.sid, serial: args.serial, username: args.username,
        osUser: args.osCtx.osUser, local: (args.transport ?? 'beq') === 'beq',
      });
    }
    return session;
  }

  /**
   * The roles a fresh session starts with, from `ALTER USER … DEFAULT
   * ROLE …` — a clause `isDefaultRole()` already resolved correctly, but
   * whose only consumer was `DBA_ROLE_PRIVS`'s `DEFAULT_ROLE` column:
   * rendered in a view, never applied to a session.
   *
   * A password-protected role is never enabled by default whatever the
   * clause says: demanding a password at `SET ROLE` is the whole point
   * of putting one on the role.
   */
  private confineToProxyRoles(session: OracleSession, client: string, grant: ProxyGrant): void {
    session.confineRoles(role => proxyMayActivate(grant, role));
    const offered = grant.roleMode === 'ONLY' ? grant.roles : this.resolveDefaultRoles(client);
    session.setEnabledRoles(offered.filter(role => session.mayEnableRole(role)));
  }

  private resolveDefaultRoles(username: string): string[] {
    return this.securityEngine.privileges.getGrantedRoles(username)
      .filter(r => this.catalog.isDefaultRole(username, r));
  }

  /**
   * Typed manager bundle handed to built-in package routines — replaces the
   * former hidden `_xxxManager` fields smuggled onto each OracleSession.
   */
  private packageServices(): import('./packages/PackageRegistry').PackageServices {
    return {
      awr: this.instance.awrManager,
      resourceManager: this.instance.resourceManager,
      consumerGroups: this.consumerGroupSwitcher,
      statistics: this.instance.statistics,
      scheduler: this.scheduler,
      storage: this.storage,
      materializedViews: {
        refresh: (owner, name, complete) => this.refreshMaterializedView(owner, name, complete),
      },
      audit: this.auditManagement,
      fga: new FgaManager(this.catalog, this.storage),
      catalog: this.catalog,
      redaction: this.instance.redaction,
      networkAcls: this.instance.networkAcls,
      databaseServices: this.instance.databaseServices,
      recompileSchema: schema => this.recompileSchema(schema),
      alertLog: message => this.instance.logAlertEvent(message),
      globalContexts: this.instance.globalContexts,
      terminateServiceSessions: (service, termination, requesterSid) => this.terminateServiceSessions(service, termination, requesterSid),
      drainServiceSessions: (service, termination, seconds) => this.drainServiceSessions(service, termination, seconds),
      runDataPumpJob: (user, request) => runDataPumpJob(this, user, request),
      evaluateTimestamp: expression => this.evaluateTimestamp(expression),
      relationColumns: (schema, relation) => this.evaluatedInternally('SYS', `SELECT * FROM "${schema}"."${relation}" WHERE 1 = 0`).columns,
      evaluateCondition: (condition, user) => this.evaluateCondition(condition, user),
    };
  }

  private recompileSchema(schema: string): void {
    const invalid = `SELECT object_name, object_type FROM dba_objects WHERE owner = '${schema}' AND status = 'INVALID' ORDER BY object_id`;
    const evaluator = this.auditEvaluator('SYS');
    for (const [name, type] of this.evaluatedInternally('SYS', invalid).rows) {
      const compiled = String(type).replace(/ BODY$/, '');
      const part = compiled === type ? '' : ' BODY';
      evaluator.withoutAudit(() => this.executeSql(evaluator, `ALTER ${compiled} "${schema}"."${name}" COMPILE${part}`));
    }
  }

  private evaluatedInternally(user: string, query: string): ResultSet {
    const evaluator = this.auditEvaluator(user);
    return evaluator.withoutAudit(() => this.executeSql(evaluator, query));
  }

  private evaluateCondition(condition: string, user: string): boolean {
    const result = this.evaluatedInternally(user, `SELECT COUNT(*) FROM DUAL WHERE (${condition})`);
    return Number(result.rows[0]?.[0] ?? 0) > 0;
  }

  evaluateScalar(user: string, expression: string): CellValue {
    const evaluator = this.auditEvaluator(user);
    const query = `SELECT (${expression}) FROM DUAL`;
    try {
      return evaluator.withoutAudit(() => this.executeSql(evaluator, query)).rows[0]?.[0] ?? null;
    } catch (error) {
      if (!(error instanceof ParserError)) throw error;
      throw oracleFailure(this.syntaxRefusal(query, error, evaluator, user));
    }
  }

  private syntaxRefusal(statement: string, error: ParserError, executor: OracleExecutor, schema: string | undefined): string {
    const { message } = locateStatementError(statement, statement, error, relationCatalogOf(this, executor, schema));
    return message.startsWith(ORACLE_ERRORS.ORA_00900) ? ORACLE_ERRORS.ORA_00900 : message;
  }

  private evaluateTimestamp(expression: string): Date | null {
    const result = this.evaluatedInternally('SYS', `SELECT CAST((${expression}) AS TIMESTAMP) FROM DUAL`);
    const cell = result.rows[0]?.[0];
    if (cell instanceof Date) return cell;
    const parsed = new Date(String(cell));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private auditFilePurger: ((extension: 'aud' | 'xml', before: Date | null) => number) | null = null;

  setAuditFilePurger(purger: (extension: 'aud' | 'xml', before: Date | null) => number): void {
    this.auditFilePurger = purger;
  }

  private readonly auditManagement = new AuditManagement({
    now: () => hostNowDate(),
    tablespaceType: name => this.storage.getTablespace(name)?.type,
    purge: (trail, before) => trail === 'AUD_STD' ? this.catalog.purgeAuditTrail(before)
      : trail === 'FGA_STD' ? this.catalog.purgeFgaTrail(before) : this.catalog.purgeUnifiedTrail(before),
    purgeFiles: (extension, before) => this.auditFilePurger?.(extension, before) ?? 0,
    createJob: job => this.scheduler.createJob({
      owner: UNIFIED_AUDIT_OWNER, jobName: job.name, jobType: 'PLSQL_BLOCK', enabled: job.enabled,
      jobAction: `BEGIN AUDSYS.DBMS_AUDIT_MGMT.CLEAN_AUDIT_TRAIL(${AuditManagement.codeOf(job.trail)}, ${job.useLastArchiveTimestamp ? 'TRUE' : 'FALSE'}, 1);  END;`,
      repeatInterval: `FREQ=HOURLY;INTERVAL=${job.intervalHours}`,
      comments: `Audit clean job = '${job.name}'`,
    }),
    dropJob: name => { this.scheduler.dropJob(UNIFIED_AUDIT_OWNER, name); },
    setJobEnabled: (name, enabled) => { if (enabled) this.scheduler.enableJob(UNIFIED_AUDIT_OWNER, name); else this.scheduler.disableJob(UNIFIED_AUDIT_OWNER, name); },
    setJobInterval: (name, hours) => { this.scheduler.setAttribute(UNIFIED_AUDIT_OWNER, name, 'repeat_interval', `FREQ=HOURLY;INTERVAL=${hours}`); },
  });

  /**
   * Complete refresh of a materialized view, re-executing its defining
   * query with the MV owner's name resolution (definer semantics, like
   * the real DBMS_MVIEW.REFRESH). Throws ORA-12003 when unknown.
   */
  refreshMaterializedView(owner: string, name: string, complete = false): void {
    const o = owner.toUpperCase();
    if (!this.catalog.getMaterializedView(o, name.toUpperCase())) {
      throw new OracleError(20000, `ORA-20000: ${ORACLE_ERRORS.ORA_01031}\n${MVIEW_REFRESH_UNKNOWN_TRACE}`);
    }
    const context: ExecutionContext = {
      currentUser: o,
      currentSchema: o,
      serverOutput: false,
      feedback: false,
      timing: false,
    };
    const executor = new OracleExecutor(this.storage, this.catalog, this.instance, context);
    executor.setCommandHost(this);
    executor.setDatabaseRef(this);
    executor.utlNetwork = this.networkPackagesOf(executor);
    executor.refreshMaterializedView(o, name, complete);
  }

  runFgaHandler(executor: BaseExecutor, handlerSchema: string, handlerModule: string, objectSchema: string, objectName: string, policyName: string): void {
    const target = handlerModule.includes('.') || handlerSchema === '' ? handlerModule : `${handlerSchema}.${handlerModule}`;
    const session = executor as OracleExecutor;
    const call = `BEGIN ${target}('${objectSchema}', '${objectName}', '${policyName}'); END;`;
    const result = session.withDefinerRights(handlerSchema || objectSchema, () => this.executeSql(session, call));
    if (result.isQuery || !result.message || !/^\s*(ORA-|PLS-)\d/.test(result.message)) return;
    const message = `${ORACLE_ERRORS.ORA_28144}\n${result.message.trim()}`;
    throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
  }

  instanceDownLines(): readonly string[] {
    return INSTANCE_DOWN_LINES;
  }

  private sitePasswordFunction(name: string): SitePasswordFunction {
    const unit = this.storedUnits.get(`SYS.${name}`);
    if (unit?.type !== 'FUNCTION') return { kind: 'missing' };
    const takesThreeTexts = unit.parameters.length === 3 && unit.parameters.every(parameter => /CHAR/i.test(parameter.dataType));
    if (!takesThreeTexts || unit.returnType?.toUpperCase() !== 'BOOLEAN') return { kind: 'invalid-signature' };
    return {
      kind: 'callable',
      fault: candidate => {
        try {
          const answer = this.execScalarFunctionCall(this.executorWithoutSession(), name, [candidate.username, candidate.password, candidate.oldPassword ?? null]);
          return answer.value === 'TRUE' ? null : '';
        } catch (failure) {
          return failure instanceof Error ? failure.message.split('\n')[0] : String(failure);
        }
      },
    };
  }

  executorWithoutSession(user = 'SYS'): OracleExecutor {
    return this.auditEvaluator(user);
  }

  private auditEvaluator(user: string): OracleExecutor {
    const context: ExecutionContext = {
      currentUser: user, currentSchema: user, serverOutput: false, feedback: false, timing: false,
    };
    const evaluator = new OracleExecutor(this.storage, this.catalog, this.instance, context);
    evaluator.setCommandHost(this);
    evaluator.setDatabaseRef(this);
    evaluator.utlNetwork = this.networkPackagesOf(evaluator);
    return evaluator;
  }

  private logon(
    user: string, sid: number, returncode: number, osCtx: OsSecurityContext, privilege = 'CREATE SESSION', mandatory = false,
    context: AuditRecordContext = {},
  ): void {
    const evaluator = this.auditEvaluator(user);
    this.catalog.recordLogon(user, sid, returncode, osCtx.osUser, osCtx.hostname, osCtx.terminal, privilege, {
      conditionHolds: policy => evaluator.auditConditionHolds(policy), mandatory,
    }, context);
  }

  private failedLogon(user: string, returncode: number, osCtx: OsSecurityContext, transport: ConnectTransport, authMethod: AuthenticationMethod): void {
    const auditSessionId = this.storage.nextAuditSessionId();
    this.instance.withTransientServerProcess(transport === 'beq', process => this.logon(user, auditSessionId, returncode, osCtx,
      'CREATE SESSION', false, {
        process, commentText: this.logonComment(user, authMethod, transport, osCtx),
        unifiedAudit: this.openUnifiedAudit({ dbUsername: user, currentUser: user, method: authMethod, role: null, byOperatingSystem: false, transport, osCtx }),
      }));
  }

  private openUnifiedAudit(login: {
    dbUsername: string | null; currentUser: string | null; method: AuthenticationMethod; role: AdministrativeRole | null;
    byOperatingSystem: boolean; transport: ConnectTransport; osCtx: OsSecurityContext;
  }): UnifiedAuditSession {
    return new UnifiedAuditSession({
      dbUsername: login.dbUsername, currentUser: login.currentUser, authenticationMethod: login.method, administrativeRole: login.role,
      authenticatedByOperatingSystem: login.byOperatingSystem, transport: login.transport, programName: login.osCtx.program ?? null,
      serverAddress: this.instance.hostAddress(), clientAddress: this.clientAddress(login.transport, login.osCtx),
      enablements: this.catalog.unifiedPolicies.enablements(),
    });
  }

  private openAdministrativeAudit(role: AdministrativeRole, account: string, osCtx: OsSecurityContext, auth: AdminConnectAuth | undefined): UnifiedAuditSession {
    const byOperatingSystem = authenticatedByOperatingSystem(auth, osCtx);
    return this.openUnifiedAudit({
      dbUsername: byOperatingSystem ? account : administrativeAuditUser(auth, osCtx), currentUser: account, method: role, role,
      byOperatingSystem, transport: auth?.transport ?? 'beq', osCtx,
    });
  }

  private clientAddress(transport: ConnectTransport, osCtx: OsSecurityContext): string {
    if (transport !== 'tcp') return '';
    return `(ADDRESS=(PROTOCOL=tcp)(HOST=${osCtx.clientIp ?? this.instance.hostAddress()})(PORT=${osCtx.clientPort ?? 0}))`;
  }

  private logonComment(user: string, authMethod: AuthenticationMethod, transport: ConnectTransport, osCtx: OsSecurityContext): string {
    const authenticated = `Authenticated by: ${connectAuthenticationType(authMethod)};AUTHENTICATED IDENTITY: ${user}`;
    return transport === 'tcp' ? `${authenticated}; Client address: ${this.clientAddress(transport, osCtx)}` : authenticated;
  }

  private appendSysAudit(
    process: OsAuditProcess | null,
    info: Pick<ConnectionInfo, 'auditUser' | 'role' | 'osCtx' | 'transport'>,
    action: string, actionNumber: number, status: number, moment: Partial<Pick<SysAuditFields, 'dbid' | 'sessionId' | 'clientTerminal'>> = {},
  ): void {
    if (process === null || this.catalog.auditTrailMode().xml) return;
    const osCtx = info.osCtx ?? DEFAULT_OS_CONTEXT;
    this.instance.osAuditTrail.append(process, sysAuditRecord({
      action, databaseUser: info.auditUser ?? '/', privilege: info.role ?? 'NONE', clientUser: osCtx.osUser,
      clientTerminal: osCtx.terminal, status, dbid: this.instance.identifiesDatabase() ? this.instance.getDbId() : null,
      sessionId: this.instance.state === 'SHUTDOWN' ? null : ADMINISTRATIVE_AUDIT_SESSION_ID,
      userhost: osCtx.hostname, clientAddress: this.clientAddress(info.transport ?? 'beq', osCtx), actionNumber, ...moment,
    }));
  }

  private auditLifecycleStep(process: OsAuditProcess | null, info: ConnectionInfo, step: LifecycleStep, moment: Partial<SysAuditFields> = {}): void {
    const optional = step.action === 'ALTER DATABASE' || step.action === 'SELECT';
    if (optional && !sysOperationsAudited(this.instance)) return;
    this.appendSysAudit(process, info, step.text, auditActionNumber(step.action), step.returncode,
      { dbid: step.identifiesDatabase ? this.instance.getDbId() : null, sessionId: ADMINISTRATIVE_AUDIT_SESSION_ID, ...moment });
  }

  auditShutdown(sid: number, mode: ShutdownStatement['mode']): void {
    const info = this.connections.get(sid);
    if (info === undefined) return;
    const process = this.instance.auditProcessOf(sid);
    for (const step of shutdownSteps(this.instance.state, mode)) this.auditLifecycleStep(process, info, step);
  }

  private auditReconnection(process: OsAuditProcess | null, info: ConnectionInfo, moment: Partial<SysAuditFields> = {}): void {
    this.appendSysAudit(process, info, 'CONNECT', auditActionNumber('LOGON'), 0, moment);
  }

  attachToIdleInstance(sid: number): void {
    const info = this.connections.get(sid);
    if (info === undefined || this.instance.getServerProcess(sid) !== undefined) return;
    this.instance.spawnServerProcess({
      sessionSid: sid, serial: info.serial, username: info.username, osUser: (info.osCtx ?? DEFAULT_OS_CONTEXT).osUser, local: info.transport !== 'tcp',
    });
    const process = this.instance.auditProcessOf(sid);
    this.auditReconnection(process === null ? null : { ...process, ...OUTSIDE_THE_INSTANCE }, info, { dbid: null, sessionId: null });
  }

  abandonIdleSession(sid: number, outcome: StartupOutcome): void {
    const info = this.connections.get(sid);
    if (info === undefined) return;
    this.auditLifecycleStep(this.instance.auditProcessOf(sid), info, INSTANCE_STARTED, { sessionId: 0, clientTerminal: UNKNOWN_TERMINAL });
    const mounting = mountStep(outcome);
    if (mounting !== null) {
      this.instance.withTransientServerProcess(info.transport !== 'tcp', spawned => {
        const process = { ...spawned, beforeMount: true };
        this.auditReconnection(process, info, { dbid: null });
        this.auditLifecycleStep(process, info, SGA_SHOWN);
        this.auditLifecycleStep(process, info, mounting);
      });
    }
    this.connections.delete(sid);
    this.securityEngine.closeSession(String(sid));
    this.closeSession(sid);
  }

  auditSessionAfterStartup(sid: number, outcome: StartupOutcome): void {
    const info = this.connections.get(sid);
    const step = outcome.requested === 'NOMOUNT' ? SGA_SHOWN : openStep(outcome);
    if (info !== undefined && step !== null) this.auditLifecycleStep(this.instance.auditProcessOf(sid), info, step);
  }

  recordSysOperation(sessionSid: number, text: string, commandType: number, returncode: number): void {
    const info = this.connections.get(sessionSid);
    if (info === undefined || info.role === undefined || info.role === 'NORMAL') return;
    if (!sysOperationsAudited(this.instance)) return;
    this.appendSysAudit(this.instance.auditProcessOf(sessionSid), info, text, commandType, returncode);
  }

  killSession(sid: number, serial: number, termination: SessionTermination, requesterSid: number): KillOutcome {
    const victim = this.securityEngine.sessions.getSessionBySerial(sid, serial);
    const requester = this.userRequester(requesterSid);
    if (!victim) {
      this.instance.logAlertEvent(refusedTerminationAlertEntry(termination, requester, { sid, serial }, ORACLE_ERRORS.ORA_00030));
      return 'unknown-session';
    }
    if (sid === requesterSid) {
      this.instance.logAlertEvent(refusedTerminationAlertEntry(termination, requester, { sid, serial }, ORACLE_ERRORS.ORA_00027));
      return 'current-session';
    }
    this.terminateSession(victim, termination, requester);
    return 'terminated';
  }

  terminateServiceSessions(service: string, termination: SessionTermination, requesterSid: number): void {
    const requester = this.userRequester(requesterSid);
    for (const session of this.sessionsOfService(service)) {
      if (session.sid === requesterSid) {
        this.instance.logAlertEvent(refusedTerminationAlertEntry(termination, requester, session, ORACLE_ERRORS.ORA_00027));
        continue;
      }
      this.terminateSession(session, termination, requester);
    }
  }

  drainServiceSessions(service: string, termination: SessionTermination, seconds: number): void {
    const pending = this.sessionsOfService(service).map(session => `${session.sid},${session.serial}`);
    getDefaultScheduler().setTimeout(() => {
      const requester = this.backgroundRequester('SVCB');
      for (const session of this.sessionsOfService(service)) {
        if (pending.includes(`${session.sid},${session.serial}`)) this.terminateSession(session, termination, requester);
      }
    }, seconds * 1000);
  }

  private backgroundRequester(name: 'SVCB' | 'DBRM'): TerminationRequester {
    const process = this.instance.getBackgroundProcesses().find(candidate => candidate.name === name);
    return { name, orapid: process?.orapid ?? 0, ospid: process?.pid ?? 0 };
  }

  private readonly idleLimitTimers = new TimerSet(getDefaultScheduler);

  private enforcePlanIdleLimits(): void {
    this.idleLimitTimers.clearAll();
    const { resourceManager } = this.instance;
    const { sessions } = this.securityEngine;
    let nextDue = Infinity;
    for (const session of sessions.getAllSessions()) {
      if (session.type !== 'USER' || session.terminationError !== null) continue;
      const limit = resourceManager.idleLimitSeconds(session.resourceConsumerGroup);
      if (limit === null) continue;
      const remaining = limit + 1 - sessions.idleSeconds(session);
      if (remaining > 0) {
        nextDue = Math.min(nextDue, remaining);
        continue;
      }
      resourceManager.recordIdleKill(session.resourceConsumerGroup);
      this.terminateSession(session, PLAN_IDLE_LIMIT_TERMINATION, this.backgroundRequester('DBRM'));
    }
    if (nextDue !== Infinity) this.idleLimitTimers.setTimeout(() => this.enforcePlanIdleLimits(), nextDue * 1000);
  }

  private sessionsOfService(service: string): ActiveSessionInfo[] {
    return this.securityEngine.sessions.getAllSessions().filter(session =>
      session.type === 'USER' && session.terminationError === null && session.service.toUpperCase() === service.toUpperCase());
  }

  private userRequester(sid: number): TerminationRequester {
    const process = this.instance.getServerProcess(sid);
    return { name: 'USER', orapid: process?.orapid ?? 0, ospid: process?.pid ?? 0 };
  }

  private logAlertEntries(entries: readonly string[]): void {
    for (const entry of entries) this.instance.logAlertEvent(entry);
  }

  private rollBackOpenTransactions(): void {
    for (const { executor } of this.connections.values()) executor?.rollbackOnDeadConnection();
  }

  private terminateSession(victim: ActiveSessionInfo, termination: SessionTermination, requester: TerminationRequester): void {
    const process = this.instance.getServerProcess(victim.sid);
    const pid = process?.pid ?? 0;
    const error = terminationError(termination, { sid: victim.sid, serial: victim.serial, pid, overNetwork: victim.clientIp !== null });
    this.logAlertEntries(terminationAlertEntries(termination, requester, { sid: victim.sid, serial: victim.serial, orapid: process?.orapid ?? 0, ospid: pid }));
    const executor = this.connections.get(victim.sid)?.executor;
    if (termination.postTransaction && termination.hard === null && executor?.hasActiveTransaction) {
      this.securityEngine.sessions.terminateAfterTransaction(victim.sid, victim.serial, error);
      return;
    }
    executor?.rollbackOnDeadConnection();
    this.instance.lockManager.releaseSession(String(victim.sid));
    if (termination.hard === null || !executor) {
      this.securityEngine.sessions.terminate(victim.sid, victim.serial, 'KILLED', error);
      return;
    }
    this.severConnection(victim, executor, error);
  }

  private severConnection(victim: ActiveSessionInfo, executor: OracleExecutor, error: TerminationError): void {
    this.severedConnections.set(executor, error);
    this.securityEngine.sessions.unregisterSession(victim.sessionId);
    this.connections.delete(victim.sid);
    this.closeSession(victim.sid);
  }

  private noticeSessionTermination(executor: OracleExecutor): void {
    const severed = this.severedConnections.get(executor);
    if (severed) throw new OracleError(severed.code, severed.message);
    const sid = executor.boundSid;
    if (sid <= 0) return;
    const awaiting = this.securityEngine.sessions.terminationAwaitingTransaction(sid);
    if (awaiting && !executor.hasActiveTransaction) {
      this.securityEngine.sessions.terminate(awaiting.sid, awaiting.serial, 'KILLED', awaiting.terminationAfterTransaction!);
    }
    const victim = this.securityEngine.sessions.pendingTermination(sid);
    if (!victim) return;
    const error = victim.terminationError!;
    this.securityEngine.sessions.unregisterSession(victim.sessionId);
    this.connections.delete(sid);
    this.closeSession(sid);
    throw new OracleError(error.code, error.message);
  }

  /** Close an OracleSession (called on disconnect). */
  closeSession(sid: number): void {
    this.closeLinksOf(sid);
    this.storage.closeSession(sid);
    this.sessions.delete(sid);
    this.instance.releaseServerProcess(sid);
  }

  connectionLostError(sid: number): TerminationError {
    const session = this.securityEngine.sessions.getAllSessions().find(candidate => candidate.sid === sid);
    return lostContactError({ sid, serial: session?.serial ?? 0, pid: this.instance.getServerProcess(sid)?.pid ?? 0, overNetwork: true });
  }

  endSessionByOsKill(sid: number): void {
    const victim = this.securityEngine.sessions.getAllSessions().find(session => session.sid === sid);
    const executor = this.connections.get(sid)?.executor;
    const pid = this.instance.getServerProcess(sid)?.pid ?? 0;
    executor?.rollbackOnDeadConnection();
    this.instance.lockManager.releaseSession(String(sid));
    if (victim && executor) {
      this.severConnection(victim, executor, lostContactError({ sid, serial: victim.serial, pid, overNetwork: victim.clientIp !== null }));
      return;
    }
    this.securityEngine.sessions.killBySid(sid);
    this.connections.delete(sid);
    this.closeSession(sid);
  }

  /**
   * Dead Connection Detection (DCD, SQLNET.EXPIRE_TIME) cleanup path.
   * The client vanished mid-transaction without a COMMIT or ROLLBACK —
   * unlike a clean logoff, any uncommitted work MUST be rolled back, not
   * committed, then every lock and the V$SESSION/V$TRANSACTION entries
   * are released so no residual state survives the network outage.
   */
  terminateDeadSession(sid: number): { rolledBack: boolean } | null {
    const conn = this.connections.get(sid);
    if (!conn && !this.sessions.has(sid)) return null;
    const rolledBack = conn?.executor?.rollbackOnDeadConnection() ?? false;
    this.instance.lockManager.releaseSession(String(sid));
    this.securityEngine.sessions.killBySid(sid);
    this.connections.delete(sid);
    this.closeSession(sid);
    this.instance.logAlertEvent(
      `Dead connection detected (DCD): session sid=${sid} terminated`
      + (rolledBack ? '; uncommitted transaction automatically rolled back' : ''));
    this.instance.getBus().publish({
      topic: 'oracle.session.dead-connection',
      payload: { deviceId: this.instance.getDeviceId(), sid, rolledBack },
    });
    return { rolledBack };
  }

  /** All currently-open sessions. */
  getOpenSessions(): readonly OracleSession[] {
    return [...this.sessions.values()];
  }

  /** Locate an open session by SID. */
  getSession(sid: number): OracleSession | undefined {
    return this.sessions.get(sid);
  }

  private serverNetwork: ServerNetwork | null = null;

  setServerNetwork(network: ServerNetwork): void {
    this.serverNetwork = network;
  }

  private networkPackagesOf(executor: OracleExecutor): UtlNetworkEngine {
    return new UtlNetworkEngine(() => this.serverNetwork, {
      mayExecute: packageName => executor.mayExecutePackage(packageName),
      allows: (host, port, privileges) => executor.mayReach(host, port, privileges),
    });
  }

  private readonly logonPasswords = new Map<number, string>();

  private readonly utlFiles = new WeakMap<OracleExecutor, UtlFileEngine>();
  private readonly dynamicSql = new WeakMap<OracleExecutor, DynamicSqlCursors>();

  readonly sodEvaluator: SodEvaluator;
  readonly dormantAnalyzer: DormantAccountAnalyzer;
  readonly fraudSimulator: FraudScenarioSimulator;
  readonly idleMonitor: IdleSessionMonitor;
  /** Resource Manager — consumer-group switcher driven by the bus. */
  readonly consumerGroupSwitcher: ConsumerGroupSwitcher;
  readonly planGenerator: PlanGenerator;
  readonly scheduler: SchedulerManager;
  /** Reactive user-activity ledger. The instance owns the tracker so
   *  that setDeviceId triggers a rebind; expose it as a getter so the
   *  current tracker is always returned. */
  get userActivity(): UserActivityTracker {
    return this.instance.getUserActivityTracker()!;
  }

  /**
   * `shared` lets a RAC cluster member (see `database/oracle/rac/
   * RacClusterRegistry.ts`) join an existing instance's PHYSICAL
   * database instead of getting a fresh, empty one — genuine shared
   * storage, exactly like real RAC: every node keeps its own
   * `OracleInstance` (own SGA, sessions, wait events, identity) but all
   * nodes read/write the SAME tables, rows and catalog. The handful of
   * single-owner callbacks storage/catalog expose (alert sink, stored-
   * unit/package-member providers, the catalog's securityEngine pointer)
   * are only wired by the FOUNDING node when shared — a joining node
   * would otherwise clobber them with its own (empty) callbacks. This is
   * a deliberate, narrow simplification: those callbacks stay scoped to
   * whichever node created the shared storage, so e.g. a PL/SQL unit
   * compiled on a joining node won't appear via the catalog's stored-
   * unit provider. None of this codebase's RAC tests exercise that path;
   * a fuller fix would merge providers across members, which is out of
   * scope here.
   */
  constructor(config?: Partial<OracleDatabaseConfig>, shared?: { storage: OracleStorage; catalog: OracleCatalog }) {
    this.instance = new OracleInstance(config);
    this.storage = shared?.storage ?? new OracleStorage();
    if (!shared) {
      this.storage.useKeyRing(this.instance.keystore);
      // The instance checks datafile existence at OPEN time but does not
      // own the storage layer — give it the canonical V$DATAFILE list.
      this.instance.setDatafileLister(() => this.storage.listDatafiles());
      this.instance.setDatafileRewinder((checkpoint) => this.storage.rewindDatafiles(checkpoint));
      this.instance.setDatafileSettler((scn) => this.storage.settleDatafilesAt(scn));
      this.instance.setLaterTablespaceRemover((scn) => this.storage.removeTablespacesCreatedAfter(scn));
      this.storage.setAlertSink((message) => this.instance.logAlertEvent(message));
      this.storage.useScnClock(() => this.instance.getCurrentScn());
      this.instance.onAbort(() => {
        this.rollBackOpenTransactions();
        this.storage.abandonOnlineBackups();
      });
    }
    this.catalog = shared?.catalog ?? new OracleCatalog(this.storage, this.instance);
    if (!shared) installPlanTable(this.storage, this.catalog);
    this.instance.onInstanceEvent(event => this.fireInstanceTriggers(event));
    this.instance.lockManager.setObjectIdResolver((schema, table) => this.catalog.objectIdOf(schema, table));
    this.securityEngine = new SecurityEngine(this.catalog);
    this.securityEngine.setPasswordSite({
      databaseName: () => this.instance.databaseName,
      functionNamed: name => this.sitePasswordFunction(name),
    });
    if (!shared) {
      this.catalog.setStoredUnitsProvider(() => this.getStoredUnits());
      this.catalog.setStoredUnitsDropper(schema => this.dropUnitsOfSchema(schema));
      this.catalog.setDependentsInvalidator((schema, name, scope) => this.invalidateDependents(schema, name, scope));
      this.catalog.setPackageMembersProvider(() => this.getPackageMembers());
      this.catalog.setSecurityEngine(this.securityEngine);
      this.securityEngine.passwords.recordChangeDate('SYSTEM', hostNowDate());
    }
    // Provision the predefined non-DEFAULT profiles (MONITORING_PROFILE,
    // ORA_STIG_PROFILE) so a fresh instance matches a real 19c install.
    provisionPredefinedProfiles(this.securityEngine.profiles);
    this.lexer = new OracleLexer();

    // Wire the security-audit cooperators. The actor lives on the
    // instance (subscribed to the bus); these helpers read the catalog
    // and write through the actor so violations / dormant detections
    // are journaled and published on the same bus.
    const journal = this.instance.getAuditJournal();
    const actor = this.instance.getSecurityAuditActor()!;
    this.sodEvaluator = new SodEvaluator(this.catalog, this.securityEngine, journal, actor);
    this.dormantAnalyzer = new DormantAccountAnalyzer(this.catalog, journal, actor, this.securityEngine);
    this.fraudSimulator = new FraudScenarioSimulator(this, actor, this.sodEvaluator, this.dormantAnalyzer);
    // Index usage monitor — must attach now that storage exists.
    this.instance.attachIndexUsageMonitor(this.storage);
    this.instance.setLiveSessionProvider(() => [...this.sessions.values()].map((s) => ({
      sid: s.sid, serial: s.serial, username: s.sessionUser,
      listContextEntries: () => s.listContextEntries(),
      module: s.module, action: s.action,
      clientInfo: s.clientInfo, clientIdentifier: s.clientIdentifier,
      containerId: s.containerId,
      service: s.service,
      auditSessionId: s.auditSessionId,
      transport: s.transport,
      authenticationType: s.authenticationType,
      clientCharacterSet: s.clientCharacterSet,
      networkServices: s.networkServices,
      networkProtocol: s.networkProtocol,
      userenv: (attribute: string) => s.userenv(attribute),
    })));
    // Resource Manager — active consumer-group switcher reacting to
    // session connect + SQL execution events.
    this.consumerGroupSwitcher = new ConsumerGroupSwitcher(
      () => this.instance.getDeviceId(),
      this.securityEngine, this.instance.resourceManager,
      (sid) => this.sessions.get(sid),
      () => this.enforcePlanIdleLimits());
    this.instance.onBusChanged((bus) => this.consumerGroupSwitcher.attach(bus));
    this.instance.resourceManager.onSubmitted(() => this.consumerGroupSwitcher.remapAll());
    // Statistics + plan generator — both need storage.
    this.instance.attachStatistics(this.storage);
    this.planGenerator = new PlanGenerator(this.storage, this.instance);
    this.instance.getRuntimeState().planProvider = (sqlText, parsingSchema) => {
      try {
        const tokens = new OracleLexer().tokenize(sqlText);
        const stmt = new OracleParser().parse(tokens);
        const plan = this.planGenerator.generate(stmt, '', sqlText, parsingSchema || 'SYS');
        return plan.nodes.map(n => ({
          lineId: n.id,
          depth: n.depth,
          operation: n.operation,
          options: n.options,
          objectOwner: n.objectOwner,
          objectName: n.objectName,
          cardinality: n.cardinality,
          cost: n.cost,
        }));
      } catch {
        return null;
      }
    };
    this.scheduler = new SchedulerManager(this);
    this.catalog.auditManagement = this.auditManagement;
    this.instance.attachScheduler(this.scheduler);
    // User-activity ledger lives on the instance (rebinds on setDeviceId);
    // the getter `userActivity` returns the current tracker on demand.
    // Idle-session PMON sweep (IDLE_TIME enforcement).
    this.idleMonitor = new IdleSessionMonitor(
      this.instance.getBus(), this.instance.getDeviceId(),
      this.instance.config.sid, this.securityEngine, this.catalog);

    // Reactive: re-scan SoD whenever a GRANT/REVOKE/CREATE USER crosses
    // the audit bus. The executor publishes `oracle.audit.recorded` for
    // every audited DCL statement (GRANT/REVOKE never fire `oracle.ddl
    // .executed` because they're DCL, not DDL).
    let stopAuditWatch: (() => void) | null = null;
    this.instance.onBusChanged((bus) => {
      stopAuditWatch?.();
      stopAuditWatch = bus.subscribe('oracle.audit.recorded', (e) => {
        if (e.payload.deviceId !== this.instance.getDeviceId()) return;
        const a = e.payload.actionName.toUpperCase();
        if (a === 'SYSTEM GRANT' || a === 'SYSTEM REVOKE' || a === 'GRANT OBJECT' || a === 'REVOKE OBJECT' || a === 'CREATE USER' || a === 'ALTER USER') {
          this.sodEvaluator.scanAll();
        }
      });
    });
  }

  /**
   * Authenticate a user and create a new connection/session.
   * Returns a session ID or throws on auth failure.
   */
  private atHostTime<T>(run: () => T): T {
    return withHostClock(this.instance.hostClock(), run);
  }

  connect(
    username: string,
    password: string,
    osCtx: OsSecurityContext = DEFAULT_OS_CONTEXT,
    transport: ConnectTransport = 'beq',
    proxyUser?: string,
    newPassword?: string,
  ): { sid: number; executor: OracleExecutor; previousLogon: string | null } {
    return this.atHostTime(() => {
      if (this.instance.state === 'SHUTDOWN') {
        throw new Error([...INSTANCE_DOWN_LINES, ...LOGON_WITHOUT_SESSION].join('\n'));
      }
      if (!this.instance.isOpen) {
        throw new Error([ORACLE_ERRORS.ORA_01033, ...LOGON_WITHOUT_SESSION].join('\n'));
      }

      const upperUser = username.toUpperCase();
      const user = this.catalog.getUser(upperUser);

      // Proxy connect (`CONNECT proxy[client]/proxy_password`): the
      // password belongs to the proxy, the session belongs to the client.
      // The authorisation is checked before the password so an
      // unauthorised proxy learns nothing about the client's account.
      const upperProxy = proxyUser?.toUpperCase();
      let proxyGrant: ProxyGrant | undefined;
      if (upperProxy) {
        proxyGrant = this.catalog.getProxyUsers().find(
          r => r.client === upperUser && r.proxy === upperProxy);
        if (!proxyGrant) {
          this.failedLogon(upperProxy, 28150, osCtx, transport, 'PASSWORD');
          throw new Error(ORACLE_ERRORS.ORA_28150);
        }
      }

      const failLogon = (code: number, message: string): never => {
        this.failedLogon(upperUser, code, osCtx, transport, user?.authenticationType === 'EXTERNAL' ? 'EXTERNAL' : 'PASSWORD');
        this.publishConnectionTrace({
          username: upperUser, sessionId: 0, serial: 0, osCtx, transport,
          authMethod: 'PASSWORD', role: 'NORMAL',
          outcome: 'FAILURE', returncode: code,
        });
        throw new Error(message);
      };
      if (upperUser === 'SYS') failLogon(28009, ORACLE_ERRORS.ORA_28009);

      // Dispatch on AUTHENTICATION_TYPE recorded at CREATE USER time.
      if (user?.authenticationType === 'EXTERNAL') {
        // OS-authenticated user: name must match `<os_prefix><osUser>` (default OPS$).
        const expected = `${this.instance.getParameter('os_authent_prefix') ?? ''}${osCtx.osUser}`.toUpperCase();
        if (upperUser !== expected || password !== '') {
          failLogon(1017, ORACLE_ERRORS.ORA_01017);
        }
      } else if (user?.authenticationType === 'GLOBAL') {
        // Directory-authenticated: no password path supported in this simulation.
        failLogon(1017, ORACLE_ERRORS.ORA_01017);
      } else {
        // Standard password authentication via SecurityEngine:
        // enforces lock, failed-login tracking, expiry.
        const authUser = upperProxy ?? upperUser;
        const storedPassword = this.catalog.getStoredPassword(authUser);
        let authResult = this.securityEngine.authenticate(authUser, password, this.catalog, storedPassword);
        if (!authResult.success && authResult.errorCode === 28001 && newPassword !== undefined && upperProxy === undefined) {
          try {
            this.catalog.changeUserPassword(authUser, newPassword, password);
          } catch (refusal) {
            if (!(refusal instanceof OracleError)) throw refusal;
            failLogon(oracleErrorCode(refusal.message), refusal.message);
          }
          this.instance.getBus().publish({
            topic: 'oracle.user.activity',
            payload: {
              deviceId: this.instance.getDeviceId(), sid: this.instance.config.sid,
              username: authUser, kind: 'PASSWORD_CHANGED', sessionId: undefined, performedBy: authUser,
              detail: { profile: this.catalog.getUser(authUser)?.profile ?? 'DEFAULT' }, timestamp: hostNowDate(),
            },
          });
          authResult = this.securityEngine.authenticate(authUser, newPassword, this.catalog, this.catalog.getStoredPassword(authUser));
        }
        if (!authResult.success) {
          failLogon(authResult.errorCode || 1017, authResult.message || ORACLE_ERRORS.ORA_01017);
        }
      }

      // Enforce CREATE SESSION privilege (direct or via role)
      if (!this.securityEngine.privileges.hasSystemPrivilege(upperUser, 'CREATE SESSION')) {
        failLogon(1045, 'ORA-01045: user ' + upperUser + ' lacks CREATE SESSION privilege; logon denied');
      }

      if (this.catalog.privilegeCapture.anyEnabled()) {
        const source = this.securityEngine.privileges.systemPrivilegeSource(upperUser, 'CREATE SESSION');
        if (source) {
          this.catalog.privilegeCapture.record({
            user: upperUser, usedRole: source.usedRole, path: source.path, sysPriv: 'CREATE SESSION', objPriv: null,
            objectOwner: null, objectName: null, objectType: null, adminOption: source.adminOption,
            osUser: 'oracle', userHost: 'localhost', module: 'sqlplus',
          });
        }
      }

      // RESTRICTED SESSION mode (STARTUP RESTRICT / ALTER SYSTEM ENABLE
      // RESTRICTED SESSION): only users holding the RESTRICTED SESSION
      // privilege may log on. SYSDBA connections bypass this entirely
      // (they use connectAsSysdba, not this path).
      if (this.instance.restrictedSession
          && !this.securityEngine.privileges.hasSystemPrivilege(upperUser, 'RESTRICTED SESSION')) {
        failLogon(1035, ORACLE_ERRORS.ORA_01035);
      }

      const sid = this.sidCounter++;
      const serial = Math.floor(Math.random() * 50000) + 1;

      const connInfo: ConnectionInfo = {
        username: upperUser,
        schema: upperUser,
        connectedAt: hostNowDate(),
        sid,
        serial,
        role: 'NORMAL',
        osCtx,
      };
      this.connections.set(sid, connInfo);
      if (proxyUser === undefined) this.logonPasswords.set(sid, password);

      // Register session in SecurityEngine with the same sid/serial used by OracleDatabase
      const sessionId = String(sid);
      const sessionResult = this.securityEngine.openSession(sessionId, upperUser, upperUser, osCtx, this.catalog, sid, serial);
      if (!sessionResult.ok) {
        this.connections.delete(sid);
        this.logon(upperUser, sid, 2391, osCtx);
        throw new Error(sessionResult.error ?? 'ORA-02391: exceeded simultaneous SESSIONS_PER_USER limit');
      }
      const auditSessionId = this.storage.nextAuditSessionId();
      const previous = this.securityEngine.loginTracker.getLastSuccessfulLogin(upperUser);
      this.securityEngine.loginTracker.recordLogon(upperUser, hostNowMs());
      const previousLogon = previous === null ? null : hostTimestampTzText(this.instance.hostClock(), previous.getTime());
      const authMethod: AuthenticationMethod =
        user?.authenticationType === 'EXTERNAL' ? 'EXTERNAL'
        : user?.authenticationType === 'GLOBAL' ? 'GLOBAL'
        : 'PASSWORD';
      connInfo.authMethod = authMethod;
      connInfo.transport = transport;
      const unifiedAudit = this.openUnifiedAudit({
        dbUsername: upperUser, currentUser: upperUser, method: authMethod, role: null, byOperatingSystem: false, transport, osCtx,
      });
      const session = this.openSession({
        sid, serial, username: upperUser, osCtx, authenticationMethod: authMethod,
        transport, proxyUser: upperProxy, auditSessionId, unifiedAudit,
      });
      this.logon(upperUser, auditSessionId, 0, osCtx, 'CREATE SESSION', false, {
        process: this.instance.auditProcessOf(sid), commentText: this.logonComment(upperUser, authMethod, transport, osCtx), unifiedAudit,
      });
      this.publishConnectionTrace({
        username: upperUser, sessionId: sid, serial, osCtx, transport,
        authMethod, role: 'NORMAL', outcome: 'SUCCESS', returncode: 0,
      });
      if (proxyGrant !== undefined) this.confineToProxyRoles(session, upperUser, proxyGrant);

      const context: ExecutionContext = {
        currentUser: upperUser,
        currentSchema: upperUser,
        serverOutput: false,
        feedback: true,
        timing: false,
        session,
      };

      const executor = new OracleExecutor(this.storage, this.catalog, this.instance, context);
      executor.setSessionId(String(sid));
      executor.setCommandHost(this);
      executor.setDatabaseRef(this);
      executor.utlNetwork = this.networkPackagesOf(executor);
      connInfo.executor = executor;
      this.fireLogonTriggers(sid, executor, transport === 'tcp' ? osCtx.clientIp ?? null : null);
      return { sid, executor, previousLogon };
    });
  }

  private rejectOsAuthentication(role: AdministrativeRole, osCtx: OsSecurityContext): never {
    this.logon('', 0, 1017, osCtx, role, true, {
      unifiedAudit: this.openUnifiedAudit({ dbUsername: null, currentUser: null, method: role, role: null, byOperatingSystem: false, transport: 'beq', osCtx }),
    });
    this.instance.withTransientServerProcess(true, process => this.appendSysAudit(process,
      { auditUser: '/', role: undefined, osCtx, transport: 'beq' }, 'CONNECT', auditActionNumber('LOGON'), 1017));
    this.publishConnectionTrace({
      username: 'SYS', sessionId: 0, serial: 0, osCtx, transport: 'beq',
      authMethod: role, role, outcome: 'FAILURE', returncode: 1017,
    });
    throw oracleFailure(ORACLE_ERRORS.ORA_01017);
  }

  private rejectPasswordFileAuth(role: AdministrativeRole, osCtx: OsSecurityContext, user: string, transport: ConnectTransport, refusal: string): never {
    const returncode = oracleErrorCode(refusal);
    this.logon(user, 0, returncode, osCtx, role, true, {
      unifiedAudit: this.openUnifiedAudit({ dbUsername: user, currentUser: user, method: role, role: null, byOperatingSystem: false, transport, osCtx }),
    });
    this.instance.withTransientServerProcess(transport === 'beq', process => this.appendSysAudit(process,
      { auditUser: user, role: undefined, osCtx, transport }, 'CONNECT', auditActionNumber('LOGON'), returncode));
    this.publishConnectionTrace({
      username: user, sessionId: 0, serial: 0, osCtx, transport,
      authMethod: role, role, outcome: 'FAILURE', returncode,
    });
    throw new Error(refusal);
  }

  private authorizeAdminConnect(
    role: AdministrativeRole,
    osCtx: OsSecurityContext,
    auth?: AdminConnectAuth,
  ): void {
    if (authenticatedByOperatingSystem(auth, osCtx)) return;
    const transport = auth?.transport ?? 'beq';
    const password = auth?.password ?? '';
    if (transport !== 'tcp' && password === '') this.rejectOsAuthentication(role, osCtx);
    const user = (auth?.username || 'SYS').toUpperCase();
    if (!this.catalog.authenticatesByPasswordFile(user, password, role)) this.rejectPasswordFileAuth(role, osCtx, user, transport, ORACLE_ERRORS.ORA_01017);
    if (user !== 'SYS' && this.catalog.getUser(user)?.accountStatus.includes('LOCKED')) this.rejectPasswordFileAuth(role, osCtx, user, transport, ORACLE_ERRORS.ORA_28000);
    this.catalog.recordPasswordFileLogin(user);
  }

  /**
   * Connect as SYSDBA. Local bequeath uses OS authentication; a remote
   * connection (transport 'tcp') verifies the supplied user against the
   * password file. The session always assumes the SYS schema.
   */
  connectAsSysdba(
    osCtx: OsSecurityContext = DEFAULT_OS_CONTEXT,
    auth?: AdminConnectAuth,
  ): { sid: number; executor: OracleExecutor } {
    return this.atHostTime(() => {
      this.authorizeAdminConnect('SYSDBA', osCtx, auth);
      const sid = this.sidCounter++;
      const serial = Math.floor(Math.random() * 50000) + 1;

      const connInfo: ConnectionInfo = {
        username: 'SYS',
        schema: 'SYS',
        connectedAt: hostNowDate(),
        sid,
        serial,
        role: 'SYSDBA',
        authMethod: 'SYSDBA',
        osCtx,
        transport: auth?.transport ?? 'beq',
        auditUser: administrativeAuditUser(auth, osCtx),
      };
      this.connections.set(sid, connInfo);

      const sessionId = String(sid);
      this.securityEngine.openSession(sessionId, 'SYS', 'SYS', { ...osCtx, program: osCtx.program ?? 'sqlplus@localhost' }, this.catalog, sid, serial);
      const unifiedAudit = this.openAdministrativeAudit('SYSDBA', 'SYS', osCtx, auth);
      const sysSession = this.openSession({
        sid, serial, username: 'SYS', osCtx: { ...osCtx, program: osCtx.program ?? 'sqlplus@localhost' },
        authenticationMethod: 'SYSDBA', transport: connInfo.transport, auditSessionId: ADMINISTRATIVE_AUDIT_SESSION_ID, unifiedAudit,
      });
      this.logon('SYS', ADMINISTRATIVE_AUDIT_SESSION_ID, 0, osCtx, 'SYSDBA', false, { process: this.instance.auditProcessOf(sid), unifiedAudit });
      this.appendSysAudit(this.instance.auditProcessOf(sid), connInfo, 'CONNECT', auditActionNumber('LOGON'), 0);
      this.publishConnectionTrace({
        username: 'SYS', sessionId: sid, serial, osCtx, transport: connInfo.transport,
        authMethod: 'SYSDBA', role: 'SYSDBA', outcome: 'SUCCESS', returncode: 0,
      });

      const context: ExecutionContext = {
        currentUser: 'SYS',
        currentSchema: 'SYS',
        serverOutput: false,
        feedback: true,
        timing: false,
        session: sysSession,
      };

      const executor = new OracleExecutor(this.storage, this.catalog, this.instance, context);
      executor.setSessionId(String(sid));
      executor.setCommandHost(this);
      executor.setDatabaseRef(this);
      executor.utlNetwork = this.networkPackagesOf(executor);
      connInfo.executor = executor;
      if (auth?.followsStartup !== true) this.fireLogonTriggers(sid, executor, connInfo.transport === 'tcp' ? osCtx.clientIp ?? null : null);
      return { sid, executor };
    });
  }

  connectAsSysoper(
    osCtx: OsSecurityContext = DEFAULT_OS_CONTEXT,
    auth?: AdminConnectAuth,
  ): { sid: number; executor: OracleExecutor } {
    return this.connectAsRole('SYSOPER', osCtx, auth);
  }

  /**
   * Connect with an administrative privilege other than SYSDBA. SYSOPER
   * lands in the PUBLIC schema; SYSBACKUP, SYSDG, SYSKM and SYSRAC land in the
   * schema of the account of the same name, whose grants decide what the
   * session may do. Like SYSDBA, local bequeath connections need the OS dba group.
   */
  connectAsRole(
    role: Exclude<AdministrativeRole, 'SYSDBA'>,
    osCtx: OsSecurityContext = DEFAULT_OS_CONTEXT,
    auth?: AdminConnectAuth,
  ): { sid: number; executor: OracleExecutor } {
    return this.atHostTime(() => {
      this.authorizeAdminConnect(role, osCtx, auth);
      const account = role === 'SYSOPER' ? 'PUBLIC' : role;
      const sid = this.sidCounter++;
      const serial = Math.floor(Math.random() * 50000) + 1;

      const connInfo: ConnectionInfo = {
        username: account,
        schema: account,
        connectedAt: hostNowDate(),
        sid,
        serial,
        role,
        authMethod: role,
        osCtx,
        transport: auth?.transport ?? 'beq',
        auditUser: administrativeAuditUser(auth, osCtx),
      };
      this.connections.set(sid, connInfo);

      const sessionId = String(sid);
      this.securityEngine.openSession(sessionId, account, account,
        { ...osCtx, program: osCtx.program ?? 'sqlplus@localhost' },
        this.catalog, sid, serial);
      const unifiedAudit = this.openAdministrativeAudit(role, account, osCtx, auth);

      const administratorSession = this.openSession({
        sid, serial, username: account, osCtx: { ...osCtx, program: osCtx.program ?? 'sqlplus@localhost' },
        authenticationMethod: role, transport: connInfo.transport, auditSessionId: ADMINISTRATIVE_AUDIT_SESSION_ID, unifiedAudit,
      });
      this.logon(account, ADMINISTRATIVE_AUDIT_SESSION_ID, 0, osCtx, role, false, { process: this.instance.auditProcessOf(sid), unifiedAudit });
      this.appendSysAudit(this.instance.auditProcessOf(sid), connInfo, 'CONNECT', auditActionNumber('LOGON'), 0);
      this.publishConnectionTrace({
        username: account, sessionId: sid, serial, osCtx, transport: connInfo.transport,
        authMethod: role, role, outcome: 'SUCCESS', returncode: 0,
      });

      const context: ExecutionContext = {
        currentUser: account,
        currentSchema: account,
        serverOutput: false,
        feedback: true,
        timing: false,
        session: administratorSession,
      };

      const executor = new OracleExecutor(this.storage, this.catalog, this.instance, context);
      executor.setSessionId(String(sid));
      executor.setCommandHost(this);
      executor.setDatabaseRef(this);
      executor.utlNetwork = this.networkPackagesOf(executor);
      connInfo.executor = executor;
      if (auth?.followsStartup !== true) this.fireLogonTriggers(sid, executor, connInfo.transport === 'tcp' ? osCtx.clientIp ?? null : null);
      return { sid, executor };
    });
  }

  /**
   * Disconnect a session.
   */
  disconnect(sid: number, ending: SessionEnding = 'LOGOFF'): string | null {
    return this.atHostTime(() => {
      const conn = this.connections.get(sid);
      const triggerFailure = ending === 'LOGOFF' ? this.fireLogoffTriggers(conn?.executor) : null;
      if (conn) {
        if (conn.executor) this.utlFiles.get(conn.executor)?.endSession();
        conn.executor?.utlNetwork?.endSession();
        this.logonPasswords.delete(sid);
        if (ending === 'LOGOFF') conn.executor?.commitOnLogoff();
        else {
          conn.executor?.rollbackOnDeadConnection();
          this.instance.lockManager.releaseSession(String(sid));
        }
        const privileged = conn.role !== undefined && conn.role !== 'NORMAL';
        const evaluator = this.auditEvaluator(conn.username);
        this.catalog.recordLogoff(conn.username, this.sessions.get(sid)?.auditSessionId ?? 0, conn.osCtx?.osUser, conn.osCtx?.hostname, conn.osCtx?.terminal,
          privileged ? conn.role : 'CREATE SESSION', {
            conditionHolds: policy => evaluator.auditConditionHolds(policy), mandatory: false,
          }, {
            process: this.instance.auditProcessOf(sid), unifiedAudit: this.sessions.get(sid)?.unifiedAudit ?? null,
            ...(privileged ? {} : { logoff: this.logoffStatistics(sid) }),
          }, ending);
        const role = conn.role ?? 'NORMAL';
        this.publishConnectionTrace({
          username: conn.username, sessionId: sid, serial: conn.serial,
          osCtx: conn.osCtx ?? DEFAULT_OS_CONTEXT, transport: conn.transport ?? 'beq',
          authMethod: conn.authMethod ?? 'PASSWORD', role,
          outcome: 'LOGOFF', returncode: 0,
        });
      }
      this.connections.delete(sid);
      this.securityEngine.closeSession(String(sid));
      this.closeSession(sid);
      return triggerFailure;
    });
  }

  private logoffStatistics(sid: number): LogoffStatistics {
    const statistics = this.instance.getRuntimeState().statistics;
    return {
      physicalReads: statistics.sessionValue(sid, 'physical reads'),
      logicalReads: statistics.sessionValue(sid, 'session logical reads'),
      logicalWrites: statistics.sessionValue(sid, 'db block changes'),
      deadlocks: 0,
      cpuCentiseconds: statistics.sessionValue(sid, 'CPU used by this session'),
    };
  }

  /** Build and publish the rich oracle.security.connection-traced event. */
  private publishConnectionTrace(args: {
    username: string; sessionId: number; serial: number; osCtx: OsSecurityContext; transport: ConnectTransport;
    authMethod: AuthenticationMethod; role: 'NORMAL' | AdministrativeRole;
    outcome: 'SUCCESS' | 'FAILURE' | 'LOGOFF'; returncode: number;
  }): void {
    const now = hostNowDate();
    const payload: OracleConnectionTracedPayload = {
      deviceId: this.instance.getDeviceId(),
      sid: this.instance.config.sid,
      sessionId: args.sessionId,
      serial: args.serial,
      username: args.username,
      osUser: args.osCtx.osUser,
      userhost: args.osCtx.hostname,
      terminal: args.osCtx.terminal,
      program: args.osCtx.program,
      ipAddress: args.transport === 'tcp' ? args.osCtx.clientIp ?? '' : '',
      networkProtocol: args.transport,
      authenticationMethod: args.authMethod,
      authenticationType: connectAuthenticationType(args.authMethod),
      returncode: args.returncode,
      outcome: args.outcome,
      role: args.role,
      timestamp: now,
      offHours: isOffHours(hostWallDate(this.instance.hostClock())),
    };
    this.instance.getBus().publish({ topic: 'oracle.security.connection-traced', payload });
  }

  private firstFaultBefore(unterminated: Token, tokens: Token[]): Error {
    try {
      new OracleParser().parseMultiple(tokens);
    } catch (error) {
      const position = (error as { position?: number | { offset: number } }).position;
      const offset = typeof position === 'number' ? position : position?.offset;
      if (error instanceof Error && offset !== undefined && offset < unterminated.position.offset) return error;
    }
    return oracleFailure(ORACLE_ERRORS.ORA_01756);
  }

  /**
   * Single entry point that recognises PL/SQL constructs and routes them
   * to the PL/SQL subsystem. Returns the result when the statement is a
   * PL/SQL construct, or null when it is plain SQL (so the caller hands
   * it to the SQL parser). Centralises what used to be a dozen ad-hoc
   * regex checks scattered through executeSql.
   */
  private routePlsql(executor: OracleExecutor, trimmed: string, upper: string, sliceMs: number): ResultSet | null {
    refuseReservedUnitName(trimmed);
    if (/^CREATE\s+(OR\s+REPLACE\s+)?PROCEDURE\b/i.test(upper)) {
      return this.createStoredProcedure(executor, trimmed);
    }
    if (/^CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\b/i.test(upper)) {
      return this.createStoredFunction(executor, trimmed);
    }
    if (/^CREATE\s+(OR\s+REPLACE\s+)?PACKAGE\s+BODY\b/i.test(upper)) {
      return this.createPackageBody(executor, trimmed);
    }
    if (/^CREATE\s+(OR\s+REPLACE\s+)?PACKAGE\b/i.test(upper)) {
      return this.createPackageSpec(executor, trimmed);
    }
    if (/^CREATE\s+(OR\s+REPLACE\s+)?TRIGGER\b/i.test(upper)) {
      return this.executeCreateTrigger(executor, trimmed);
    }
    if (/^EXEC(?:UTE)?\s+/i.test(upper)) {
      return this.executeProcedureCall(executor, trimmed);
    }
    if (/^DROP\s+TYPE\s+(?!BODY\b)/i.test(upper)) {
      return this.dropType(executor, trimmed);
    }
    if (/^DROP\s+PROCEDURE\b/i.test(upper)) {
      return this.dropStoredUnit(executor, trimmed, 'PROCEDURE');
    }
    if (/^DROP\s+FUNCTION\b/i.test(upper)) {
      return this.dropStoredUnit(executor, trimmed, 'FUNCTION');
    }
    if (/^DROP\s+PACKAGE\s+BODY\b/i.test(upper)) {
      return this.dropStoredUnit(executor, trimmed, 'PACKAGE BODY');
    }
    if (/^DROP\s+PACKAGE\b/i.test(upper)) {
      return this.dropPackage(executor, trimmed);
    }
    // Standalone procedure call: proc_name(args) or pkg.proc(args).
    if (/^[A-Za-z_]\w*(?:\.\w+)?\s*\(/.test(trimmed) && !upper.startsWith('SELECT') && !upper.startsWith('INSERT')) {
      const callResult = this.tryExecuteProcedureCall(executor, trimmed);
      if (callResult) return callResult;
    }
    return null;
  }

  private _duplicationPort: DatabaseDuplicationPort | null = null;

  setDuplicationPort(port: DatabaseDuplicationPort): void { this._duplicationPort = port; }

  receiveShippedDatafile(shipped: ShippedDatabaseFile): string {
    if (shipped.kind === 'CONTROLFILE' && shipped.database !== undefined) this._duplicationPort?.adopt(shipped.database);
    const path = shipped.log === undefined ? shipped.path : this.instance.archivedLogPathFor(shipped.log.sequence, shipped.log.resetlogsId);
    const refused = this.instance.createShippedFile(path, shipped.body);
    if (refused !== null) throw oracleFailure([oracleError(ORACLE_ERRORS.ORA_19504, path), ORACLE_ERRORS.ORA_27040, ...osErrorLines(refused, 3)].join('\n'));
    if (shipped.log !== undefined) this.instance.catalogArchivedLog(path, shipped.log.sequence, shipped.log.firstScn);
    if (shipped.kind === 'DATAFILE') this.loadShippedTablespace(shipped);
    return path;
  }

  private loadShippedTablespace(shipped: ShippedDatabaseFile): void {
    const payload = parseDatafileImage(shipped.body);
    if (payload) this.storage.loadTablespace(payload);
    if (this.storage.getTablespace(shipped.tablespace)?.status !== 'READ ONLY') this.instance.noteStandbyDatafile(shipped.fileNo, payload?.checkpointScn);
    this.instance.logAlertEvent(`Datafile ${shipped.fileNo} received from ${shipped.fromDbUniqueName}: ${shipped.path}`);
  }

  serveDatabaseFile(request: DatabaseFileRequest): { fileText?: string; mountedDatabase?: MountedDatabaseDescription } {
    if (request.operation === 'DESCRIBE') return { mountedDatabase: this._duplicationPort?.describe() };
    if (request.operation === 'REMOVE') {
      if (this.instance.removeDeviceFile(request.path)) this.instance.forgetArchivedLog(request.path);
      return {};
    }
    const text = this.instance.readDeviceFile(request.path);
    if (text === null) throw oracleFailure([oracleError(ORACLE_ERRORS.ORA_19505, request.path), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7)].join('\n'));
    return { fileText: text };
  }

  /**
   * Parse and execute a SQL statement string.
   * Handles both regular SQL and PL/SQL anonymous blocks.
   */
  executeSql(executor: OracleExecutor, sql: string, cursorText?: string): ResultSet {
    return settle(this.executeSqlSliced(executor, sql, Infinity, cursorText));
  }

  executeSqlSliced(executor: OracleExecutor, sql: string, sliceMs: number, cursorText?: string): ResultSet {
    const topLevel = executor.beginTopLevelCall();
    if (topLevel) executor.openServerOutput();
    const sessionId = String(executor.boundSid);
    if (topLevel) this.securityEngine.sessions.beginCall(sessionId);
    const scope = executor.beginCallScope();
    let activeMs = 0;
    const endCall = (): void => {
      scope.end();
      if (!topLevel) return;
      executor.endTopLevelCall(activeMs);
      this.securityEngine.sessions.endCall(sessionId);
    };
    return through<ResultSet>(
      (run) => {
        const startedAt = performance.now();
        let slice: ResultSet;
        try {
          this.catalog.compilingLanguage = executor.messageLanguage();
          slice = this.atHostTime(() => executor.withinSessionTables(() => scope.run(() => {
            if (activeMs > 0) this.noticeSessionTermination(executor);
            return run();
          })));
        } catch (e: unknown) {
          activeMs += performance.now() - startedAt;
          if (topLevel && e instanceof Error) e.message = writtenName(e.message);
          const refused = topLevel && e instanceof Error ? this.fireServerError(executor, e.message) : null;
          endCall();
          const failure = refused === null ? e : new ErrorTriggerRefusal(refused, e as Error);
          throw topLevel ? this.withPrintedLines(executor, failure as Error & { printedBefore?: readonly string[] }) : failure;
        }
        activeMs += performance.now() - startedAt;
        return slice;
      },
      () => this.parseAndRun(executor, sql, sliceMs, cursorText),
      (result) => {
        this.logDdl(executor, cursorText ?? sql, result);
        const refused = topLevel && !result.isQuery && result.message ? this.fireServerError(executor, result.message) : null;
        if (topLevel) executor.fetchServerOutput();
        endCall();
        const answered = refused === null ? result : { ...result, message: `${refused}\n${result.message}` };
        return topLevel ? withWrittenNames(answered.serverOutputLines === undefined ? this.withPrintedLines(executor, answered) : answered) : answered;
      },
    );
  }

  private withPrintedLines<T extends { printedBefore?: readonly string[] }>(executor: OracleExecutor, answer: T): T {
    const { lines } = executor.serverOutput;
    if (lines.length === 0 || executor.getContext().serverOutput !== true) return answer;
    return Object.assign(answer, { printedBefore: [...lines] });
  }

  private logDdl(executor: OracleExecutor, sql: string, result: ResultSet): void {
    if (result.isQuery || /^ORA-\d/.test(result.message ?? '')) return;
    const text = loggedDdlText(sql);
    if (text === null || effectiveParameterValue(this.instance, executor.getContext().session, DDL_LOGGING_PARAMETER).toUpperCase() !== 'TRUE') return;
    this.atHostTime(() => { this.instance.logDdl(executor.boundSid, text); });
  }

  private parseAndRun(executor: OracleExecutor, received: string, sliceMs: number, cursorText?: string): ResultSet {
    const written = received.replace(EDITION_CLAUSE_OF_CODE_UNIT, '$1$2');
    const exact = withExactNames(written);
    this.noneditionableUnit = NONEDITIONABLE_UNIT.test(received);
    this.noteUnitHeader(exact);
    const sql = withPlainUnitHeader(exact);
    const original = sql.trim();
    const keepsTerminator = CODE_UNIT_WITH_TERMINATOR.test(original) || CALL_TRIGGER.test(original);
    const trimmed = keepsTerminator ? original : original.replace(/;\s*$/, '');
    if (!trimmed) return emptyResult();
    const sent = cursorText ?? (keepsTerminator ? written.trim() : written.replace(/;\s*$/, ''));

    this.idleMonitor.sweep();
    this.enforcePlanIdleLimits();
    this.noticeSessionTermination(executor);
    this.securityEngine.sessions.noteCall(String(executor.boundSid));

    const upper = trimmed.toUpperCase();

    if (this.instance.state === 'SHUTDOWN' && idleInstanceRefuses(trimmed)) throw oracleFailure([ORACLE_ERRORS.ORA_01034, ...LOGON_WITHOUT_SESSION].join('\n'));

    if (/^CALL\s/i.test(trimmed)) return executor.runCursor(sent, CALL_COMMAND_TYPE, () => this.executeCall(executor, trimmed));

    if (this.instance.state === 'MOUNT' && mountedRefusesChange(trimmed)) throw oracleFailure(ORACLE_ERRORS.ORA_01109);
    if (this.instance.isOpen && (this.instance.databaseRole === 'PHYSICAL STANDBY' || this.instance.openReadOnly)
      && standbyRefusesStatement(trimmed)) {
      throw readOnlyRefusal(sent);
    }

    if ((this.instance.state === 'MOUNT' || this.instance.state === 'NOMOUNT')
      && mountedRefusesQuery(trimmed)) {
      throw oracleFailure(ORACLE_ERRORS.ORA_01219);
    }
    if (this.instance.state === 'NOMOUNT' && unmountedRefusesQuery(trimmed)) throw oracleFailure(ORACLE_ERRORS.ORA_01507);

    // PL/SQL is a distinct language whose unit bodies contain semicolons
    // and cannot be tokenised by the SQL lexer, so PL/SQL constructs
    // (anonymous blocks, stored-unit DDL, triggers, EXEC, standalone
    // calls) are routed to the PL/SQL subsystem here, before SQL parsing.
    if (upper.startsWith('BEGIN') || upper.startsWith('DECLARE')) {
      return executor.runCursor(written, ANONYMOUS_BLOCK_COMMAND_TYPE, () => this.executePLSQL(executor, trimmed, sliceMs));
    }
    const storedCode = storedCodeEvent(trimmed, executor.getContext().currentSchema);
    if (storedCode !== null) executor.commitTransaction();
    const plsql = storedCode !== null && parsesOutsideSql(storedCode)
      ? executor.runStoredCodeDefinition(
        `${storedCode.event} ${storedCode.objectType}`, { owner: storedCode.objectOwner, name: storedCode.objectName }, storedCode.event === 'CREATE' ? written.trim() : sent,
        () => this.withDdlTriggers(executor, trimmed, () => [storedCode], () => this.routePlsql(executor, trimmed, upper, sliceMs)!),
      )
      : this.routePlsql(executor, trimmed, upper, sliceMs);
    if (plsql) return plsql;

    // CREATE TABLE … ORGANIZATION EXTERNAL — the base CREATE TABLE parser
    // does not model the external-table clause, so it is registered here.
    if (/^CREATE\s+TABLE\b.*ORGANIZATION\s+EXTERNAL/is.test(upper)) {
      return this.createExternalTable(executor, trimmed);
    }

    const tokens = this.lexer.tokenize(trimmed);
    const unterminated = tokens.find(isUnterminatedString);
    if (unterminated !== undefined) throw this.firstFaultBefore(unterminated, tokens);
    const parser = new OracleParser();
    const statements = parser.parseMultiple(tokens);

    if (statements.length === 0) return emptyResult();

    const runFrom = (index: number): ResultSet => {
      const stmt = statements[index];
      (stmt as unknown as { sourceText?: string }).sourceText = sent;
      return through<ResultSet>(
        (run) => run(),
        () => executor.executeSliced(stmt, sliceMs),
        (result) => {
          try {
            this.maybeLockForUpdate(executor, stmt);
          } catch (e: unknown) {
            return emptyResult(e instanceof Error ? e.message : String(e));
          }
          return index + 1 < statements.length ? runFrom(index + 1) : result;
        },
      );
    };
    return runFrom(0);
  }

  private triggerDepth = 0;

  private systemTriggersFor(event: TriggerEvent, timing: TriggerTiming, user: string): SystemTrigger[] {
    return this.instance.systemTriggers.list().length === 0 ? [] : this.instance.systemTriggers.matching(event, timing, user);
  }

  withDdlTriggers(executor: BaseExecutor, sql: string, describe: () => readonly SystemEvent[], run: () => ResultSet): ResultSet {
    const oraExecutor = executor as OracleExecutor;
    if (this.instance.systemTriggers.list().length === 0) return run();
    const events = describe();
    const firings = (timing: TriggerTiming): Array<{ trigger: SystemTrigger; event: SystemEvent }> => events.flatMap(event =>
      this.systemTriggersFor(event.event, timing, oraExecutor.sessionUser())
        .filter(trigger => !(event.objectType === 'TRIGGER' && event.objectName === trigger.name && event.objectOwner === trigger.owner))
        .map(trigger => ({ trigger, event })));
    for (const { trigger, event } of firings('BEFORE')) this.runSystemTrigger(oraExecutor, trigger, event);
    const after = firings('AFTER');
    if (after.length === 0) return run();
    const undo = this.captureDictionary();
    const result = run();
    if (/^(?:ORA|PLS)-\d/.test(result.message ?? '')) return result;
    for (const { trigger, event } of after) {
      try {
        this.runSystemTrigger(oraExecutor, trigger, event);
      } catch (failure) {
        undo();
        if (!(failure instanceof OracleError)) throw failure;
        throw new OracleError(oracleErrorCode(failure.message), failure.message, namePosition(sql, events.at(-1)?.objectName ?? null));
      }
    }
    if (oraExecutor.hasActiveTransaction) this.executeSql(oraExecutor, 'COMMIT');
    return result;
  }

  private captureQuotas(): () => void {
    const quotas = this.catalog.getSecurityEngine()?.quotas;
    const records = quotas?.records() ?? [];
    return () => quotas?.replaceAll(records);
  }

  private captureDictionary(): () => void {
    const restorers = [
      this.storage.captureDictionary(), this.catalog.captureDictionary(), this.instance.systemTriggers.capture(),
      captureFields(this, ['storedUnits', 'userPackages']), this.captureQuotas(),
    ];
    return () => { for (const restore of restorers) restore(); };
  }

  private fireServerError(executor: OracleExecutor, text: string): string | null {
    if (executor.systemEvent !== null) return null;
    const triggers = this.systemTriggersFor('SERVERERROR', 'AFTER', executor.sessionUser());
    if (triggers.length === 0) return null;
    const errors = serverErrorStack(text);
    if (!firesServerError(errors)) return null;
    return this.fireInOwnTransaction(executor, triggers, { event: 'SERVERERROR', errors });
  }

  private fireInOwnTransaction(executor: OracleExecutor, triggers: readonly SystemTrigger[], event: SystemEvent): string | null {
    executor.beginAutonomousScope();
    try {
      for (const trigger of triggers) this.runSystemTrigger(executor, trigger, event);
      if (executor.hasActiveTransaction) executor.runRecursive(() => this.executeSql(executor, 'COMMIT'));
      return null;
    } catch (failure) {
      if (executor.hasActiveTransaction) executor.runRecursive(() => this.executeSql(executor, 'ROLLBACK'));
      return failure instanceof Error ? failure.message : String(failure);
    } finally {
      executor.endAutonomousScope();
    }
  }

  private runSystemTrigger(executor: OracleExecutor, trigger: SystemTrigger, event: SystemEvent): void {
    const label = `${trigger.owner}.${trigger.name}`;
    if (this.triggerDepth >= MAX_TRIGGER_DEPTH) throw oracleFailure(ORACLE_ERRORS.ORA_00036, String(MAX_TRIGGER_DEPTH));
    if (!trigger.valid && !this.compileSystemTrigger(trigger)) throw oracleFailure(ORACLE_ERRORS.ORA_04098, label);
    const { host } = this.buildPlsqlHost(executor, new DbmsOutputBuffer());
    const callScope = executor.openCallScope();
    this.triggerDepth++;
    try {
      const outcome = executor.duringSystemEvent(event, () => executor.withDefinerRights(trigger.owner, () => {
        if (trigger.whenCondition !== null && host.runSql(`SELECT 1 FROM DUAL WHERE ${trigger.whenCondition}`).rows.length === 0) return null;
        trigger.recordFiring();
        return runBlockWithVariables(trigger.body, host, new Map()).outcome;
      }));
      if (outcome === null || outcome.ok) return;
      executor.abandonCallScope(callScope);
      const cause = outcome.error?.anonymousText() ?? outcome.parseErrorMessage ?? '';
      throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_04088), [
        oracleError(ORACLE_ERRORS.ORA_04088, label), oracleError(ORACLE_ERRORS.ORA_00604, '1'), cause,
      ].join('\n'));
    } finally {
      this.triggerDepth--;
    }
  }

  compileSystemTrigger(trigger: SystemTrigger): boolean {
    const errors = this.compileTrigger({ schema: trigger.owner, name: trigger.name, body: trigger.body, forEachRow: false, tableSchema: '', tableName: '' });
    trigger.valid = errors.length === 0;
    if (trigger.valid) this.catalog.clearCompilationErrors(trigger.owner, trigger.name, 'TRIGGER');
    else this.catalog.setCompilationErrors(trigger.owner, trigger.name, 'TRIGGER', errors);
    return trigger.valid;
  }

  private logTriggerFailure(sid: number, failure: string): void {
    this.instance.logAlertEvent([`Errors in file ${this.instance.sessionTracePath(this.instance.getServerProcess(sid)?.pid ?? 0)}:`, failure].join('\n'));
  }

  private fireLogonTriggers(sid: number, executor: OracleExecutor, clientIp: string | null): void {
    if (this.instance.state !== 'OPEN') return;
    const user = executor.sessionUser();
    const triggers = this.systemTriggersFor('LOGON', 'AFTER', user);
    if (triggers.length === 0) return;
    const failure = this.fireInOwnTransaction(executor, triggers, { event: 'LOGON', clientIp });
    if (failure === null) return;
    const administers = this.securityEngine.privileges.hasSystemPrivilege(user, 'ADMINISTER DATABASE TRIGGER');
    if (user === 'SYS' || !administers) this.logTriggerFailure(sid, failure);
    if (administers) return;
    this.disconnect(sid, 'LOGOFF BY CLEANUP');
    throw new OracleError(oracleErrorCode(failure), failure);
  }

  private fireLogoffTriggers(executor: OracleExecutor | undefined): string | null {
    if (executor === undefined || this.instance.state !== 'OPEN') return null;
    const triggers = this.systemTriggersFor('LOGOFF', 'BEFORE', executor.sessionUser());
    return triggers.length === 0 ? null : this.fireInOwnTransaction(executor, triggers, { event: 'LOGOFF' });
  }

  private fireInstanceTriggers(event: 'STARTUP' | 'SHUTDOWN'): void {
    const triggers = this.systemTriggersFor(event, event === 'STARTUP' ? 'AFTER' : 'BEFORE', 'SYS');
    if (triggers.length === 0) return;
    const failure = this.fireInOwnTransaction(this.auditEvaluator('SYS'), triggers, { event });
    if (failure !== null) this.logTriggerFailure(0, failure);
  }

  compileTrigger(trigger: Pick<TriggerMeta, 'schema' | 'name' | 'body' | 'forEachRow' | 'tableSchema' | 'tableName' | 'timingPoints' | 'referencing' | 'callsRoutine'>): PlsqlCompilationError[] {
    if (trigger.callsRoutine === true) return this.compileTrigger({ ...trigger, callsRoutine: undefined }).map(error => ({ ...error, position: Math.max(1, error.position - CALL_COLUMN_SHIFT) }));
    this.catalog.noteCompiled(trigger.schema, trigger.name, 'TRIGGER');
    const names = new CorrelationNames(trigger.referencing?.newName, trigger.referencing?.oldName);
    const { body } = splitWhenClause(bareTriggerBody(trigger.body));
    const compound = trigger.timingPoints !== undefined;
    const binds = [...names.bindsIn(body)];
    const columns = (this.storage.getTableMeta(trigger.tableSchema, trigger.tableName)?.columns ?? this.storage.getViewMeta(trigger.tableSchema, trigger.tableName)?.columns?.map(name => ({ name })))?.map(column => column.name.toUpperCase());
    const bad = binds.find(bind => names.imageOf(bind.correlation) === null ? /^(?:NEW|OLD)$/.test(bind.correlation)
      : (!compound && !trigger.forEachRow) || (columns !== undefined && !columns.includes(bind.column)));
    if (bad !== undefined) return [{ ...lineAndColumn(body, bad.offset), text: oracleError(ORACLE_ERRORS.PLS_00049, `${bad.correlation}.${bad.column}`) }];
    const rewritten = names.withPlaceholders(body);
    try {
      const parsed = compound ? parseCompoundTrigger(rewritten) : null;
      const positionAt = (offset: number): { line: number; position: number } => names.positionIn(body, offset);
      if (parsed !== null) {
        const placed = [...rewritten.matchAll(/\bTRG_(NEW|OLD)_([\w$#\uE000-\uEFFF]+)(\s*:=)?/g)].map(use => ({ offset: use.index!, name: `${use[1]}.${use[2]}`, assigned: use[3] !== undefined }));
        const refused = sectionErrors(parsed, placed, positionAt);
        if (refused.length > 0) return refused;
      }
      const program = parsed === null ? parsePlsql(rewritten) : asAnalysedBlock(parsed);
      const lines = body.split('\n');
      const relations = this.relationCheckFor(trigger.schema);
      const placeholders = new Set([...rewritten.matchAll(/\bTRG_(?:NEW|OLD)_[\w$#\uE000-\uEFFF]+/gi)].map(placeholder => placeholder[0].toUpperCase()));
      const known = new Set([...this.storedUnitNames(), ...EVENT_FUNCTION_NAMES, ...TRIGGER_PREDICATES]);
      const semantic = semanticErrors(program, placeholders, positionAt, { known, dictionary: relations, packageMember: false });
      return compilationErrors(semantic, staticSqlErrors(program, lines, relations, new Set(), semantic));
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      if (e instanceof PlsqlLexParseError && e.offset >= 0) {
        return [{ ...names.positionIn(body, e.offset), text: storedErrorText(text) }];
      }
      const line = e instanceof PlsqlLexParseError && e.line > 0 ? e.line : 1;
      return [{ line, position: 1, text }];
    }
  }

  openCompoundTrigger(executor: BaseExecutor, trigger: TriggerMeta): CompoundTriggerRun | undefined {
    const oraExecutor = executor as OracleExecutor;
    if (trigger.timingPoints === undefined) return undefined;
    const names = new CorrelationNames(trigger.referencing?.newName, trigger.referencing?.oldName);
    const { body } = splitWhenClause(bareTriggerBody(trigger.body));
    try {
      return oraExecutor.withDefinerRights(trigger.schema, () => openCompoundTrigger(triggerSource(names, body), this.buildPlsqlHost(oraExecutor, oraExecutor.serverOutput).host));
    } catch (failure) {
      if (failure instanceof PlsqlLexParseError) throw oracleFailure(ORACLE_ERRORS.ORA_04098, `${trigger.schema}.${trigger.name}`);
      throw failure;
    }
  }

  runTrigger(executor: BaseExecutor, firing: TriggerFiring): StorageRow | null {
    const oraExecutor = executor as OracleExecutor;
    return oraExecutor.withDefinerRights(firing.trigger.schema, () => this.runTriggerAsOwner(oraExecutor, firing));
  }

  private runTriggerAsOwner(oraExecutor: OracleExecutor, firing: TriggerFiring): StorageRow | null {
    const { trigger, event, columns, oldRow, newRow } = firing;
    const label = `${trigger.schema}.${trigger.name}`;
    if (this.triggerDepth >= MAX_TRIGGER_DEPTH) {
      throw oracleFailure(ORACLE_ERRORS.ORA_00036, String(MAX_TRIGGER_DEPTH));
    }
    const preset = new Map<string, Scalar>();
    const assignmentRefusals = new Map<string, string>();
    columns.forEach((column, index) => {
      const name = column.name.toUpperCase();
      if (trigger.forEachRow) {
        preset.set(`TRG_NEW_${name}`, newRow === null ? null : dateTimeCell(newRow[index], column.dataType));
        preset.set(`TRG_OLD_${name}`, oldRow === null ? null : dateTimeCell(oldRow[index], column.dataType));
      }
      if (newRow === null) assignmentRefusals.set(`TRG_NEW_${name}`, ORACLE_ERRORS.ORA_04084);
    });
    preset.set('INSERTING', event === 'INSERT');
    preset.set('UPDATING', event === 'UPDATE');
    for (const column of columns) preset.set(`TRG_UPDATING_${column.name.toUpperCase()}`, firing.updatedColumns?.includes(column.name.toUpperCase()) ?? event === 'UPDATE');
    preset.set('DELETING', event === 'DELETE');

    const names = new CorrelationNames(trigger.referencing?.newName, trigger.referencing?.oldName);
    const rewrite = (text: string): string => triggerSource(names, text);
    const literal = (value: Scalar | undefined): string => {
      if (value === null || value === undefined) return 'NULL';
      if (typeof value === 'number') return String(value);
      if (typeof value === 'boolean') return value ? '1' : '0';
      if (value instanceof DateTimeValue) return value.sqlLiteral();
      if (value instanceof Date) return `TIMESTAMP '${value.toISOString().replace('T', ' ').replace('Z', '')}'`;
      return `'${value.replace(/'/g, "''")}'`;
    };

    if (trigger.valid === false) {
      const recompilation = this.compileTrigger(trigger);
      if (recompilation.length === 0) {
        trigger.valid = true;
        this.catalog.clearCompilationErrors(trigger.schema, trigger.name, 'TRIGGER');
      }
    }
    const { condition, body } = splitWhenClause(bareTriggerBody(trigger.body));
    const guard = condition ?? (trigger.timingPoints === undefined ? null : trigger.whenCondition ?? null);
    if (guard !== null && trigger.forEachRow && firing.point.endsWith('ROW')) {
      const restriction = names.inCondition(guard, placeholder => literal(preset.get(placeholder)));
      const holds = oraExecutor.runRecursive(() => this.executeSql(oraExecutor, `SELECT 1 FROM DUAL WHERE ${restriction}`));
      if (holds.rows.length === 0) return null;
    }

    this.triggerDepth++;
    let run;
    try {
      run = firing.compound === undefined
        ? runBlockWithVariables(rewrite(body), this.buildPlsqlHost(oraExecutor, oraExecutor.serverOutput).host, preset, assignmentRefusals)
        : firing.compound(firing.point, preset, assignmentRefusals);
    } finally {
      this.triggerDepth--;
    }
    if (run.outcome.parseError || trigger.valid === false) {
      throw oracleFailure(ORACLE_ERRORS.ORA_04098, label);
    }
    if (!run.outcome.ok && run.outcome.error) {
      const message = run.outcome.error.message;
      const code = /^ORA-(\d{5}):\s*([\s\S]*)$/.exec(message);
      const inner = run.outcome.error.framesText();
      const detail = `${inner}\nORA-06512: at "${label}", line ${run.outcome.error.line ?? 1}\nORA-04088: error during execution of trigger '${label}'`;
      if (code === null) throw new Error(`${message}${detail}`);
      throw new OracleError(Number(code[1]), `${code[2]}${detail}`);
    }
    if (newRow === null) return null;
    const changed: StorageRow = [...newRow];
    columns.forEach((column, index) => {
      const value = run.variables.get(`TRG_NEW_${column.name.toUpperCase()}`);
      if (value !== undefined && typeof value !== 'boolean') changed[index] = this.scalarToCell(value);
    });
    return changed;
  }

  execLockTable(stmt: LockTableStatement, ctx: ExecutionContext): ResultSet {
    const { schema: owner, name: table } = followSynonyms(
      this.storage,
      { schema: (stmt.schema ?? ctx.currentSchema).toUpperCase(), name: stmt.table.toUpperCase() },
      { exists: (target) => this.storage.getTableMeta(target.schema, target.name) != null, publicFallback: stmt.schema === undefined },
    );
    if (!this.storage.getTableMeta(owner, table)) throw missingRelation();
    const modeMap: Record<Exclude<LockTableStatement['lockMode'], 'INVALID'>, 2 | 3 | 4 | 5 | 6> = {
      'ROW SHARE': 2, 'SHARE UPDATE': 2, 'ROW EXCLUSIVE': 3,
      'SHARE': 4, 'SHARE ROW EXCLUSIVE': 5, 'EXCLUSIVE': 6,
    };
    const sid = (ctx.session as { sid?: number } | undefined)?.sid ?? 0;
    try {
      this.instance.lockManager.lockTable({
        sessionId: String(sid), sid, schema: owner, table,
        mode: modeMap[stmt.lockMode as keyof typeof modeMap], nowait: stmt.nowait,
      });
    } catch (e: unknown) {
      return emptyResult(e instanceof Error ? e.message : String(e));
    }
    return emptyResult('Table(s) Locked.');
  }

  execCreateFlashbackArchive(stmt: CreateFlashbackArchiveStatement, _ctx: ExecutionContext): ResultSet {
    const name = stmt.name.toUpperCase();
    const ts = stmt.tablespace.toUpperCase();
    this.instance.flashbackArchive.createArchive(new FlashbackArchive({
      flashbackArchiveName: name, retentionInDays: stmt.retentionDays, isDefault: stmt.isDefault,
      tablespaces: [new FlashbackArchiveTablespace(name, ts, stmt.quotaMb)],
    }));
    return emptyResult('Flashback archive created.');
  }

  execDropFlashbackArchive(stmt: DropFlashbackArchiveStatement, _ctx: ExecutionContext): ResultSet {
    this.instance.flashbackArchive.dropArchive(stmt.name.toUpperCase());
    return emptyResult('Flashback archive dropped.');
  }

  execPluggableDatabase(stmt: PluggableDatabaseStatement, _ctx: ExecutionContext): ResultSet {
    const name = stmt.name.toUpperCase();
    if (stmt.operation === 'CREATE') {
      this.instance.multitenant.createPdb(name);
      return emptyResult('Pluggable database created.');
    }
    if (stmt.operation === 'DROP') {
      const conId = this.instance.multitenant.findByName(name)?.conId;
      this.instance.multitenant.dropPdb(name);
      if (conId !== undefined) this.instance.pluggableDatabaseDropped(conId);
      return emptyResult('Pluggable database dropped.');
    }
    if (stmt.openMode) {
      if (this.instance.multitenant.openPdb(name, stmt.openMode)) {
        this.instance.pluggableDatabaseOpened(name);
      }
    } else if (stmt.close) {
      if (this.instance.multitenant.closePdb(name)) {
        this.instance.pluggableDatabaseClosed(name);
      }
    }
    return emptyResult('Pluggable database altered.');
  }

  private maybeLockForUpdate(executor: OracleExecutor, stmt: unknown): ResultSet | void {
    const s = stmt as { type?: string; from?: Array<{ type?: string; schema?: string; name?: string }>;
      forUpdate?: { wait?: number | 'NOWAIT' | 'SKIP_LOCKED' } };
    if (s.type !== 'SelectStatement' || !s.forUpdate || !s.from) return;
    const ctx = executor.getContext();
    const sess = ctx.session as import('./security/OracleSession').OracleSession | undefined;
    const sid = sess?.sid ?? 0;
    const nowait = s.forUpdate.wait === 'NOWAIT';
    for (const f of s.from) {
      if (f.type !== 'TableRef' || !f.name) continue;
      const owner = (f.schema ?? ctx.currentSchema).toUpperCase();
      const table = f.name.toUpperCase();
      if (!this.storage.getTableMeta(owner, table)) continue;
      this.instance.lockManager.lockRowsForUpdate({
        sessionId: String(sid), sid, schema: owner, table, txId: sid, nowait,
      });
    }
  }

  bindSessionToService(sid: number, requested: string): void {
    const session = this.sessions.get(sid);
    const services = this.instance.databaseServices;
    const service = services.findKnownByNetworkName(requested) ?? services.findKnownByNetworkName(requested.split('.')[0]);
    if (!session || !service) return;
    session.bindService(service.name);
    const tracked = this.securityEngine.sessions.getSessionBySid(sid);
    if (tracked) tracked.service = service.name;
    const pdb = this.instance.multitenant.findByConId(service.containerId);
    if (pdb === undefined || pdb.name === 'PDB$SEED' || pdb.openMode === 'MOUNTED') return;
    session.setContainer(pdb.name, pdb.conId);
  }

  /**
   * ALTER SESSION SET CONTAINER = <name> — move the session into a PDB (or
   * back to CDB$ROOT). Validates existence (ORA-65011) and that the PDB is
   * open (ORA-65040). Data isolation across containers is not modelled; the
   * session context (CON_NAME / CON_ID / V$SESSION) is what switches.
   */
  private switchSessionContainer(ctx: ExecutionContext, target: string): ResultSet {
    const name = (target ?? '').toUpperCase();
    const sess = ctx.session as { setContainer?: (n: string, id: number) => void } | undefined;
    if (name === 'CDB$ROOT') {
      sess?.setContainer?.('CDB$ROOT', 1);
      return emptyResult('Session altered.');
    }
    const pdb = this.instance.multitenant.findByName(name);
    if (!pdb || pdb.name === 'PDB$SEED') {
      throw oracleFailure(ORACLE_ERRORS.ORA_65011, name);
    }
    if (pdb.openMode === 'MOUNTED') {
      return emptyResult(`ORA-65040: unable to do the operation inside a pluggable database`);
    }
    sess?.setContainer?.(pdb.name, pdb.conId);
    return emptyResult('Session altered.');
  }

  execAlterCompile(stmt: import('../engine/parser/ASTNode').AlterCompileStatement, ctx: ExecutionContext): ResultSet {
    const schema = (stmt.schema ?? ctx.currentSchema ?? 'SYS').toUpperCase();
    if (stmt.objectKind === 'SYNONYM') {
      if (this.storage.getSynonym(stmt.isPublic ? 'PUBLIC' : schema, stmt.name) === undefined) throw missingRelation();
      return emptyResult('Synonym altered.');
    }
    if (stmt.objectKind === 'TYPE') {
      const { types } = this.instance;
      const held = types.getObjectTypes().find(type => type.owner === schema && type.typeName === stmt.name);
      if (held === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_04043, stmt.name);
      const compiled = { owner: schema, typeName: stmt.name };
      if (held.incomplete && held.forward !== true) {
        if (!this.recompileType(compiled)) return emptyResult('Warning: Type altered with compilation errors.');
      } else if (dependentTypes(types, compiled).length > 0 || dependentTables(types, this.storage, compiled).length > 0) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_02311);
      return emptyResult(stmt.part === 'BODY' ? 'Type body altered.' : 'Type altered.');
    }
    const key = `${schema}.${stmt.name}`;
    const unit = this.storedUnits.get(key);
    const wanted = stmt.objectKind;
    if (!unit || unit.type !== wanted) throw oracleFailure(ORACLE_ERRORS.ORA_04043, stmt.name);
    const bodyOnly = wanted === 'PACKAGE' && stmt.part === 'BODY';
    const label = wanted === 'PROCEDURE' ? 'Procedure' : wanted === 'FUNCTION' ? 'Function' : bodyOnly ? 'Package body' : 'Package';
    const packageBody = wanted === 'PACKAGE' ? this.storedUnits.get(`${schema}.${stmt.name}.__BODY__`) : undefined;
    if (packageBody !== undefined && packageBody.status === 'INVALID' && stmt.part !== 'SPECIFICATION') {
      const bodyErrors = this.recompilePackageBody(packageBody);
      this.catalog.noteCompiled(schema, stmt.name, bodyOnly ? 'PACKAGE BODY' : 'PACKAGE');
      if (bodyErrors.length > 0) return emptyResult(`Warning: ${bodyOnly ? 'Package Body' : 'Package'} altered with compilation errors.`);
      if (bodyOnly) return emptyResult('Package body altered.');
    }
    if (wanted === 'PACKAGE') {
      const parsed = compilePackageSection(unit.body, unit.sourceLines);
      const unresolved = parsed.ok ? this.packageNameErrors(schema, { name: stmt.name, part: 'specification', published: [] }, parsed.section, unit) : [];
      const compilation = unresolved.length > 0 ? { ok: false as const, errors: unresolved } : parsed;
      unit.status = compilation.ok ? 'VALID' : 'INVALID';
      if (compilation.ok && packageBody !== undefined && stmt.part === 'SPECIFICATION') packageBody.status = 'INVALID';
      if (compilation.ok === false) {
        this.catalog.setCompilationErrors(schema, stmt.name, 'PACKAGE', compilation.errors);
        return emptyResult(`Warning: ${label} altered with compilation errors.`);
      }
      this.catalog.clearCompilationErrors(schema, stmt.name, 'PACKAGE');
      return emptyResult(`${label} altered.`);
    }
    const compilation = this.compileUnit(unit);
    unit.status = compilation.ok ? 'VALID' : 'INVALID';
    this.catalog.noteCompiled(schema, stmt.name, unit.type);
    if (compilation.ok) {
      this.catalog.clearCompilationErrors(schema, stmt.name, unit.type);
      return emptyResult(`${label} altered.`);
    }
    this.catalog.setCompilationErrors(schema, stmt.name, unit.type, compilation.errors);
    return emptyResult(`Warning: ${label} altered with compilation errors.`);
  }

  private sessionZoneNamed(value: string): OracleTimeZoneSpec {
    if (value === 'LOCAL') return hostOffsetSpec(this.instance.hostClock());
    if (value === 'DBTIMEZONE') return this.instance.timeZone;
    const zone = parseOracleTimeZone(value);
    if (zone === null) throw oracleFailure(timeZoneRefusal(value));
    return zone;
  }

  private applySessionSetting(name: string, value: string, ctx: ExecutionContext, sid: number): ResultSet | undefined {
    const session = ctx.session as { setCurrentSchema?: (schema: string) => void; nls?: NlsSettings } | undefined;
    switch (name) {
      case 'SERVEROUTPUT': ctx.serverOutput = value.toUpperCase() === 'ON'; return undefined;
      case 'CONTAINER': return this.switchSessionContainer(ctx, value);
      case 'CURRENT_SCHEMA':
        if (!this.catalog.userExists(value)) throw oracleFailure(ORACLE_ERRORS.ORA_01435);
        ctx.currentSchema = value;
        session?.setCurrentSchema?.(value);
        return undefined;
      case 'SQL_TRACE': case 'EVENTS':
        if (!this.securityEngine.privileges.hasSystemPrivilege(ctx.currentUser.toUpperCase(), 'ALTER SESSION')) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
        return undefined;
      case 'ISOLATION_LEVEL':
        if (ctx.currentUser.toUpperCase() === 'SYS' && value === 'SERIALIZABLE') throw oracleFailure(ORACLE_ERRORS.ORA_08178);
        return undefined;
    }
    if (!isInitializationParameter(name)) return undefined;
    requirePermittedValue(name, paramType('', name.toLowerCase()), value);
    requireAcceptableSessionValue(name, value);
    if (name === 'TRACEFILE_IDENTIFIER') this.instance.identifyTraceFile(sid, value);
    session?.nls?.setSessionParameter(name, ENUMERATED_SESSION_PARAMETERS.has(name) ? value.toUpperCase() : value);
    return undefined;
  }

  execAlterSession(stmt: AlterSessionStatement, ctx: ExecutionContext, sid: number): ResultSet {
    if (stmt.closeDbLink) {
      const outcome = this.closeDbLinkSession({ sid, currentUser: ctx.currentUser }, stmt.closeDbLink);
      if (outcome === 'not-open') {
        throw oracleFailure(ORACLE_ERRORS.ORA_02081);
      }
      if (outcome === 'in-transaction') {
        throw oracleFailure(ORACLE_ERRORS.ORA_02080);
      }
      return emptyResult('Session altered.');
    }
    const settings = requireWellFormedSettings(stmt, name => this.instance.hasParameter(name)).map(({ name, value = '' }) => ({ name, value }));
    const appliedLast = (name: string): boolean => name === 'TIME_ZONE' || name.startsWith('NLS_');
    for (const { name, value } of settings.filter(setting => !appliedLast(setting.name))) {
      const switched = this.applySessionSetting(name, value, ctx, sid);
      if (switched !== undefined) return switched;
    }
    const session = ctx.session as { timeZone?: OracleTimeZoneSpec; nls?: NlsSettings } | undefined;
    const zones = settings.filter(setting => setting.name === 'TIME_ZONE').map(setting => this.sessionZoneNamed(setting.value));
    for (const { name, value } of settings) if (isNlsParameter(name)) session?.nls?.apply(name, value);
    if (session !== undefined && zones.length > 0) session.timeZone = zones[zones.length - 1];
    return emptyResult('Session altered.');
  }

  /**
   * Execute a PL/SQL anonymous block.
   * Lightweight interpreter supporting:
   * - Variable declarations (DECLARE)
   * - DBMS_OUTPUT.PUT_LINE
   * - IF/ELSIF/ELSE/END IF
   * - FOR i IN a..b LOOP/END LOOP
   * - WHILE condition LOOP/END LOOP
   * - Assignment (:=)
   * - SELECT INTO
   * - DML (INSERT, UPDATE, DELETE)
   * - Exception handling (EXCEPTION WHEN ... THEN)
   */
  private executePLSQL(executor: OracleExecutor, received: string, sliceMs: number = Infinity): ResultSet {
    const { source: sql, binds } = boundBlock(received, executor.sqlplusBinds);
    const ctx = executor.getContext();
    const output = executor.serverOutput.lines;
    const { host } = this.buildPlsqlHost(executor, executor.serverOutput);
    host.sliceSpent = () => executor.sliceSpent();
    let sleeping = false;
    host.sleepFor = seconds => {
      if (sliceMs === Infinity) return undefined;
      const clock = this.instance.hostClock();
      const wakesAt = clock.nowMs() + seconds * 1000;
      return () => {
        sleeping = clock.nowMs() < wakesAt;
        return !sleeping;
      };
    };
    const callScope = executor.openCallScope();

    const conclude = (outcome: PlsqlRunOutcome): ResultSet => {
      const refused = blockCompilationMessage(outcome);
      if (refused !== null) return emptyResult(refused);
      if (!outcome.ok && outcome.error) {
        const compileFailure = /^PLS-(00221|00201|00302|00306|00363|00905): (?:(?:identifier |component |expression |wrong number or types of arguments in call to )?'([^']+)'|object (?:[\w$#\uE000-\uEFFF]+\.)?([\w$#\uE000-\uEFFF]+) is invalid)/.exec(outcome.error.message)
          ?? (/^PLS-(00382): expression is of wrong type$/.exec(outcome.error.message) as RegExpExecArray | null);
        if (compileFailure !== null) {
          const anchor = outcome.error.offset;
          const line = anchor === undefined ? outcome.error.line ?? 1 : sql.slice(0, anchor).split('\n').length;
          const text = (sql.split('\n')[line - 1] ?? '').toUpperCase();
          const culprit = outcome.error.culprit?.toUpperCase();
          const bodyStart = anchor === undefined ? Math.max(0, [...text.matchAll(/\bBEGIN\b/g)].pop()?.index ?? 0) : anchor - (sql.lastIndexOf('\n', anchor - 1) + 1);
          const culpritAt = culprit === undefined ? -1 : text.slice(bodyStart).search(new RegExp(`(?<![\\w$#'])${culprit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`));
          const found = culpritAt >= 0 ? bodyStart + culpritAt : text.indexOf((compileFailure[2] ?? compileFailure[3] ?? '').toUpperCase(), anchor === undefined ? 0 : bodyStart);
          const named = compileFailure[1] === '00363' && found > 0 && text[found - 1] === "'" ? found - 1 : found;
          const boundary = [...text.slice(0, Math.max(0, named)).matchAll(/(?:;|\b(?:BEGIN|THEN|ELSE|LOOP|DECLARE)\b)\s*/g)].pop();
          const statement = anchor !== undefined ? bodyStart : compileFailure[1] !== '00221' ? (text.lastIndexOf('GOTO', named) >= 0 ? text.lastIndexOf('GOTO', named) : boundary === undefined ? Math.max(0, named) : boundary.index! + boundary[0].length) : named;
          const at = (offset: number): readonly [string, string] => [String(line), String(offset < 0 ? 1 : offset + 1)];
          const detail = outcome.error.message.replace(/^PLS-\d+: /, '');
          return emptyResult(`${oracleError(ORACLE_ERRORS.ORA_06550, ...at(compileFailure[1] === '00306' && culprit === undefined ? statement : text[named] === '"' ? named + 1 : named), compileFailure[1], detail)}\n${oracleError(ORACLE_ERRORS.ORA_06550, ...at(statement >= 0 && text[statement] === '"' ? statement + 1 : statement), '', '').split('\n')[0]}\nPL/SQL: ${outcome.error.ignoredStatementKind ?? ''}Statement ignored`);
        }
        executor.abandonCallScope(callScope);
        const failed = emptyResult(outcome.error.anonymousText());
        if (ctx.serverOutput && output.length > 0) failed.printedBefore = [...output];
        return failed;
      }
      const implicit = executor.takeImplicitResults();
      const implicitResults = implicit.length === 0 ? {} : { implicitResults: implicit };
      if (ctx.serverOutput && output.length > 0) {
        return { ...implicitResults, ...emptyResult(output.join('\n') + '\n\nPL/SQL procedure successfully completed.'), serverOutputLines: [...output] };
      }
      return { ...implicitResults, ...emptyResult('PL/SQL procedure successfully completed.') };
    };

    const steps = runAnonymousBlockSteps(sql, host, binds);
    const advance = (): ResultSet => {
      const step = executor.withinSlice(sliceMs, () => steps.next());
      if (step.done) return conclude(step.value);
      return { ...emptyResult(), continuation: advance, ...(sleeping ? { waiting: true } : {}) };
    };
    return advance();
  }

  /**
   * Build the PlsqlHost bridging the AST interpreter to this database:
   * SQL execution, DBMS_OUTPUT buffering, stored-unit lookup and builtin
   * package routing. `flush` pushes any pending DBMS_OUTPUT.PUT tail.
   */
  private buildPlsqlHost(executor: OracleExecutor, output: DbmsOutputBuffer): { host: PlsqlHost } {
    const ctx = executor.getContext();
    const reserve = (length: number): void => {
      const limit = ctx.serverOutputLimit;
      const used = output.reserve(length);
      if (ctx.serverOutput && typeof limit === 'number' && used > limit) {
        throw new Error(`ORA-20000: ORU-10027: buffer overflow, limit of ${limit} bytes\nORA-06512: at "SYS.DBMS_OUTPUT", line 32\nORA-06512: at "SYS.DBMS_OUTPUT", line 97\nORA-06512: at "SYS.DBMS_OUTPUT", line 112`);
      }
    };
    const host: PlsqlHost = {
      compilationErrors: (program, source, hostBinds) => anonymousBlockErrors(program, source, hostBinds, new Set([...this.storedUnitNames(), ...EVENT_FUNCTION_NAMES, ...TRIGGER_PREDICATES]), this.relationCheckFor((ctx.currentSchema ?? 'SYS').toUpperCase(), executor)),
      schemaExists: name => this.catalog.userExists(name),
      objectVisible: (qualifier, name) => executor.objectVisibleToAssert(qualifier, name),
      metadataText: (name, args) => executor.metadataText(name, args),
      statementColumns: (statement: string) => {
        const names = new Set<string>();
        if (/^\s*insert\b(?![\s\S]*\bselect\b)/i.test(statement)) return names;
        for (const match of statement.matchAll(/\b(?:from|join|update)\s+(?:([A-Za-z][\w$#\uE000-\uEFFF]*)\.)?([A-Za-z][\w$#\uE000-\uEFFF]*)/gi)) {
          const owner = (match[1] ?? ctx.currentSchema ?? 'SYS').toUpperCase();
          const table = match[2].toUpperCase();
          const columns = this.storage.getTableMeta(owner, table)?.columns ?? this.storage.getViewMeta(owner, table)?.columns?.map(name => ({ name }));
          for (const column of columns ?? []) names.add(column.name.toUpperCase());
        }
        return names;
      },
      columnListOffsets: (statement: string) => {
        if (!/^\s*(?:insert|merge)\b/i.test(statement)) return new Set<number>();
        let parsed: ReturnType<OracleParser['parse']>;
        try { parsed = new OracleParser().parse(new OracleLexer().tokenize(statement)); } catch { return new Set<number>(); }
        const lists: Array<readonly ColumnTarget[] | undefined> = parsed.type === 'InsertStatement'
          ? [parsed.columnTargets, ...[...(parsed.multi?.clauses.flatMap(clause => clause.targets) ?? []), ...(parsed.multi?.otherwise ?? [])].map(target => target.columnTargets)]
          : parsed.type === 'MergeStatement' ? [parsed.whenNotMatched?.columnTargets] : [];
        return new Set(lists.flatMap(list => list ?? []).map(target => target.columnOffset));
      },
      collectionType: (name: string) => {
        const user = this.plsqlUserType(name, ctx.currentSchema);
        if (user?.form !== 'collection') return undefined;
        return { form: user.type.collType === 'VARRAY' ? 'varray' : 'table', element: elementReference(elementTypeOf(user.type)), indexed: false, limit: user.type.upperBound };
      },
      objectType: (name: string) => {
        const user = this.plsqlUserType(name, ctx.currentSchema);
        return user?.form !== 'object' ? undefined : { fields: user.type.attributes.map(attribute => ({ name: attribute.name, type: elementReference(sizedType(attribute.typeName, attribute)), init: null })) };
      },
      openUnfetched: (s: string, cursor?: StaticCursor) => {
        executor.withoutFetching(() => host.runSql(s, cursor));
      },
      runSql: (s: string, cursor?: StaticCursor) => {
        let r: ReturnType<typeof this.executeSql>;
        try {
          r = executor.runRecursive(() => executor.withStaticCursor(cursor, () => this.executeSql(executor, s)));
        } catch (error) {
          if (error instanceof ParserError) {
            throw new Error(this.syntaxRefusal(s, error, executor, ctx.currentSchema));
          }
          throw error;
        }
        if (!r.isQuery && r.message && COMPILED_WITH_ERRORS.test(r.message)) throw new Error(ORACLE_ERRORS.ORA_24344);
        for (const implicit of r.implicitResults ?? []) executor.noteImplicitResult(implicit);
        if (!r.isQuery && r.message && /^\s*(ORA-|PLS-|SP2-)\d/.test(r.message)) {
          throw new Error(r.message);
        }
        return {
          rows: withDateTimes(r),
          columns: r.columns.map(c => (c.alias ?? c.name)),
          isQuery: r.isQuery,
          affectedRows: r.affectedRows,
          message: r.message,
          columnMeta: r.columns,
        };
      },
      runSqlReturning: (s: string, cursor?: StaticCursor) => {
        executor.returningCollector = [];
        executor.returningTypes = [];
        try {
          const r = host.runSql(s, cursor);
          return { affectedRows: r.affectedRows ?? 0, returned: withDateTimes({ columns: executor.returningTypes.map(dataType => ({ name: '', dataType })), rows: executor.returningCollector }) };
        } finally {
          executor.returningCollector = null;
        }
      },
      putLine: (t: string) => { if (ctx.dbmsOutputDisabled ?? !ctx.serverOutput) return; reserve(t.length); output.putLine(t); },
      put: (t: string) => { if (ctx.dbmsOutputDisabled ?? !ctx.serverOutput) return; reserve(t.length); output.put(t); },
      setOutputBuffer: (enabled: boolean, limit?: number) => {
        executor.updateContext(limit !== undefined && Number.isFinite(limit) ? { dbmsOutputDisabled: !enabled, serverOutputLimit: limit } : { dbmsOutputDisabled: !enabled });
      },
      takeOutputLines: (count: number) => output.take(count),
      isServerOutput: () => !!ctx.serverOutput,
      formatDate: (date: Date) => {
        const session = ctx.session as { nlsDateFormat?: string; nlsTimestampFormat?: string; nlsTimestampTzFormat?: string; nls?: NlsSettings } | undefined;
        const language = session?.nls?.get('NLS_DATE_LANGUAGE');
        if (!(date instanceof DateTimeValue) || date.kind === 'DATE') return renderDateFormat(date, session?.nlsDateFormat ?? DEFAULT_DATE_FORMAT, 'date', { language });
        const zoned = date.kind === 'TIMESTAMP WITH TIME ZONE';
        const format = zoned ? session?.nlsTimestampTzFormat ?? `${DEFAULT_TIMESTAMP_FORMAT} TZR` : session?.nlsTimestampFormat ?? DEFAULT_TIMESTAMP_FORMAT;
        return renderDateFormat(date, withFractionDigits(format, date.fraction?.length ?? 0), 'timestamp', { language, fraction: date.fraction, zone: zoned ? date.zone ?? '+00:00' : undefined });
      },
      parseDateTime: (text: string, kind: DateTimeKind) => {
        const session = ctx.session as { nlsDateFormat?: string; nlsTimestampFormat?: string } | undefined;
        return kind === 'DATE'
          ? parseDateText(text, tokenizeDateInputFormat(session?.nlsDateFormat ?? DEFAULT_DATE_FORMAT))
          : parseTimestampText(text, session?.nlsTimestampFormat ?? DEFAULT_TIMESTAMP_FORMAT);
      },
      numberText: (value: number) => implicitCharacterText(value, (ctx.session as { nls?: NlsSettings } | undefined)?.nls?.numberLocale()),
      currentSchema: () => ctx.currentSchema ?? 'SYS',
      sessionUser: () => executor.sessionUser(),
      messageInSessionLanguage: (message: string) => messageTranslatorOf(executor.messageLanguage()).error(message),
      oracleClock: () => executor.oracleClock(),
      lookupUnit: (name: string) => this.lookupUnitForPlsql(executor, name),
      withRightsOf: <T>(owner: string, run: () => T): T => executor.withDefinerRights(owner, run),
      packageSubtype: (name: string) => this.packageSubtype(ctx.currentSchema ?? 'SYS', name),
      resolvePackage: (name: string) => this.resolvePackageHandle(executor, name),
      callBuiltin: (name: string, argumentsText: string, callingUnit: string | null, assignOutput: PackageOutputAssignment) =>
        this.routeBuiltinPackageCall(executor, argumentsText ? `${name}(${argumentsText})` : `${name}`, output, callingUnit, assignOutput),
      utlFile: this.utlFileOf(executor),
      utlNetwork: executor.utlNetwork,
      schedulerCalendar: {
        nextDate: (calendar, startMs, afterMs, clock) => this.scheduler.intervals.calendarDateAfter(calendar, ctx.currentSchema ?? 'SYS', afterMs, startMs, clock),
        nowMs: () => this.instance.hostClock().nowMs(),
        sessionTimeZone: () => executor.oracleClock().sessionTimeZone,
      },
      jobQueue: this.jobQueueOf(executor),
      returnResult: cursor => executor.noteImplicitResult({ isQuery: true, columns: (cursor.columnMeta ?? []) as ColumnMeta[], rows: (cursor.rows ?? []).slice(cursor.position + 1).map(row => row.map(cell => this.scalarToCell(cell))) as Row[] }),
      columnType: dottedName => this.anchoredColumnType((ctx.currentSchema ?? 'SYS').toUpperCase(), dottedName),
      runBulkRow: (repeats, run) => executor.runBulkRow(repeats, run),
      beginAutonomousScope: () => executor.beginAutonomousScope(),
      endAutonomousScope: () => executor.endAutonomousScope(),
    };
    host.dynamicSql = this.dynamicSqlOf(executor, host);
    return { host };
  }

  private jobQueueOf(executor: OracleExecutor): JobQueueApi {
    const clock = this.instance.hostClock();
    const now = (): Date => this.scheduler.currentTime();
    return {
      now,
      queue: () => {
        const context = executor.getContext();
        const user = executor.sessionUser();
        const holds = (...privileges: string[]): boolean => user === 'SYS' || privileges.some(privilege => this.securityEngine.privileges.hasSystemPrivilege(user, privilege));
        return new JobQueue(this.scheduler, {
          schema: (context.currentSchema ?? 'SYS').toUpperCase(), user,
          nlsEnvironment: ((context.session as { nls?: NlsSettings } | undefined)?.nls ?? new NlsSettings()).snapshot(),
          mayCreateJobs: holds('CREATE JOB', 'CREATE ANY JOB'),
          mayManageAnyJob: holds('CREATE ANY JOB'),
          enlist: change => executor.enlistInTransaction(change),
          commit: () => executor.commitTransaction(),
        });
      },
      instantOf: value => {
        if (value === null || value === '') return null;
        const ms = instantMsOf(value, hostZoneOf(clock));
        return ms === null ? null : new Date(ms);
      },
      timestampText: at => renderDateFormat(coerceDateValue(hostTimestampTzText(clock, at.getTime())) as Date, 'DD-MON-RR HH.MI.SS.FF6 AM TZH:TZM', 'timestamp', { zone: formatOracleOffset(offsetMinutesAt(hostZoneOf(clock), at.getTime())) }),
    };
  }

  canAccessDirectory(user: string, dirName: string, access: 'READ' | 'WRITE'): boolean {
    const { privileges } = this.securityEngine;
    return privileges.hasSystemPrivilege(user, 'CREATE ANY DIRECTORY') || privileges.hasObjectPrivilege(user, access, 'SYS', dirName.toUpperCase());
  }

  seesDirectory(user: string, dirName: string): boolean {
    return this.canAccessDirectory(user, dirName, 'READ') || this.canAccessDirectory(user, dirName, 'WRITE');
  }

  private requireVisibleDirectory(user: string, dirName: string): void {
    if (this.catalog.getDirectory(dirName.toUpperCase()) && this.seesDirectory(user, dirName)) return;
    throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_06564), oracleError(ORACLE_ERRORS.ORA_06564, dirName.toUpperCase()));
  }

  private anchoredColumnType(currentSchema: string, dottedName: string): TypeRef | null {
    const parts = dottedName.toUpperCase().split('.');
    if (parts.length < 2) return null;
    const [column, table, owner] = [parts[parts.length - 1], parts[parts.length - 2], parts[parts.length - 3] ?? currentSchema];
    if (table === 'DUAL' && column === 'DUMMY' && this.storage.getTableMeta(owner, table) === undefined) return { name: 'VARCHAR2', args: [1] };
    const type = this.storage.getTableMeta(owner, table)?.columns.find(candidate => candidate.name.toUpperCase() === column)?.dataType;
    if (type === undefined) return null;
    return { name: type.name, args: [type.precision, type.scale].filter((size): size is number => size !== undefined) };
  }

  private dynamicSqlInQuery(executor: OracleExecutor, member: string, args: readonly unknown[]): CellValue {
    if (DBMS_SQL_CONSTANTS[member] !== undefined) throw new OracleError(6553, oracleError(ORACLE_ERRORS.ORA_06553_NOT_A_ROUTINE, member).replace(/^ORA-\d+: /, ''));
    const { host } = this.buildPlsqlHost(executor, new DbmsOutputBuffer());
    return this.scalarToCell(new PlsqlInterpreter(host).callDynamicSqlFunction(member, args as Scalar[]));
  }

  private dynamicSqlOf(executor: OracleExecutor, host: PlsqlHost): DynamicSqlCursors {
    const services: DynamicSqlServices = {
      parse: statement => parseDynamicSql(statement, {
        host, executor, dictionary: this.relationCheckFor((executor.getContext().currentSchema ?? 'SYS').toUpperCase(), executor),
        relations: relationCatalogOf(this, executor, executor.getContext().currentSchema),
      }),
      runBlock: (source, binds) => {
        const outer = executor.sqlplusBinds;
        executor.sqlplusBinds = binds;
        try { host.runSql(source, { text: source, binds: [] }); } finally { executor.sqlplusBinds = outer; }
      },
      openCursorLimit: () => Number(this.instance.getParameter('open_cursors') ?? '300'),
    };
    const existing = this.dynamicSql.get(executor);
    if (existing !== undefined) { existing.serveWith(services); return existing; }
    const cursors = new DynamicSqlCursors(services);
    this.dynamicSql.set(executor, cursors);
    return cursors;
  }

  private utlFileOf(executor: OracleExecutor): UtlFileApi {
    const existing = this.utlFiles.get(executor);
    if (existing !== undefined) return existing;
    const engine = new UtlFileEngine({
      directoryPath: (name, access) => {
        const user = executor.getContext().currentUser;
        const found = this.catalog.getDirectory(name);
        const directory = found?.name === name ? found : undefined;
        if (directory !== undefined && this.canAccessDirectory(user, name, access)) return directory.path;
        const refusal = directory !== undefined && this.seesDirectory(user, name) ? ORACLE_ERRORS.ORA_29289 : ORACLE_ERRORS.ORA_29280;
        throw new OracleError(oracleErrorCode(refusal), refusal);
      },
      status: path => this.instance.deviceFileStatus(path),
      read: path => this.instance.readDeviceFile(path),
      create: (path, content) => {
        const outcome = this.instance.createDeviceFile(path, content);
        return outcome === null ? 'created' : outcome === 'ENOENT' ? 'missing' : 'refused';
      },
      remove: path => this.instance.removeDeviceFile(path),
    });
    this.utlFiles.set(executor, engine);
    return engine;
  }

  /**
   * SQL→PL/SQL bridge: evaluate a stored FUNCTION referenced from a SQL
   * expression (SELECT pkg.fn(…) FROM dual, WHERE fn(col) = …). Returns
   * handled=false when the name does not resolve to a stored function so
   * the SQL engine can raise its own ORA-00904.
   */
  /**
   * Oracle Net resolver for database links — injected by the terminal
   * layer (which knows the device and the topology); the engine never
   * imports Equipment. Absent in engine-only tests: links then fail
   * with the resolution error, like a server with no network.
   */
  private dbLinkResolver: DbLinkResolver | null = null;

  setDbLinkResolver(resolver: DbLinkResolver): void {
    this.dbLinkResolver = resolver;
  }

  private linkSessions = new Map<string, DbLinkSession>();

  private linkKey({ sid, currentUser }: DbLinkCaller, dbLink: string): string {
    return `${sid}:${currentUser.toUpperCase()}@${dbLink.toUpperCase()}`;
  }

  private linkSessionFor(caller: DbLinkCaller, dbLink: string): DbLinkSession {
    const key = this.linkKey(caller, dbLink);
    const existing = this.linkSessions.get(key);
    if (existing) return existing;
    const opened = this.openLinkSession(caller, dbLink);
    this.linkSessions.set(key, opened);
    this.instance.getRuntimeState().openDbLinks.set(key, {
      sid: caller.sid,
      dbLink: dbLink.toUpperCase(),
      owner: caller.currentUser.toUpperCase(),
      loggedOn: true,
      inTransaction: false,
      updateSent: false,
      heterogeneous: true,
      protocol: 'UNKN',
    });
    return opened;
  }

  private linkSessionInTransaction(caller: DbLinkCaller, dbLink: string, updateSent: boolean): DbLinkSession {
    const session = this.linkSessionFor(caller, dbLink);
    const record = this.instance.getRuntimeState().openDbLinks.get(this.linkKey(caller, dbLink));
    if (record !== undefined) {
      record.inTransaction = true;
      record.updateSent ||= updateSent;
    }
    return session;
  }

  private linkKeysOf(sid: number): string[] {
    return [...this.linkSessions.keys()].filter(key => key.startsWith(`${sid}:`));
  }

  private closeLinksOf(sid: number): void {
    for (const key of this.linkKeysOf(sid)) {
      try { this.linkSessions.get(key)?.close(); } catch { /* already gone */ }
      this.forgetLinkSession(key);
    }
  }

  private forgetLinkSession(key: string): void {
    this.linkSessions.delete(key);
    this.instance.getRuntimeState().openDbLinks.delete(key);
  }

  closeDbLinkSession(caller: DbLinkCaller, dbLink: string): 'closed' | 'not-open' | 'in-transaction' {
    const key = this.linkKey(caller, dbLink);
    const session = this.linkSessions.get(key);
    if (!session) return 'not-open';
    if (this.instance.getRuntimeState().openDbLinks.get(key)?.inTransaction) {
      return 'in-transaction';
    }
    try { session.close(); } catch { /* already gone */ }
    this.forgetLinkSession(key);
    return 'closed';
  }

  private openLinkSession({ sid, currentUser }: DbLinkCaller, dbLink: string): DbLinkSession {
    const linkName = dbLink.toUpperCase();
    const link = this.catalog.getDbLink(currentUser.toUpperCase(), linkName)
      ?? this.catalog.getDbLink('PUBLIC', linkName);
    if (!link) {
      throw new Error('ORA-02019: connection description for remote database not found');
    }
    if (!this.dbLinkResolver || !link.host) {
      throw new Error('ORA-12154: TNS:could not resolve the connect identifier specified');
    }
    const res = this.dbLinkResolver(link.host, { pid: this.instance.getServerProcess(sid)?.pid ?? 0, name: 'oracle', user: 'oracle' });
    if (res.ok === false) throw new Error(res.error);
    const username = link.username ?? currentUser;
    const password = link.password ?? this.logonPasswords.get(sid) ?? '';
    const { terminal } = this.connections.get(sid)?.osCtx ?? DEFAULT_OS_CONTEXT;
    return openDbLinkSession(res, username, password, {
      ...DEFAULT_OS_CONTEXT, terminal, hostname: this.instance.hostName(), program: `oracle@${this.instance.hostName()} (TNS V1-V3)`, clientPid: this.instance.getServerProcess(sid)?.pid,
    });
  }

  fetchDbLinkRows(
    caller: DbLinkCaller,
    dbLink: string,
    schema: string | undefined,
    table: string,
  ): { rows: import('../engine/storage/BaseStorage').CellValue[][]; columns: { name: string; dataType: ColumnDataType }[] } {
    const session = this.linkSessionInTransaction(caller, dbLink, false);
    const qualified = schema ? `${schema}.${table}` : table;
    const result = session.executeSql(`SELECT * FROM ${qualified}`);
    return {
      rows: result.rows.map(r => [...r]),
      columns: result.columns.map(({ name, dataType }) => ({ name, dataType })),
    };
  }

  execDbLinkDml(
    caller: DbLinkCaller,
    dbLink: string,
    stmt: import('../engine/parser/ASTNode').Statement,
  ): import('../engine/executor/ResultSet').ResultSet {
    const session = this.linkSessionInTransaction(caller, dbLink, true);
    return session.executeStatement(stmt);
  }

  settleDbLinkTransactions(mode: 'COMMIT' | 'ROLLBACK', sid: number): void {
    const statement = { type: mode === 'COMMIT' ? 'CommitStatement' : 'RollbackStatement', position: { line: 1, column: 1 } } as unknown as import('../engine/parser/ASTNode').Statement;
    for (const key of this.linkKeysOf(sid)) {
      const record = this.instance.getRuntimeState().openDbLinks.get(key);
      if (record?.inTransaction !== true) continue;
      record.inTransaction = false;
      record.updateSent = false;
      try { this.linkSessions.get(key)?.executeStatement(statement); } catch { /* settle best-effort */ }
    }
  }

  storedFunctionReturnType(executor: import('../engine/executor/BaseExecutor').BaseExecutor, name: string): string | undefined {
    if (name.includes('.')) return undefined;
    const schema = ((executor as OracleExecutor).getContext().currentSchema ?? 'SYS').toUpperCase();
    const unit = this.resolveStoredUnit(schema, name);
    return unit?.type === 'FUNCTION' ? unit.returnType : undefined;
  }

  collectionTypeReturnedBy(executor: import('../engine/executor/BaseExecutor').BaseExecutor, name: string): string | undefined {
    const oracleExecutor = executor as OracleExecutor;
    const schema = (oracleExecutor.getContext().currentSchema ?? 'SYS').toUpperCase();
    const written = name.toUpperCase();
    const declared = this.returnTypeOf(oracleExecutor, schema, written);
    if (declared === null || declared.includes('.')) return declared ?? undefined;
    const owner = this.resolveStoredUnit(schema, written)?.schema ?? this.resolvePackageHandle(oracleExecutor, written.split('.').slice(0, -1).join('.'))?.owner ?? schema;
    return `${owner}.${declared}`;
  }

  hasStoredFunction(executor: import('../engine/executor/BaseExecutor').BaseExecutor, name: string): boolean {
    const schema = ((executor as OracleExecutor).getContext().currentSchema ?? 'SYS').toUpperCase();
    const dot = name.lastIndexOf('.');
    if (eventFunction(name.toUpperCase()) !== undefined || isDynamicSqlFunction(name)) return true;
    if (dot > 0 && this.packageDeclaresFunction(executor as OracleExecutor, name.slice(0, dot), name.slice(dot + 1))) return true;
    return this.resolveStoredUnit(schema, name)?.type === 'FUNCTION';
  }

  private packageDeclaresFunction(executor: OracleExecutor, packageName: string, member: string): boolean {
    const handle = this.resolvePackageHandle(executor, packageName.toUpperCase());
    if (!handle) return false;
    return handle.publicNames.has(member.toUpperCase());
  }

  execScalarFunctionCall(
    executor: import('../engine/executor/BaseExecutor').BaseExecutor,
    qualifiedName: string,
    args: import('../engine/storage/BaseStorage').CellValue[],
    argNames?: (string | null)[],
  ): { handled: boolean; value: import('../engine/storage/BaseStorage').CellValue } {
    const oraExecutor = executor as OracleExecutor;
    const attribute = eventFunction(qualifiedName.toUpperCase());
    if (attribute !== undefined) {
      return { handled: true, value: attribute.answer({
        event: oraExecutor.systemEvent, loginUser: oraExecutor.sessionUser(), instanceNumber: 1,
        databaseName: String(this.instance.getParameter('db_name') ?? this.instance.config.sid).toUpperCase(),
      }, args) };
    }
    const schema = (oraExecutor.getContext().currentSchema ?? 'SYS').toUpperCase();


    if (isDynamicSqlFunction(qualifiedName)) return { handled: true, value: this.dynamicSqlInQuery(oraExecutor, qualifiedName.split('.').pop()!.toUpperCase(), args) };

    // Package member function (pkg.fn / schema.pkg.fn) takes priority:
    // package state must come from the session's instance scope.
    const parts = qualifiedName.toUpperCase().split('.');
    if (parts.length >= 2) {
      const pkgName = parts.slice(0, -1).join('.');
      const member = parts[parts.length - 1];
      const handle = this.resolvePackageHandle(oraExecutor, pkgName);
      if (handle) {
        if (handle.publicNames.has(member) && !handle.declarations.some(d => d.kind === 'subprogram' && d.name === member && d.isFunction)) {
          if (handle.declarations.some(d => d.kind === 'subprogram' && d.name === member)) throw new OracleError(904, `"${parts.slice(-2, -1)[0]}"."${member}": invalid identifier`);
          throw new OracleError(6553, `PLS-221: '${member}' is not a procedure or is undefined`);
        }
        const { host } = this.buildPlsqlHost(oraExecutor, oraExecutor.serverOutput);
        const interp = new PlsqlInterpreter(host);
        try {
          return { handled: true, value: this.cellOfPlsql(interp.callPackageFunction(handle, member, args as Scalar[], argNames), oraExecutor, handle.owner) };
        } catch (e) {
          if (this.endsQuietlyInSql(e)) return { handled: true, value: null };
          const msg = e instanceof Error ? e.message : String(e);
          // A private (or missing) member is invisible from SQL: real
          // Oracle raises ORA-00904 here, not the PL/SQL diagnostic.
          if (msg.includes('PLS-00302')) return { handled: false, value: null };
          // Other PL/SQL diagnostics (ORA-04067, ORA-04068, …) surface
          // as the SQL error for this expression, like real Oracle.
          if (/^PLS-00306: wrong number or types of arguments in call to '([^']+)'/.test(msg)) {
            throw new OracleError(6553, `PLS-306: wrong number or types of arguments in call to '${/'([^']+)'/.exec(msg)![1]}'`);
          }
          if (/^ORA-06502: PL\/SQL: numeric or value error: character to number conversion error/.test(msg) && !(e instanceof PlsqlException && e.origin.length > 0)) throw new OracleError(1722, 'invalid number');
          if (/^ORA-04067/.test(msg)) throw new OracleError(4067, `${msg.replace(/^ORA-04067: /, '')}\nORA-06512: at line 1`);
          throw e instanceof Error ? e : new Error(msg);
        }
      }
    }

    const builtin = parts.length >= 2 ? builtinPackageRegistry.resolve(parts.slice(-2).join('.')) : undefined;
    const session = oraExecutor.getContext().session as import('./security/OracleSession').OracleSession | undefined;
    if (parts.length >= 2) requireBuiltinSqlFunction(parts[parts.length - 2], parts[parts.length - 1], args.map((_value, index) => ({ name: argNames?.[index] ?? null })));
    if (builtin && builtin.returnType && session) {
      const text = builtin.invoke(args.map(a => (a === null ? '' : String(a))), { session, rawCall: qualifiedName, services: this.packageServices(), callingUnit: null });
      if (text === null) return { handled: true, value: null };
      return { handled: true, value: builtin.returnType === 'NUMBER' ? Number(text) : text };
    }

    const unit = this.resolveStoredUnit(schema, qualifiedName);
    if (!unit || unit.type !== 'FUNCTION') return { handled: false, value: null };
    if (unit.status === 'INVALID') {
      try {
        this.lookupUnitForPlsql(oraExecutor, qualifiedName);
      } catch (failure) {
        if (!(failure instanceof PlsqlException) || !/PLS-00905/.test(failure.message)) throw failure;
        const invalid = oracleError(ORACLE_ERRORS.ORA_06575, qualifiedName.split('.').pop());
        throw new OracleError(oracleErrorCode(invalid), invalid.replace(/^ORA-\d+: /, ''));
      }
    }

    const remembered = unit.deterministic === true ? `${qualifiedName}\u0000${JSON.stringify([args, argNames])}` : null;
    const known = remembered === null ? undefined : oraExecutor.deterministicAnswers.get(remembered);
    if (known !== undefined) return { handled: true, value: known };
    const { host } = this.buildPlsqlHost(oraExecutor, oraExecutor.serverOutput);
    const interp = new PlsqlInterpreter(host);
    let value: ReturnType<typeof interp.callStoredFunction>;
    try {
      value = interp.callStoredFunction(unit as StoredUnitLike, args as Scalar[], argNames);
      if (unit.pipelined === true) value = interp.pipedCollection(unit.returnType!) as unknown as typeof value;
    } catch (e) {
      if (this.endsQuietlyInSql(e)) return { handled: true, value: null };
      const arity = e instanceof Error ? /^PLS-00306: wrong number or types of arguments in call to '([^']+)'/.exec(e.message) : null;
      if (arity) throw new OracleError(6553, `PLS-306: wrong number or types of arguments in call to '${arity[1]}'`);
      if (e instanceof Error && /^ORA-06502: PL\/SQL: numeric or value error: character to number conversion error/.test(e.message) && !(e instanceof PlsqlException && e.origin.length > 0)) throw new OracleError(1722, 'invalid number');
      throw e;
    }
    if (value === null || value === undefined) return { handled: true, value: null };
    if (typeof value === 'number' || typeof value === 'string' || value instanceof Date) {
      if (remembered !== null) oraExecutor.deterministicAnswers.set(remembered, value);
      return { handled: true, value };
    }
    return { handled: true, value: this.cellOfPlsql(value, oraExecutor, unit.schema) };
  }

  private endsQuietlyInSql(failure: unknown): boolean {
    return failure instanceof PlsqlException && failure.errorCode === oracleErrorCode(ORACLE_ERRORS.ORA_01403);
  }

  /** Narrow a PL/SQL value to a SQL cell value. */
  private cellOfPlsql(value: unknown, executor: OracleExecutor, owner: string): CellValue {
    const typeNamed = (name: string): string => (name.includes('.') ? name : `${owner}.${name}`);
    const elementCell = (element: unknown): CellValue => (element instanceof DateTimeValue ? element as unknown as CellValue : this.cellOfPlsql(element, executor, owner));
    if (value instanceof PlsqlCollection) return value.initialized ? executor.instanceOfUserType(typeNamed(value.typeName), value.sortedKeys().map(key => elementCell(value.entries.get(key)))) : null;
    if (value instanceof PlsqlRecord) return executor.instanceOfUserType(typeNamed(value.typeName), [...value.fields.values()].map(field => elementCell(field.value)));
    return this.scalarToCell(value);
  }

  private scalarToCell(value: unknown): import('../engine/storage/BaseStorage').CellValue {
    if (value === null || value === undefined) return null;
    if (value instanceof DateTimeValue) return value.toString();
    if (typeof value === 'number' || typeof value === 'string' || value instanceof Date) return value;
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    return String(value);
  }

  private lookupUnitForPlsql(executor: OracleExecutor, name: string): StoredUnitLike | undefined {
    const schema = executor.getContext().currentSchema ?? 'SYS';
    const up = name.toUpperCase();
    // Dotted names resolve as schema-qualified standalone units; package
    // members go through PlsqlHost.resolvePackage instead.
    const unit = up.includes('.')
      ? this.resolveStoredUnit(schema, up)
      : this.storedUnits.get(`${schema}.${up}`) ?? this.storedUnits.get(`SYS.${up}`) ?? this.unitBehindSynonym(schema, up);
    if (!unit || !this.mayExecute(executor, unit.schema, unit.name)) return undefined;
    if (unit.status === 'INVALID' && (unit.type === 'PROCEDURE' || unit.type === 'FUNCTION')) {
      const compilation = this.compileUnit(unit);
      unit.status = compilation.ok ? 'VALID' : 'INVALID';
      if (compilation.ok) this.catalog.clearCompilationErrors(unit.schema, unit.name, unit.type);
      else this.catalog.setCompilationErrors(unit.schema, unit.name, unit.type, compilation.errors);
      if (!compilation.ok) throw new PlsqlException('USER_DEFINED', 6550, `PLS-00905: object ${unit.schema}.${unit.name} is invalid`, false);
    }
    executor.auditObjectAction('EXECUTE PROCEDURE', unit.schema, unit.name);
    return unit as StoredUnitLike;
  }

  private unitBehindSynonym(schema: string, name: string): StoredPLSQLUnit | undefined {
    const target = followSynonyms(this.storage, { schema, name }, {
      exists: (candidate) => this.storedUnits.has(`${candidate.schema}.${candidate.name}`),
      publicFallback: true,
    });
    return this.storedUnits.get(`${target.schema}.${target.name}`);
  }

  private withoutPackageOwner(call: string): string {
    const [qualifier, owner, packageName] = /^([A-Z_][\w$#]*)\.([A-Z_][\w$#]*)\./i.exec(call) ?? [];
    if (qualifier === undefined || !builtinPackageRegistry.hasPackage(packageName)) return call;
    return owner.toUpperCase() === (mandatorilyAuditedPackageOwner(packageName) ?? 'SYS') ? call.slice(owner.length + 1) : call;
  }

  private routeBuiltinPackageCall(executor: OracleExecutor, writtenCall: string, output: DbmsOutputBuffer, callingUnit: string | null, assignOutput: PackageOutputAssignment): boolean {
    const call = this.withoutPackageOwner(writtenCall);
    const upper = call.toUpperCase();
    const noVars = new Map<string, { type: string; value: import('../engine/storage/BaseStorage').CellValue }>();
    const packageName = /^([A-Z_][A-Z0-9_$#]*)\./.exec(upper)?.[1];
    if (packageName !== undefined && builtinPackageRegistry.hasPackage(packageName)) {
      this.invokeBuiltinPackage(executor, call, noVars, output, callingUnit, assignOutput);
      return true;
    }
    if (upper.startsWith('DBMS_MACADM.')) { this.executeDbmsMacadmCall(call); return true; }
    if (
      upper.startsWith('DBMS_LOB.')
      || upper.startsWith('DBMS_FLASHBACK.')
      || upper.startsWith('DBMS_SPACE.')
      || upper.startsWith('DBMS_LOCK.')
      || upper.startsWith('DBMS_UTILITY.')
    ) {
      return true;
    }
    return false;
  }

  /**
   * Get active connections info (for V$SESSION).
   */
  getConnections(): ConnectionInfo[] {
    return Array.from(this.connections.values());
  }

  /**
   * Get the SID/service name for display.
   */
  getSid(): string {
    return this.instance.config.sid;
  }

  getServiceName(): string {
    return this.instance.config.serviceName;
  }

  // ═══════════════════════════════════════════════════════════════════
  // Stored PL/SQL Units (Procedures, Functions)
  // ═══════════════════════════════════════════════════════════════════

  /**
   * Parse a CREATE [OR REPLACE] TYPE and register it in the
   * TypeRegistry. Accepts:
   *   - CREATE TYPE owner.name AS OBJECT (col type, …)
   *   - CREATE TYPE owner.name AS [VARRAY(n) | TABLE] OF elem_type
   *
   * The form is intentionally narrow: enough to surface the type in
   * DBA_TYPES / DBA_TYPE_ATTRS / DBA_COLL_TYPES; PL/SQL bodies are
   * accepted but ignored (simulator does not run them).
   */
  execAlterTableStorage(schema: string, table: string, action: import('./SqlCommandHost').AlterTableStorageAction): ResultSet {
    const owner = schema.toUpperCase();
    const tbl = table.toUpperCase();
    switch (action.action) {
      case 'FLASHBACK_ARCHIVE':
        if (this.instance.flashbackArchive.enableTable(owner, tbl, action.archive) === null && action.archive === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_55608);
        break;
      case 'NO_FLASHBACK_ARCHIVE':
        this.instance.flashbackArchive.disableTable(owner, tbl);
        break;
      case 'INMEMORY': {
        const meta = this.storage.getTableMeta(owner, tbl);
        if (meta) {
          const sz = Math.max(8388608, (meta.rowCount || 100) * 200);
          this.instance.inMemory.addSegment(new InMemorySegment({
            owner, segmentName: tbl, tablespaceName: meta.tablespace ?? 'USERS', inmemorySize: sz,
            inmemoryPriority: 'MEDIUM', inmemoryCompression: 'MEMCOMPRESS FOR QUERY LOW',
          }));
        }
        break;
      }
      case 'NO_INMEMORY':
        this.instance.inMemory.removeSegment(owner, tbl);
        break;
    }
    return emptyResult('Table altered.');
  }

  private plsqlUserType(name: string, currentSchema: string): UserType | undefined {
    const types = this.instance.types;
    return findUserType(types, name, currentSchema) ?? (name.includes('.') ? undefined : findUserType(types, name, 'PUBLIC') ?? findUserType(types, name, 'SYS'));
  }

  private dropType(executor: OracleExecutor, sql: string): ResultSet {
    const match = sql.match(/^DROP\s+TYPE\s+(?:"?([\w$#\uE000-\uEFFF]+)"?\s*\.\s*)?"?([\w$#\uE000-\uEFFF]+)"?(\s+FORCE|\s+VALIDATE)?/i);
    if (!match) return emptyResult(ORACLE_ERRORS.ORA_00900);
    refuseTrailingWord(sql, match[0].length);
    const owner = (match[1] ?? executor.getContext().currentSchema).toUpperCase();
    const name = match[2].toUpperCase();
    executor.requireObjectChange(owner, name, 'DROP ANY TYPE');
    if (!this.instance.types.getObjectTypes().some(t => t.owner === owner && t.typeName === name && !t.predefined)) {
      throw oracleFailure(ORACLE_ERRORS.ORA_04043, name);
    }
    const force = /FORCE|VALIDATE/i.test(match[3] ?? '');
    const type = { owner, typeName: name };
    if (!force && (dependentTypes(this.instance.types, type).length > 0 || dependentTables(this.instance.types, this.storage, type).length > 0)) throw oracleFailure(ORACLE_ERRORS.ORA_02303);
    this.catalog.invalidateDependentsOf(owner, name);
    forgetType(this.instance.types, this.storage, type);
    return emptyResult('Type dropped.');
  }

  private readonly compilingTypes = new Set<string>();

  private requireReplaceableType(stmt: CreateTypeStatement, type: TypeName): void {
    const { types } = this.instance;
    const exists = types.getObjectTypes().some(candidate => candidate.owner === type.owner && candidate.typeName === type.typeName && !candidate.predefined);
    if (!exists) {
      if (this.storage.tableExists(type.owner, type.typeName) || this.storage.getViewMeta(type.owner, type.typeName) !== undefined) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_00955);
      return;
    }
    const held = types.getObjectTypes().find(candidate => candidate.owner === type.owner && candidate.typeName === type.typeName);
    if (held?.forward === true && stmt.forward !== true) return;
    if (stmt.replace !== true) throw oracleFailureAt(stmt.nameOffset ?? 0, ORACLE_ERRORS.ORA_00955);
    const usedByTables = dependentTables(types, this.storage, type).length > 0;
    if (stmt.force === true && usedByTables) throw oracleFailure(ORACLE_ERRORS.ORA_22866);
    if (types.versionOf(type.owner, type.typeName) > 1 && (usedByTables || dependentTypes(types, type).length > 0)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22308);
    if (stmt.force !== true && (usedByTables || dependentTypes(types, type).length > 0)) throw oracleFailure(ORACLE_ERRORS.ORA_02303);
  }

  execCreateType(stmt: CreateTypeStatement, ctx: ExecutionContext): ResultSet {
    const owner = (stmt.schema ?? ctx.currentSchema).toUpperCase();
    const name = stmt.name.toUpperCase();
    const written = (stmt as unknown as { sourceText?: string }).sourceText;
    this.requireReplaceableType(stmt, { owner, typeName: name });
    if (written !== undefined) this.instance.types.setSource(owner, name, this.withEdition(written.replace(/\s*\/\s*$/, '')));
    return emptyResult(this.compileType(stmt, written ?? '', { owner, typeName: name }) ? 'Type created.' : 'Warning: Type created with compilation errors.');
  }

  typeState(writtenName: string, schema: string): NamedTypeState {
    const { types } = this.instance;
    const typeName = writtenName.toUpperCase();
    const bare = typeName.slice(typeName.lastIndexOf('.') + 1);
    const owner = typeName.includes('.') ? typeName.slice(0, typeName.indexOf('.')) : schema.toUpperCase();
    if (NATIVE_COLUMN_TYPES.has(bare) || PLSQL_ONLY_TYPES.has(bare) || this.plsqlUserType(typeName, schema) !== undefined) return 'known';
    const held = types.getObjectTypes().find(type => type.owner === owner && type.typeName === bare);
    if (held?.predefined === true || types.getObjectTypes().some(type => type.predefined && type.typeName === bare)) return 'known';
    if (held === undefined) return ODCI_COLLECTION_TYPES[bare] === undefined && this.storage.getSynonym('PUBLIC', bare) === undefined ? 'unknown' : 'known';
    if (held.forward === true) return 'forward';
    if (this.compilingTypes.has(`${owner}.${bare}`)) return 'invalid';
    return this.recompileType({ owner, typeName: bare }) ? 'known' : 'invalid';
  }

  private compileType(stmt: CreateTypeStatement, sql: string, { owner, typeName }: TypeName): boolean {
    const { types } = this.instance;
    const key = `${owner}.${typeName}`;
    this.compilingTypes.add(key);
    try {
      const errors = typeCompilationErrors(stmt, sql, owner, written => this.typeState(written, owner));
      this.catalog.noteCompiled(owner, typeName, 'TYPE');
      if (errors.length > 0) {
        types.addObjectType(owner, typeName, [], { incomplete: true });
        this.catalog.setCompilationErrors(owner, typeName, 'TYPE', errors);
        return false;
      }
    } finally {
      this.compilingTypes.delete(key);
    }
    this.catalog.clearCompilationErrors(owner, typeName, 'TYPE');
    if (stmt.form === 'collection') {
      types.addCollectionType(owner, typeName, {
        collType: stmt.collKind === 'TABLE' ? 'TABLE' : 'VARRAY', upperBound: stmt.upperBound ?? null, elemTypeName: (stmt.elemType ?? '').toUpperCase(), ...stmt.elemSize,
      });
    } else types.addObjectType(owner, typeName, stmt.attributes ?? [], { finalType: stmt.finalType ?? true, ...(stmt.forward === true ? { incomplete: true, forward: true } : {}) });
    return true;
  }

  recompileInvalidTypes(): void {
    for (const { owner, typeName, incomplete, forward } of [...this.instance.types.getObjectTypes()]) if (incomplete && forward !== true) this.recompileType({ owner, typeName });
  }

  private recompileType(type: TypeName): boolean {
    const written = this.instance.types.getSource(type.owner, type.typeName);
    if (written === undefined || this.instance.types.alterationsOf(type.owner, type.typeName).length > 0) return false;
    const sql = /^\s*create\b/i.test(written) ? written : `create ${written}`;
    const statement = new OracleParser().parse(new OracleLexer().tokenize(sql));
    return statement.type === 'CreateTypeStatement' && this.compileType(statement, sql, type);
  }

  /**
   * Parse a CREATE TABLE … ORGANIZATION EXTERNAL and register it in
   * the ExternalTableRegistry. Accepts a small but realistic subset:
   * the DEFAULT DIRECTORY, optional ACCESS PARAMETERS block, and the
   * LOCATION list.
   */
  private createExternalTable(executor: OracleExecutor, sql: string): ResultSet {
    const ctx = executor.getContext();
    const head = sql.match(/^CREATE\s+TABLE\s+(?:([\w$#\uE000-\uEFFF]+)\s*\.\s*)?([\w$#\uE000-\uEFFF]+)\b/i);
    if (!head) return emptyResult('ORA-00942: table or view does not exist');
    const owner = (head[1] ?? ctx.currentSchema).toUpperCase();
    const name = head[2].toUpperCase();
    const typeMatch = sql.match(/ORGANIZATION\s+EXTERNAL\s*\(\s*TYPE\s+(ORACLE_LOADER|ORACLE_DATAPUMP|ORACLE_HIVE|ORACLE_HDFS|ORACLE_BIGDATA)/i);
    const type = (typeMatch?.[1] ?? 'ORACLE_LOADER').toUpperCase() as 'ORACLE_LOADER';
    const defDir = sql.match(/DEFAULT\s+DIRECTORY\s+(\w+)/i);
    const accessParams = sql.match(/ACCESS\s+PARAMETERS\s*\(([\s\S]*?)\)\s*LOCATION/i);
    const locs = sql.match(/LOCATION\s*\(([^)]+)\)/i);
    if (defDir) this.requireVisibleDirectory(ctx.currentUser, defDir[1]);

    // Create the backing storage table by reusing the standard CREATE TABLE
    // path on just the column list (the prefix before ORGANIZATION EXTERNAL).
    // This is what makes `SELECT * FROM ext_table` resolve and type its
    // columns — no duplicated DDL/type logic. The external metadata below
    // turns it into a file-backed (read-on-query) table.
    const colList = extractBalancedParens(sql, head[0].length);
    if (colList) {
      const plain = `CREATE TABLE ${head[1] ? `${head[1]}.` : ''}${head[2]} ${colList}`;
      const stmts = new OracleParser().parseMultiple(this.lexer.tokenize(plain));
      if (stmts.length) executor.execute(stmts[0]);
    }

    this.instance.externalTables.registerTable({
      owner, tableName: name, typeName: type,
      defaultDirectoryName: defDir?.[1] ?? 'DATA_PUMP_DIR',
      accessParameters: accessParams?.[1].trim() ?? '',
    });
    if (locs) {
      for (const raw of locs[1].split(',')) {
        const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
        if (cleaned) this.instance.externalTables.addLocation(owner, name, cleaned);
      }
    }
    // Eager first load so the rows are queryable immediately; subsequent
    // SELECTs re-read the file (reloadExternalTable) for read-on-query
    // freshness.
    this.loadExternalTableData(owner, name);
    return emptyResult('Table created.');
  }

  /**
   * Re-read an external table's location file(s) from the host filesystem
   * (via the directory object) and replace the backing storage rows — the
   * read-on-query behaviour of a real ORACLE_LOADER external table. A
   * no-op for non-external tables, and tolerant of a missing directory or
   * file (the table simply reads as empty, like a real one whose file is
   * absent until queried with stricter settings).
   */
  reloadExternalTable(schema: string, table: string, requestingUser: string): void {
    if (this.instance.externalTables.isExternal(schema, table)) {
      this.loadExternalTableData(schema.toUpperCase(), table.toUpperCase(), requestingUser);
    }
  }

  private loadExternalTableData(owner: string, name: string, requestingUser?: string): void {
    const meta = this.instance.externalTables.getTables()
      .find(t => t.owner === owner && t.tableName === name);
    const tableMeta = this.storage.getTableMeta(owner, name);
    if (!meta || !tableMeta) return;
    const locations = this.instance.externalTables.getLocations()
      .filter(l => l.owner === owner && l.tableName === name);
    const { terminator, skip, enclosure } = parseExternalAccessParameters(meta.accessParameters);

    const rows: import('../engine/storage/BaseStorage').CellValue[][] = [];
    for (const loc of locations) {
      if (requestingUser) this.requireVisibleDirectory(requestingUser, loc.directoryName);
      if (requestingUser && !this.canAccessDirectory(requestingUser, loc.directoryName, 'READ')) {
        throw new OracleError(29913,
          'error in executing ODCIEXTTABLEOPEN callout\nORA-29289: directory access denied');
      }
      const dir = this.catalog.getDirectory(loc.directoryName);
      if (!dir) continue;
      const path = `${dir.path.replace(/\/+$/, '')}/${loc.location}`;
      const content = this.instance.readDeviceFile(path);
      if (content === null) continue;
      const lines = content.split('\n');
      for (let i = skip; i < lines.length; i++) {
        const line = lines[i];
        // A trailing newline yields a final empty line that is not a record.
        if (line === '' && i === lines.length - 1) continue;
        rows.push(splitExternalRecord(line, terminator, enclosure)
          .map((field, idx) => coerceExternalField(field, tableMeta.columns[idx]?.dataType.baseType)));
      }
    }
    this.storage.deleteRows(owner, name, () => true);
    if (rows.length) this.storage.insertRows(owner, name, rows);
  }

  namesStoredUnit(schema: string, name: string): boolean {
    return this.storedUnits.has(`${schema}.${name}`);
  }

  private requireFreeUnitName(executor: OracleExecutor, sql: string, schema: string, name: string, type: string): void {
    refusePrivatePrefix(this.instance, name);
    const header = /^CREATE\s+(OR\s+REPLACE\s+)?(?:PACKAGE\s+BODY|\w+)\s+(?:"?[\w$#\uE000-\uEFFF]+"?\s*\.\s*)?/i.exec(sql);
    const existing = type === 'PACKAGE BODY' ? this.storedUnits.get(`${schema}.${name}.__BODY__`) : this.storedUnits.get(`${schema}.${name}`);
    if (existing !== undefined && existing.type === type) {
      if (header !== null && header[1] === undefined) throw oracleFailureAt(header[0].length, ORACLE_ERRORS.ORA_00955);
      return;
    }
    if (type !== 'PACKAGE BODY' && executor.schemaObjectNameUsed(schema, name)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_00955);
  }

  /** Parse and store a CREATE [OR REPLACE] PROCEDURE */
  private createStoredProcedure(executor: OracleExecutor, sql: string): ResultSet {
    // Accept `schema.name` as well as bare `name`. The qualified form
    // takes precedence over the connected schema (real Oracle behaviour).
    const match = sql.match(/^CREATE\s+(OR\s+REPLACE\s+)?PROCEDURE\s+(?:([\w$#\uE000-\uEFFF]+)\s*\.\s*)?([\w$#\uE000-\uEFFF]+)\s*(?:\(([\s\S]*?)\))?\s*((?:AUTHID\s+(?:CURRENT_USER|DEFINER)\s*)?)(?:IS|AS)\s+([\s\S]+)$/i);
    if (!match) return emptyResult('ORA-24344: success with compilation error');

    const ctxSchema = executor.getContext().currentSchema ?? 'SYS';
    const schema = (match[2] ?? ctxSchema).toUpperCase();
    const name = match[3].toUpperCase();
    executor.requireCreatePrivilege(schema, 'CREATE PROCEDURE', 'CREATE ANY PROCEDURE');
    this.requireFreeUnitName(executor, sql, schema, name, 'PROCEDURE');
    const paramStr = match[4] || '';
    const body = match[6].trim();

    const parameters = this.parseParameters(paramStr);
    const key = `${schema}.${name}`;

    return this.storeCompiledUnit(key, {
      schema,
      name,
      type: 'PROCEDURE',
      parameters,
      authid: /CURRENT_USER/i.test(match[5]) ? 'CURRENT_USER' : 'DEFINER',
      body,
      sourceLines: this.unitSourceLines(sql),
      created: hostNowDate(),
      status: 'VALID',
    });
  }

  /**
   * Store a parsed PROCEDURE/FUNCTION after a real compilation pass: the
   * unit's PL/SQL source is parsed and ORA-24344/USER_ERRORS rows are
   * produced on failure, like real Oracle (SHOW ERRORS reads them back).
   */
  private storeCompiledUnit(key: string, unit: StoredPLSQLUnit): ResultSet {
    const compilation = this.compileUnit(unit);
    unit.status = compilation.ok ? 'VALID' : 'INVALID';
    this.storedUnits.set(key, unit);
    this.catalog.noteCompiled(unit.schema, unit.name, unit.type);
    if (compilation.ok) {
      this.catalog.clearCompilationErrors(unit.schema, unit.name, unit.type);
      const label = unit.type === 'FUNCTION' ? 'Function' : 'Procedure';
      return emptyResult(`${label} created.`);
    }
    this.catalog.setCompilationErrors(unit.schema, unit.name, unit.type, compilation.errors);
    const label = unit.type === 'FUNCTION' ? 'Function' : 'Procedure';
    return emptyResult(`Warning: ${label} created with compilation errors.`);
  }

  private storedUnitNames(): Set<string> {
    return new Set([...this.storedUnits.values()].map(u => u.name.toUpperCase()));
  }

  private compileUnit(unit: StoredPLSQLUnit, visiting: Set<StoredPLSQLUnit> = new Set()): ReturnType<typeof compileStoredUnit> {
    const invalid = this.invalidCallees(unit, visiting);
    const known = this.storedUnitNames();
    return compileStoredUnit(unit, unit.sourceLines, known, this.relationCheckFor(unit.schema), invalid);
  }

  private readonly bodiesBeingCompiled = new Set<StoredPLSQLUnit>();

  private invalidCallees(unit: StoredPLSQLUnit, visiting: Set<StoredPLSQLUnit>): Map<string, string> {
    visiting.add(unit);
    const callable = (candidate: StoredPLSQLUnit): boolean => candidate.type === 'PROCEDURE' || candidate.type === 'FUNCTION';
    for (const callee of this.storedUnits.values()) {
      if (callee === unit || visiting.has(callee) || callee.status !== 'INVALID' || !callable(callee)) continue;
      if (!new RegExp(`(?<![\\w.$#])${callee.name.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i').test(unit.body)) continue;
      const compilation = this.compileUnit(callee, visiting);
      callee.status = compilation.ok ? 'VALID' : 'INVALID';
      if (compilation.ok) this.catalog.clearCompilationErrors(callee.schema, callee.name, callee.type);
      else this.catalog.setCompilationErrors(callee.schema, callee.name, callee.type, compilation.errors);
    }
    const invalid = new Map<string, string>();
    for (const other of this.storedUnits.values()) {
      if (other !== unit && callable(other) && other.status === 'INVALID') invalid.set(other.name.toUpperCase(), `${other.schema}.${other.name}`);
    }
    return invalid;
  }

  private recompilePackageBody(body: StoredPLSQLUnit): readonly PlsqlCompilationError[] {
    const pkg = this.userPackages.get(`${body.schema}.${body.name}`);
    if (pkg === undefined || this.bodiesBeingCompiled.has(body)) return [];
    this.bodiesBeingCompiled.add(body);
    try {
      const compilation = compilePackageSection(body.body, body.sourceLines);
      const errors = compilation.ok === false ? compilation.errors : this.packageBodyErrors(pkg, compilation.section, body);
      body.status = errors.length === 0 ? 'VALID' : 'INVALID';
      if (compilation.ok && errors.length === 0) {
        this.catalog.clearCompilationErrors(body.schema, body.name, 'PACKAGE BODY');
        if (pkg.body === null) {
          pkg.body = compilation.section;
          pkg.versionWithoutBody = pkg.version;
          pkg.version += 1;
        }
      } else this.catalog.setCompilationErrors(body.schema, body.name, 'PACKAGE BODY', [...errors]);
      return errors;
    } finally {
      this.bodiesBeingCompiled.delete(body);
    }
  }

  private packageBodyErrors(pkg: UserPackage, section: PackageSection, body: StoredPLSQLUnit): PlsqlCompilationError[] {
    const conflicting = this.conflictingBodySubprograms(body.sourceLines.join('\n'), section.declarations);
    if (conflicting.length > 0) return conflicting;
    const undefinedSubprograms = this.specSubprogramsMissingFromBody(pkg.schema, pkg.name, pkg.spec.declarations, section.declarations);
    if (undefinedSubprograms.length > 0) return undefinedSubprograms;
    const invalidCalls = invalidCallErrors(body, body.sourceLines, this.invalidCallees(body, new Set()));
    return this.packageNameErrors(pkg.schema, { name: pkg.name, part: 'body', published: pkg.spec.declarations }, section, body, invalidCalls);
  }

  private viewUsesColumn(owner: string, name: string, column: string): boolean {
    const view = this.storage.getAllViews().find(candidate => candidate.schema.toUpperCase() === owner && candidate.name.toUpperCase() === name);
    if (view === undefined) return true;
    const word = new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${column.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i');
    return (view.columns ?? []).some(candidate => candidate.toUpperCase() === column) || word.test(view.queryText ?? '');
  }

  private invalidateDependents(schema: string, name: string, scope: DependentsScope = {}): void {
    const { column, viewsOnly = false, unitOwners, tableLevelUsers = false } = scope;
    const rows = dependencyRows({ catalog: this.catalog, storage: this.storage, types: this.instance.types });
    const frontier = [{ owner: schema, name }];
    const reached = new Set<string>();
    while (frontier.length > 0) {
      const target = frontier.pop()!;
      for (const row of rows) {
        if (row[3] !== target.owner || row[4] !== target.name) continue;
        if (unitOwners !== undefined && (row[2] === 'VIEW' || row[2] === 'SYNONYM')) continue;
        if ((row[2] === 'SYNONYM' || row[2] === 'VIEW') && tableLevelUsers) continue;
        if (row[2] === 'SYNONYM' && column !== undefined) continue;
        if (row[2] === 'VIEW' && column !== undefined && target.owner === schema && target.name === name && !this.viewUsesColumn(row[0]!, row[1]!, column)) continue;
        if (row[2] === 'VIEW' || row[2] === 'SYNONYM') {
          const marker = `${row[2]}.${row[0]}.${row[1]}`;
          if (reached.has(marker)) continue;
          reached.add(marker);
          this.catalog.markStale(row[2], row[0]!, row[1]!);
          frontier.push({ owner: row[0]!, name: row[1]! });
          continue;
        }
        if (viewsOnly) continue;
        const dependent = [...this.storedUnits.values()].find(u => u.schema === row[0] && u.name === row[1] && u.type === row[2]);
        if (dependent === undefined) continue;
        if (unitOwners !== undefined && !unitOwners.includes('PUBLIC') && !unitOwners.includes(dependent.schema)) continue;
        if (tableLevelUsers && target.owner === schema && target.name === name && !new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${name.replace(/[$#]/g, '\\$&')}\\s*%\\s*ROWTYPE|\\bSELECT\\s+\\*|\\bDELETE\\s+FROM\\s+(?:\\w+\\.)?${name.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i').test(dependent.body)) continue;
        if (column !== undefined && target.owner === schema && target.name === name && !new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${column.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i').test(dependent.body)) continue;
        const marker = `${dependent.schema}.${dependent.name}.${dependent.type}`;
        if (reached.has(marker)) continue;
        reached.add(marker);
        dependent.status = 'INVALID';
        frontier.push({ owner: dependent.schema, name: dependent.name });
      }
    }
  }

  private invalidPackageNamed(schema: string, name: string): string | null {
    const key = name.includes('.') ? name : this.storedUnits.has(`${schema}.${name}`) ? `${schema}.${name}` : `SYS.${name}`;
    const unit = this.storedUnits.get(key);
    return unit?.type === 'PACKAGE' && unit.status === 'INVALID' ? key : null;
  }

  private formalArguments(executor: OracleExecutor, schema: string, name: string, given: readonly { readonly name: string | null }[]): readonly FormalArgument[] | null {
    const parts = name.split('.');
    const member = parts[parts.length - 1];
    if (parts.length === 1) {
      return this.resolveStoredUnit(schema, name)?.parameters.map(parameter => ({
        name: parameter.name, mode: parameter.mode,
        type: { name: parameter.dataType, args: [], notNull: PREDEFINED_NOT_NULL_SUBTYPES.includes(parameter.dataType.trim().toUpperCase()) },
      })) ?? null;
    }
    const stored = this.resolvePackageHandle(executor, parts.slice(0, -1).join('.'));
    if (stored === undefined) return builtinPackageArguments(parts[parts.length - 2], member, given);
    const overloads = stored.declarations.filter(declaration => declaration.kind === 'subprogram' && declaration.name === member && declaration.block !== null);
    return overloads.length === 1 && overloads[0].kind === 'subprogram' ? overloads[0].params : null;
  }

  private returnTypeOf(executor: OracleExecutor, schema: string, name: string): string | null {
    const parts = name.split('.');
    const unit = this.resolveStoredUnit(schema, name);
    if (unit !== undefined) return unit.type === 'FUNCTION' ? unit.returnType ?? null : null;
    if (parts.length === 1) return null;
    const member = parts[parts.length - 1];
    const overloads = this.resolvePackageHandle(executor, parts.slice(0, -1).join('.'))?.declarations.filter(declaration => declaration.kind === 'subprogram' && declaration.name === member) ?? [];
    const types = new Set(overloads.map(declaration => (declaration.kind === 'subprogram' ? declaration.returnType?.name ?? null : null)));
    return types.size === 1 ? [...types][0] : null;
  }

  private relationCheckFor(schema: string, session: OracleExecutor | null = null): RelationCheck {
    const executor = session ?? this.executorWithoutSession(schema);
    return {
      sequenceExists: (qualifier, name) => executor.sequenceVisible(qualifier, name),
      functionUnknown: name => executor.isUnknownSqlFunction(name),
      namesCallable: name => this.hasStoredFunction(executor, name) || this.resolveStoredUnit(schema, name.toUpperCase()) !== undefined
        || this.resolvePackageHandle(executor, name.toUpperCase()) !== undefined || executor.userDefinedTypeNamed(name)
        || PUBLIC_SYS_TYPE_NAMES.has(name.toUpperCase()) || this.unitBehindSynonym(schema, name.toUpperCase()) !== undefined,
      packageLacks: (packageName, member) => {
        const stored = this.resolvePackageHandle(executor, packageName);
        if (stored !== undefined) return !stored.publicNames.has(member);
        return packageName === 'DBMS_SQL' && !DBMS_SQL_MEMBERS.has(member);
      },
      packageCallFault: (packageName, member, given, use) => (this.resolvePackageHandle(executor, packageName) === undefined ? builtinPackageCallFault(packageName, member, given, use) : null),
      callModes: (name, given) => this.formalArguments(executor, schema, name, given),
      returnType: name => this.returnTypeOf(executor, schema, name),
      objectAttributeCount: name => executor.objectAttributeCount(name),
      invalidPackage: name => this.invalidPackageNamed(schema, name),
      refusedPackage: name => {
        const parts = name.split('.');
        const qualified = parts[0] === 'SYS' && parts.length > 1;
        const packageName = qualified ? parts[1] : parts[0];
        const access = sysPackageAccess(packageName);
        if (access === null || parts.length < 2 || (!qualified && this.resolvePackageHandle(executor, packageName) !== undefined)) return null;
        if (!qualified && access.synonym === false && executor.getContext().currentSchema.toUpperCase() !== 'SYS') return parts.slice(0, 2).join('.');
        if (session === null ? executor.mayExecutePackageWithoutRoles(packageName) : session.mayExecutePackage(packageName)) return null;
        return qualified ? `SYS.${packageName}` : packageName;
      },
      namesQualifier: name => PUBLIC_PACKAGE_NAMES.has(name.toUpperCase()) || SYS_PACKAGE_NAMES.has(name.toUpperCase()) || name.toUpperCase() === 'STANDARD' || builtinPackageRegistry.hasPackage(name) || this.catalog.userExists(name),
      accessFailure: (qualifier, name, operation) => session === null
        ? executor.accessFailureWithoutRoles(qualifier, name, operation)
        : session.accessFailure(qualifier, name, operation),
      ...(session === null ? { isPrivateToSession: (qualifier: string | null, name: string) => isPrivateTable(this.storage.getTableMeta(qualifier ?? schema, name)) } : {}),
      exists: (qualifier, name) => relationVisible(this.storage, this.catalog, schema, qualifier, name),
      columns: (qualifier, name) => tableColumnNames(this.storage, this.catalog, schema, qualifier, name),
    };
  }


  /** Parse and store a CREATE [OR REPLACE] FUNCTION */
  private createStoredFunction(executor: OracleExecutor, sql: string): ResultSet {
    const match = sql.match(/^CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+(?:([\w$#\uE000-\uEFFF]+)\s*\.\s*)?([\w$#\uE000-\uEFFF]+)\s*(?:\(([\s\S]*?)\))?\s*RETURN\s+([\w$#.\uE000-\uEFFF]+(?:%(?:ROW)?TYPE)?(?:\([^)]*\))?)\s*((?:(?:DETERMINISTIC|PIPELINED|RESULT_CACHE|PARALLEL_ENABLE(?:\s*\([^)]*\))?|AUTHID\s+(?:CURRENT_USER|DEFINER))\s*)*)(?:IS|AS)\s+([\s\S]+)$/i);
    if (!match) return emptyResult('ORA-24344: success with compilation error');

    const ctxSchema = executor.getContext().currentSchema ?? 'SYS';
    const schema = (match[2] ?? ctxSchema).toUpperCase();
    const name = match[3].toUpperCase();
    executor.requireCreatePrivilege(schema, 'CREATE PROCEDURE', 'CREATE ANY PROCEDURE');
    this.requireFreeUnitName(executor, sql, schema, name, 'FUNCTION');
    const paramStr = match[4] || '';
    const returnType = match[5].toUpperCase();
    const attributes = match[6].toUpperCase();
    const body = match[7].trim();

    const parameters = this.parseParameters(paramStr);
    const key = `${schema}.${name}`;

    return this.storeCompiledUnit(key, {
      schema,
      name,
      type: 'FUNCTION',
      parameters,
      returnType,
      authid: attributes.includes('CURRENT_USER') ? 'CURRENT_USER' : 'DEFINER',
      deterministic: attributes.includes('DETERMINISTIC'),
      pipelined: attributes.includes('PIPELINED'),
      parallelEnable: attributes.includes('PARALLEL_ENABLE'),
      resultCache: attributes.includes('RESULT_CACHE'),
      body,
      sourceLines: this.unitSourceLines(sql),
      created: hostNowDate(),
      status: 'VALID',
    });
  }

  /** Parse parameter list like "p_id IN NUMBER, p_name IN VARCHAR2 DEFAULT 'X'" */
  private quotedUnitHeader: { readonly plain: string; readonly quoted: string } | null = null;

  private noneditionableUnit = false;

  private withEdition(sql: string): string {
    return this.noneditionableUnit ? sql.replace(/^(\s*CREATE\s+(?:OR\s+REPLACE\s+)?)/i, '$1NONEDITIONABLE ') : sql;
  }

  private unitSourceLines(sql: string): string[] {
    const header = this.quotedUnitHeader;
    return this.withEdition(header !== null && sql.startsWith(header.plain) ? header.quoted + sql.slice(header.plain.length) : sql).split('\n');
  }

  private noteUnitHeader(exact: string): void {
    const quoted = QUOTED_CODE_UNIT_NAME.exec(exact.trim())?.[0] ?? null;
    this.quotedUnitHeader = quoted === null ? null : { plain: withPlainUnitHeader(quoted), quoted };
  }

  private parseParameters(paramStr: string): StoredPLSQLUnit['parameters'] {
    if (!paramStr.trim()) return [];
    const params: StoredPLSQLUnit['parameters'] = [];
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const ch of paramStr) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { parts.push(current); current = ''; } else current += ch;
    }
    parts.push(current);
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const m = trimmed.match(/^"?([\w$#\uE000-\uEFFF]+)"?\s+(?:(IN\s+OUT|OUT|IN)\s+)?(?:NOCOPY\s+)?([\s\S]+?)\s*(?:(?:\bDEFAULT\b|:=)\s*([\s\S]+))?$/i);
      if (m) {
        params.push({
          name: m[1].toUpperCase(),
          mode: (m[2]?.toUpperCase().replace(/\s+/g, ' ') || 'IN') as 'IN' | 'OUT' | 'IN OUT',
          dataType: m[3].toUpperCase(),
          defaultValue: m[4]?.trim(),
        });
      }
    }
    return params;
  }

  private literalOutActual(unit: StoredPLSQLUnit, args: string, binds: ReadonlyMap<string, unknown> | null): string | null {
    const actuals: string[] = [];
    let depth = 0;
    let quoted = false;
    let current = '';
    for (const ch of args) {
      if (ch === "'") quoted = !quoted;
      if (!quoted && ch === '(') depth++;
      if (!quoted && ch === ')') depth--;
      if (!quoted && depth === 0 && ch === ',') { actuals.push(current.trim()); current = ''; } else current += ch;
    }
    if (current.trim() !== '') actuals.push(current.trim());
    const offending = unit.parameters.findIndex((parameter, index) => parameter.mode !== 'IN' && index < actuals.length && !actuals[index].startsWith(':') && !(binds?.has(actuals[index]) || binds?.has(actuals[index].toUpperCase())));
    return offending < 0 ? null : actuals[offending];
  }

  private executeCall(executor: OracleExecutor, sql: string): ResultSet {
    const match = /^CALL\s+([\w$#\uE000-\uEFFF]+(?:\.[\w$#\uE000-\uEFFF]+){0,2})\s*(?:\(([\s\S]*)\))?\s*(?:INTO\s+(:?[\w$#\uE000-\uEFFF]+))?\s*$/i.exec(sql);
    const notRoutine = (offset?: number): never => { throw new OracleError(6576, 'not a valid function or procedure name', offset); };
    const argumentNamed = (wanted: string): number => sql.search(new RegExp(`(?<=\\([\\s\\S]*)(?<![\\w$#.:'"])${wanted.replace(/[$]/g, '\\$&')}(?![\\w$#])`, 'i'));
    if (!match) return notRoutine();
    const name = match[1].toUpperCase();
    const hasParentheses = /\(/.test(sql.slice(match[0].indexOf(match[1]) + match[1].length).trimStart().charAt(0));
    if (!hasParentheses) return notRoutine();
    const schema = (executor.getContext().currentSchema || 'SYS').toUpperCase();
    const unit = this.resolveStoredUnit(schema, name);
    const isFunction = unit?.type === 'FUNCTION';
    const into = match[3];
    if (unit && (unit.type !== 'FUNCTION' && unit.type !== 'PROCEDURE')) return notRoutine();
    if (isFunction !== (into !== undefined) && unit) return notRoutine();
    const args = (match[2] ?? '').trim();
    const literal = unit ? this.literalOutActual(unit, args, executor.sqlplusBinds) : null;
    if (literal !== null) {
      if (/^NULL$/i.test(literal)) {
        const wrong = oracleError(ORACLE_ERRORS.ORA_06553, name.split('.').pop());
        throw new OracleError(6553, `${wrong.slice('ORA-06553: '.length)}\n${wrong}`);
      }
      if (/^[A-Za-z][\w$#]*$/.test(literal) && !PSEUDO_NAMES.has(literal.toUpperCase()) && !this.hasStoredFunction(executor, literal)) return notRoutine(argumentNamed(literal));
      throw new OracleError(6577, 'output parameter not a bind variable');
    }
    const block = into ? `BEGIN ${into} := ${name}(${args}); END;` : `BEGIN ${name}(${args}); END;`;
    const outcome = this.executePLSQL(executor, block);
    const text = outcome.message ?? '';
    if (/PLS-00306/.test(text)) throw new OracleError(6553, `PLS-306: wrong number or types of arguments in call to '${name.split('.').pop()}'`);
    if (/PLS-00905/.test(text)) {
      const invalid = oracleError(ORACLE_ERRORS.ORA_06575, name.split('.').pop());
      throw new OracleError(oracleErrorCode(invalid), invalid.replace(/^ORA-\d+: /, ''), sql.search(/\S/) + sql.trimStart().slice(4).search(/\S/) + 4);
    }
    const undeclaredArgument = /PLS-00201: identifier '([\w$#]+)' must be declared/.exec(text);
    const argumentAt = undeclaredArgument === null || undeclaredArgument[1] === name ? -1 : argumentNamed(undeclaredArgument[1]);
    if (/PLS-00(?:201|221|302)/.test(text)) return notRoutine(argumentAt < 0 ? undefined : argumentAt);
    if (/^(?:ORA|PLS)-\d+/.test(text) && !text.endsWith('PL/SQL procedure successfully completed.')) {
      const code = /^ORA-(\d+): ?([\s\S]*?)(?:\nORA-06512[\s\S]*)?$/.exec(text);
      if (code) throw new OracleError(Number(code[1]), code[2]);
      return outcome;
    }
    const { serverOutputLines } = outcome;
    return { ...emptyResult(text.replace(/PL\/SQL procedure successfully completed\.$/, 'Call completed.')), ...(serverOutputLines === undefined ? {} : { serverOutputLines }) };
  }

  /** Execute EXEC[UTE] procedure_name(args) */
  private executeProcedureCall(executor: OracleExecutor, sql: string): ResultSet {
    const cleaned = sql.replace(/^EXEC(?:UTE)?\s+/i, '').trim();

    const nameMatch = cleaned.match(/^(\w+(?:\.\w+){0,2})\s*(?:\(|;|$)/);
    if (nameMatch) {
      const schema = (executor.getContext().currentSchema || 'SYS').toUpperCase();
      const called = this.resolveStoredUnit(schema, nameMatch[1]);
      if (called?.type !== 'FUNCTION' && called !== undefined && called.status !== 'INVALID') {
        return this.callStoredUnit(executor, cleaned);
      }
    }

    return this.executePLSQL(executor, anonymousBlockOfExecute(sql) ?? `BEGIN ${cleaned}; END;`);
  }

  private tryExecuteProcedureCall(executor: OracleExecutor, sql: string): ResultSet | null {
    const match = sql.match(/^(\w+(?:\.\w+){0,2})\s*\(([\s\S]*)\)\s*$/);
    if (!match) return null;
    const schema = (executor.getContext().currentSchema || 'SYS').toUpperCase();
    if (!this.resolveStoredUnit(schema, match[1])) return null;
    return this.callStoredUnit(executor, sql);
  }

  private resolveStoredUnit(currentSchema: string, qualifiedName: string): StoredPLSQLUnit | undefined {
    const parts = qualifiedName.toUpperCase().split('.');

    if (parts.length === 1) {
      const [name] = parts;
      return this.storedUnits.get(`${currentSchema}.${name}`) ?? this.storedUnits.get(`SYS.${name}`);
    }

    // SCHEMA.UNIT — package members are not stored as standalone units;
    // they resolve through the package runtime (resolvePackageHandle).
    if (parts.length === 2) {
      const [a, b] = parts;
      return this.storedUnits.get(`${a}.${b}`);
    }

    return undefined;
  }

  private callStoredUnit(executor: OracleExecutor, callExpr: string): ResultSet {
    const match = callExpr.match(/^(\w+(?:\.\w+){0,2})(?:\s*\(([\s\S]*)\))?\s*$/);
    if (!match) return emptyResult(ORACLE_ERRORS.ORA_00900);

    const name = match[1].toUpperCase();
    const argsStr = match[2] || '';
    const schema = (executor.getContext().currentSchema || 'SYS').toUpperCase();

    const unit = this.resolveStoredUnit(schema, name);
    if (!unit) return emptyResult(`${ORACLE_ERRORS.ORA_00900}\nPLS-00201: identifier '${name}' must be declared`);

    if (!this.mayExecute(executor, unit.schema, unit.name.split('.')[0])) {
      return emptyResult(`${ORACLE_ERRORS.ORA_00900}\nPLS-00201: identifier '${name}' must be declared`);
    }

    return this.executePLSQL(executor, `BEGIN ${name}${argsStr === '' && !/\(/.test(callExpr) ? '' : `(${argsStr})`}; END;`);
  }

  private mayExecute(executor: OracleExecutor, owner: string, objectName: string): boolean {
    const ctx = executor.getContext();
    const currentUser = (ctx?.currentUser || ctx?.currentSchema || 'SYS').toUpperCase();
    if (currentUser === 'SYS' || currentUser === owner) return true;
    const engine = this.catalog.getSecurityEngine?.();
    return !!engine && (
      engine.privileges.isDba(currentUser)
      || engine.privileges.hasSystemPrivilege(currentUser, 'EXECUTE ANY PROCEDURE')
      || engine.privileges.hasObjectPrivilege(currentUser, 'EXECUTE', owner, objectName)
    );
  }

  /** DROP PROCEDURE/FUNCTION/PACKAGE BODY */
  private dropStoredUnit(_executor: OracleExecutor, sql: string, type: 'PROCEDURE' | 'FUNCTION' | 'PACKAGE BODY'): ResultSet {
    const match = sql.match(/^DROP\s+(?:PROCEDURE|FUNCTION|PACKAGE\s+BODY)\s+(?:([\w$#\uE000-\uEFFF]+)\s*\.\s*)?([\w$#\uE000-\uEFFF]+)/i);
    if (!match) return emptyResult(ORACLE_ERRORS.ORA_00900);
    refuseTrailingWord(sql, match[0].length);

    const ctxSchema = _executor.getContext().currentSchema ?? 'SYS';
    const schema = (match[1] ?? ctxSchema).toUpperCase();
    const name = match[2].toUpperCase();
    _executor.requireObjectChange(schema, name, 'DROP ANY PROCEDURE');

    if (type === 'PACKAGE BODY') {
      const bodyKey = `${schema}.${name}.__BODY__`;
      if (!this.storedUnits.has(bodyKey)) {
        throw oracleFailure(ORACLE_ERRORS.ORA_04043, name);
      }
      this.invalidateDependents(schema, name);
      this.storedUnits.delete(bodyKey);
      this.catalog.clearCompilationErrors(schema, name, 'PACKAGE BODY');
      const pkg = this.userPackages.get(`${schema}.${name}`);
      if (pkg) {
        pkg.body = null;
        pkg.version += 1; // session state built on this body is now stale
      }
      return emptyResult('Package body dropped.');
    }

    const key = `${schema}.${name}`;
    if (this.storedUnits.get(key)?.type !== type) {
      throw oracleFailure(ORACLE_ERRORS.ORA_04043, name);
    }
    this.invalidateDependents(schema, name);
    this.storedUnits.delete(key);
    this.catalog.clearCompilationErrors(schema, name, type);
    const typeLabel = type === 'PROCEDURE' ? 'Procedure' : 'Function';
    return emptyResult(`${typeLabel} dropped.`);
  }

  private dropUnitsOfSchema(schema: string): void {
    const prefix = `${schema}.`;
    for (const key of [...this.storedUnits.keys()]) if (key.startsWith(prefix)) this.storedUnits.delete(key);
    for (const key of [...this.userPackages.keys()]) if (key.startsWith(prefix)) this.userPackages.delete(key);
  }

  /** Get all stored PL/SQL units (for DBA_SOURCE, DBA_PROCEDURES, DBA_OBJECTS) */
  getStoredUnits(): StoredPLSQLUnit[] {
    return Array.from(this.storedUnits.values());
  }

  /** Get a specific stored unit by name */
  getStoredUnit(schema: string, name: string): StoredPLSQLUnit | undefined {
    return this.storedUnits.get(`${schema}.${name}`);
  }

  // ═══════════════════════════════════════════════════════════════════
  // PL/SQL Packages
  // ═══════════════════════════════════════════════════════════════════

  /** Compile and store a CREATE [OR REPLACE] PACKAGE (specification) */
  private createPackageSpec(executor: OracleExecutor, sql: string): ResultSet {
    const match = sql.match(/^CREATE\s+(OR\s+REPLACE\s+)?PACKAGE\s+(?:([\w$#\uE000-\uEFFF]+)\s*\.\s*)?([\w$#\uE000-\uEFFF]+)\s+(?:IS|AS)\s+([\s\S]+)$/i);
    if (!match) return emptyResult('ORA-24344: success with compilation error');

    const ctxSchema = executor.getContext().currentSchema ?? 'SYS';
    const schema = (match[2] ?? ctxSchema).toUpperCase();
    const name = match[3].toUpperCase();
    executor.requireCreatePrivilege(schema, 'CREATE PROCEDURE', 'CREATE ANY PROCEDURE');
    this.requireFreeUnitName(executor, sql, schema, name, 'PACKAGE');
    const source = match[4].trim();
    const key = `${schema}.${name}`;

    const sourceLines = this.unitSourceLines(sql);
    const badBinds = badBindErrors(sourceLines);
    const compilation = badBinds.length > 0 ? { ok: false as const, errors: badBinds } : compilePackageSection(source, sourceLines);
    const undeclared = compilation.ok ? this.packageNameErrors(schema, { name, part: 'specification', published: [] }, compilation.section, { body: source, sourceLines }) : [];
    this.catalog.noteCompiled(schema, name, 'PACKAGE');
    this.storedUnits.set(key, {
      schema, name, type: 'PACKAGE', parameters: [],
      body: source, sourceLines: this.unitSourceLines(sql),
      created: hostNowDate(), status: compilation.ok && undeclared.length === 0 ? 'VALID' : 'INVALID',
    });

    if (compilation.ok && undeclared.length > 0) {
      this.catalog.setCompilationErrors(schema, name, 'PACKAGE', undeclared);
      return emptyResult('Warning: Package created with compilation errors.');
    }
    if (compilation.ok === false) {
      this.catalog.setCompilationErrors(schema, name, 'PACKAGE', compilation.errors);
      return emptyResult('Warning: Package created with compilation errors.');
    }
    this.catalog.clearCompilationErrors(schema, name, 'PACKAGE');

    // Redefining the spec discards session state (version bump) but keeps
    // an existing body — real Oracle marks it invalid and recompiles it
    // on next use; here the body source stays valid as compiled.
    const existing = this.userPackages.get(key);
    this.userPackages.set(key, {
      schema, name,
      version: (existing?.version ?? 0) + 1,
      spec: compilation.section,
      body: existing?.body ?? null,
      publicNames: declarationNames(compilation.section.declarations),
    });
    return emptyResult('Package created.');
  }

  private packageNameErrors(schema: string, own: OwnPackage, section: PackageSection, unit: { readonly body: string; readonly sourceLines: readonly string[] }, invalidCalls: readonly PlsqlCompilationError[] = []): PlsqlCompilationError[] {
    return packageNameErrors(section, unit.body, unit.sourceLines, own, this.storedUnitNames(), this.relationCheckFor(schema), invalidCalls);
  }

  private conflictingBodySubprograms(sql: string, declarations: Declaration[]): { line: number; position: number; text: string }[] {
    const lines = sql.split('\n');
    const packageOffset = Math.max(0, lines[0].search(/\bpackage\b/i));
    const seen = new Map<string, { line: number; occurrences: number }>();
    const errors: { line: number; position: number; text: string }[] = [];
    for (const declaration of declarations) {
      if (declaration.kind !== 'subprogram' || declaration.block === null) continue;
      const signature = `${declaration.name.toUpperCase()}(${declaration.params.map(p => `${p.mode}:${p.type.name.toUpperCase()}`).join(',')})`;
      const pattern = new RegExp(`\\b(?:procedure|function)\\s+${declaration.name}\\b`, 'gi');
      const previous = seen.get(signature);
      const located: { line: number; position: number }[] = [];
      lines.forEach((text, line) => { for (const found of text.matchAll(pattern)) located.push({ line: line + 1, position: found.index + 1 - (line === 0 ? packageOffset : 0) }); });
      if (previous === undefined) { seen.set(signature, { line: located[0]?.line ?? 1, occurrences: 1 }); continue; }
      const duplicate = located[previous.occurrences];
      previous.occurrences += 1;
      if (duplicate === undefined) continue;
      errors.push({ ...duplicate, text: 'PL/SQL: Item ignored' }, { ...duplicate, text: `PLS-00305: previous use of '${declaration.name.toUpperCase()}' (at line ${previous.line}) conflicts with this use` });
    }
    return errors;
  }

  private specSubprogramsMissingFromBody(schema: string, pkgName: string, specDeclarations: Declaration[], bodyDeclarations: Declaration[]): { line: number; position: number; text: string }[] {
    const signatureOf = (d: Extract<Declaration, { kind: 'subprogram' }>): string => {
      const typeText = (type: { name: string; args: number[] }): string => `${type.name.toUpperCase()}`;
      return `${d.name.toUpperCase()}(${d.params.map(p => `${p.name.toUpperCase()}:${p.mode}:${typeText(p.type)}`).join(',')})${d.returnType === null ? '' : `>${typeText(d.returnType)}`}`;
    };
    const defined = new Set(bodyDeclarations.flatMap(d => (d.kind === 'subprogram' && d.block !== null ? [signatureOf(d)] : [])));
    const specLines = this.storedUnits.get(`${schema}.${pkgName}`)?.sourceLines ?? [];
    const errors: { line: number; position: number; text: string }[] = [];
    for (const declaration of specDeclarations) {
      if (declaration.kind !== 'subprogram' || defined.has(signatureOf(declaration))) continue;
      const pattern = new RegExp(`\\b(?:procedure|function)\\s+(${declaration.name})\\b`, 'i');
      for (let line = 0; line < specLines.length; line++) {
        const found = pattern.exec(specLines[line]);
        if (found === null) continue;
        errors.push({ line: line + 1, position: found.index + found[0].length - found[1].length + 1 - (line === 0 ? Math.max(0, specLines[0].search(/\bpackage\b/i)) : 0), text: `PLS-00323: subprogram or cursor '${declaration.name.toUpperCase()}' is declared in a package specification and must be defined in the package body` });
        break;
      }
    }
    return errors;
  }

  /** Compile and store a CREATE [OR REPLACE] PACKAGE BODY */
  private createPackageBody(executor: OracleExecutor, sql: string): ResultSet {
    const match = sql.match(/^CREATE\s+(OR\s+REPLACE\s+)?PACKAGE\s+BODY\s+(?:([\w$#\uE000-\uEFFF]+)\s*\.\s*)?([\w$#\uE000-\uEFFF]+)\s+(?:IS|AS)\s+([\s\S]+)$/i);
    if (!match) return emptyResult('ORA-24344: success with compilation error');

    const ctxSchema = executor.getContext().currentSchema ?? 'SYS';
    const schema = (match[2] ?? ctxSchema).toUpperCase();
    const pkgName = match[3].toUpperCase();
    executor.requireCreatePrivilege(schema, 'CREATE PROCEDURE', 'CREATE ANY PROCEDURE');
    this.requireFreeUnitName(executor, sql, schema, pkgName, 'PACKAGE BODY');
    const source = match[4].trim();
    const key = `${schema}.${pkgName}`;
    const bodyUnitKey = `${schema}.${pkgName}.__BODY__`;

    const pkg = this.userPackages.get(key);
    this.catalog.noteCompiled(schema, pkgName, 'PACKAGE BODY');

    const fail = (errors: { line: number; position: number; text: string }[]): ResultSet => {
      this.storedUnits.set(bodyUnitKey, {
        schema, name: pkgName, type: 'PACKAGE BODY', parameters: [],
        body: source, sourceLines: this.unitSourceLines(sql),
        created: hostNowDate(), status: 'INVALID',
      });
      this.catalog.setCompilationErrors(schema, pkgName, 'PACKAGE BODY', errors);
      return emptyResult('Warning: Package Body created with compilation errors.');
    };

    const sourceLines = this.unitSourceLines(sql);
    const invalidSpecification = this.invalidPackageNamed(schema, key);
    if (!pkg || invalidSpecification !== null) return fail(missingSpecificationErrors(pkgName, invalidSpecification, sourceLines));

    const badBinds = badBindErrors(sourceLines);
    if (badBinds.length > 0) return fail(badBinds);
    const compilation = compilePackageSection(source, sourceLines);
    if (compilation.ok === false) return fail(compilation.errors);

    const unresolved = this.packageBodyErrors(pkg, compilation.section, {
      schema, name: pkgName, type: 'PACKAGE BODY', parameters: [], body: source, sourceLines, created: hostNowDate(), status: 'INVALID',
    });
    if (unresolved.length > 0) return fail(unresolved);

    this.storedUnits.set(bodyUnitKey, {
      schema, name: pkgName, type: 'PACKAGE BODY', parameters: [],
      body: source, sourceLines: this.unitSourceLines(sql),
      created: hostNowDate(), status: 'VALID',
    });
    this.catalog.clearCompilationErrors(schema, pkgName, 'PACKAGE BODY');
    pkg.body = compilation.section;
    pkg.version += 1; // discard any session state built on the old body
    return emptyResult('Package body created.');
  }

  /** DROP PACKAGE — drops spec and body */
  private dropPackage(_executor: OracleExecutor, sql: string): ResultSet {
    const match = sql.match(/^DROP\s+PACKAGE\s+(?:([\w$#\uE000-\uEFFF]+)\s*\.\s*)?([\w$#\uE000-\uEFFF]+)/i);
    if (!match) return emptyResult(ORACLE_ERRORS.ORA_00900);
    refuseTrailingWord(sql, match[0].length);

    const ctxSchema = _executor.getContext().currentSchema || 'SYS';
    const schema = (match[1] ?? ctxSchema).toUpperCase();
    const name = match[2].toUpperCase();
    _executor.requireObjectChange(schema, name, 'DROP ANY PROCEDURE');

    const specKey = `${schema}.${name}`;
    const bodyKey = `${schema}.${name}.__BODY__`;

    if (!this.storedUnits.has(specKey) && !this.storedUnits.has(bodyKey)) {
      throw oracleFailure(ORACLE_ERRORS.ORA_04043, name);
    }

    this.storedUnits.delete(specKey);
    this.storedUnits.delete(bodyKey);
    this.userPackages.delete(specKey);
    this.catalog.clearCompilationErrors(schema, name, 'PACKAGE');
    this.catalog.clearCompilationErrors(schema, name, 'PACKAGE BODY');

    return emptyResult('Package dropped.');
  }

  /**
   * Resolve a package reference ("PKG" or "SCHEMA.PKG") for the PL/SQL
   * interpreter: visibility follows the stored-unit rules (current
   * schema, then SYS; non-owners need EXECUTE). Returns the runtime
   * handle bound to this session's instantiation state.
   */
  private resolvePackageHandle(executor: OracleExecutor, name: string): PackageRuntimeHandle | undefined {
    const ctx = executor.getContext();
    const schema = (ctx?.currentSchema ?? 'SYS').toUpperCase();
    const parts = name.toUpperCase().split('.');

    let pkg: UserPackage | undefined;
    if (parts.length === 1) {
      pkg = this.userPackages.get(`${schema}.${parts[0]}`) ?? this.userPackages.get(`SYS.${parts[0]}`);
    } else if (parts.length === 2) {
      pkg = this.userPackages.get(`${parts[0]}.${parts[1]}`);
    }
    if (!pkg) return undefined;
    const invalidBody = this.storedUnits.get(`${pkg.schema}.${pkg.name}.__BODY__`);
    const refusedBody = invalidBody !== undefined && invalidBody.status === 'INVALID' && this.recompilePackageBody(invalidBody).length > 0;

    if (!this.mayExecute(executor, pkg.schema, pkg.name)) return undefined;

    executor.auditObjectAction('EXECUTE PROCEDURE', pkg.schema, pkg.name);
    const key = `${pkg.schema}.${pkg.name}`;
    let states = this.packageSessionStates.get(executor);
    if (!states) {
      states = new Map();
      this.packageSessionStates.set(executor, states);
    }
    let state = states.get(key);
    if (!state) {
      state = { version: pkg.version, scope: null };
      states.set(key, state);
    }
    if (state.version === pkg.versionWithoutBody) state.scope = null;

    return {
      qualifiedName: key,
      owner: pkg.schema,
      version: pkg.version,
      declarations: [...pkg.spec.declarations, ...(pkg.body?.declarations ?? [])],
      initBody: pkg.body?.initBody ?? [],
      initHandlers: pkg.body?.initHandlers ?? [],
      publicNames: pkg.publicNames,
      hasBody: pkg.body !== null && !refusedBody,
      invalidBody: refusedBody,
      lineOf: relative => { const unit = this.storedUnits.get(`${key}.__BODY__`); return unit === undefined ? relative : absoluteLineOf(unit, relative); },
      state,
    };
  }

  packageSubtype(schema: string, name: string): TypeRef | undefined {
    const parts = name.toUpperCase().split('.');
    const typeName = parts.pop()!;
    const pkg = parts.length === 0 ? undefined
      : this.userPackages.get(parts.length > 1 ? parts.join('.') : `${schema.toUpperCase()}.${parts[0]}`) ?? this.userPackages.get(`SYS.${parts.join('.')}`);
    return pkg === undefined ? undefined : this.declaredSubtype(pkg, typeName);
  }

  private declaredSubtype(pkg: UserPackage, name: string): TypeRef | undefined {
    const declaration = pkg.spec.declarations.find(d => d.kind === 'type' && d.name === name);
    if (declaration?.kind !== 'type' || declaration.def.form !== 'subtype') return undefined;
    const { base } = declaration.def;
    const inherited = base.name === name ? undefined : this.declaredSubtype(pkg, base.name);
    if (inherited === undefined) return base;
    return { ...inherited, ...(base.args.length > 0 ? { args: base.args } : {}), ...(base.range !== undefined ? { range: base.range } : {}), ...(base.notNull === true ? { notNull: true } : {}) };
  }

  /**
   * Public subprogram signatures of a package, for SQL*Plus DESCRIBE.
   * Returns undefined when the package does not exist.
   */
  describePackage(schema: string, name: string): DescribedSubprogram[] | undefined {
    const pkg = this.userPackages.get(`${schema.toUpperCase()}.${name.toUpperCase()}`);
    if (!pkg) return undefined;
    const members: DescribedSubprogram[] = [];
    const typeText = (type: TypeRef): string => typeRefText(this.declaredSubtype(pkg, type.name) ?? type);
    for (const d of pkg.spec.declarations) {
      if (d.kind !== 'subprogram') continue;
      members.push({
        name: d.name,
        kind: d.isFunction ? 'FUNCTION' : 'PROCEDURE',
        ...(d.returnType ? { returnType: typeText(d.returnType) } : {}),
        parameters: d.params.map(p => ({
          name: p.name, dataType: typeText(p.type), mode: p.mode, hasDefault: p.init !== null,
        })),
      });
    }
    return members;
  }

  /** Package members for the data dictionary (DBA_PROCEDURES). */
  getPackageMembers(): PackageMemberRow[] {
    const rows: PackageMemberRow[] = [];
    for (const pkg of this.userPackages.values()) {
      const members = pkg.spec.declarations.filter((d): d is Extract<typeof d, { kind: 'subprogram' }> => d.kind === 'subprogram');
      const typeText = (ref: { name: string; args: number[] }): string => ref.name.toUpperCase();
      members.forEach((d, index) => {
        const sameName = members.filter(m => m.name.toUpperCase() === d.name.toUpperCase());
        rows.push({
          schema: pkg.schema, pkg: pkg.name, member: d.name, kind: d.isFunction ? 'FUNCTION' : 'PROCEDURE',
          overload: sameName.length > 1 ? sameName.indexOf(d) + 1 : null,
          subprogramId: index + 1,
          returnType: d.returnType ? typeText(d.returnType) : undefined,
          params: d.params.map(p => ({ name: p.name.toUpperCase(), mode: p.mode, dataType: typeText(p.type), defaulted: p.init !== null })),
        });
      });
    }
    return rows;
  }

  private executeCreateSystemTrigger(executor: OracleExecutor, sql: string): ResultSet | null {
    const written = SYSTEM_TRIGGER_HEADER.exec(sql);
    if (written === null) return null;
    const currentUser = (executor.getContext().currentUser ?? 'SYS').toUpperCase();
    const owner = (written[2] ?? executor.getContext().currentSchema ?? 'SYS').toUpperCase();
    const name = written[3].toUpperCase();
    const timing = written[4].toUpperCase() as TriggerTiming;
    const events = written[5].split(/\s+OR\s+/i).map(event => event.toUpperCase().replace(/\s+/g, ' ')) as TriggerEvent[];
    const scope = /^(?:PLUGGABLE\s+)?DATABASE$/i.test(written[6]) ? 'DATABASE' : 'SCHEMA';
    const timingRefusal = timing === 'BEFORE'
      ? (events.includes('STARTUP') || events.includes('SERVERERROR') ? ORACLE_ERRORS.ORA_30500 : events.includes('LOGON') ? ORACLE_ERRORS.ORA_30508 : null)
      : (events.includes('SHUTDOWN') ? ORACLE_ERRORS.ORA_30501 : events.includes('LOGOFF') ? ORACLE_ERRORS.ORA_30509 : null);
    if (timingRefusal !== null) throw oracleFailure(timingRefusal);
    executor.requireCreatePrivilege(owner, 'CREATE TRIGGER', 'CREATE ANY TRIGGER');
    if (scope === 'DATABASE' && !this.securityEngine.privileges.hasSystemPrivilege(currentUser, 'ADMINISTER DATABASE TRIGGER')) throw oracleFailure(ORACLE_ERRORS.ORA_01031);
    let rest = written[8].trim();
    let enabled = true;
    for (let option = TRIGGER_OPTION.exec(rest); option !== null; option = TRIGGER_OPTION.exec(rest)) {
      if (/^DISABLE/i.test(option[0])) enabled = false;
      rest = rest.slice(option[0].length);
    }
    const { condition, body } = splitWhenClause(rest);
    executor.replaceOrRefuseTrigger(owner, name, written[1] !== undefined, sql);
    const trigger = new SystemTrigger({
      owner, name, timing, events, scope, scopeSchema: scope === 'SCHEMA' ? (written[7] ?? owner) : null,
      whenCondition: condition?.trim() ?? null, body, enabled, sourceText: this.withEdition(sql),
      description: sql.slice(0, sql.length - written[8].length).replace(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:EDITIONABLE\s+|NONEDITIONABLE\s+)?TRIGGER\s+/i, '').trim(),
    });
    this.instance.systemTriggers.register(trigger);
    return emptyResult(this.compileSystemTrigger(trigger) ? 'Trigger created.' : 'Warning: Trigger created with compilation errors.');
  }

  /** Parse and execute CREATE [OR REPLACE] TRIGGER using regex (body may contain semicolons) */
  private executeCreateTrigger(executor: OracleExecutor, sql: string): ResultSet {
    const sourceText = this.withEdition(sql);
    const systemTrigger = this.executeCreateSystemTrigger(executor, sql);
    if (systemTrigger !== null) return systemTrigger;
    let updateColumns: string[] | undefined;
    sql = sql.replace(/\bUPDATE\s+OF\s+((?:"?[\w$#\uE000-\uEFFF]+"?\s*,\s*)*"?[\w$#\uE000-\uEFFF]+"?)(?=\s+(?:OR|ON)\b)/i, (_whole, list: string) => {
      updateColumns = list.split(',').map((column) => column.trim().replace(/"/g, '').toUpperCase());
      return 'UPDATE';
    });
    const match = sql.match(
      /^CREATE\s+(OR\s+REPLACE\s+)?(?:EDITIONABLE\s+|NONEDITIONABLE\s+)?TRIGGER\s+(?:"?([\w$#\uE000-\uEFFF]+)"?\.)?"?([\w$#\uE000-\uEFFF]+)"?\s+(BEFORE|AFTER|INSTEAD\s+OF|FOR)\s+(INSERT|UPDATE|DELETE)(?:\s+OR\s+(INSERT|UPDATE|DELETE))?(?:\s+OR\s+(INSERT|UPDATE|DELETE))?\s+ON\s+(?:"?([\w$#\uE000-\uEFFF]+)"?\.)?"?([\w$#\uE000-\uEFFF]+)"?(?:\s+FOR\s+EACH\s+ROW)?\s*([\s\S]*)$/i
    );
    if (!match) return emptyResult('ORA-24344: success with compilation error');

    const orReplace = !!match[1];
    const schema = (match[2] || executor.getContext().currentSchema || 'SYS').toUpperCase();
    const name = match[3].toUpperCase();
    executor.refuseFixedView('CreateTriggerStatement', { schema: match[8], name: match[9] });
    executor.requireCreatePrivilege(schema, 'CREATE TRIGGER', 'CREATE ANY TRIGGER');
    const written = match[4].toUpperCase().replace(/\s+/g, ' ');
    const declaresPoints = written === 'FOR';
    const events: Array<'INSERT' | 'UPDATE' | 'DELETE'> = [];
    for (const ev of [match[5], match[6], match[7]]) {
      if (ev) events.push(ev.toUpperCase() as 'INSERT' | 'UPDATE' | 'DELETE');
    }
    const ownSchema = schema === (executor.getContext().currentSchema || 'SYS').toUpperCase();
    const { schema: tableSchema, name: tableName } = executor.resolveNamedTable(match[8] ?? (ownSchema ? undefined : schema), match[9]);
    let body = (match[10] || '').trim();
    const referencing = /^(?:FOR\s+EACH\s+ROW\s*)?REFERENCING\b[\s\S]*?(?=\bFOR\s+EACH\s+ROW\b|\bWHEN\b|\bFOLLOWS\b|\bENABLE\b|\bDISABLE\b|\bCOMPOUND\b|\bDECLARE\b|\bBEGIN\b|\bCALL\b|$)/i.exec(body)?.[0];
    const names = CorrelationNames.declaredIn(referencing);
    const compoundAt = /(?<=^[^']*)\bCOMPOUND\s+TRIGGER\b/i.exec(sql.slice(0, sql.length - body.length) + body.split(/\b(?:DECLARE|BEGIN)\b/i)[0])?.index;
    const header = compoundAt === undefined ? sql : sql.slice(0, compoundAt);
    const forEachRow = /FOR\s+EACH\s+ROW/i.test(header);
    if (compoundAt !== undefined && forEachRow) throw executor.failureAt(sourceText.search(/\bCOMPOUND\s+TRIGGER\b/i), ORACLE_ERRORS.ORA_25026);
    if (compoundAt !== undefined && !declaresPoints) throw executor.failureAt(sourceText.search(/\bCOMPOUND\s+TRIGGER\b/i), ORACLE_ERRORS.ORA_25028);
    if (compoundAt === undefined && declaresPoints) return emptyResult('ORA-24344: success with compilation error');
    let enabled = true;
    const follows: Array<{ schema?: string; name: string }> = [];
    for (;;) {
      const followsClause = /^FOLLOWS\s+((?:"?[\w$#\uE000-\uEFFF]+"?\.)?"?[\w$#\uE000-\uEFFF]+"?(?:\s*,\s*(?:"?[\w$#\uE000-\uEFFF]+"?\.)?"?[\w$#\uE000-\uEFFF]+"?)*)\s*/i.exec(body);
      const stateClause = /^(ENABLE|DISABLE)\b\s*/i.exec(body);
      if (followsClause) {
        for (const item of followsClause[1].split(',')) {
          const parts = item.trim().replace(/"/g, '').split('.');
          follows.push(parts.length === 2 ? { schema: parts[0], name: parts[1] } : { name: parts[0] });
        }
        body = body.slice(followsClause[0].length);
      } else if (stateClause) {
        enabled = stateClause[1].toUpperCase() === 'ENABLE';
        body = body.slice(stateClause[0].length);
      } else break;
    }
    const action = splitWhenClause(bareTriggerBody(body));
    const whenCondition = action.condition?.trim();
    const call = compoundAt === undefined ? calledRoutine(action.body) : null;
    if (call?.endsWith(';')) throw executor.failureAt(sourceText.lastIndexOf(';'), ORACLE_ERRORS.ORA_00936);

    executor.replaceOrRefuseTrigger(schema, name, orReplace, sourceText, { schema: tableSchema, name: tableName });

    const compoundBody = compoundAt === undefined ? null : body.slice(body.search(/\bCOMPOUND\s+TRIGGER\b/i));
    const timingPoints = compoundBody === null ? undefined : declaredTimingPoints(compoundBody);
    const timing = declaresPoints ? (timingPoints?.includes('INSTEAD OF EACH ROW') ? 'INSTEAD OF' : 'BEFORE') : written as 'BEFORE' | 'AFTER' | 'INSTEAD OF';
    return executor.defineTrigger({
      schema, name, timing, events,
      tableName, tableSchema,
      forEachRow: forEachRow || timingPoints?.some(point => point.endsWith('ROW')) === true, body: call === null ? compoundBody ?? body : blockCalling(call), ...(call === null ? {} : { callsRoutine: true }), enabled, updateColumns, whenCondition, sourceText, timingPoints,
      ...(referencing === undefined ? {} : { referencing: { newName: names.newName, oldName: names.oldName } }),
    }, follows.length > 0 ? follows : undefined);
  }

  // ═══════════════════════════════════════════════════════════════════
  // DBMS_RLS / DBMS_FGA / DBMS_MACADM dispatchers
  //
  // PL/SQL procedure calls are parsed with a permissive regex: the call
  // body is split on commas and each `name => value` pair is captured.
  // Positional arguments are tolerated by falling back on declaration
  // order, mirroring real PL/SQL invocation.
  // ═══════════════════════════════════════════════════════════════════

  /** Extract named arguments from a procedure call body like
   *  `object_schema=>'HR', policy_name=>'p1', statement_types=>'SELECT'`. */
  private parseNamedArgs(call: string): Record<string, string> {
    // Strip the leading `<PKG>.<PROC>(` and trailing `);`.
    const open = call.indexOf('(');
    const close = call.lastIndexOf(')');
    if (open < 0 || close < 0 || close <= open) return {};
    const body = call.slice(open + 1, close);
    const args: Record<string, string> = {};
    // Split on top-level commas only (so quoted commas survive).
    const parts: string[] = [];
    let depth = 0; let buf = ''; let inStr = false;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === "'" && body[i - 1] !== '\\') inStr = !inStr;
      if (!inStr && ch === '(') depth++;
      if (!inStr && ch === ')') depth--;
      if (!inStr && ch === ',' && depth === 0) { parts.push(buf); buf = ''; continue; }
      buf += ch;
    }
    if (buf.trim()) parts.push(buf);
    for (const raw of parts) {
      const m = raw.match(/^\s*(\w+)\s*=>\s*([\s\S]+?)\s*$/);
      if (m) args[m[1].toUpperCase()] = OracleDatabase.unquote(m[2]);
    }
    return args;
  }

  private static unquote(value: string): string {
    const trimmed = value.trim();
    if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
      return trimmed.slice(1, -1);
    }
    return trimmed;
  }

  /**
   * Dispatch a `package.routine(args)` call to the concrete
   * IPackageRoutine registered for it. The caller has already
   * verified the prefix; this method extracts the routine name and
   * positional argument list, then forwards.
   */
  private auditMandatoryPackage(executor: OracleExecutor, routine: string): void {
    const packageName = routine.split('.')[0];
    const owner = mandatorilyAuditedPackageOwner(packageName);
    if (owner !== null) executor.auditObjectAction('EXECUTE PROCEDURE', owner, packageName);
  }

  private invokeBuiltinPackage(
    executor: OracleExecutor,
    call: string,
    _variables: Map<string, { type: string; value: import('../engine/storage/BaseStorage').CellValue }>,
    output: DbmsOutputBuffer,
    callingUnit: string | null,
    assignOutput: PackageOutputAssignment,
  ): void {
    const m = call.match(/^([A-Z_][A-Z0-9_]*\.[A-Z_][A-Z0-9_]*)\s*(?:\(([\s\S]*)\))?/i);
    if (!m) return;
    const fullName = m[1].toUpperCase();
    const argString = withStandardLiterals(m[2] ?? '');
    const routine = builtinPackageRegistry.resolve(fullName);
    if (!routine) return;                  // unknown routine → swallow
    this.auditMandatoryPackage(executor, fullName);

    const args = OracleDatabase.bindNamedArguments(
      this.splitTopLevelArgs(argString), routine.parameters, fullName.split('.')[1]).map(a => this.unquoteLiteral(this.evaluatedPackageArgument(executor, a)));
    const session = executor.getContext().session as import('./security/OracleSession').OracleSession | undefined;
    if (!session) return;
    const result = routine.invoke(args, { session, rawCall: call, services: {
      ...this.packageServices(), commit: () => executor.commitTransaction(),
      alterSystem: assignment => { this.executeSql(executor, `ALTER SYSTEM SET ${assignment}`); },
    }, callingUnit, assignOutput });
    if (result !== null) output.putLine(result);
  }

  private evaluatedPackageArgument(executor: OracleExecutor, argument: string): string {
    const text = argument.trim();
    if (/^NULL$/i.test(text)) return "''";
    const arithmetic = /^[\d.\s()+*/-]*\d[\s)]*[-+*/][\d.\s()+*/-]*$/.test(text);
    const concatenation = /^(?:'(?:[^']|'')*'|[^'])*?\|\|/.test(text) && !/^(?:'(?:[^']|'')*'|[^'|])*$/.test(text);
    if (!arithmetic && !concatenation && !/^(?:user|[A-Za-z_][\w$]*(?:\.[A-Za-z_][\w$]*)?\s*\([\s\S]*\))$/i.test(text)) return argument;
    try {
      const outcome = this.executeSql(executor, `SELECT ${text} FROM dual`);
      const value = outcome.rows[0]?.[0];
      return value === null || value === undefined ? argument : `'${String(value).replace(/'/g, "''")}'`;
    } catch {
      return argument;
    }
  }

  private static bindNamedArguments(parts: string[], parameters: readonly string[] | undefined, routineName: string): string[] {
    if (parameters === undefined) return parts;
    const bound: string[] = [];
    let position = 0;
    for (const part of parts) {
      const named = /^([A-Za-z_][A-Za-z0-9_$#]*)\s*=>\s*([\s\S]*)$/.exec(part);
      if (named === null) { bound[position++] = part; continue; }
      const index = parameters.findIndex(name => name.toUpperCase() === named[1].toUpperCase());
      if (index < 0) {
        throw new PlsqlException('USER_DEFINED', 6550, `PLS-00306: wrong number or types of arguments in call to '${routineName}'`);
      }
      bound[index] = named[2].trim();
    }
    return bound;
  }

  /** Split "a, 'b,c', d(e,f)" on top-level commas. */
  private splitTopLevelArgs(s: string): string[] {
    const out: string[] = [];
    let depth = 0, quote: string | null = null, buf = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quote) {
        buf += c;
        if (c === quote && s[i - 1] !== '\\') quote = null;
        continue;
      }
      if (c === "'" || c === '"') { quote = c; buf += c; continue; }
      if (c === '(') { depth++; buf += c; continue; }
      if (c === ')') { depth--; buf += c; continue; }
      if (c === ',' && depth === 0) { out.push(buf.trim()); buf = ''; continue; }
      buf += c;
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  /** Strip the outer quotes of a literal arg; preserve bare identifiers. */
  private unquoteLiteral(s: string): string {
    const t = s.trim();
    if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) {
      return t.slice(1, -1).replace(/''/g, "'");
    }
    return t;
  }

  private executeDbmsMacadmCall(call: string): void {
    const upper = call.toUpperCase();
    const args = this.parseNamedArgs(call);
    const get = (key: string): string => args[key] ?? '';
    if (upper.includes('.CREATE_REALM')) {
      this.catalog.createDvRealm(get('REALM_NAME'), get('DESCRIPTION'), Number(get('AUDIT_OPTIONS') || '1'));
    } else if (upper.includes('.DELETE_REALM')) {
      // Best-effort removal — there's no dedicated DV remove in the catalog.
      const all = this.catalog.getDvRealms() as { name: string; description: string; auditOptions: number; enabled: boolean }[];
      const idx = all.findIndex(r => r.name === get('REALM_NAME').toUpperCase());
      if (idx >= 0) all.splice(idx, 1);
    } else if (upper.includes('.ADD_OBJECT_TO_REALM') || upper.includes('.ADD_AUTH_TO_REALM')) {
      if (upper.includes('AUTH')) {
        this.catalog.addDvRealmAuth(get('REALM_NAME'), get('GRANTEE'), '', get('AUTH_OPTIONS') || 'PARTICIPANT');
      }
    } else if (upper.includes('.CREATE_ROLE')) {
      this.catalog.createDvRole(get('ROLE'), '');
    } else if (upper.includes('.DELETE_ROLE')) {
      const all = this.catalog.getDvRoles() as { name: string; enabled: boolean; ruleSetName: string }[];
      const idx = all.findIndex(r => r.name === get('ROLE').toUpperCase());
      if (idx >= 0) all.splice(idx, 1);
    } else if (upper.includes('.CREATE_COMMAND_RULE')) {
      this.catalog.createDvCommandRule(get('COMMAND'), get('RULE_SET_NAME'), get('OBJECT_OWNER'), get('OBJECT_NAME'));
    } else if (upper.includes('.DELETE_COMMAND_RULE')) {
      const all = this.catalog.getDvCommandRules() as { command: string; ruleSetName: string; objectOwner: string; objectName: string; enabled: boolean }[];
      const idx = all.findIndex(r => r.command === get('COMMAND').toUpperCase()
                                  && r.objectOwner === get('OBJECT_OWNER').toUpperCase()
                                  && r.objectName === get('OBJECT_NAME').toUpperCase());
      if (idx >= 0) all.splice(idx, 1);
    } else if (upper.includes('.CREATE_FACTOR')) {
      this.catalog.createDvFactor({
        name: get('FACTOR_NAME'),
        description: get('DESCRIPTION'),
        factorType: get('FACTOR_TYPE_NAME'),
        validateExpr: get('VALIDATE_EXPR'),
        identifyBy: get('IDENTIFY_BY'),
        labeledBy: get('LABELED_BY'),
        evalOptions: get('EVAL_OPTIONS'),
        auditOptions: Number(get('AUDIT_OPTIONS') || '1'),
        failOptions: Number(get('FAIL_OPTIONS') || '1'),
      });
    } else if (upper.includes('.DELETE_FACTOR')) {
      const all = this.catalog.getDvFactors() as { name: string; description: string; factorType: string; validateExpr: string; identifyBy: string; labeledBy: string; evalOptions: string; auditOptions: number; failOptions: number }[];
      const idx = all.findIndex(r => r.name === get('FACTOR_NAME').toUpperCase());
      if (idx >= 0) all.splice(idx, 1);
    }
  }

  /** Parse positional arguments — used for procedures like
   *  DBMS_RLS.DROP_POLICY('HR','EMPLOYEES','pol'). */
  private parsePositionalArgs(call: string): string[] {
    const open = call.indexOf('(');
    const close = call.lastIndexOf(')');
    if (open < 0 || close < 0) return [];
    const body = call.slice(open + 1, close);
    if (body.includes('=>')) return []; // Named-arg call — use parseNamedArgs.
    return body.split(',').map(p => OracleDatabase.unquote(p));
  }
}

// ── External-table helpers (file-backed ORACLE_LOADER) ────────────────

/** First balanced `( … )` group at/after `fromIndex`, or null. */
function extractBalancedParens(sql: string, fromIndex: number): string | null {
  const start = sql.indexOf('(', fromIndex);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < sql.length; i++) {
    if (sql[i] === '(') depth++;
    else if (sql[i] === ')') { depth--; if (depth === 0) return sql.slice(start, i + 1); }
  }
  return null;
}

/**
 * Parse the ORACLE_LOADER ACCESS PARAMETERS the loader honours: the field
 * terminator, an optional enclosure character, and a header SKIP count.
 * Defaults to comma-separated, matching the common CSV lab case.
 */
function parseExternalAccessParameters(params: string): { terminator: string; skip: number; enclosure: string | null } {
  const term = params.match(/(?:FIELDS\s+)?TERMINATED\s+BY\s+'([^']*)'/i);
  const skipM = params.match(/SKIP\s+(\d+)/i);
  const enc = params.match(/(?:OPTIONALLY\s+)?ENCLOSED\s+BY\s+'([^']*)'/i);
  return {
    terminator: term ? term[1].replace(/\\t/g, '\t').replace(/\\n/g, '\n') || ',' : ',',
    skip: skipM ? parseInt(skipM[1], 10) : 0,
    enclosure: enc ? enc[1] : null,
  };
}

/** Split one record into fields, honouring an optional enclosure character. */
function splitExternalRecord(line: string, terminator: string, enclosure: string | null): string[] {
  if (!enclosure) return line.split(terminator);
  const out: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === enclosure) {
        if (line[i + 1] === enclosure) { cur += enclosure; i++; } // doubled = literal
        else inQuote = false;
      } else cur += ch;
    } else if (ch === enclosure) {
      inQuote = true;
    } else if (line.startsWith(terminator, i)) {
      out.push(cur); cur = ''; i += terminator.length - 1;
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Coerce a raw text field to the target column's category (numbers parsed). */
function coerceExternalField(raw: string, baseType?: string): string | number | null {
  const v = raw.trim();
  if (v === '') return null;
  if (baseType === 'NUMERIC' || baseType === 'FLOAT' || baseType === 'DOUBLE') {
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
  }
  return v;
}
