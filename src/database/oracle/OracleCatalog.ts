import { declaredNoneditionable } from './views/dba_source';
import { recycledTablesOf, type RecycledTable } from './metadata/RecycledTable';
import { FIRST_CREATED_USER_ID_19C, RESERVED_USER_IDS_FROM, MAINTAINED_ACCOUNT_GRANTS_19C, MAINTAINED_ACCOUNTS_19C, MAINTAINED_ACCOUNTS_CREATED_19C, MAINTAINED_USER_IDS_19C } from './security/maintainedAccounts19c';
import { captureFields } from './triggers/memento';
import type { SystemTrigger } from './triggers/SystemTrigger';
import type { OsAuditProcess } from './security/audit/OsAuditTrail';
import { ADMINISTRATIVE_PRIVILEGES } from './security/systemPrivileges';
import type { UnifiedAuditSession } from './security/audit/unified/UnifiedAuditSession';
import { standardAuditFields, standardAuditRecord, unifiedSyslogMessage } from './security/audit/OsAuditFile';
import { ApplicationContextCatalog, CONTEXT_OBJECT_NAMESPACE } from './security/ApplicationContexts';
import { PLAN_TABLE_NAME, PLAN_TABLE_OBJECT_ID } from './plan/PlanTable';
import { PUBLIC_FIXED_VIEWS } from './security/publicFixedViews';
import { DICTIONARY_ENTRIES } from './views/dictionaryEntries';
import { proxyGrantOf, type ProxyGrant } from './security/ProxyAuthorization';
import { USER_VIEWS_KEEPING_OWNER } from './views/userViewsKeepingOwner';
import { rowConverter } from './views/constantRows';
import { inContainer, withRealColumnTypes } from './views/realColumnTypes';
import { completedViewNames, dictionaryObjectName, localViewOf, namesTheInstance, queriedViewName, suppliedObject, suppliedSynonyms, suppliedViewText, viewBehindSynonym, type SuppliedSynonym } from './views/suppliedDictionary';
import { relationReferences } from './plsql/SqlRelationReferences';
/**
 * OracleCatalog — Oracle data dictionary implementation.
 *
 * Provides V$ dynamic performance views and DBA_/ALL_/USER_ dictionary views.
 * Queries against these views return simulated metadata from the storage layer.
 */



import type { NlsSettings } from './nls/NlsSettings';
import { DEFAULT_MESSAGE_LANGUAGE, messageTranslatorOf } from './nls/MessageLanguage';
import { PrivilegeCaptureManager } from './security/PrivilegeCaptureManager';
import type { UnifiedAuditPolicy } from './security/audit/unified/UnifiedAuditPolicy';
import type { AuditManagement } from './security/audit/management/AuditManagement';
import { unifiedActionNumber, unifiedAuditTypeNumber, type UnifiedActionComponent } from './security/audit/unified/AuditableActions';
import { UnifiedPolicyStore } from './security/audit/unified/UnifiedPolicyStore';
import { PREDEFINED_POLICIES } from './security/audit/unified/PredefinedPolicies';
import { decideClassicAudit } from './security/audit/classic/ClassicAuditPolicy';
import { objectActionsFor } from './security/audit/classic/AuditOptionCatalog';
import { TableHistory } from './flashback/TableHistory';
import { BaseCatalog, type CatalogUser, type CatalogPrivilege } from '../engine/catalog/BaseCatalog';
import { type ResultSet, queryResult, emptyResult } from '../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../engine/catalog/DataType';
import type { OracleStorage } from './OracleStorage';
import { quotaRows, type SegmentDescription } from './storage/SegmentCatalog';
import { allocateExtents } from './storage/BlockModel';
import type { OracleInstance } from './OracleInstance';
import { ORACLE_CONFIG, ORACLE_ERRORS, passwordFilePath } from './OracleConfig';
import { PasswordFile, isLegacyPasswordFile, passwordEntry, passwordVerifier, type PasswordFileEntry } from './passwordfile/PasswordFile';
import { oracleFailure } from './OracleFailure';
import { queryView, findView, listCatalogViewEntries, registeredViewCount, type CatalogViewEntry } from './views/registry';
import { VIEW_COLUMNS } from './views/_viewColumns';
import { BUILTIN_VIEWS, isFixedTable } from './views/builtinCatalog';
import type { SecurityEngine } from './security/SecurityEngine';
import { sysPackageAccess } from './naming/SysPackages';
import { provisionClassicRoles, seedCatalogRoleObjectGrants } from './security/classicRoles';
import { BUILTIN_ACCOUNT_ROLES, BUILTIN_ACCOUNT_SYSTEM_PRIVILEGES } from './security/oracleFreeBuiltinGrants';
import type { PlsqlCompilationError } from './plsql/unitSource';
import { deriveStoredVerifiers, type OracleStoredVerifiers } from './security/storedVerifier';
// Side-effect import: each file under `views/` self-registers its
// definition. Adding a new view requires only creating a new file there
// and adding it to `views/index.ts` — no edits to the catalog.
import './views';
import { hostNowDate } from './time/OracleHostClock';

const PASSWORD_FILE_MODE = 0o640;

/** Stored PL/SQL unit shape (avoids circular import with OracleDatabase) */
export const UNIFIED_AUDIT_OWNER = 'AUDSYS';
export const UNIFIED_AUDIT_VIEW = 'UNIFIED_AUDIT_TRAIL';
export const UNIFIED_AUDIT_TABLE = 'AUD$UNIFIED';

export interface StoredUnit {
  schema: string; name: string; type: string;
  parameters: Array<{ name: string; mode: string; dataType: string; defaultValue?: string }>;
  returnType?: string; body: string; sourceLines: string[];
  authid?: 'CURRENT_USER' | 'DEFINER'; deterministic?: boolean; pipelined?: boolean; parallelEnable?: boolean; resultCache?: boolean;
  created: Date; status: 'VALID' | 'INVALID';
}

export interface StoredUnitErrors {
  owner: string;
  name: string;
  type: string;
  errors: PlsqlCompilationError[];
}

export interface CompiledObject {
  owner: string;
  name: string;
  type: string;
}

/** A user-package member row (DBA_PROCEDURES source). */
export interface PackageMemberRow {
  schema: string;
  pkg: string;
  member: string;
  kind: 'PROCEDURE' | 'FUNCTION';
  overload: number | null;
  subprogramId: number;
  returnType?: string;
  params: Array<{ name: string; mode: 'IN' | 'OUT' | 'IN OUT'; dataType: string; defaulted: boolean }>;
}

/** A single row produced by `enumerateObjects` (DBA_OBJECTS source). */
export interface EnumeratedObject {
  owner: string; name: string; subobject: string | null;
  objectId: number; dataObjectId: number | null;
  type: string; created: Date; lastDdl: Date;
  timestamp: string; status: 'VALID' | 'INVALID';
  temporary: 'Y' | 'N'; generated: 'Y' | 'N'; secondary: 'N';
  namespace: number; oracleMaintained: 'Y' | 'N'; editionable?: boolean;
}

interface SuppliedObjects {
  readonly created: number;
  readonly described: ReadonlyMap<string, CatalogViewEntry>;
  readonly names: object;
  readonly objects: readonly EnumeratedObject[];
  readonly ids: ReadonlySet<number>;
}

/** Audit trail entry shape */
/**
 * One materialized view. The container table (rows) lives in storage
 * under the same owner/name; this is the dictionary side of the object.
 */
export interface MaterializedViewMeta {
  owner: string;
  name: string;
  /** Defining query, kept as AST so REFRESH can re-execute it. */
  queryAst: unknown;
  /** Original SQL text, surfaced by DBA_MVIEWS.QUERY. */
  queryText: string;
  buildMode: 'IMMEDIATE' | 'DEFERRED';
  refreshMethod: 'COMPLETE' | 'FORCE' | 'FAST';
  refreshMode: 'DEMAND' | 'COMMIT';
  /** Base tables the query reads — drives staleness on DML. */
  baseTables: { schema: string; table: string }[];
  lastRefresh: Date | null;
  lastRefreshType: 'COMPLETE' | 'FAST';
  staleness: 'FRESH' | 'NEEDS_COMPILE' | 'UNUSABLE';
  rewriteEnabled: boolean;
  keyedByRowid: boolean;
  refreshedAt: number;
  snapshotId: number;
  needsCompile: boolean;
}

/** One database link — PUBLIC links are owned by 'PUBLIC'. */
export interface DbLinkMeta {
  owner: string;
  name: string;
  /** CONNECT TO user, when the link carries fixed credentials. */
  username: string | null;
  /** CONNECT TO … IDENTIFIED BY password — used to open the remote
   *  session at query time; never exposed by the dictionary views. */
  password: string | null;
  /** The USING 'tns_alias' connect string. */
  host: string | null;
  created: Date;
}

/**
 * One directory object — a SQL name bound to a path on the database
 * server's host filesystem. Always owned by SYS in Oracle (the dictionary
 * reports OWNER = 'SYS' regardless of who issued CREATE DIRECTORY).
 */
export interface DirectoryMeta {
  /** Uppercased object name (the namespace is global, not schema-scoped). */
  name: string;
  /** Host filesystem path exactly as written in the AS clause. */
  path: string;
  created: Date;
}

export interface MviewLogMeta {
  owner: string;
  master: string;
  logTable: string;
  updatableLogTable: string | null;
  withRowid: boolean;
  withPrimaryKey: boolean;
  withSequence: boolean;
  commitScnBased: boolean;
  filterColumns: string[];
  includeNewValues: boolean;
  purge: MviewLogPurgePlan;
  subscribers: Map<string, string>;
  commitSubscribers: Set<string>;
  transactionStamps: Map<number, string>;
  truncatedAt: number;
  lastSequence: number;
  created: Date;
}

export interface MviewLogPurgePlan {
  mode: 'SYNCHRONOUS' | 'ASYNCHRONOUS' | 'DEFERRED';
  start: string | null;
  interval: string | null;
  next: import('../engine/parser/ASTNode').Expression | null;
  lastPurge: { at: string; rows: number };
}

export interface AuditEntryCore {
  sessionId: number;
  osUsername: string;
  username: string;
  userhost: string;
  terminal: string;
  timestamp: Date;
  actionName: string;
  objName: string | null;
  objOwner: string | null;
  returncode: number;
  privUsed: string | null;
  sqlText: string | null;
  sqlBind?: string | null;
  statementType: string | null;
}

export interface LogoffStatistics {
  physicalReads: number;
  logicalReads: number;
  logicalWrites: number;
  deadlocks: number;
  cpuCentiseconds: number;
}

export interface AuditEntry extends AuditEntryCore {
  entryId: number;
  statementId: number;
  scn: number | null;
  grantee: string | null;
  sysPrivilege: string | null;
  objPrivilege: string | null;
  adminOption: string | null;
  auditOption: string | null;
  commentText?: string | null;
  osProcess?: string | null;
  logoff?: LogoffStatistics | null;
}

export interface AuditRecordContext {
  process?: OsAuditProcess | null;
  commentText?: string | null;
  logoff?: LogoffStatistics | null;
  unifiedAudit?: UnifiedAuditSession | null;
}

/**
 * A unified-audit trail row. Distinct from `AuditEntry` (SYS.AUD$) on
 * purpose: unified auditing is a separate mechanism with its own
 * enablement, and its rows name the policies that produced them.
 */
export interface UnifiedAuditEntry extends AuditEntryCore {
  auditType?: string;
  clientIdentifier?: string | null;
  authenticationType?: string;
  currentUser?: string | null;
  programName?: string | null;
  entryId?: number;
  statementId?: number;
  osProcess?: string | null;
  scn?: number;
  auditOption?: string | null;
  targetUser?: string | null;
  systemPrivilege?: string | null;
  role?: string | null;
  objectPrivileges?: string | null;
  applicationContexts?: string | null;
  dpTextParameters?: string | null;
  dpBooleanParameters?: string | null;
  directPathColumns?: number | null;
  rmanSessionRecid?: number | null;
  rmanSessionStamp?: number | null;
  rmanOperation?: string | null;
  rmanObjectType?: string | null;
  rmanDeviceType?: string | null;
  /** Policies that fired for this statement, comma-separated as Oracle does. */
  policies: string;
}

/** Statement-level audit option shape */
export interface StmtAuditOption {
  auditOption: string;
  userName: string | null; // null = all users
  success: string; // 'BY ACCESS' | 'BY SESSION' | 'NOT SET'
  failure: string; // 'BY ACCESS' | 'BY SESSION' | 'NOT SET'
}

/** Per-action audit mode for an object option ('-' = not audited). */
export interface ObjectAuditMode {
  success: 'A' | 'S' | '-';
  failure: 'A' | 'S' | '-';
}

/** A flattened object-level audit option row. */
export interface ObjectAuditOption {
  schema: string;
  object: string;
  action: string;
  success: 'A' | 'S' | '-';
  failure: 'A' | 'S' | '-';
}

/** Fine-grained audit policy */
export interface FgaPolicy {
  objectSchema: string;
  objectName: string;
  policyOwner: string;
  policyName: string;
  policyText: string;
  enabled: boolean;
  select: boolean;
  insert: boolean;
  update: boolean;
  delete: boolean;
  columns?: string[];
  columnOptions?: 'ANY_COLUMNS' | 'ALL_COLUMNS';
  handlerSchema?: string | null;
  handlerModule?: string | null;
  auditTrail?: 'DB' | 'DB+EXTENDED' | 'XML' | 'XML+EXTENDED';
}

/** Fine-grained audit trail record */
export interface FgaAuditRecord {
  sessionId: number;
  timestamp: Date;
  dbUser: string;
  osUser: string;
  objectSchema: string;
  objectName: string;
  policyName: string;
  sqlText: string | null;
  sqlBind?: string | null;
  statementType: string;
  trail?: 'DB' | 'XML';
  scn?: number | null;
  entryId?: number;
  statementId?: number;
}

// ── *_VIEWS columns ──────────────────────────────────────────────────
//
// Shared by DBA_VIEWS, ALL_VIEWS, and USER_VIEWS. The order and types
// match Oracle 19c so audit scripts that SELECT explicit columns work
// without modification.
function viewRow(owner: string, name: string, text: string, readOnly = false): (string | number | null)[] {
  return [
    owner, name, text.length, text, text.length <= 4000 ? text : null,
    0, null,
    0, null,
    null, null,
    null,
    'N', readOnly ? 'Y' : 'N',
    'N',
    'DEFINER',
    1,
    'USING_NLS_COMP',
    'NO', 'NO', 'NO', 'NO', 'NO', 'NO', 'NO', 'NO',
  ];
}

/** One row of the recyclebin (Oracle's soft-drop staging area). */
export interface RecyclebinEntry {
  /** Owner schema. */
  owner: string;
  /** BIN$… auto-generated unique name. */
  objectName: string;
  /** Original object name before DROP. */
  originalName: string;
  /** Object kind — TABLE, INDEX, TRIGGER, …. */
  type: string;
  /** Tablespace containing the object's segments. */
  tsName: string | null;
  /** Approximate space in 512-byte blocks. */
  space: number;
  /** Drop timestamp. */
  droptime: Date;
  createtime: Date;
  dropScn: number;
  baseObjectId: number | null;
  purgeObjectId: number | null;
  parent?: string;
  segmentBlocks?: number;
  /**
   * Snapshot needed to restore the object via FLASHBACK …
   * TO BEFORE DROP. Opaque to consumers other than the executor.
   */
  payload?: unknown;
}

export interface SupplementalLogGroup {
  owner: string;
  logGroupName: string;
  tableName: string;
  always: boolean;
  /** Columns participating in the group, in declaration order. */
  columns: string[];
}

/** 22-hex-char id used in BIN$<id>==$0 object names — short and unique. */
function randomId(): string {
  return Array.from({ length: 22 }, () =>
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 62)]
  ).join('');
}

export interface DependentsScope {
  column?: string;
  viewsOnly?: boolean;
  unitOwners?: readonly string[];
  tableLevelUsers?: boolean;
}

const SYS_OWNED_DICTIONARY_VIEW = /^(?:(?:DBA|ALL|USER)_[A-Z0-9_#]+|G?V_\$[A-Z0-9_#]+)$/;
const FIXED_VIEW = /^G?V\$/;
const NO_ROLES: ReadonlySet<string> = new Set();
const FIRST_DESCRIBED_VIEW_ID = 100;
const FIRST_SUPPLIED_ID = 20_000;
const SECURITY_SENSITIVE_SYS_TABLES: ReadonlySet<string> = new Set(['USER$', 'USER_HISTORY$']);

export class OracleCatalog extends BaseCatalog {
  private storage: OracleStorage;
  private instance: OracleInstance;
  readonly provisionedAt: Date;
  /** Schema → password (for authentication) */
  private passwords: Map<string, string> = new Map();
  private passwordFileWithoutDisk: string | null = null;
  /** Auto-incrementing user ID counter */
  private nextUserId = 0;
  /** Auto-incrementing session ID */
  private sessionId = 1;

  // ── Audit trail infrastructure ───────────────────────────────────

  /** Audit trail entries (DBA_AUDIT_TRAIL / SYS.AUD$) */
  private auditTrail: AuditEntry[] = [];

  /** Statement-level audit options (DBA_STMT_AUDIT_OPTS) */
  private stmtAuditOpts: StmtAuditOption[] = [];

  /** Fine-grained audit policies (DBA_AUDIT_POLICIES) */
  private fgaPolicies: FgaPolicy[] = [];

  /** Fine-grained audit records (DBA_FGA_AUDIT_TRAIL) */
  private fgaTrail: FgaAuditRecord[] = [];

  /** Maximum size of the audit trail before FIFO eviction. */
  private static readonly MAX_AUDIT_ENTRIES = 5000;

  private compilationErrors: Map<string, StoredUnitErrors> = new Map();

  private lastCompiled: CompiledObject | null = null;

  private static compilationErrorsKey(owner: string, name: string, type: string): string {
    return `${owner}.${name}.${type}`;
  }

  compilingLanguage = DEFAULT_MESSAGE_LANGUAGE;

  setCompilationErrors(owner: string, name: string, type: string, errors: PlsqlCompilationError[]): void {
    const key = OracleCatalog.compilationErrorsKey(owner, name, type);
    if (errors.length === 0) {
      this.compilationErrors.delete(key);
      return;
    }
    this.compilationErrors.set(key, { owner, name, type, errors: errors.map((error) => ({ ...error, text: messageTranslatorOf(this.compilingLanguage).error(error.text) })) });
  }

  clearCompilationErrors(owner: string, name: string, type: string): void {
    this.compilationErrors.delete(OracleCatalog.compilationErrorsKey(owner, name, type));
  }

  forgetCompilationErrorsOf(owner: string): void {
    for (const [key, entry] of this.compilationErrors) if (entry.owner === owner) this.compilationErrors.delete(key);
  }

  getCompilationErrors(owner: string, name: string, type: string): StoredUnitErrors | undefined {
    return this.compilationErrors.get(OracleCatalog.compilationErrorsKey(owner, name, type));
  }

  noteCompiled(owner: string, name: string, type: string): void {
    this.lastCompiled = { owner, name, type };
  }

  getLastCompiled(): CompiledObject | null {
    return this.lastCompiled;
  }

  getAllCompilationErrors(): StoredUnitErrors[] {
    return [...this.compilationErrors.values()];
  }

  /**
   * Object-level audit options keyed by `${schema}.${object}`, then by
   * action (SELECT, UPDATE, …). Each action records the success/failure
   * audit mode so DBA_OBJ_AUDIT_OPTS reports real `S/A/-` values.
   */
  private objAuditOpts: Map<string, Map<string, ObjectAuditMode>> = new Map();

  /** Custom profiles (name → resource overrides) */
  private profiles: Map<string, Map<string, string>> = new Map();

  /** Injected provider for stored PL/SQL units (avoids circular dependency) */
  private storedUnitsProvider: (() => StoredUnit[]) | null = null;
  /** Injected provider for user-package members (DBA_PROCEDURES). */
  private packageMembersProvider: (() => PackageMemberRow[]) | null = null;
  /** Injected SecurityEngine (set after construction to avoid circular dep) */
  private securityEngine: SecurityEngine | null = null;

  /** Set the provider for stored PL/SQL units */
  setStoredUnitsProvider(provider: () => StoredUnit[]): void {
    this.storedUnitsProvider = provider;
  }

  private queryingSessionNls: NlsSettings | undefined;

  private queryingSessionSid: number | undefined;

  private queryingContainerId: number | undefined;

  withQuerySession<T>(session: { nls?: NlsSettings; sid?: number; containerId?: number }, run: () => T): T {
    const previousNls = this.queryingSessionNls;
    const previousSid = this.queryingSessionSid;
    const previousContainer = this.queryingContainerId;
    this.queryingSessionNls = session.nls;
    this.queryingSessionSid = session.sid;
    this.queryingContainerId = session.containerId;
    try { return run(); } finally {
      this.queryingSessionNls = previousNls;
      this.queryingSessionSid = previousSid;
      this.queryingContainerId = previousContainer;
    }
  }

  private dependentsInvalidator: ((schema: string, name: string, scope?: DependentsScope) => void) | null = null;

  setDependentsInvalidator(invalidator: (schema: string, name: string, scope?: DependentsScope) => void): void {
    this.dependentsInvalidator = invalidator;
  }

  private readonly staleObjects = new Set<string>();

  markStale(type: 'VIEW' | 'SYNONYM', owner: string, name: string): void { this.staleObjects.add(`${type}.${owner.toUpperCase()}.${name.toUpperCase()}`); }

  markValid(type: 'VIEW' | 'SYNONYM', owner: string, name: string): void { this.staleObjects.delete(`${type}.${owner.toUpperCase()}.${name.toUpperCase()}`); }

  isStale(type: 'VIEW' | 'SYNONYM', owner: string, name: string): boolean { return this.staleObjects.has(`${type}.${owner.toUpperCase()}.${name.toUpperCase()}`); }

  invalidateDependentsOf(schema: string, name: string, column?: string): void {
    this.dependentsInvalidator?.(schema.toUpperCase(), name.toUpperCase(), { column: column?.toUpperCase() });
  }

  invalidateTableLevelUsersOf(schema: string, name: string): void {
    this.dependentsInvalidator?.(schema.toUpperCase(), name.toUpperCase(), { tableLevelUsers: true });
  }

  invalidateDependentViewsOf(schema: string, name: string): void {
    this.dependentsInvalidator?.(schema.toUpperCase(), name.toUpperCase(), { viewsOnly: true });
  }

  invalidateDependentUnitsOwnedBy(schema: string, name: string, owners: readonly string[]): void {
    this.dependentsInvalidator?.(schema.toUpperCase(), name.toUpperCase(), { unitOwners: owners.map(owner => owner.toUpperCase()) });
  }

  private storedUnitsDropper: ((schema: string) => void) | null = null;

  setStoredUnitsDropper(dropper: (schema: string) => void): void {
    this.storedUnitsDropper = dropper;
  }

  dropStoredUnitsOf(schema: string): void {
    this.storedUnitsDropper?.(schema.toUpperCase());
  }

  /** Set the provider for user-defined package members */
  setPackageMembersProvider(provider: () => PackageMemberRow[]): void {
    this.packageMembersProvider = provider;
  }

  // ── Public read accessors for self-registered DBA_ view files ────
  private viewReferencesAreResolvable(view: { schema: string; name?: string; queryText: string }, visiting: Set<string> = new Set()): boolean {
    const text = view.queryText ?? '';
    const self = `${view.schema}.${view.name ?? ''}`.toUpperCase();
    if (visiting.has(self)) return true;
    visiting.add(self);
    for (const reference of relationReferences(text)) {
      const name = reference.name.toUpperCase();
      const schema = (reference.qualifier ?? view.schema).toUpperCase();
      if (/^(?:G?V\$|DBA_|ALL_|USER_)/.test(name)) continue;
      if (this.storage.tableExists(schema, name)) continue;
      if (this.storage.viewExists(schema, name)) {
        const referenced = this.storage.getAllViews().find(candidate => candidate.schema.toUpperCase() === schema && candidate.name.toUpperCase() === name);
        if (referenced === undefined || this.viewReferencesAreResolvable(referenced, visiting)) continue;
        return false;
      }
      if (this.storage.getSynonym(schema, name) || this.storage.getSynonym('PUBLIC', name)) continue;
      return false;
    }
    return true;
  }

  /** Stored PL/SQL units (DBA_SOURCE / DBA_PROCEDURES). */
  getStoredUnits(): StoredUnit[] { return this.storedUnitsProvider?.() ?? []; }

  readonly privilegeCapture = new PrivilegeCaptureManager(this);

  private codeRoleGrants: Array<{ owner: string; name: string; type: 'PACKAGE' | 'FUNCTION' | 'PROCEDURE'; role: string; seeded: boolean }> = [
    { owner: 'GSMADMIN_INTERNAL', name: 'DBMS_GSM_DBADMIN', type: 'PACKAGE', role: 'DATAPUMP_EXP_FULL_DATABASE', seeded: true },
    { owner: 'GSMADMIN_INTERNAL', name: 'DBMS_GSM_DBADMIN', type: 'PACKAGE', role: 'DATAPUMP_IMP_FULL_DATABASE', seeded: true },
    { owner: 'GSMADMIN_INTERNAL', name: 'EXCHANGE', type: 'PACKAGE', role: 'DATAPUMP_EXP_FULL_DATABASE', seeded: true },
    { owner: 'GSMADMIN_INTERNAL', name: 'EXCHANGE', type: 'PACKAGE', role: 'DATAPUMP_IMP_FULL_DATABASE', seeded: true },
    { owner: 'SYS', name: 'DBMS_AVTUNE', type: 'PACKAGE', role: 'AVTUNE_PKG_ROLE', seeded: true },
    { owner: 'SYS', name: 'DBMS_AVTUNE_UTIL', type: 'PACKAGE', role: 'AVTUNE_PKG_ROLE', seeded: true },
    { owner: 'SYS', name: 'DBMS_MDX_ODBO', type: 'PACKAGE', role: 'DBMS_MDX_INTERNAL', seeded: true },
  ];

  findStoredUnit(owner: string, name: string, type: string): StoredUnit | undefined {
    return this.getStoredUnits().find(u => u.schema === owner.toUpperCase() && u.name === name.toUpperCase() && u.type === type);
  }

  grantRoleToCode(owner: string, name: string, type: 'PACKAGE' | 'FUNCTION' | 'PROCEDURE', role: string): void {
    const o = owner.toUpperCase(), n = name.toUpperCase(), r = role.toUpperCase();
    if (!this.codeRoleGrants.some(g => g.owner === o && g.name === n && g.type === type && g.role === r)) this.codeRoleGrants.push({ owner: o, name: n, type, role: r, seeded: false });
  }

  revokeRoleFromCode(owner: string, name: string, type: string, role: string): boolean {
    const before = this.codeRoleGrants.length;
    this.codeRoleGrants = this.codeRoleGrants.filter(g => !(g.owner === owner.toUpperCase() && g.name === name.toUpperCase() && g.type === type && g.role === role.toUpperCase()));
    return this.codeRoleGrants.length < before;
  }

  getCodeRoleGrants(): ReadonlyArray<{ owner: string; name: string; type: string; role: string }> {
    this.codeRoleGrants = this.codeRoleGrants.filter(g => g.seeded || (this.roleExists(g.role) && !!this.findStoredUnit(g.owner, g.name, g.type)));
    return this.codeRoleGrants;
  }

  dropRole(name: string): void {
    super.dropRole(name);
    this.codeRoleGrants = this.codeRoleGrants.filter(g => g.role !== name.toUpperCase());
  }
  /** User-defined package members (DBA_PROCEDURES). */
  getPackageMembers(): PackageMemberRow[] { return this.packageMembersProvider?.() ?? []; }
  /** Custom profile overrides (legacy DBA_PROFILES fallback). */
  getProfiles(): ReadonlyMap<string, Map<string, string>> { return this.profiles; }
  /** Object privilege grants (DBA_TAB_PRIVS). */
  getTablePrivilegeGrants(): ReadonlyArray<CatalogPrivilege> { return this.tabPrivileges; }
  /** Rows backing DBA_VIEWS / ALL_VIEWS / USER_VIEWS. */
  getCatalogViewRows(): (string | number | null)[][] { return this.collectViewRows(); }

  /** Wire in the SecurityEngine after construction. */
  setSecurityEngine(engine: SecurityEngine): void {
    this.securityEngine = engine;
  }

  getSecurityEngine(): SecurityEngine | null {
    return this.securityEngine;
  }

  constructor(storage: OracleStorage, instance: OracleInstance) {
    super();
    this.storage = storage;
    this.instance = instance;
    this.provisionedAt = hostNowDate();
    this.initDefaultUsersAndRoles();
    this.seedPredefinedUnifiedPolicies();
  }

  private initDefaultUsersAndRoles(): void {
    const now = this.provisionedAt;
    this.nextUserId = FIRST_CREATED_USER_ID_19C;
    const defaultUsers: (CatalogUser & { password: string })[] = [
      { username: 'SYS', userId: MAINTAINED_USER_IDS_19C.SYS, defaultTablespace: 'SYSTEM', temporaryTablespace: 'TEMP', accountStatus: 'OPEN', lockDate: null, expiryDate: null, created: MAINTAINED_ACCOUNTS_CREATED_19C, profile: 'DEFAULT', authenticationType: 'PASSWORD', password: ORACLE_CONFIG.SYS_PASSWORD },
      { username: 'SYSTEM', userId: MAINTAINED_USER_IDS_19C.SYSTEM, defaultTablespace: 'SYSTEM', temporaryTablespace: 'TEMP', accountStatus: 'OPEN', lockDate: null, expiryDate: null, created: MAINTAINED_ACCOUNTS_CREATED_19C, profile: 'DEFAULT', authenticationType: 'PASSWORD', password: 'oracle' },
      { username: 'DBSNMP', userId: MAINTAINED_USER_IDS_19C.DBSNMP, defaultTablespace: 'SYSAUX', temporaryTablespace: 'TEMP', accountStatus: 'LOCKED', lockDate: now, expiryDate: null, created: MAINTAINED_ACCOUNTS_CREATED_19C, profile: 'DEFAULT', authenticationType: 'NONE', password: '' },
      { username: 'HR', userId: this.nextUserId++, defaultTablespace: 'USERS', temporaryTablespace: 'TEMP', accountStatus: 'OPEN', lockDate: null, expiryDate: null, created: now, profile: 'DEFAULT', authenticationType: 'PASSWORD', password: 'hr' },
      { username: 'SCOTT', userId: this.nextUserId++, defaultTablespace: 'USERS', temporaryTablespace: 'TEMP', accountStatus: 'OPEN', lockDate: null, expiryDate: null, created: now, profile: 'DEFAULT', authenticationType: 'PASSWORD', password: 'tiger' },
      { username: 'FCUBSLIVE', userId: this.nextUserId++, defaultTablespace: 'USERS', temporaryTablespace: 'TEMP', accountStatus: 'OPEN', lockDate: null, expiryDate: null, created: now, profile: 'DEFAULT', authenticationType: 'PASSWORD', password: 'fcubs' },
    ];
    for (const u of defaultUsers) {
      const { password, ...user } = u;
      this.createUser(user);
      this.setPassword(u.username, password);
    }
    for (const account of MAINTAINED_ACCOUNTS_19C) {
      this.createUser({ username: account.username, userId: MAINTAINED_USER_IDS_19C[account.username], defaultTablespace: account.defaultTablespace, temporaryTablespace: 'TEMP', accountStatus: account.accountStatus, lockDate: account.accountStatus === 'EXPIRED & LOCKED' ? MAINTAINED_ACCOUNTS_CREATED_19C : account.accountStatus === 'LOCKED' ? now : null, expiryDate: null, created: MAINTAINED_ACCOUNTS_CREATED_19C, profile: account.profile, authenticationType: account.authenticationType });
    }

    // Classic Oracle 19c roles + their canonical privileges
    // (one declarative table per role in security/classicRoles.ts).
    provisionClassicRoles(this);
    seedCatalogRoleObjectGrants(this);

    for (const account of ['SYS', 'SYSTEM'] as const) {
      for (const [privilege, adminOption] of BUILTIN_ACCOUNT_SYSTEM_PRIVILEGES[account]) this.grantSystemPrivilege(account, privilege, adminOption);
    }
    for (const account of ['SYS', 'SYSTEM'] as const) {
      for (const [role, adminOption] of BUILTIN_ACCOUNT_ROLES[account]) this.grantRole(account, role, adminOption);
    }

    for (const [account, grants] of Object.entries(MAINTAINED_ACCOUNT_GRANTS_19C)) {
      for (const [privilege, adminOption] of grants.privileges) this.grantSystemPrivilege(account, privilege, adminOption);
      for (const [role, adminOption] of grants.roles) this.grantRole(account, role, adminOption);
    }

    // HR, SCOTT, and FCUBSLIVE get basic privileges
    for (const u of ['HR', 'SCOTT', 'FCUBSLIVE']) {
      this.grantRole(u, 'CONNECT');
      this.grantRole(u, 'RESOURCE');
      this.grantSystemPrivilege(u, 'CREATE SESSION');
      this.grantSystemPrivilege(u, 'CREATE TABLE');
      this.grantSystemPrivilege(u, 'CREATE VIEW');
      this.grantSystemPrivilege(u, 'CREATE SEQUENCE');
      this.grantSystemPrivilege(u, 'UNLIMITED TABLESPACE');
    }
  }

  // ── Authentication ───────────────────────────────────────────────

  authenticate(username: string, password: string): boolean {
    const upper = username.toUpperCase();
    if (!this.userExists(upper)) return false;
    const stored = this.passwords.get(upper);
    if (stored === undefined) return false;
    return stored === password;
  }

  initialPasswordFile(): PasswordFile {
    return PasswordFile.create('12.2', [passwordEntry('SYS', ['SYSDBA', 'SYSOPER'], this.getStoredVerifiers('SYS')?.spare4 ?? null)]);
  }

  private passwordFile(): PasswordFile | null {
    if (this.instance.getParameter('remote_login_passwordfile')?.toUpperCase() === 'NONE') return null;
    const content = this.instance.hasDeviceFilesystem()
      ? this.instance.readDeviceFile(passwordFilePath(this.instance.config.sid))
      : this.passwordFileWithoutDisk ??= this.initialPasswordFile().render();
    if (content === null) return null;
    return isLegacyPasswordFile(content) ? this.initialPasswordFile() : PasswordFile.parse(content);
  }

  private writePasswordFile(file: PasswordFile): void {
    if (this.instance.hasDeviceFilesystem()) this.instance.writeDeviceFile(passwordFilePath(this.instance.config.sid), file.render(), PASSWORD_FILE_MODE);
    else this.passwordFileWithoutDisk = file.render();
  }

  grantAdminPrivilege(grantee: string, privilege: string): void {
    const file = this.passwordFile();
    if (file === null) throw oracleFailure(ORACLE_ERRORS.ORA_01994);
    const user = this.getUser(grantee.toUpperCase());
    const entry = file.find(grantee) ?? {
      ...passwordEntry(grantee, [], this.getStoredVerifiers(grantee)?.spare4 ?? null),
      profile: file.format === '12.2' ? user?.profile ?? null : null,
    };
    this.writePasswordFile(file.with({ ...entry, privileges: new Set([...entry.privileges, privilege.toUpperCase()]) }));
  }

  revokeAdminPrivilege(grantee: string, privilege: string): void {
    const file = this.passwordFile();
    const entry = file?.find(grantee);
    if (!file || !entry) return;
    const privileges = new Set([...entry.privileges].filter(held => held !== privilege.toUpperCase()));
    this.writePasswordFile(privileges.size === 0 ? file.without(grantee) : file.with({ ...entry, privileges }));
  }

  mayRevokeAdminPrivilege(username: string, privilege: string): boolean {
    const file = this.passwordFile();
    return file === null || file.find(username)?.privileges.has(privilege.toUpperCase()) === true;
  }

  authenticatesByPasswordFile(username: string, password: string, privilege: string): boolean {
    const entry = this.passwordFile()?.find(username);
    return entry !== undefined && entry.verifier !== null && entry.privileges.has(privilege.toUpperCase()) && entry.verifier === passwordVerifier(username, password);
  }

  recordPasswordFileLogin(username: string): void {
    const file = this.passwordFile();
    const entry = file?.find(username);
    if (!file || !entry || file.format !== '12.2') return;
    this.writePasswordFile(file.with({ ...entry, lastLoginMs: this.instance.hostClock().nowMs() }));
  }

  getPasswordFileMembers(): readonly PasswordFileEntry[] {
    return this.passwordFile()?.members ?? [];
  }

  private updatePasswordFileVerifier(username: string): void {
    const file = this.passwordFile();
    const entry = file?.find(username);
    if (file && entry) this.writePasswordFile(file.with({ ...entry, authentication: 'PASSWORD', externalName: null, verifier: this.getStoredVerifiers(username)?.spare4 ?? null }));
  }

  private storedVerifiers: Map<string, OracleStoredVerifiers> = new Map();

  getStoredPassword(username: string): string | undefined {
    return this.passwords.get(username.toUpperCase());
  }

  forgetPassword(username: string): void {
    const upper = username.toUpperCase();
    this.passwords.delete(upper);
    this.storedVerifiers.delete(upper);
  }

  setPassword(username: string, password: string): void {
    const upper = username.toUpperCase();
    this.passwords.set(upper, password);
    this.storedVerifiers.delete(upper);
  }

  changeUserPassword(username: string, password: string, oldPassword?: string): void {
    const upper = username.toUpperCase();
    const user = this.getUser(upper);
    this.getSecurityEngine()?.changePassword(upper, password, user?.profile ?? 'DEFAULT', oldPassword);
    this.setPassword(upper, password);
    this.updatePasswordFileVerifier(upper);
    if (user) {
      user.authenticationType = 'PASSWORD';
      user.externalName = undefined;
    }
  }

  getStoredVerifiers(username: string): OracleStoredVerifiers | undefined {
    const upper = username.toUpperCase();
    const stored = this.storedVerifiers.get(upper);
    if (stored) return stored;
    const password = this.passwords.get(upper);
    if (password === undefined) return undefined;
    const derived = deriveStoredVerifiers(upper, password);
    this.storedVerifiers.set(upper, derived);
    return derived;
  }

  /** Distinguished name registered for IDENTIFIED GLOBALLY users. */
  private externalNames: Map<string, string> = new Map();

  setExternalName(username: string, dn: string): void {
    this.externalNames.set(username.toUpperCase(), dn);
  }

  getExternalName(username: string): string | undefined {
    return this.externalNames.get(username.toUpperCase());
  }

  /** Plaintext role password (CREATE ROLE x IDENTIFIED BY pw); checked at SET ROLE. */
  private rolePasswords: Map<string, string> = new Map();

  setRolePassword(role: string, password: string): void {
    this.rolePasswords.set(role.toUpperCase(), password);
  }

  clearRolePassword(role: string): void {
    this.rolePasswords.delete(role.toUpperCase());
  }

  getRolePassword(role: string): string | undefined {
    return this.rolePasswords.get(role.toUpperCase());
  }

  // ── Column-level privileges (DBA_COL_PRIVS backing store) ─────────

  private colPrivileges: Array<{
    grantee: string;
    grantor: string;
    objectSchema: string;
    objectName: string;
    columnName: string;
    privilege: string;
    grantable: boolean;
  }> = [];

  grantColumnPrivilege(
    grantee: string, privilege: string, objectSchema: string, objectName: string,
    columnName: string, grantor: string = 'SYS', grantable: boolean = false,
  ): void {
    const upper = {
      grantee: grantee.toUpperCase(),
      privilege: privilege.toUpperCase(),
      objectSchema: objectSchema.toUpperCase(),
      objectName: objectName.toUpperCase(),
      columnName: columnName.toUpperCase(),
    };
    // Idempotent: identical grant collapses to one row (Oracle behavior).
    const exists = this.colPrivileges.some(p =>
      p.grantee === upper.grantee && p.privilege === upper.privilege &&
      p.objectSchema === upper.objectSchema && p.objectName === upper.objectName &&
      p.columnName === upper.columnName);
    if (exists) return;
    this.colPrivileges.push({ ...upper, grantor: grantor.toUpperCase(), grantable });
  }

  revokeColumnPrivilege(
    grantee: string, privilege: string, objectSchema: string, objectName: string,
    columnName: string,
  ): void {
    const g = grantee.toUpperCase(), p = privilege.toUpperCase();
    const os = objectSchema.toUpperCase(), on = objectName.toUpperCase(), c = columnName.toUpperCase();
    this.colPrivileges = this.colPrivileges.filter(row =>
      !(row.grantee === g && row.privilege === p
        && row.objectSchema === os && row.objectName === on && row.columnName === c));
  }

  override forgetObjectPrivileges(objectSchema: string, objectName: string): void {
    super.forgetObjectPrivileges(objectSchema, objectName);
    const sch = objectSchema.toUpperCase();
    const obj = objectName.toUpperCase();
    this.colPrivileges = this.colPrivileges.filter(row => !(row.objectSchema === sch && row.objectName === obj));
  }

  getColumnPrivileges(): ReadonlyArray<{
    grantee: string; grantor: string; objectSchema: string; objectName: string;
    columnName: string; privilege: string; grantable: boolean;
  }> {
    return this.colPrivileges;
  }

  // ── Default role specification (per-user) ─────────────────────────

  private defaultRoleSpecs: Map<string, { mode: 'ALL' | 'NONE' | 'LIST' | 'EXCEPT'; roles: string[] }>
    = new Map();

  setDefaultRoleSpec(username: string, spec: { mode: 'ALL' | 'NONE' | 'LIST' | 'EXCEPT'; roles: string[] }): void {
    this.defaultRoleSpecs.set(username.toUpperCase(), {
      mode: spec.mode,
      roles: spec.roles.map(r => r.toUpperCase()),
    });
  }

  /** Whether `role` is enabled by default for `username`. ALL is the implicit fallback. */
  roleNeedsAuthentication(role: string): boolean {
    if (this.getAllRoles().some(r => r.name === role.toUpperCase() && (r.authenticationType === 'APPLICATION' || r.authenticationType === 'EXTERNAL' || r.authenticationType === 'GLOBAL'))) return true;
    return this.getRolePassword(role) !== undefined;
  }

  isDefaultRole(username: string, role: string): boolean {
    if (this.roleNeedsAuthentication(role)) return false;
    const spec = this.defaultRoleSpecs.get(username.toUpperCase());
    if (!spec) return true;                            // implicit ALL
    const r = role.toUpperCase();
    switch (spec.mode) {
      case 'ALL':    return true;
      case 'NONE':   return false;
      case 'LIST':   return spec.roles.includes(r);
      case 'EXCEPT': return !spec.roles.includes(r);
    }
  }

  /** Allocate a unique user ID for new users */
  allocateUserId(): number {
    return this.nextUserId++;
  }

  resumeUserIds(): void {
    this.nextUserId = Math.max(this.nextUserId, ...this.getAllUsers().map((user) => user.userId + 1).filter((next) => next < RESERVED_USER_IDS_FROM));
  }

  // ── Audit trail recording ──────────────────────────────────────

  /** Record an audit trail entry */
  auditTrailMode(): { none: boolean; db: boolean; os: boolean; xml: boolean; extended: boolean } {
    const raw = String(this.instance.getParameter('audit_trail') ?? 'DB').toUpperCase().replace(/\s+/g, '');
    const none = raw === 'NONE' || raw === 'FALSE';
    return {
      none,
      db: !none && (raw === 'DB' || raw === 'TRUE' || raw.startsWith('DB,')),
      os: !none && raw === 'OS',
      xml: !none && raw.startsWith('XML'),
      extended: raw.endsWith(',EXTENDED'),
    };
  }

  private auditEntryCounters = new Map<number, number>();

  recordAudit(
    entry: Partial<AuditEntry> & Pick<AuditEntry, 'username' | 'actionName' | 'returncode'>,
    context: AuditRecordContext = {},
  ): void {
    const mode = this.auditTrailMode();
    if (!mode.db && !mode.os) return;
    const sessionId = entry.sessionId ?? this.sessionId;
    const entryId = (this.auditEntryCounters.get(sessionId) ?? 0) + 1;
    this.auditEntryCounters.set(sessionId, entryId);
    const record: AuditEntry = {
      entryId,
      statementId: entry.statementId ?? entryId,
      scn: entry.scn ?? null,
      grantee: entry.grantee ?? null,
      sysPrivilege: entry.sysPrivilege ?? null,
      objPrivilege: entry.objPrivilege ?? null,
      adminOption: entry.adminOption ?? null,
      auditOption: entry.auditOption ?? null,
      sessionId,
      osUsername: entry.osUsername ?? 'oracle',
      userhost: entry.userhost ?? 'localhost',
      terminal: entry.terminal ?? 'pts/0',
      timestamp: entry.timestamp ?? hostNowDate(),
      username: entry.username,
      actionName: entry.actionName,
      objName: entry.objName ?? null,
      objOwner: entry.objOwner ?? null,
      returncode: entry.returncode,
      privUsed: entry.privUsed ?? null,
      sqlText: mode.extended ? (entry.sqlText ?? null) : null,
      statementType: entry.statementType ?? entry.actionName,
      commentText: context.commentText ?? null,
      osProcess: context.process ? String(context.process.spid) : null,
      logoff: context.logoff ?? null,
    };
    if (mode.os) {
      if (context.process) {
        this.instance.osAuditTrail.append(context.process, standardAuditRecord(standardAuditFields(record, this.instance.getDbId())));
      }
      return;
    }
    this.auditTrail.push(record);
    if (this.auditTrail.length > OracleCatalog.MAX_AUDIT_ENTRIES) {
      this.auditTrail.splice(0, this.auditTrail.length - OracleCatalog.MAX_AUDIT_ENTRIES);
    }
  }

  private sessionAudited(username: string, returncode: number, privilege = 'CREATE SESSION'): boolean {
    return decideClassicAudit(
      { user: username.toUpperCase(), action: 'LOGON', returncode, objectOwner: null, objectName: null, objectType: null, privilegesUsed: [privilege] },
      { statementOptions: () => this.stmtAuditOpts, sessionOptions: () => [], objectMode: () => undefined },
    ).audited;
  }

  /** Record a successful or failed LOGON */
  recordLogon(
    username: string, sessionId: number, returncode: number, osUsername = 'oracle', userhost = 'localhost',
    terminal = 'pts/0', privilege = 'CREATE SESSION',
    unified: { conditionHolds: (policy: UnifiedAuditPolicy) => boolean; mandatory: boolean } = { conditionHolds: () => false, mandatory: false },
    context: AuditRecordContext = {},
  ): void {
    const user = username.toUpperCase();
    if (!ADMINISTRATIVE_PRIVILEGES.has(privilege) && this.sessionAudited(username, returncode, privilege)) {
      this.recordAudit({
        sessionId, username: user, actionName: 'LOGON', returncode, osUsername, userhost, terminal,
        privUsed: privilege, statementType: 'LOGON',
      }, context);
    }
    const hits = this.unifiedPolicies.matching({
      user, action: 'LOGON', returncode, privilegesUsed: [privilege], objectOwner: null, objectName: null,
      objectType: null, component: 'Standard', topLevel: true,
      grantedRoles: () => this.securityEngine?.privileges.getGrantedRoles(user) ?? [],
    }, unified.conditionHolds, context.unifiedAudit?.enablements ?? null);
    if (hits.length === 0 && !unified.mandatory) return;
    this.recordUnifiedAudit({
      sessionId, username: user, actionName: 'LOGON', returncode, osUsername, userhost, terminal,
      timestamp: hostNowDate(), objName: null, objOwner: null, sqlText: null,
      privUsed: returncode === 0 ? context.unifiedAudit?.administrativePrivilege ?? privilege : null,
      statementType: 'LOGON', policies: hits.join(', '),
    }, context);
  }

  /** Record a LOGOFF */
  recordLogoff(
    username: string, sessionId: number, osUsername = 'oracle', userhost = 'localhost', terminal = 'pts/0',
    privilege = 'CREATE SESSION',
    unified: { conditionHolds: (policy: UnifiedAuditPolicy) => boolean; mandatory: boolean } = { conditionHolds: () => false, mandatory: false },
    context: AuditRecordContext = {},
    ending: 'LOGOFF' | 'LOGOFF BY CLEANUP' = 'LOGOFF',
  ): void {
    const user = username.toUpperCase();
    if (!ADMINISTRATIVE_PRIVILEGES.has(privilege) && this.sessionAudited(username, 0)) {
      this.recordAudit({
        sessionId, username: user, actionName: ending, returncode: 0, osUsername, userhost, terminal,
        privUsed: privilege, statementType: ending,
      }, context);
    }
    const hits = this.unifiedPolicies.matching({
      user, action: 'LOGOFF', returncode: 0, privilegesUsed: [privilege], objectOwner: null, objectName: null,
      objectType: null, component: 'Standard', topLevel: true,
      grantedRoles: () => this.securityEngine?.privileges.getGrantedRoles(user) ?? [],
    }, unified.conditionHolds, context.unifiedAudit?.enablements ?? null);
    if (hits.length === 0 && !unified.mandatory) return;
    this.recordUnifiedAudit({
      sessionId, username: user, actionName: 'LOGOFF', returncode: 0, osUsername, userhost, terminal,
      timestamp: hostNowDate(), objName: null, objOwner: null, sqlText: null,
      privUsed: context.unifiedAudit?.administrativePrivilege ?? null,
      statementType: 'LOGOFF', policies: hits.join(', '),
    }, context);
  }

  purgeAuditTrail(before: Date | null): number {
    const kept = this.auditTrail.filter(e => before === null || e.timestamp.getTime() >= before.getTime());
    const removed = this.auditTrail.length - kept.length;
    this.auditTrail = kept;
    return removed;
  }

  purgeFgaTrail(before: Date | null): number {
    const kept = this.fgaTrail.filter(e => before === null || e.timestamp.getTime() >= before.getTime());
    const removed = this.fgaTrail.length - kept.length;
    this.fgaTrail = kept;
    return removed;
  }

  purgeUnifiedTrail(before: Date | null): number {
    const kept = this.unifiedAuditTrail.filter(e => before === null || e.timestamp.getTime() >= before.getTime());
    const removed = this.unifiedAuditTrail.length - kept.length;
    this.unifiedAuditTrail = kept;
    return removed;
  }

  /** Read-only snapshot of the audit trail (most recent last). */
  getAuditTrail(): readonly AuditEntry[] { return this.auditTrail; }

  // ── Unified audit trail ────────────────────────────────────────

  private unifiedAuditTrail: UnifiedAuditEntry[] = [];

  recordComponentAction(user: string, component: UnifiedActionComponent, action: string, details: Partial<UnifiedAuditEntry> = {}, unifiedAudit: UnifiedAuditSession | null = null): void {
    const username = user.toUpperCase();
    const hits = this.unifiedPolicies.matching({
      user: username, action, returncode: 0, privilegesUsed: [], objectOwner: null, objectName: null, objectType: null,
      component, topLevel: true, grantedRoles: () => this.securityEngine?.privileges.getGrantedRoles(username) ?? [],
    }, () => true, unifiedAudit?.enablements ?? null);
    if (hits.length === 0) return;
    this.recordUnifiedAudit({
      sessionId: 0, username, actionName: action, returncode: 0, osUsername: 'oracle', userhost: 'localhost', terminal: 'pts/0',
      timestamp: hostNowDate(), objName: null, objOwner: null, privUsed: null, sqlText: null, statementType: action,
      auditType: component, policies: hits.join(', '), ...details,
    }, { unifiedAudit });
  }

  private static readonly USER_VIEW_PRINCIPAL_COLUMN: Readonly<Record<string, string>> = {
    USER_USERS: 'USERNAME', USER_ROLE_PRIVS: 'GRANTEE', USER_SYS_PRIVS: 'GRANTEE', USER_TS_QUOTAS: 'USERNAME', USER_PROXIES: 'PROXY',
  };

  private static readonly RMAN_ACTION_NAME = 'RMAN ACTION';
  private static readonly RMAN_STATUS_ROW_SQL = 'begin sys.dbms_backup_restore.createRmanStatusRow( level        => :level, parent_id    => :pid, parent_stamp => :pts, status       => :status, command_id   => :command_id, operation    => :operation, row_id       => :row_id, row_stamp    => :row_stamp, flags        => :flags); end;';

  recordRmanAudit(
    session: { readonly recid: number; readonly stamp: number } | null, user: string,
    rman: { operation: string; objectType: string | null; deviceType: string },
    returncode: number,
  ): void {
    this.recordUnifiedAudit({
      sessionId: 0, username: user.toUpperCase(), actionName: OracleCatalog.RMAN_ACTION_NAME, returncode, osUsername: 'oracle', userhost: 'localhost',
      terminal: 'pts/0', timestamp: hostNowDate(), objName: null, objOwner: null, privUsed: null, sqlText: OracleCatalog.RMAN_STATUS_ROW_SQL,
      statementType: OracleCatalog.RMAN_ACTION_NAME, auditType: 'RMAN_AUDIT', policies: 'ORA$MANDATORY',
      rmanSessionRecid: session?.recid ?? null, rmanSessionStamp: session?.stamp ?? null, rmanOperation: rman.operation,
      rmanObjectType: rman.objectType, rmanDeviceType: rman.deviceType,
    });
  }

  recordUnifiedAudit(entry: UnifiedAuditEntry, context: Pick<AuditRecordContext, 'process' | 'unifiedAudit'> = {}): void {
    const session = context.unifiedAudit;
    const origin: Partial<UnifiedAuditEntry> = session === undefined || session === null ? {} : {
      sessionId: session.sessionId, username: session.dbUsername ?? '', currentUser: session.currentUser,
      authenticationType: session.authenticationType, programName: session.programName, entryId: session.nextEntryId(),
    };
    const recorded: UnifiedAuditEntry = {
      scn: this.instance.getCurrentScn(), osProcess: context.process ? String(context.process.spid) : null, ...entry, ...origin,
    };
    this.unifiedAuditTrail.push(recorded);
    this.instance.osAuditTrail.sendUnified(Number(recorded.osProcess ?? 0), () => {
      const component = recorded.auditType ?? 'Standard';
      return unifiedSyslogMessage({
        type: unifiedAuditTypeNumber(component), dbid: this.instance.getDbId(), sessionId: recorded.sessionId, clientId: recorded.clientIdentifier ?? null,
        entryId: recorded.entryId ?? 1, statementId: recorded.statementId ?? 1, databaseUser: recorded.username,
        currentUser: recorded.currentUser ?? recorded.username, action: unifiedActionNumber(component, recorded.actionName),
        returncode: recorded.returncode, schema: recorded.objOwner, objectName: recorded.objName,
      });
    });
    if (this.unifiedAuditTrail.length > OracleCatalog.MAX_AUDIT_ENTRIES) {
      this.unifiedAuditTrail.splice(0, this.unifiedAuditTrail.length - OracleCatalog.MAX_AUDIT_ENTRIES);
    }
  }

  getUnifiedAuditTrail(): readonly UnifiedAuditEntry[] { return this.unifiedAuditTrail; }


  // ── Materialized views ────────────────────────────────────────────
  //
  // The MV container rows live in storage as a real table (that is what
  // makes SELECT work); this registry holds what makes it a materialized
  // view: the defining query, refresh metadata, and staleness. DML on a
  // base table flips dependent MVs to STALE (executor choke point).

  private materializedViews: Map<string, MaterializedViewMeta> = new Map();
  private pendingStaleViews: Set<MaterializedViewMeta> = new Set();
  private static mvKey(owner: string, name: string): string {
    return `${owner.toUpperCase()}.${name.toUpperCase()}`;
  }

  registerMaterializedView(meta: MaterializedViewMeta): void {
    this.materializedViews.set(OracleCatalog.mvKey(meta.owner, meta.name), meta);
  }

  getMaterializedView(owner: string, name: string): MaterializedViewMeta | undefined {
    return this.materializedViews.get(OracleCatalog.mvKey(owner, name));
  }

  getMaterializedViews(): readonly MaterializedViewMeta[] {
    return [...this.materializedViews.values()];
  }

  dropMaterializedView(owner: string, name: string): boolean {
    return this.materializedViews.delete(OracleCatalog.mvKey(owner, name));
  }

  readonly tableHistory = new TableHistory();

  // ── Database links ────────────────────────────────────────────────

  private dbLinks: Map<string, DbLinkMeta> = new Map();

  registerDbLink(meta: DbLinkMeta): void {
    this.dbLinks.set(OracleCatalog.mvKey(meta.owner, meta.name), meta);
  }

  getDbLink(owner: string, name: string): DbLinkMeta | undefined {
    return this.dbLinks.get(OracleCatalog.mvKey(owner, name));
  }

  getDbLinks(): readonly DbLinkMeta[] {
    return [...this.dbLinks.values()];
  }

  dropDbLink(owner: string, name: string): boolean {
    return this.dbLinks.delete(OracleCatalog.mvKey(owner, name));
  }

  // ── Directory objects ─────────────────────────────────────────────
  // Seeded with DATA_PUMP_DIR, the directory every Oracle install ships
  // with (the former hardcoded DBA_DIRECTORIES row, now a real object).

  private directories: Map<string, DirectoryMeta> = new Map([
    ['DATA_PUMP_DIR', {
      name: 'DATA_PUMP_DIR',
      path: `${ORACLE_CONFIG.BASE}/admin/${ORACLE_CONFIG.SID}/dpdump/`,
      created: hostNowDate(),
    }],
  ]);

  /** CREATE [OR REPLACE] DIRECTORY — replaces any existing binding. */
  registerDirectory(meta: DirectoryMeta): void {
    this.directories.set(meta.name.toUpperCase(), meta);
  }

  getDirectory(name: string): DirectoryMeta | undefined {
    return this.directories.get(name.toUpperCase());
  }

  getDirectories(): readonly DirectoryMeta[] {
    return [...this.directories.values()];
  }

  dropDirectory(name: string): boolean {
    return this.directories.delete(name.toUpperCase());
  }

  readonly applicationContexts = new ApplicationContextCatalog(hostNowDate());

  private mviewLogs: Map<string, MviewLogMeta> = new Map();

  registerMviewLog(meta: MviewLogMeta): void {
    this.mviewLogs.set(OracleCatalog.mvKey(meta.owner, meta.master), meta);
  }

  getMviewLog(owner: string, master: string): MviewLogMeta | undefined {
    return this.mviewLogs.get(OracleCatalog.mvKey(owner, master));
  }

  getMviewLogs(): readonly MviewLogMeta[] {
    return [...this.mviewLogs.values()];
  }

  dropMviewLog(owner: string, master: string): boolean {
    return this.mviewLogs.delete(OracleCatalog.mvKey(owner, master));
  }

  hasMviewLogs(): boolean { return this.mviewLogs.size > 0; }

  mviewLogKeptIn(owner: string, table: string): MviewLogMeta | undefined {
    return this.getMviewLogs().find(log => log.owner === owner && log.logTable === table);
  }

  forgetMaterializedViewsOf(owner: string): void {
    for (const view of this.getMaterializedViews()) if (view.owner === owner) this.dropMaterializedView(owner, view.name);
    for (const log of this.getMviewLogs()) if (log.owner === owner) this.dropMviewLog(owner, log.master);
  }

  private snapshotIds = 0;

  nextSnapshotId(): number { return ++this.snapshotIds; }

  private mviewEvents = 0;

  nextMviewEvent(): number { return ++this.mviewEvents; }

  /** DML touched schema.table — every MV reading it is no longer fresh. */
  markMaterializedViewsStale(schema: string, table: string): void {
    const s = schema.toUpperCase(); const t = table.toUpperCase();
    for (const mv of this.materializedViews.values()) {
      if (mv.baseTables.some(b => b.schema === s && b.table === t)) {
        this.pendingStaleViews.add(mv);
      }
    }
  }

  commitMaterializedViewStaleness(): void {
    for (const mv of this.pendingStaleViews) {
      mv.needsCompile = true;
      if (mv.staleness !== 'UNUSABLE') mv.staleness = 'NEEDS_COMPILE';
    }
    this.pendingStaleViews.clear();
  }

  discardMaterializedViewStaleness(): void {
    this.pendingStaleViews.clear();
  }

  /** Read-only snapshot of statement audit options. */
  getStmtAuditOpts(): readonly StmtAuditOption[] { return this.stmtAuditOpts; }

  /** Add a statement-level audit option */
  addStmtAuditOption(option: StmtAuditOption): void {
    // Remove any existing matching option first
    this.stmtAuditOpts = this.stmtAuditOpts.filter(o =>
      !(o.auditOption === option.auditOption && o.userName === option.userName)
    );
    this.stmtAuditOpts.push(option);
  }

  /** Remove a statement-level audit option */
  removeStmtAuditOption(auditOption: string, userName: string | null): void {
    this.stmtAuditOpts = this.stmtAuditOpts.filter(o =>
      !(o.auditOption === auditOption && o.userName === userName)
    );
  }

  /** Add/replace an object-level audit option (AUDIT action ON obj). */
  setObjectAuditOption(
    schema: string, object: string, action: string, mode: ObjectAuditMode,
  ): void {
    const key = `${schema.toUpperCase()}.${object.toUpperCase()}`;
    const actions = this.objAuditOpts.get(key) ?? new Map<string, ObjectAuditMode>();
    actions.set(action.toUpperCase(), mode);
    this.objAuditOpts.set(key, actions);
  }

  /** Remove an object-level audit option; drops the object once empty. */
  clearObjectAuditOption(schema: string, object: string, action: string): void {
    const key = `${schema.toUpperCase()}.${object.toUpperCase()}`;
    const actions = this.objAuditOpts.get(key);
    if (!actions) return;
    actions.delete(action.toUpperCase());
    if (actions.size === 0) this.objAuditOpts.delete(key);
  }

  private defaultObjectAudit: Map<string, ObjectAuditMode> = new Map();

  setDefaultObjectAuditOption(action: string, mode: ObjectAuditMode): void {
    this.defaultObjectAudit.set(action.toUpperCase(), mode);
  }

  clearDefaultObjectAuditOption(action: string): void {
    this.defaultObjectAudit.delete(action.toUpperCase());
  }

  getDefaultObjectAuditOptions(): ReadonlyMap<string, ObjectAuditMode> { return this.defaultObjectAudit; }

  applyDefaultObjectAuditOptions(schema: string, object: string, objectType: string): void {
    const allowed = objectActionsFor(objectType) ?? [];
    for (const [action, mode] of this.defaultObjectAudit) {
      if (allowed.includes(action)) this.setObjectAuditOption(schema, object, action, mode);
    }
  }

  /** Audit mode configured for one object/action pair, if any. */
  getObjectAuditOption(schema: string, object: string, action: string): ObjectAuditMode | undefined {
    return this.objAuditOpts.get(`${schema.toUpperCase()}.${object.toUpperCase()}`)?.get(action.toUpperCase());
  }

  /** Flattened, read-only snapshot of every object audit option. */
  getObjectAuditOptions(): ObjectAuditOption[] {
    const out: ObjectAuditOption[] = [];
    for (const [key, actions] of this.objAuditOpts) {
      const dot = key.indexOf('.');
      const schema = key.slice(0, dot);
      const object = key.slice(dot + 1);
      for (const [action, mode] of actions) {
        out.push({ schema, object, action, success: mode.success, failure: mode.failure });
      }
    }
    return out;
  }

  /**
   * Resolve the Oracle object type (TABLE / VIEW / SEQUENCE / …) for an
   * owner.object pair from real storage, so DBA_OBJ_AUDIT_OPTS never
   * hardcodes a type. Falls back to a name-only match, then 'TABLE'
   * (Oracle keeps the audit option even after the object is dropped).
   */
  resolveObjectType(schema: string, object: string): string {
    const owner = schema.toUpperCase();
    const name = object.toUpperCase();
    if (this.storage.tableExists(owner, name)) return 'TABLE';
    if (this.storage.viewExists(owner, name)) return 'VIEW';
    if (this.storage.sequenceExists(owner, name)) return 'SEQUENCE';
    const objs = this.enumerateObjects();
    const exact = objs.find(o => o.owner.toUpperCase() === owner && o.name.toUpperCase() === name);
    if (exact) return exact.type;
    const byName = objs.find(o => o.name.toUpperCase() === name);
    return byName ? byName.type : 'TABLE';
  }

  // ── Fine-grained auditing ────────────────────────────────────────

  /** Register a new FGA policy. */
  addFgaPolicy(policy: FgaPolicy): void {
    this.fgaPolicies = this.fgaPolicies.filter(p =>
      !(p.objectSchema === policy.objectSchema && p.objectName === policy.objectName && p.policyName === policy.policyName)
    );
    this.fgaPolicies.push(policy);
  }

  /** Drop an FGA policy by name (and object). */
  dropFgaPolicy(objectSchema: string, objectName: string, policyName: string): void {
    this.fgaPolicies = this.fgaPolicies.filter(p =>
      !(p.objectSchema.toUpperCase() === objectSchema.toUpperCase()
        && p.objectName.toUpperCase() === objectName.toUpperCase()
        && p.policyName.toUpperCase() === policyName.toUpperCase())
    );
  }

  forgetFgaPolicies(objectSchema: string, objectName: string): void {
    this.fgaPolicies = this.fgaPolicies.filter(policy => policy.objectSchema.toUpperCase() !== objectSchema.toUpperCase() || policy.objectName.toUpperCase() !== objectName.toUpperCase());
  }

  getFgaPolicies(): readonly FgaPolicy[] { return this.fgaPolicies; }

  /** Record an FGA audit hit (matching policy executed). */
  recordFgaAudit(rec: FgaAuditRecord): void {
    this.fgaTrail.push(rec);
    if (this.fgaTrail.length > OracleCatalog.MAX_AUDIT_ENTRIES) {
      this.fgaTrail.splice(0, this.fgaTrail.length - OracleCatalog.MAX_AUDIT_ENTRIES);
    }
  }

  getFgaTrail(): readonly FgaAuditRecord[] { return this.fgaTrail; }

  // ── Recyclebin ────────────────────────────────────────────────────

  /**
   * Recyclebin entries — one row per object soft-dropped via
   * `DROP TABLE` (no PURGE). FLASHBACK TABLE … TO BEFORE DROP and
   * PURGE RECYCLEBIN both consult / mutate this map.
   */
  private recyclebin: RecyclebinEntry[] = [];

  recyclebinAdd(entry: Omit<RecyclebinEntry, 'objectName' | 'droptime' | 'dropScn'> & { droptime?: Date }): RecyclebinEntry {
    const objectName = `BIN$${randomId()}==$0`;
    const full: RecyclebinEntry = {
      ...entry,
      objectName,
      droptime: entry.droptime ?? hostNowDate(),
      dropScn: this.instance.getCurrentScn(),
    };
    this.recyclebin.push(full);
    return full;
  }

  /** Find the most recent recyclebin entry matching the original name. */
  recyclebinFindLatest(owner: string, originalName: string): RecyclebinEntry | undefined {
    for (let i = this.recyclebin.length - 1; i >= 0; i--) {
      const e = this.recyclebin[i];
      if (e.owner === owner.toUpperCase() && e.originalName === originalName.toUpperCase()) {
        return e;
      }
    }
    return undefined;
  }

  /** Remove a recyclebin entry by object name (returns true if removed). */
  recyclebinRemove(objectName: string): boolean {
    const idx = this.recyclebin.findIndex(e => e.objectName === objectName);
    if (idx < 0) return false;
    this.recyclebin.splice(idx, 1);
    this.recyclebin = this.recyclebin.filter(e => e.parent !== objectName);
    return true;
  }

  /** Empty the recyclebin (PURGE RECYCLEBIN / DBA_RECYCLEBIN). */
  recyclebinPurgeAll(owner?: string): number {
    if (owner) {
      const upper = owner.toUpperCase();
      const before = this.recyclebin.length;
      this.recyclebin = this.recyclebin.filter(e => e.owner !== upper);
      return before - this.recyclebin.length;
    }
    const n = this.recyclebin.length;
    this.recyclebin = [];
    return n;
  }

  getRecyclebin(): readonly RecyclebinEntry[] { return this.recyclebin; }

  recycledSegments(): SegmentDescription[] {
    return this.recyclebin.filter(entry => entry.segmentBlocks !== undefined).map(entry => ({
      owner: entry.owner, name: entry.objectName, type: entry.type as 'TABLE' | 'INDEX', tablespace: entry.tsName,
      usedBlocks: entry.segmentBlocks!, extentBlocks: allocateExtents(entry.segmentBlocks!),
    }));
  }

  recyclebinReclaim(owner: string, tablespace: string): boolean {
    const oldest = this.recyclebin.find(entry => entry.owner === owner && entry.tsName === tablespace && entry.parent === undefined);
    return oldest !== undefined && this.recyclebinRemove(oldest.objectName);
  }

  isGrantedSystemPrivilege(grantee: string, privilege: string): boolean {
    return this.sysPrivileges.some(grant => grant.grantee === grantee && grant.privilege === privilege);
  }

  recycledTables(): RecycledTable[] {
    return recycledTablesOf(this.recyclebin);
  }

  // ── Supplemental log groups ──────────────────────────────────────

  /**
   * Supplemental log groups defined via `ALTER TABLE … ADD SUPPLEMENTAL
   * LOG GROUP name (col [,col]) [ALWAYS]`. Empty until DBAs add any.
   */
  private supLogGroups: SupplementalLogGroup[] = [];

  addSupplementalLogGroup(g: SupplementalLogGroup): void {
    this.supLogGroups.push(g);
  }

  dropSupplementalLogGroup(owner: string, name: string): boolean {
    const idx = this.supLogGroups.findIndex(g =>
      g.owner === owner.toUpperCase() && g.logGroupName === name.toUpperCase());
    if (idx < 0) return false;
    this.supLogGroups.splice(idx, 1);
    return true;
  }

  getSupplementalLogGroups(): readonly SupplementalLogGroup[] { return this.supLogGroups; }

  // ── Proxy authentication ─────────────────────────────────────────
  //
  // `ALTER USER <client> GRANT CONNECT THROUGH <proxy> [WITH ROLE r]`
  // adds a row here; the matching `REVOKE` variant removes it. The
  // simulator does not actually arbitrate connection routing — the
  // mapping exists so PROXY_USERS reports what real Oracle would.

  private proxyUsers: ProxyGrant[] = [];
  private proxyOnlyUsers = new Set<string>();

  grantProxy(grant: ProxyGrant): void {
    const existing = this.proxyUsers.findIndex(x => x.client === grant.client && x.proxy === grant.proxy);
    if (existing >= 0) this.proxyUsers[existing] = grant;
    else this.proxyUsers.push(grant);
  }

  setProxyOnlyConnect(user: string): void { this.proxyOnlyUsers.add(user.toUpperCase()); }

  isProxyOnlyConnect(user: string): boolean { return this.proxyOnlyUsers.has(user.toUpperCase()); }

  revokeProxy(client: string, proxy: string): boolean {
    const c = client.toUpperCase();
    const p = proxy.toUpperCase();
    const idx = this.proxyUsers.findIndex(x => x.client === c && x.proxy === p);
    if (idx < 0) return false;
    this.proxyUsers.splice(idx, 1);
    return true;
  }

  getProxyUsers(): readonly ProxyGrant[] {
    return this.proxyUsers.map(proxyGrantOf);
  }

  // ── COMMENT ON … IS …  ─────────────────────────────────────────
  //
  // Table / view / column comments persist here so DBA_TAB_COMMENTS
  // and DBA_COL_COMMENTS surface what the DBA wrote.

  systemTriggers(): readonly SystemTrigger[] {
    return this.instance.systemTriggers.list();
  }

  captureDictionary(): () => void {
    return captureFields(this, [
      'users', 'roles', 'sysPrivileges', 'tabPrivileges', 'roleGrants', 'passwords', 'compilationErrors', 'objAuditOpts',
      'profiles', 'storedVerifiers', 'externalNames', 'rolePasswords', 'defaultRoleSpecs', 'materializedViews', 'dbLinks', 'directories',
      'mviewLogs', 'tableComments', 'columnComments', 'objectTimes',
    ]);
  }

  private tableComments = new Map<string, string>();
  private columnComments = new Map<string, string>();

  private static tabCommentKey(schema: string, table: string): string {
    return `${schema.toUpperCase()}.${table.toUpperCase()}`;
  }
  private static colCommentKey(schema: string, table: string, column: string): string {
    return `${schema.toUpperCase()}.${table.toUpperCase()}.${column.toUpperCase()}`;
  }

  setTableComment(schema: string, table: string, text: string): void {
    this.tableComments.set(OracleCatalog.tabCommentKey(schema, table), text);
  }
  setColumnComment(schema: string, table: string, column: string, text: string): void {
    this.columnComments.set(OracleCatalog.colCommentKey(schema, table, column), text);
  }
  getTableComment(schema: string, table: string): string | null {
    return this.tableComments.get(OracleCatalog.tabCommentKey(schema, table)) ?? null;
  }
  getColumnComment(schema: string, table: string, column: string): string | null {
    return this.columnComments.get(OracleCatalog.colCommentKey(schema, table, column)) ?? null;
  }
  renameComments(schema: string, from: string, to: string): void {
    const tableKey = OracleCatalog.tabCommentKey(schema, from);
    const text = this.tableComments.get(tableKey);
    if (text !== undefined) {
      this.tableComments.delete(tableKey);
      this.tableComments.set(OracleCatalog.tabCommentKey(schema, to), text);
    }
    const prefix = `${OracleCatalog.tabCommentKey(schema, from)}.`;
    for (const [key, value] of [...this.columnComments]) {
      if (!key.startsWith(prefix)) continue;
      this.columnComments.delete(key);
      this.columnComments.set(`${OracleCatalog.tabCommentKey(schema, to)}.${key.slice(prefix.length)}`, value);
    }
  }
  renameColumnComment(schema: string, table: string, from: string, to: string): void {
    const fromKey = OracleCatalog.colCommentKey(schema, table, from);
    const text = this.columnComments.get(fromKey);
    if (text === undefined) return;
    this.columnComments.delete(fromKey);
    this.columnComments.set(OracleCatalog.colCommentKey(schema, table, to), text);
  }
  dropColumnComment(schema: string, table: string, column: string): void {
    this.columnComments.delete(OracleCatalog.colCommentKey(schema, table, column));
  }
  getAllTableComments(): ReadonlyMap<string, string> { return this.tableComments; }
  getAllColumnComments(): ReadonlyMap<string, string> { return this.columnComments; }

  // ── Unified audit policies ───────────────────────────────────────

  auditManagement: AuditManagement | null = null;

  readonly instanceConditionResults = new Map<string, boolean>();

  readonly unifiedPolicies = new UnifiedPolicyStore({
    userExists: name => this.userExists(name),
    roleExists: name => this.roleExists(name),
    roleHolds: (role, privilege) => this.sysPrivileges.some(held => held.grantee === role.toUpperCase() && held.privilege === privilege),
    findObject: (schema, name) => {
      if (this.isSysBaseTable(schema, name)) return { type: 'TABLE' };
      const found = this.enumerateObjects().find(o => o.owner.toUpperCase() === schema && o.name.toUpperCase() === name);
      return found ? { type: found.type } : null;
    },
  });

  private seedPredefinedUnifiedPolicies(): void {
    for (const predefined of PREDEFINED_POLICIES) {
      this.unifiedPolicies.create(predefined.spec);
      if (predefined.enabledByDefault) {
        this.unifiedPolicies.enable(predefined.spec.name, 'ALL USERS', [], predefined.enabledByDefault);
      }
    }
  }

  // ── Database Vault ───────────────────────────────────────────────
  //
  // The catalog holds the realms / roles /
  // command rules / factors that an admin would register via
  // DBMS_MACADM. Views read live state. Empty by default — DV is not
  // configured on a fresh install.

  private dvRealms: { name: string; description: string; auditOptions: number; enabled: boolean }[] = [];
  private dvRoles: { name: string; enabled: boolean; ruleSetName: string }[] = [];
  private dvRealmAuth: { realmName: string; grantee: string; authRuleSetName: string; authOptions: string }[] = [];
  private dvCommandRules: { command: string; ruleSetName: string; objectOwner: string; objectName: string; enabled: boolean }[] = [];
  private dvFactors: { name: string; description: string; factorType: string; validateExpr: string; identifyBy: string; labeledBy: string; evalOptions: string; auditOptions: number; failOptions: number }[] = [];

  createDvRealm(name: string, description: string, auditOptions = 1): void {
    this.dvRealms.push({ name: name.toUpperCase(), description, auditOptions, enabled: true });
  }
  createDvRole(name: string, ruleSetName: string): void {
    this.dvRoles.push({ name: name.toUpperCase(), enabled: true, ruleSetName });
  }
  addDvRealmAuth(realmName: string, grantee: string, authRuleSetName = '', authOptions = 'PARTICIPANT'): void {
    this.dvRealmAuth.push({ realmName: realmName.toUpperCase(), grantee: grantee.toUpperCase(), authRuleSetName, authOptions });
  }
  createDvCommandRule(command: string, ruleSetName: string, objectOwner: string, objectName: string): void {
    this.dvCommandRules.push({ command: command.toUpperCase(), ruleSetName, objectOwner: objectOwner.toUpperCase(), objectName: objectName.toUpperCase(), enabled: true });
  }
  createDvFactor(f: { name: string; description: string; factorType: string; validateExpr?: string; identifyBy?: string; labeledBy?: string; evalOptions?: string; auditOptions?: number; failOptions?: number }): void {
    this.dvFactors.push({
      name: f.name.toUpperCase(), description: f.description, factorType: f.factorType,
      validateExpr: f.validateExpr ?? '', identifyBy: f.identifyBy ?? 'BY_CONSTANT',
      labeledBy: f.labeledBy ?? 'BY_SELF', evalOptions: f.evalOptions ?? 'BY_SESSION',
      auditOptions: f.auditOptions ?? 1, failOptions: f.failOptions ?? 1,
    });
  }
  getDvRealms(): readonly { name: string; description: string; auditOptions: number; enabled: boolean }[] { return this.dvRealms; }
  getDvRoles(): readonly { name: string; enabled: boolean; ruleSetName: string }[] { return this.dvRoles; }
  getDvRealmAuth(): readonly { realmName: string; grantee: string; authRuleSetName: string; authOptions: string }[] { return this.dvRealmAuth; }
  getDvCommandRules(): readonly { command: string; ruleSetName: string; objectOwner: string; objectName: string; enabled: boolean }[] { return this.dvCommandRules; }
  getDvFactors(): readonly { name: string; description: string; factorType: string; validateExpr: string; identifyBy: string; labeledBy: string; evalOptions: string; auditOptions: number; failOptions: number }[] { return this.dvFactors; }

  // ── Row-Level Security (Virtual Private Database) ────────────────
  //
  // DBMS_RLS.ADD_POLICY / ADD_GROUPED_POLICY register an RLS policy
  // that the executor would apply as a predicate transform on the
  // target object. The catalog records the policy; views surface it.

  private rlsPolicies: {
    objectOwner: string;
    objectName: string;
    policyName: string;
    policyGroup: string;          // 'SYS_DEFAULT' for ungrouped policies.
    pfOwner: string;
    pfPackage: string | null;
    pfFunction: string;
    statementTypes: { sel: boolean; ins: boolean; upd: boolean; del: boolean; idx: boolean };
    enabled: boolean;
    /** Columns that activate the policy (DBMS_RLS sec_relevant_cols). */
    secRelevantCols: string[];
    secRelevantColsAllRows: boolean;
    policyType: 'STATIC' | 'SHARED_STATIC' | 'CONTEXT_SENSITIVE' | 'SHARED_CONTEXT_SENSITIVE' | 'DYNAMIC';
    /** DBMS_RLS `update_check`: the written row must satisfy the predicate. */
    updateCheck: boolean;
  }[] = [];

  /** Distinct (object, group) tuples shown by DBA_POLICY_GROUPS. */
  private rlsPolicyGroups: { objectOwner: string; objectName: string; policyGroup: string }[] = [];

  /** Application-context drivers shown by DBA_POLICY_CONTEXTS. */
  private rlsPolicyContexts: { objectOwner: string; objectName: string; namespace: string; attribute: string }[] = [];

  addRlsPolicy(p: {
    objectSchema: string; objectName: string; policyName: string;
    functionSchema: string; policyFunction: string;
    statementTypes?: string; policyType?: string;
    policyGroup?: string;
    secRelevantCols?: string;
    secRelevantColsAllRows?: boolean;
    updateCheck?: string | boolean;
  }): void {
    const parts = p.policyFunction.split('.');
    const pkg = parts.length === 2 ? parts[0].toUpperCase() : null;
    const fn = (parts.length === 2 ? parts[1] : parts[0]).toUpperCase();
    // `executeDbmsRlsCall` passes '' for an argument the caller omitted,
    // and '' is neither null nor undefined — `??` would keep it and leave
    // every flag false, disarming a policy Oracle arms for all statement
    // types. The same holds for policy_type and policy_group below.
    const types = (p.statementTypes || 'SELECT,INSERT,UPDATE,DELETE').toUpperCase();
    this.rlsPolicies.push({
      objectOwner: p.objectSchema.toUpperCase(),
      objectName: p.objectName.toUpperCase(),
      policyName: p.policyName.toUpperCase(),
      policyGroup: (p.policyGroup || 'SYS_DEFAULT').toUpperCase(),
      pfOwner: p.functionSchema.toUpperCase(),
      pfPackage: pkg,
      pfFunction: fn,
      statementTypes: {
        sel: types.includes('SELECT'),
        ins: types.includes('INSERT'),
        upd: types.includes('UPDATE'),
        del: types.includes('DELETE'),
        idx: types.includes('INDEX'),
      },
      enabled: true,
      secRelevantCols: (p.secRelevantCols || '').split(',').map(c => c.trim().toUpperCase()).filter(Boolean),
      secRelevantColsAllRows: p.secRelevantColsAllRows === true,
      policyType: (p.policyType || 'DYNAMIC') as 'DYNAMIC',
      updateCheck: typeof p.updateCheck === 'boolean'
        ? p.updateCheck
        : String(p.updateCheck ?? '').trim().toUpperCase() === 'TRUE',
    });
    if (p.policyGroup && p.policyGroup.toUpperCase() !== 'SYS_DEFAULT') {
      const key = `${p.objectSchema.toUpperCase()}.${p.objectName.toUpperCase()}.${p.policyGroup.toUpperCase()}`;
      if (!this.rlsPolicyGroups.some(g => `${g.objectOwner}.${g.objectName}.${g.policyGroup}` === key)) {
        this.rlsPolicyGroups.push({
          objectOwner: p.objectSchema.toUpperCase(),
          objectName: p.objectName.toUpperCase(),
          policyGroup: p.policyGroup.toUpperCase(),
        });
      }
    }
  }

  enableRlsPolicy(objectSchema: string, objectName: string, policyName: string, enable: boolean): boolean {
    const p = this.rlsPolicies.find(x =>
      x.objectOwner === objectSchema.toUpperCase()
      && x.objectName === objectName.toUpperCase()
      && x.policyName === policyName.toUpperCase());
    if (!p) return false;
    p.enabled = enable;
    return true;
  }

  dropRlsPolicy(objectSchema: string, objectName: string, policyName: string): boolean {
    const idx = this.rlsPolicies.findIndex(x =>
      x.objectOwner === objectSchema.toUpperCase()
      && x.objectName === objectName.toUpperCase()
      && x.policyName === policyName.toUpperCase());
    if (idx < 0) return false;
    this.rlsPolicies.splice(idx, 1);
    return true;
  }

  forgetRlsPolicies(objectSchema: string, objectName: string): void {
    this.rlsPolicies = this.rlsPolicies.filter(policy => policy.objectOwner !== objectSchema.toUpperCase() || policy.objectName !== objectName.toUpperCase());
  }

  getRlsPolicies(): readonly typeof this.rlsPolicies[number][] { return this.rlsPolicies; }
  getRlsPolicyGroups(): readonly { objectOwner: string; objectName: string; policyGroup: string }[] { return this.rlsPolicyGroups; }
  getRlsPolicyContexts(): readonly { objectOwner: string; objectName: string; namespace: string; attribute: string }[] { return this.rlsPolicyContexts; }

  /**
   * Resolve a dictionary view to its column metadata — used by DESC
   * so `DESC ALL_VIEWS` succeeds even with no user views in storage.
   *
   * Returns null when the name is not a known catalog view. The schema
   * is taken from the empty `ResultSet` produced by `queryCatalogView`
   * — we never actually scan rows for DESC.
   */
  describeCatalogView(name: string, currentUser: string): { name: string; nullable: boolean; type: string; precision?: number; scale?: number }[] | null {
    const upper = name.toUpperCase();
    // First, treat the well-known dictionary views uniformly via the
    // existing query path. Many of these return an empty result when
    // there is no data — that's fine; we only need the columns.
    const rs = this.queryCatalogView(upper, currentUser);
    if (!rs || !rs.isQuery) return null;
    return rs.columns.map(c => ({
      name: c.name,
      nullable: c.dataType.nullable !== false,
      type: c.dataType.name,
      precision: c.dataType.precision,
      scale: c.dataType.scale,
    }));
  }

  /** Does the dictionary answer for `name` (V$, DBA_/ALL_/USER_, DUAL, registry views)? */
  catalogViewExists(name: string, user: string): boolean {
    return this.queryCatalogView(name, user) !== null;
  }

  /** Is `name` a known built-in dictionary view? */
  isBuiltinCatalogView(name: string): boolean {
    return this.mergedCatalogViews().has(name.toUpperCase());
  }

  /**
   * Match a DML statement against any FGA policy. Returns matching
   * policies (empty if none). Called by the executor before/after a
   * statement to trigger fine-grained audit recording.
   */
  matchFgaPolicies(schema: string, object: string, action: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE'): FgaPolicy[] {
    const sUpper = schema.toUpperCase();
    const oUpper = object.toUpperCase();
    return this.fgaPolicies.filter(p =>
      p.enabled && p.objectSchema.toUpperCase() === sUpper
        && p.objectName.toUpperCase() === oUpper
        && ((action === 'SELECT' && p.select) ||
            (action === 'INSERT' && p.insert) ||
            (action === 'UPDATE' && p.update) ||
            (action === 'DELETE' && p.delete))
    );
  }

  // ── Profile management ──────────────────────────────────────────

  /** Create a custom profile with resource limit overrides */
  createProfile(name: string, limits: Map<string, string>): void {
    const upper = name.toUpperCase();
    this.profiles.set(upper, limits);
    this.securityEngine?.profiles.createProfile(upper, limits);
  }

  /** Alter an existing profile's limits */
  alterProfile(name: string, limits: Map<string, string>): void {
    const upper = name.toUpperCase();
    const existing = this.profiles.get(upper);
    if (!existing && upper !== 'DEFAULT') throw new Error(`Profile ${upper} does not exist`);
    if (existing) {
      for (const [k, v] of limits) existing.set(k, v);
    } else {
      // Altering DEFAULT profile
      const defMap = this.profiles.get('DEFAULT') ?? new Map<string, string>();
      for (const [k, v] of limits) defMap.set(k, v);
      this.profiles.set('DEFAULT', defMap);
    }
    this.securityEngine?.profiles.alterProfile(upper, limits);
  }

  /** Drop a custom profile */
  dropProfile(name: string): void {
    const upper = name.toUpperCase();
    this.profiles.delete(upper);
    if (this.securityEngine?.profiles.profileExists(upper)) {
      this.securityEngine.profiles.dropProfile(upper);
    }
  }

  /** Check if a profile exists */
  profileExists(name: string): boolean {
    const upper = name.toUpperCase();
    if (upper === 'DEFAULT') return true;
    if (this.profiles.has(upper)) return true;
    return this.securityEngine?.profiles.profileExists(upper) ?? false;
  }

  override dropUser(username: string): void {
    const upper = username.toUpperCase();
    this.forgetPassword(upper);
    const passwordFile = this.passwordFile();
    if (passwordFile?.find(upper)) this.writePasswordFile(passwordFile.without(upper));
    super.dropUser(upper);
    this.proxyUsers = this.proxyUsers.filter(grant => grant.client !== upper && grant.proxy !== upper);
    this.proxyOnlyUsers.delete(upper);
  }

  // ── Catalog view queries ─────────────────────────────────────────

  queryCatalogView(
    viewName: string, currentUser: string,
    enabledRoles: ReadonlySet<string> | null = null,
    /**
     * The querying session's OWN instance. On a standalone database this
     * is always `this.instance` (the only one there is); on a RAC member
     * whose catalog is SHARED with the rest of the cluster (see
     * `OracleDatabase`'s `shared` constructor param), `this.instance`
     * would otherwise always resolve to whichever node founded the
     * cluster — every joining node's V$ queries (V$INSTANCE,
     * V$SESSION, V$SYSSTAT, …) need to see THEIR OWN instance's state,
     * not the founder's. `OracleExecutor` passes its own bound instance;
     * defaulting to `this.instance` keeps every existing (non-RAC)
     * caller's behaviour identical.
     */
    instanceOverride?: OracleInstance,
  ): ResultSet | null {
    const upper = viewName.toUpperCase();
    const inst = instanceOverride ?? this.instance;

    const behind = viewBehindSynonym(upper);
    if (behind !== null && findView(upper) === undefined) return this.queryCatalogView(behind, currentUser, enabledRoles, instanceOverride);

    // V$ views
    if (upper.startsWith('V$') || upper.startsWith('V_$')) {
      const canonical = upper.replace('V_$', 'V$');
      return withRealColumnTypes(canonical, this.queryVDollar(canonical, currentUser, inst));
    }

    // GV$ views — in a real RAC cluster, GV$X = UNION ALL of every
    // instance's V$X with an extra INST_ID column. We simulate a
    // single-instance database, so we delegate to the V$ equivalent and
    // prepend INST_ID = 1.
    if (upper.startsWith('GV$') || upper.startsWith('GV_$')) {
      const vName = upper.replace(/^GV_?\$/, 'V$');
      const base = withRealColumnTypes(vName, this.queryVDollar(vName, currentUser, inst));
      if (!base || !base.isQuery) return base;
      if (!namesTheInstance(vName, base.columns)) return base;
      return withRealColumnTypes(`G${vName}`, queryResult(
        [{ name: 'INST_ID', dataType: oracleNumber() }, ...base.columns],
        base.rows.map(r => [1, ...r])
      ));
    }

    // DBA_ views
    if (upper.startsWith('DBA_')) return withRealColumnTypes(upper, this.queryDBA(upper, currentUser));
    if (upper.startsWith('CDB_') && findView(upper) === undefined) {
      return withRealColumnTypes(upper, inContainer(withRealColumnTypes(localViewOf(upper), this.queryDBA(localViewOf(upper), currentUser))));
    }
    // ALL_ views
    if (upper.startsWith('ALL_')) return withRealColumnTypes(upper, this.queryALL(upper, currentUser));
    // USER_ views
    if (upper.startsWith('USER_')) return withRealColumnTypes(upper, this.queryUSER(upper, currentUser));

    // Special tables
    if (upper === 'DICTIONARY') return this.queryDictionary(currentUser);
    if (upper === 'DUAL' || upper === 'SYS.DUAL') return this.queryDual();

    // SYS internal tables (SYS.OBJ$, SYS.TAB$, etc.)
    if (upper.startsWith('SYS.')) {
      const owned = upper.substring(4);
      if (SYS_OWNED_DICTIONARY_VIEW.test(owned) || (currentUser.toUpperCase() === 'SYS' && FIXED_VIEW.test(owned))) {
        return this.queryCatalogView(owned, currentUser, enabledRoles, instanceOverride);
      }
      const internal = this.querySysInternal(owned);
      if (internal === null) return owned.includes('$') ? null : this.queryCatalogView(owned, currentUser, enabledRoles, instanceOverride);
      const reach = this.sysBaseTableReach(currentUser, owned, enabledRoles);
      if (reach === 'sensitive') throw oracleFailure(ORACLE_ERRORS.ORA_01031);
      return reach === 'granted' ? withRealColumnTypes(upper, internal) : null;
    }

    if (upper === UNIFIED_AUDIT_VIEW && !this.canReadUnifiedAuditTrail(currentUser, enabledRoles ?? null)) return null;

    // Generic catalog views registered by `views/*.ts` (PRODUCT_COMPONENT_VERSION,
    // NLS_DATABASE_PARAMETERS, UNIFIED_AUDIT_TRAIL, …).
    const fromRegistry = queryView(upper, {
      instance: this.instance,
      storage: this.storage,
      runtime: this.instance.getRuntimeState(),
      catalog: this,
      currentUser,
      enabledRoles,
      sessionNls: this.queryingSessionNls,
      sessionSid: this.queryingSessionSid,
      sessionContainerId: this.queryingContainerId,
    });
    if (fromRegistry) return withRealColumnTypes(upper, fromRegistry);

    return null;
  }

  private queryDual(): ResultSet {
    return queryResult(
      [{ name: 'DUMMY', dataType: oracleVarchar2(1) }],
      [['X']]
    );
  }

  // ── V$ Dynamic Performance Views ─────────────────────────────────

  private queryVDollar(name: string, _currentUser: string, instanceOverride?: OracleInstance): ResultSet | null {
    if (!this.canAccessFixedView(_currentUser, name)) return null;
    const inst = instanceOverride ?? this.instance;
    // Every V$ view is self-registered under views/*.ts.
    const fromRegistry = queryView(name, {
      instance: inst,
      storage: this.storage,
      runtime: inst.getRuntimeState(),
      catalog: this,
      currentUser: _currentUser,
      sessionNls: this.queryingSessionNls,
      sessionSid: this.queryingSessionSid,
      sessionContainerId: this.queryingContainerId,
    });
    if (fromRegistry) return fromRegistry;
    // Unknown V$/GV$ view → let the executor raise ORA-00942 (table or
    // view does not exist), matching real Oracle's behavior.
    return null;
  }

  // ── DBA_ views ───────────────────────────────────────────────────

  private queryDBA(viewName: string, currentUser: string): ResultSet | null {
    if (!this.canAccessDictionaryViews(currentUser)) return null;
    return this.dictionaryRows(viewName, currentUser);
  }

  private dictionaryRows(viewName: string, currentUser: string, onlyOwner?: string): ResultSet | null {
    const fromRegistry = queryView(viewName, {
      onlyOwner,
      instance: this.instance,
      storage: this.storage,
      runtime: this.instance.getRuntimeState(),
      catalog: this,
      currentUser,
      sessionNls: this.queryingSessionNls,
      sessionSid: this.queryingSessionSid,
      sessionContainerId: this.queryingContainerId,
    });
    return fromRegistry ?? null; // Unknown view — fall through to table lookup
  }

  canAccessDictionaryViews(user: string): boolean {
    if (user === 'SYS') return true;
    const engine = this.getSecurityEngine();
    if (!engine) return true;
    if (engine.privileges.isDba(user)) return true;
    if (engine.privileges.hasSystemPrivilege(user, 'SELECT ANY DICTIONARY')) return true;
    return engine.privileges.getGrantedRoles(user).includes('SELECT_CATALOG_ROLE');
  }

  isSysBaseTable(schema: string, table: string): boolean {
    return schema.toUpperCase() === 'SYS' && findView(`SYS.${table.toUpperCase()}`) !== undefined;
  }

  sysBaseTableReach(currentUser: string, table: string, enabledRoles: ReadonlySet<string> | null): 'granted' | 'sensitive' | 'denied' {
    const engine = this.getSecurityEngine();
    const user = currentUser.toUpperCase();
    const name = table.toUpperCase();
    if (user === 'SYS' || !engine) return 'granted';
    if (['SELECT', 'READ'].some(privilege => engine.privileges.objectPrivilegeSource(user, privilege, 'SYS', name, enabledRoles) !== null)) return 'granted';
    if (!engine.privileges.hasSystemPrivilege(user, 'SELECT ANY DICTIONARY', enabledRoles)) return 'denied';
    return SECURITY_SENSITIVE_SYS_TABLES.has(name) ? 'sensitive' : 'granted';
  }

  isDictionaryView(name: string): boolean {
    const upper = name.toUpperCase();
    const owned = upper.startsWith('SYS.') ? upper.substring(4) : upper;
    if (FIXED_VIEW.test(owned) || /^G?V_\$/.test(owned) || owned === 'DUAL') return false;
    return owned === upper || SYS_OWNED_DICTIONARY_VIEW.test(owned);
  }

  canQueryDictionaryView(user: string, name: string): boolean {
    const upper = name.toUpperCase();
    if (/^(?:DBA|CDB)_/.test(upper)) return this.canAccessDictionaryViews(user.toUpperCase());
    if (/^G?V\$/.test(upper)) return this.canAccessFixedView(user.toUpperCase(), upper);
    if (upper === UNIFIED_AUDIT_VIEW) return this.canReadUnifiedAuditTrail(user, null);
    return true;
  }

  readsDictionaryViewWithoutRoles(user: string, name: string): boolean {
    const queried = queriedViewName(name.toUpperCase());
    const holder = user.toUpperCase();
    const privileges = this.getSecurityEngine()?.privileges;
    const restricted = /^(?:DBA|CDB)_/.test(queried) || (/^G?V\$/.test(queried) && !PUBLIC_FIXED_VIEWS.has(queried.replace(/^GV\$/, 'V$')));
    if (!restricted || holder === 'SYS' || privileges === undefined) return true;
    return privileges.hasSystemPrivilege(holder, 'SELECT ANY DICTIONARY', NO_ROLES)
      || [queried, dictionaryObjectName(queried)].some(object => ['READ', 'SELECT'].some(privilege => privileges.objectPrivilegeSource(holder, privilege, 'SYS', object, NO_ROLES) !== null));
  }

  canReadUnifiedAuditTrail(user: string, enabledRoles: ReadonlySet<string> | null): boolean {
    const privileges = this.getSecurityEngine()?.privileges;
    const upper = user.toUpperCase();
    return upper === 'SYS' || upper === UNIFIED_AUDIT_OWNER || privileges === undefined
      || privileges.hasSystemPrivilege(upper, 'SELECT ANY DICTIONARY', enabledRoles)
      || ['READ', 'SELECT'].some(privilege => privileges.objectPrivilegeSource(upper, privilege, UNIFIED_AUDIT_OWNER, UNIFIED_AUDIT_VIEW, enabledRoles) !== null);
  }

  canExecuteSysPackage(user: string, name: string, enabledRoles: ReadonlySet<string> | null = null): boolean {
    const upper = user.toUpperCase();
    if (upper === 'SYS' || sysPackageAccess(name.toUpperCase()) === null) return true;
    const privileges = this.getSecurityEngine()?.privileges;
    return privileges === undefined || privileges.hasObjectPrivilege(upper, 'EXECUTE', 'SYS', name.toUpperCase(), enabledRoles);
  }

  private canAccessFixedView(user: string, name: string): boolean {
    if (this.canAccessDictionaryViews(user)) return true;
    if (PUBLIC_FIXED_VIEWS.has(name.replace(/^GV\$/, 'V$'))) return true;
    const engine = this.getSecurityEngine();
    if (!engine) return true;
    const underscored = name.replace(/^(G?V)\$/, '$1_$');
    return engine.privileges.hasObjectPrivilege(user, 'SELECT', 'SYS', underscored)
      || engine.privileges.hasObjectPrivilege(user, 'SELECT', 'SYS', name);
  }


  private tableIdCache: { views: number; tables: readonly object[]; shapes: readonly number[]; names: readonly string[]; ids: Map<string, number> } | null = null;

  private tableShape(table: { columns: readonly unknown[]; partitioning?: { partitions?: ReadonlyArray<{ subpartitions?: readonly unknown[] }> } }): number {
    const partitions = table.partitioning?.partitions ?? [];
    return table.columns.length * 10007 + partitions.reduce((sum, partition) => sum + 1 + (partition.subpartitions?.length ?? 0), 0);
  }

  private tableKey(table: object): string {
    const named = table as { schema: string; name: string };
    return `${named.schema}.${named.name}`;
  }

  private tableIdCacheIsCurrent(tables: readonly object[], views: number): boolean {
    const cache = this.tableIdCache;
    if (cache === null || cache.views !== views || cache.tables.length !== tables.length) return false;
    return tables.every((table, index) => cache.tables[index] === table && cache.shapes[index] === this.tableShape(table as Parameters<OracleCatalog['tableShape']>[0]) && cache.names[index] === this.tableKey(table));
  }

  jobObjectId(owner: string, name: string): number | null {
    return this.enumerateObjects().find(object => object.type === 'JOB' && object.owner === owner && object.name === name)?.objectId ?? null;
  }

  objectIdOf(owner: string, name: string): number | null {
    const tables = this.storage.getAllTables();
    const views = this.mergedCatalogViews().size;
    if (!this.tableIdCacheIsCurrent(tables, views)) {
      const ids = new Map<string, number>();
      for (const found of this.enumerateObjects()) {
        if (found.subobject === null && found.type === 'TABLE') ids.set(`${found.owner}.${found.name}`, found.objectId);
      }
      this.tableIdCache = { views, tables: [...tables], shapes: tables.map(table => this.tableShape(table)), names: tables.map(table => this.tableKey(table)), ids };
    }
    return this.tableIdCache!.ids.get(`${owner}.${name}`) ?? null;
  }

  private readonly objectTimes = new Map<string, { created: Date; lastDdl: Date }>();

  objectTimesOf(type: string, owner: string, name: string): { created: Date; lastDdl: Date } {
    const key = `${type}:${owner}.${name}`.toUpperCase();
    let times = this.objectTimes.get(key);
    if (times === undefined) {
      const now = hostNowDate();
      times = { created: now, lastDdl: now };
      this.objectTimes.set(key, times);
    }
    return times;
  }

  stampObjectDdl(action: string, owner: string, name: string, replacing = false, keepsHistory = false): void {
    const [verb, ...rest] = action.split(' ');
    const type = rest.join(' ');
    if (type === '') return;
    const key = `${type}:${owner}.${name}`.toUpperCase();
    const now = hostNowDate();
    if (verb === 'CREATE' || verb === 'ALTER' || verb === 'TRUNCATE') {
      const scn = this.instance.advanceScn();
      if (type === 'TABLE' && !keepsHistory) this.tableHistory.restart(owner, name, { scn, timeMs: now.getTime() });
    }
    if (verb === 'CREATE' && replacing && this.objectTimes.has(key)) this.objectTimes.get(key)!.lastDdl = now;
    else if (verb === 'CREATE') this.objectTimes.set(key, { created: now, lastDdl: now });
    else if (verb === 'DROP') this.objectTimes.delete(key);
    else if (verb === 'ALTER' || verb === 'TRUNCATE') this.objectTimesOf(type, owner, name).lastDdl = now;
  }

  private suppliedObjectsCache: SuppliedObjects | null = null;

  private suppliedObjects(): SuppliedObjects {
    const created = this.instance.createdAt;
    const described = this.mergedCatalogViews();
    const names = this.suppliedNames();
    const known = this.suppliedObjectsCache;
    if (known !== null && known.created === created.getTime() && known.described === described && known.names === names) return known;
    const timestamp = created.toISOString().replace('T', ':').slice(0, 19);
    const objects: EnumeratedObject[] = [];
    const ids = new Set<number>();
    const supply = (owner: string, name: string, type: string, wantedId: number): void => {
      let objectId = wantedId;
      while (ids.has(objectId)) objectId++;
      ids.add(objectId);
      objects.push({
        owner, name, subobject: null, objectId, dataObjectId: null,
        type, created, lastDdl: created, timestamp, status: 'VALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 1, oracleMaintained: 'Y', editionable: false,
      });
    };
    const firstIds = new Map([...described.keys()].map((name, index) => [name, FIRST_DESCRIBED_VIEW_ID + index]));
    let nextSuppliedId = FIRST_SUPPLIED_ID;
    for (const queried of names.views) {
      const object = suppliedObject(queried);
      if (object !== null) supply(object.owner, object.name, object.type, firstIds.get(queried) ?? nextSuppliedId++);
    }
    for (const synonym of names.synonyms) supply('PUBLIC', synonym.name, 'SYNONYM', nextSuppliedId++);
    this.suppliedObjectsCache = { created: created.getTime(), described, names, objects, ids };
    return this.suppliedObjectsCache;
  }

  enumerateObjects(): EnumeratedObject[] {
    const SYS_SCHEMAS = new Set(['SYS', 'SYSTEM', 'XDB', 'OUTLN', 'WMSYS', 'CTXSYS', 'MDSYS', 'ORDSYS', 'DBSNMP']);
    const ts = (d: Date) => d.toISOString().replace('T', ':').slice(0, 19);
    const supplied = this.suppliedObjects();
    const seenIds = new Set<number>();
    const allocId = (seed: number) => { let v = seed; while (seenIds.has(v) || supplied.ids.has(v)) v++; seenIds.add(v); return v; };
    const out: EnumeratedObject[] = [...supplied.objects];
    let nextId = 1000;
    let nextPlanTableId = PLAN_TABLE_OBJECT_ID;

    // Tables.
    for (const t of this.storage.getAllTables()) {
      const { created, lastDdl } = this.objectTimesOf('TABLE', t.schema, t.name);
      const isPlanTable = t.schema === 'SYS' && t.name === PLAN_TABLE_NAME;
      const nextTableId = (): number => allocId(isPlanTable ? nextPlanTableId++ : nextId++);
      const id = nextTableId();
      out.push({
        owner: t.schema, name: t.name, subobject: null,
        objectId: id, dataObjectId: id,
        type: 'TABLE', created, lastDdl,
        timestamp: ts(created), status: 'VALID',
        temporary: t.temporary ? 'Y' : 'N', generated: 'N', secondary: 'N',
        namespace: 1, oracleMaintained: SYS_SCHEMAS.has(t.schema) ? 'Y' : 'N',
      });
      for (const partition of t.partitioning?.partitions ?? []) {
        out.push({
          owner: t.schema, name: t.name, subobject: partition.name,
          objectId: allocId(nextId++), dataObjectId: allocId(nextId++),
          type: 'TABLE PARTITION', created, lastDdl,
          timestamp: ts(created), status: 'VALID',
          temporary: 'N', generated: 'N', secondary: 'N',
          namespace: 1, oracleMaintained: SYS_SCHEMAS.has(t.schema) ? 'Y' : 'N',
        });
        for (const subpartition of partition.subpartitions ?? []) {
          out.push({
            owner: t.schema, name: t.name, subobject: subpartition.name,
            objectId: allocId(nextId++), dataObjectId: allocId(nextId++),
            type: 'TABLE SUBPARTITION', created, lastDdl,
            timestamp: ts(created), status: 'VALID',
            temporary: 'N', generated: 'N', secondary: 'N',
            namespace: 1, oracleMaintained: SYS_SCHEMAS.has(t.schema) ? 'Y' : 'N',
          });
        }
      }
      t.columns.forEach((column, position) => {
        if (!['CLOB', 'BLOB', 'NCLOB'].includes(String(column.dataType.name).toUpperCase())) return;
        const stem = `${String(id).padStart(10, '0')}C${String(position + 1).padStart(5, '0')}$$`;
        out.push({
          owner: t.schema, name: `SYS_LOB${stem}`, subobject: null,
          objectId: nextTableId(), dataObjectId: null,
          type: 'LOB', created, lastDdl,
          timestamp: ts(created), status: 'VALID',
          temporary: 'N', generated: 'Y', secondary: 'N',
          namespace: 8, oracleMaintained: SYS_SCHEMAS.has(t.schema) ? 'Y' : 'N',
        });
        const indexId = nextTableId();
        out.push({
          owner: t.schema, name: `SYS_IL${stem}`, subobject: null,
          objectId: indexId, dataObjectId: indexId,
          type: 'INDEX', created, lastDdl,
          timestamp: ts(created), status: 'VALID',
          temporary: 'N', generated: 'Y', secondary: 'N',
          namespace: 4, oracleMaintained: SYS_SCHEMAS.has(t.schema) ? 'Y' : 'N',
        });
      });
    }

    // User-defined views.
    for (const v of this.storage.getAllViews()) {
      const { created, lastDdl } = this.objectTimesOf('VIEW', v.schema, v.name);
      out.push({
        owner: v.schema, name: v.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'VIEW', created, lastDdl,
        timestamp: ts(created), status: this.getCompilationErrors(v.schema, v.name, 'VIEW') === undefined && !this.isStale('VIEW', v.schema, v.name) && this.viewReferencesAreResolvable(v) ? 'VALID' : 'INVALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 1, oracleMaintained: SYS_SCHEMAS.has(v.schema) ? 'Y' : 'N', editionable: v.noneditionable !== true,
      });
    }

    // Indexes.
    for (const schema of this.storage.getSchemas()) {
      for (const idx of this.storage.getIndexes(schema)) {
        const { created, lastDdl } = this.objectTimesOf('INDEX', schema, idx.name);
        const id = allocId(nextId++);
        out.push({
          owner: schema, name: idx.name, subobject: null,
          objectId: id, dataObjectId: id,
          type: 'INDEX', created, lastDdl,
          timestamp: ts(created), status: 'VALID',
          temporary: 'N', generated: /^SYS_C\d+$/.test(idx.name) ? 'Y' : 'N', secondary: 'N',
          namespace: 4, oracleMaintained: SYS_SCHEMAS.has(schema) ? 'Y' : 'N',
        });
      }
    }

    for (const cluster of this.storage.getAllClusters()) {
      const { created, lastDdl } = this.objectTimesOf('CLUSTER', cluster.schema, cluster.name);
      const id = allocId(nextId++);
      out.push({
        owner: cluster.schema, name: cluster.name, subobject: null,
        objectId: id, dataObjectId: id,
        type: 'CLUSTER', created, lastDdl,
        timestamp: ts(created), status: 'VALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 5, oracleMaintained: 'N',
      });
    }

    // Sequences.
    for (const schema of this.storage.getSchemas()) {
      // BaseStorage exposes sequences indirectly — use getSequence per name
      // by trying known names from getTableNames. To stay correct we expose
      // them via a public helper if available, otherwise skip silently.
      const seqs = (this.storage as unknown as { sequences?: Map<string, Map<string, unknown>> }).sequences;
      const map = seqs?.get(schema);
      if (!map) continue;
      for (const seqName of map.keys()) {
        const { created, lastDdl } = this.objectTimesOf('SEQUENCE', schema, seqName);
        out.push({
          owner: schema, name: seqName, subobject: null,
          objectId: allocId(nextId++), dataObjectId: null,
          type: 'SEQUENCE', created, lastDdl,
          timestamp: ts(created), status: 'VALID',
          temporary: 'N', generated: 'N', secondary: 'N',
          namespace: 1, oracleMaintained: SYS_SCHEMAS.has(schema) ? 'Y' : 'N',
        });
      }
    }

    // Synonyms.
    const synonyms = this.storage.getAllSynonyms();
    const listed = new Set(out.map(o => `${o.owner}.${o.name}`));
    for (const s of synonyms) listed.add(`${s.owner}.${s.name}`);
    for (const s of synonyms) {
      const { created, lastDdl } = this.objectTimesOf('SYNONYM', s.owner, s.name);
      const resolvable = !this.isStale('SYNONYM', s.owner, s.name);
      out.push({
        owner: s.owner, name: s.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'SYNONYM', created, lastDdl,
        timestamp: ts(created), status: resolvable ? 'VALID' : 'INVALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 1, oracleMaintained: s.owner === 'PUBLIC' || SYS_SCHEMAS.has(s.owner) ? 'Y' : 'N',
      });
    }

    for (const mv of this.getMaterializedViews()) {
      const { created, lastDdl } = this.objectTimesOf('MATERIALIZED VIEW', mv.owner, mv.name);
      out.push({
        owner: mv.owner, name: mv.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'MATERIALIZED VIEW', created, lastDdl,
        timestamp: ts(created), status: 'VALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 1, oracleMaintained: SYS_SCHEMAS.has(mv.owner) ? 'Y' : 'N',
      });
    }

    for (const link of this.getDbLinks()) {
      out.push({
        owner: link.owner, name: link.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'DATABASE LINK', created: link.created, lastDdl: link.created,
        timestamp: ts(link.created), status: 'VALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 5, oracleMaintained: 'N',
      });
    }

    for (const d of this.getDirectories()) {
      out.push({
        owner: 'SYS', name: d.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'DIRECTORY', created: d.created, lastDdl: d.created,
        timestamp: ts(d.created), status: 'VALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 4, oracleMaintained: d.name === 'DATA_PUMP_DIR' ? 'Y' : 'N',
      });
    }

    for (const context of this.applicationContexts.all()) {
      out.push({
        owner: 'SYS', name: context.namespace, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'CONTEXT', created: context.created, lastDdl: context.created,
        timestamp: ts(context.created), status: 'VALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: CONTEXT_OBJECT_NAMESPACE, oracleMaintained: context.oracleMaintained ? 'Y' : 'N',
      });
    }

    for (const type of this.instance.types.getObjectTypes()) {
      if (type.predefined || type.owner === 'SYS') continue;
      const { created, lastDdl } = this.objectTimesOf('TYPE', type.owner, type.typeName);
      const versions = this.instance.types.versionOf(type.owner, type.typeName);
      for (let version = versions; version > 0; version--) {
        out.push({
          owner: type.owner, name: type.typeName, subobject: version === versions ? null : `$VSN_${version}`,
          objectId: allocId(nextId++), dataObjectId: null,
          type: 'TYPE', created, lastDdl,
          timestamp: ts(created), status: type.incomplete && type.forward !== true ? 'INVALID' : 'VALID',
          temporary: 'N', generated: 'N', secondary: 'N',
          namespace: 1, oracleMaintained: SYS_SCHEMAS.has(type.owner) ? 'Y' : 'N',
        });
      }
    }

    // Triggers.
    for (const t of this.storage.getAllTriggers()) {
      const { created, lastDdl } = this.objectTimesOf('TRIGGER', t.schema, t.name);
      out.push({
        owner: t.schema, name: t.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'TRIGGER', created, lastDdl,
        timestamp: ts(created), status: t.valid === false ? 'INVALID' : 'VALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 3, oracleMaintained: SYS_SCHEMAS.has(t.schema) ? 'Y' : 'N', editionable: !declaredNoneditionable(t.sourceText ?? ''),
      });
    }

    for (const t of this.instance.systemTriggers.list()) {
      const { created, lastDdl } = this.objectTimesOf('TRIGGER', t.owner, t.name);
      out.push({
        owner: t.owner, name: t.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: 'TRIGGER', created, lastDdl,
        timestamp: ts(created), status: t.valid ? 'VALID' : 'INVALID',
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: 3, oracleMaintained: SYS_SCHEMAS.has(t.owner) ? 'Y' : 'N', editionable: !declaredNoneditionable(t.sourceText ?? ''),
      });
    }

    // Stored PL/SQL units.
    const units = this.storedUnitsProvider?.() ?? [];
    for (const u of units) {
      out.push({
        owner: u.schema, name: u.name, subobject: null,
        objectId: allocId(nextId++), dataObjectId: null,
        type: u.type, created: u.created, lastDdl: u.created,
        timestamp: ts(u.created), status: u.status,
        temporary: 'N', generated: 'N', secondary: 'N',
        namespace: u.type === 'PACKAGE BODY' || u.type === 'TYPE BODY' ? 2 : 1, oracleMaintained: SYS_SCHEMAS.has(u.schema) ? 'Y' : 'N', editionable: !declaredNoneditionable(u.sourceLines[0] ?? ''),
      });
    }

    for (const { owner, name, type } of this.instance.scheduler?.namedObjects() ?? []) {
      const { created, lastDdl } = this.objectTimesOf(type, owner, name);
      out.push({
        owner, name, subobject: null, objectId: allocId(nextId++), dataObjectId: null, type, created, lastDdl,
        timestamp: ts(created), status: 'VALID', temporary: 'N', generated: 'N', secondary: 'N', namespace: 1, oracleMaintained: 'N',
      });
    }
    return out;
  }

  private mergedViewsCache: { size: number; merged: Map<string, CatalogViewEntry> } | null = null;

  private mergedCatalogViews(): Map<string, CatalogViewEntry> {
    const registered = registeredViewCount();
    if (this.mergedViewsCache !== null && this.mergedViewsCache.size === registered) return this.mergedViewsCache.merged;
    const merged = new Map<string, CatalogViewEntry>();
    for (const v of BUILTIN_VIEWS) {
      merged.set(v.name.toUpperCase(), { name: v.name.toUpperCase(), text: v.text, comment: v.comment });
    }
    // Registered views take precedence — everything about the view
    // (including its catalog text/comment) lives in its own file.
    for (const e of listCatalogViewEntries()) {
      merged.set(e.name, e);
    }
    this.mergedViewsCache = { size: registered, merged };
    return merged;
  }

  private suppliedNamesCache: { described: Map<string, CatalogViewEntry>; views: readonly string[]; synonyms: readonly SuppliedSynonym[] } | null = null;

  private suppliedNames(): { views: readonly string[]; synonyms: readonly SuppliedSynonym[] } {
    const described = this.mergedCatalogViews();
    if (this.suppliedNamesCache?.described !== described) {
      const views = completedViewNames(described.keys());
      this.suppliedNamesCache = { described, views, synonyms: suppliedSynonyms(views) };
    }
    return this.suppliedNamesCache!;
  }

  suppliedViewNames(): readonly string[] {
    return this.suppliedNames().views;
  }

  suppliedSynonyms(): readonly SuppliedSynonym[] {
    return this.suppliedNames().synonyms;
  }

  suppliesView(name: string): boolean {
    return this.suppliedViewNames().includes(queriedViewName(name));
  }

  isFixedView(name: string): boolean {
    return name.startsWith('X$') ? isFixedTable(name) : this.suppliedViewNames().includes(name);
  }

  private collectViewRows(): (string | number | null)[][] {
    const rows: (string | number | null)[][] = [];

    // SYS-owned dictionary / dynamic views (registered + hardcoded).
    const described = this.mergedCatalogViews();
    for (const queried of this.suppliedViewNames()) {
      const object = suppliedObject(queried);
      if (object?.type === 'VIEW') rows.push(viewRow(object.owner, object.name, suppliedViewText(queried) ?? described.get(queried)?.text ?? `select * from ${queried}`));
    }

    // User-defined views — text is the original CREATE VIEW query.
    for (const v of this.storage.getAllViews()) {
      rows.push(viewRow(v.schema, v.name, v.sourceText ?? v.queryText ?? '', v.withReadOnly === true));
    }
    return rows;
  }


  // ── ALL_ views (user-accessible objects) ─────────────────────────

  private static readonly DBA_VIEWS_WITHOUT_ALL_TWIN: ReadonlySet<string> = new Set(['ALL_OBJECT_USAGE']);

  private queryALL(viewName: string, currentUser: string): ResultSet | null {
    // Registry overrides — when an ALL_* view has its own dedicated
    // definition (e.g. ALL_USERS has a smaller column shape than the
    // generic ALL_→DBA_ derivation would produce), honour it before
    // falling through to the generic mapping.
    const fromRegistry = queryView(viewName, {
      instance: this.instance, storage: this.storage,
      runtime: this.instance.getRuntimeState(), catalog: this,
      currentUser,
      sessionNls: this.queryingSessionNls,
      sessionSid: this.queryingSessionSid,
      sessionContainerId: this.queryingContainerId,
    });
    if (fromRegistry) return fromRegistry;

    if (OracleCatalog.DBA_VIEWS_WITHOUT_ALL_TWIN.has(viewName)) return null;
    const dbaName = viewName.replace('ALL_', 'DBA_');
    const rows = this.dictionaryRows(dbaName, currentUser);
    if (!rows || !rows.isQuery) return rows;
    return this.visibleToUser(rows, currentUser);
  }

  private withSchemaId(result: ResultSet): ResultSet {
    const ownerIdx = result.columns.findIndex(c => c.name === 'OWNER');
    const position = result.columns.findIndex(c => c.name === 'DEPENDENCY_TYPE');
    if (ownerIdx < 0 || position < 0) return result;
    const ids = new Map(this.getAllUsers().map(u => [u.username.toUpperCase(), u.userId] as const));
    const columns = [...result.columns.slice(0, position), { name: 'SCHEMAID', dataType: oracleNumber(10) }, ...result.columns.slice(position)];
    const rows = result.rows.map(row => [...row.slice(0, position), ids.get(String(row[ownerIdx]).toUpperCase()) ?? null, ...row.slice(position)]);
    return queryResult(columns, rows);
  }

  private visibleToUser(result: ResultSet, currentUser: string): ResultSet {
    const upper = currentUser.toUpperCase();
    if (this.canAccessDictionaryViews(upper)) return result;
    const ownerIdx = result.columns.findIndex(c => c.name === 'OWNER' || c.name === 'INDEX_OWNER');
    const tableOwnerIdx = result.columns.findIndex(c => c.name === 'TABLE_OWNER');
    if (ownerIdx < 0 && tableOwnerIdx < 0) return result;
    const nameIdx = result.columns.findIndex(
      c => c.name === 'TABLE_NAME' || c.name === 'OBJECT_NAME' || c.name === 'VIEW_NAME');
    const engine = this.getSecurityEngine();
    const granted = (owner: string, object: string): boolean => {
      if (!engine || object === '') return false;
      return ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'READ', 'EXECUTE'].some(
        priv => engine.privileges.hasObjectPrivilege(upper, priv, owner, object));
    };
    const typeIdx = result.columns.findIndex(c => c.name === 'OBJECT_TYPE');
    const suppliedNameIdx = result.columns.findIndex(c => c.name === 'TABLE_NAME' || c.name === 'VIEW_NAME' || c.name === 'OBJECT_NAME');
    const kept = result.rows.filter(row => {
      const holder = String(row[ownerIdx < 0 ? tableOwnerIdx : ownerIdx]).toUpperCase();
      const isRelation = typeIdx < 0 || row[typeIdx] === 'VIEW';
      if (holder === 'SYS' && isRelation && suppliedNameIdx >= 0 && !this.canQueryDictionaryView(upper, queriedViewName(String(row[suppliedNameIdx])))) return granted(holder, String(row[suppliedNameIdx]));
      const owner = String((tableOwnerIdx < 0 ? null : row[tableOwnerIdx]) ?? holder).toUpperCase();
      if ([holder, owner].some(schema => schema === upper || schema === 'SYS' || schema === 'PUBLIC')) return true;
      return granted(owner, nameIdx < 0 ? '' : String(row[nameIdx]).toUpperCase());
    });
    return queryResult(result.columns, kept);
  }

  // ── USER_ views (current user's objects) ─────────────────────────

  private static readonly USER_VIEW_ADDED_COLUMNS: Readonly<Record<string, { name: string; before: string; length: number; value: string | null }>> = {
    USER_DB_LINKS: { name: 'PASSWORD', before: 'CREDENTIAL_NAME', length: 128, value: null },
    USER_ROLE_PRIVS: { name: 'OS_GRANTED', before: 'COMMON', length: 3, value: 'NO' },
  };

  private static readonly USER_VIEW_DROPPED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
    USER_PROXIES: ['USERNAME', 'PROXY_AUTHORITY'],
    USER_AQ_AGENT_PRIVS: ['DB_USERNAME'],
    USER_AUDIT_POLICIES: ['OBJECT_SCHEMA'],
    USER_DATAPUMP_JOBS: ['OWNER_NAME'],
    USER_GOLDENGATE_PRIVILEGES: ['USERNAME'],
    USER_IND_COLUMNS: ['INDEX_OWNER', 'TABLE_OWNER'],
    USER_IND_EXPRESSIONS: ['INDEX_OWNER', 'TABLE_OWNER'],
    USER_IND_PARTITIONS: ['INDEX_OWNER'],
    USER_IND_SUBPARTITIONS: ['INDEX_OWNER'],
    USER_POLICY_CONTEXTS: ['OBJECT_OWNER'],
    USER_POLICY_GROUPS: ['OBJECT_OWNER'],
    USER_SEC_RELEVANT_COLS: ['OBJECT_OWNER'],
    USER_SEQUENCES: ['SEQUENCE_OWNER'],
    USER_TAB_MODIFICATIONS: ['TABLE_OWNER'],
    USER_TAB_PARTITIONS: ['TABLE_OWNER'],
    USER_TAB_SUBPARTITIONS: ['TABLE_OWNER'],
    USER_XS_ACL_PARAMETERS: ['POLICY_OWNER'],
    USER_XS_IMPLIED_PRIVILEGES: ['SECURITY_CLASS_OWNER'],
    USER_XS_PRIVILEGES: ['SECURITY_CLASS_OWNER'],
    USER_TABLESPACES: ['PLUGGED_IN'],
    USER_SEGMENTS: ['HEADER_FILE', 'HEADER_BLOCK', 'RELATIVE_FNO'],
    USER_USERS: ['PASSWORD', 'PROFILE', 'PASSWORD_VERSIONS', 'EDITIONS_ENABLED', 'AUTHENTICATION_TYPE', 'LAST_LOGIN'],
    USER_TAB_COLS: ['SENSITIVE_COLUMN'],
    USER_TAB_COLUMNS: ['SENSITIVE_COLUMN'],
  };

  private static readonly USER_VIEWS_OF_EITHER_OWNER: ReadonlySet<string> = new Set(['USER_IND_COLUMNS', 'USER_IND_EXPRESSIONS']);

  private queryUSER(viewName: string, currentUser: string): ResultSet | null {
    const upper = currentUser.toUpperCase();

    // Registry overrides — when a USER_* view has its own definition
    // (e.g. USER_TAB_PRIVS_MADE has a smaller shape than the generic
    // USER_→DBA_ derivation produces), honour it first.
    const fromRegistry = queryView(viewName, {
      instance: this.instance, storage: this.storage,
      runtime: this.instance.getRuntimeState(), catalog: this,
      currentUser,
    });
    if (fromRegistry) return fromRegistry;

    // USER_VIEWS — views owned by the current user. Note: USER_VIEWS
    // does NOT include the OWNER column (real Oracle drops it).
    if (viewName === 'USER_VIEWS') {
      const rows = this.collectViewRows()
        .filter(r => String(r[0]).toUpperCase() === upper)
        .map(r => r.slice(1)); // drop OWNER
      return queryResult(VIEW_COLUMNS.slice(1), rows);
    }

    // USER_OBJECTS — objects owned by the current user; drops OWNER.
    if (viewName === 'USER_OBJECTS') {
      const dba = this.dictionaryRows('DBA_OBJECTS', currentUser)!;
      const ownerIdx = dba.columns.findIndex(c => c.name === 'OWNER');
      const filtered = dba.rows.filter(r => String(r[ownerIdx]).toUpperCase() === upper);
      const cols = dba.columns.filter((_, i) => i !== ownerIdx);
      const rows = filtered.map(r => r.filter((_, i) => i !== ownerIdx));
      return queryResult(cols, rows);
    }

    // Special cases for USER_ views that differ structurally from DBA_ equivalents
    if (viewName === 'USER_TS_QUOTAS') {
      return queryResult([
        { name: 'TABLESPACE_NAME', dataType: oracleVarchar2(30) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'MAX_BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKS', dataType: oracleNumber(20) },
        { name: 'MAX_BLOCKS', dataType: oracleNumber(20) },
        { name: 'DROPPED', dataType: oracleVarchar2(3) },
      ], quotaRows(this.storage as OracleStorage, this.securityEngine?.quotas.getUserQuotas(currentUser) ?? [], this.recycledSegments()).map(row => row.cells));
    }

    // USER_ views show objects owned by the current user
    const dbaName = viewName.replace('USER_', 'DBA_');
    const derived = this.dictionaryRows(dbaName, currentUser, upper);
    if (!derived || !derived.isQuery) return derived;
    const result = viewName === 'USER_DEPENDENCIES' ? this.withSchemaId(derived) : derived;
    // Filter to current user's schema
    const ownerIdx = result.columns.findIndex(c => c.name === 'OWNER' || c.name === 'SEQUENCE_OWNER');
    const droppedOwner = OracleCatalog.USER_VIEW_DROPPED_COLUMNS[viewName]?.find(name => name.endsWith('_OWNER'));
    const droppedOwnerIdx = droppedOwner === undefined ? -1 : result.columns.findIndex(c => c.name === droppedOwner);
    if (ownerIdx < 0 && droppedOwnerIdx >= 0) {
      const tableOwnerIdx = OracleCatalog.USER_VIEWS_OF_EITHER_OWNER.has(viewName) ? result.columns.findIndex(c => c.name === 'TABLE_OWNER') : droppedOwnerIdx;
      result.rows = result.rows.filter(r => [r[droppedOwnerIdx], r[tableOwnerIdx]].some(owner => String(owner).toUpperCase() === upper));
    }
    if (ownerIdx >= 0) {
      result.rows = result.rows.filter(r => String(r[ownerIdx]).toUpperCase() === currentUser.toUpperCase());
      if (result.columns[ownerIdx].name === 'OWNER' && !USER_VIEWS_KEEPING_OWNER.has(viewName)) {
        result.columns = result.columns.filter((_, index) => index !== ownerIdx);
        result.rows = result.rows.map(rowConverter(`${viewName} without its owner`, row => row.filter((_, index) => index !== ownerIdx)));
      }
    } else if (viewName === 'USER_JOBS') {
      const holder = result.columns.findIndex(c => c.name === 'PRIV_USER');
      result.rows = result.rows.filter(row => row[holder] === upper);
    } else {
      const principalColumn = OracleCatalog.USER_VIEW_PRINCIPAL_COLUMN[viewName];
      const principalIdx = principalColumn === undefined ? -1 : result.columns.findIndex(c => c.name === principalColumn);
      if (principalIdx >= 0) {
        result.rows = result.rows.filter(r => String(r[principalIdx]).toUpperCase() === currentUser.toUpperCase());
        result.columns = result.columns.map((column, index) => (index === principalIdx ? { ...column, name: 'USERNAME' } : column));
      }
    }
    const added = OracleCatalog.USER_VIEW_ADDED_COLUMNS[viewName];
    if (added) {
      const position = result.columns.findIndex(c => c.name === added.before);
      if (position >= 0) {
        result.columns = [...result.columns.slice(0, position), { name: added.name, dataType: oracleVarchar2(added.length) }, ...result.columns.slice(position)];
        result.rows = result.rows.map(row => [...row.slice(0, position), added.value, ...row.slice(position)]);
      }
    }
    const droppedColumns = OracleCatalog.USER_VIEW_DROPPED_COLUMNS[viewName];
    if (droppedColumns) {
      const keep = result.columns.map(c => !droppedColumns.includes(c.name));
      result.columns = result.columns.filter((_, index) => keep[index]);
      result.rows = result.rows.map(rowConverter(`${viewName} without its dropped columns`, row => row.filter((_, index) => keep[index])));
    }
    return result;
  }

  // ── SYS internal tables ───────────────────────────────────────

  private querySysInternal(tableName: string): ResultSet | null {
    // SYS.X$ base tables are self-registered under views/sys_*.ts.
    const fromRegistry = queryView(`SYS.${tableName}`, {
      instance: this.instance,
      storage: this.storage,
      runtime: this.instance.getRuntimeState(),
      catalog: this,
      currentUser: "SYS",
    });
    return fromRegistry ?? null;
  }

  // ── DICTIONARY view ──────────────────────────────────────────────

  private queryDictionary(currentUser: string): ResultSet {
    return queryResult(
      [
        { name: 'TABLE_NAME', dataType: oracleVarchar2(128) },
        { name: 'COMMENTS', dataType: oracleVarchar2(4000) },
      ],
      DICTIONARY_ENTRIES.filter(([name]) => this.canQueryDictionaryView(currentUser, name)).map(entry => [...entry]),
    );
  }
}
