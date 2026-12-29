import { append, largestOf, replaceContents } from '@/lib/longLists';
import { ExternalTables, type ExternalTablePort } from './external/ExternalTables';
import type { ExternalDefinition } from './external/ExternalDefinition';
import { InterruptedFetch } from './external/CartridgeFailure';
import type { DateFormat } from './external/AccessParameters';
import type { ObjectTypeAttribute } from './metadata/TypeRegistry';
/**
 * OracleExecutor — Executes parsed SQL statements against Oracle storage.
 *
 * Handles SELECT, INSERT, UPDATE, DELETE, DDL, DCL, and admin commands.
 */


import { exactName, withWrittenNames, writtenName } from './naming/QuotedNames';
import { nestedStorageOf, restoreNestedStorage } from './nested/NestedStorage';
import { restoreRecycledTable, type RecycledTablePayload } from './metadata/RecycledTable';
import { schemaObjectEvent, type SystemEvent } from './triggers/systemEvents';
import { isAdministrativeMethod, isSqlPlusProgram, SQL_LOADER_MODULES, type OracleSession } from './security/OracleSession';
import { sysOperationsAudited } from './security/audit/OsAuditTrail';
import type { OracleNetTraffic } from '@/network/oracle-net/wire/OracleNetCall';
import { transactionNumberOf, transactionXid, undoSegmentName } from './storage/UndoSegments';
import { MviewLogKeeper } from './mview/MviewLogKeeper';
import { loggedChangeOf } from './mview/MviewLogTable';
import { fastRefreshRefusal, isKeyedQuery, keyOf, keyPositions, type FastRefreshRefusal, type RefreshDictionary, type RefreshedView } from './mview/FastRefresh';
import { jsonPathMatches, parseJson, type JsonValue } from './functions/jsonPath';
import { parametersOfRoutines, triggerColumnUsage } from './triggers/TriggerColumnUsage';
import { displayedXml, KEPT_AS_WRITTEN, passedValues, queriedValues, serializedValues, stringValueOf, valuesWithin, valueText, xmlAggregate, xmlCall, XML_CALLS, xmlDocument, xmlScalarText, type XmlEntry } from './xml/XmlFunctions';
import { backtraceLine } from './plsql/PlsqlException';
import { convertedXml, rowSetXml } from './xml/XmlGeneration';
import { xmlOperandViolation } from './xml/XmlOperands';
import { checkFunctionArity } from './functions/functionArity';
import { DictionaryText } from './expressions/DictionaryText';
import { everyNode, impureOffset, IndexedKeys, lastOperandOffset, comparedOffset, sameWhateverTheOrder } from './indexes/IndexedExpression';
import { columnNamesOf, constraintHolder, constraintNameTaken, foreignKeysOn, viewAsHolder, type ConstraintHolder, type HeldColumn, generatedConstraintName } from './storage/ConstraintHolders';
import { corruptBlockFailure, datafileFailure, invalidNumber, lostDatafileFailure, missingRelation, oracleFailure, oracleFailureAt } from './OracleFailure';
import { DEFAULT_COLUMN_ALGORITHM, knownTdeAlgorithm } from './security/TdeCipher';
import type { NetworkPrivilege } from './security/NetworkAclManager';
import type { UtlNetworkEngine } from './network/UtlNetworkEngine';
import { rolesEnabledFor } from './security/enabledRoles';
import { SESSION_ROLES_NAMESPACE } from './security/redactionExpression';
import { BUILT_IN_CONTEXT_NAMESPACE } from './security/ApplicationContexts';
import { redactedValue, redactionSignature, type RedactionColumn } from './security/DataRedactionManager';
import { ORACLE_MAINTAINED_USERS } from './security/OracleMaintainedAccounts';
import { builtinPackageRegistry } from './packages/PackageRegistry';
import { SYS_PACKAGE_NAMES } from './naming/SysPackages';
import { identifiersIn, withOuterJoins } from './naming/OuterJoinMarks';
import { factoredSchemaAt, readingFactoredQueries, recursiveQuery, requireSoundFactoring } from './naming/FactoredQueries';
import { fixedViewRefusal, isFixedViewName, writtenTarget, type WrittenTarget } from './naming/FixedViewTargets';
import { ownsSuppliedViews } from './views/suppliedDictionary';
import { elementColumns, elementRows, objectOfRow, shapeOfCollection, type CollectionShape } from './functions/CollectionRows';
import { asTypeInstance, TypeInstance, typeInstanceCell } from './functions/TypeInstance';
import { COLLECTED_TYPE_NAME, COLLECTION_TESTS, MULTISET_CONDITIONS, MULTISET_FUNCTIONS, MultisetOperators, nestedTableAt, qualifiedTypeName, typeOfCell } from './functions/MultisetOperators';
import type { MultisetOperation } from './functions/Multiset';
import { columnPath, NestedTables, placedColumn, withAttribute } from './nested/NestedTables';
import { NATIVE_COLUMN_TYPES, ODCI_COLLECTION_TYPES } from './metadata/NativeTypes';
import { TypeEvolution } from './metadata/TypeEvolution';
import { ColumnLayout } from './nested/ColumnLayout';
import { writtenItem } from './nested/UserTypeColumns';
import { dataLengthOf } from './views/dba_tab_columns';
import { elementTypeOf, findUserType, sizedType, StoredElementRefusal, TypeElements, type UserType } from './functions/TypeElements';
import { rawCell } from './functions/RawValue';
import { MAINTAINED_ACCOUNTS_CREATED_19C } from './security/maintainedAccounts19c';
import { builtinPackageCallFault, requireBuiltinSqlFunction } from './packages/BuiltinPackageCalls';
import { DBMS_XPLAN_ERRORS, ORACLE_ERRORS, oracleError, oracleErrorCode } from './OracleConfig';
import { CONVERSION_ERROR_CODES } from './functions/ScalarFunctionEvaluator';
import type { AuditEntry, MaterializedViewMeta, MviewLogMeta, UnifiedAuditEntry } from './OracleCatalog';
import { OracleLexer } from './OracleLexer';
import { OracleParser } from './OracleParser';
import { auditActionNumber } from './security/audit/classic/AuditActionCatalog';
import type { UnifiedAuditEvent, UnifiedAuditPolicy } from './security/audit/unified/UnifiedAuditPolicy';
import {
  auditedOptionsOf, auditedPolicyAction, mandatorilyAudited, mandatorilyAuditedPackageOwner, sessionAction, transactionText, unifiedActionName, unifiedObjectOf,
} from './security/audit/unified/UnifiedAuditTarget';
import {
  auditedGrants, namesUsedIn, relationAccesses, tableDefinitionReads, viewDefinitionReads, type AuditedAccess, type AuditedGrant, type AuditedObject, type RelationResolver,
} from './security/audit/AuditedAccess';
import { withoutPasswords } from './security/audit/PasswordMask';
import {
  SQLPLUS_ADMIN_LOGON_STATEMENTS, SQLPLUS_LOGON_COMMITS, SQLPLUS_LOGON_QUERY, SQLPLUS_USER_LOGON_STATEMENTS, SQLPLUS_USER_QUERY_STATEMENT,
} from './commands/SqlPlusLogonCalls';
import { decideClassicAudit, type AuditDecision, type AuditSubject, type ClassicAuditSource } from './security/audit/classic/ClassicAuditPolicy';
import type { TimeZone } from '@/network/core/time/TimeZone';
import { offsetMinutesAt } from '@/network/core/time/TimeZoneRegistry';
import { hostOffsetSpec, hostZoneOf, type OracleClockReading, hostNowDate, hostNowMs } from './time/OracleHostClock';

import { BaseExecutor, type ExecutionContext } from '../engine/executor/BaseExecutor';
import {
  oracleDateText, oracleOffsetMinutes, oracleTimestampText, oracleZoneLabel,
  type OracleTimeZoneSpec,
  parseNamedTimeZone,
  withFractionalPrecision,
} from './time/OracleTimeZone';
import { ScalarFunctionEvaluator } from './functions/ScalarFunctionEvaluator';
import { roundNumber } from './functions/numericFunctions';
import { likeRegExp } from './functions/likePattern';
import { applyPivot } from './sql/PivotTransform';
import { DictionaryDdl } from './metadata/DictionaryDdl';
import { MetadataApi, type MetadataFunction } from './metadata/MetadataApi';
import { type ResultSet, emptyResult, queryResult, type ColumnMeta, type Row } from '../engine/executor/ResultSet';
import { through, settle, andThen } from '../engine/executor/Continuation';
import type { Statement, SelectStatement, SetOperator, InsertStatement, UpdateStatement, DeleteStatement,
  SubqueryTableRef, AlterMviewLogStatement, CreateMviewLogStatement, DropMviewLogStatement, CreateTableStatement, ExternalTableClause, TableRef, DropTableStatement, TruncateTableStatement, TruncatedStorage, AlterTableStatement, AlterTableAction,
  CreateIndexStatement, DropIndexStatement, CreateSequenceStatement, DropSequenceStatement,
  CreateViewStatement, DropViewStatement,
  CommitStatement, RollbackStatement, GrantStatement, RevokeStatement,
  MergeStatement, WithClause, CTEDefinition, CastExpr, ConnectByClause, ExplainPlanStatement, CreateTriggerStatement, DropTriggerStatement,
  Expression, TypeSpec, AttributeExpr, IdentifierExpr, LiteralExpr, BinaryExpr, UnaryExpr, FunctionCallExpr, SequenceExpr,
  StarExpr, IsNullExpr, BetweenExpr, InExpr, TupleExpr, TableReference, LikeExpr, CaseExpr, SelectItem, SubqueryExpr,
  OrderByItem,
  CreateSynonymStatement, DropSynonymStatement, AlterSequenceStatement, AlterIndexStatement, SegmentSpaceChange,
  ColumnEncryptionClause, EncryptionAlgorithmName,
} from '../engine/parser/ASTNode';
import type { OracleStorage } from './OracleStorage';
import type { OracleCatalog } from './OracleCatalog';
import type { OracleInstance } from './OracleInstance';
import { classifyViewForDml, selectItemSources, plainBaseColumn, substituteViewColumns, everyIdentifier, substituteMergedColumns, correlatedTo, conjunction, type MergedViewTarget, type UpdatableView } from './views/UpdatableView';
import { JoinView, type JoinedColumn } from './views/JoinView';
import { assertColumnListAvailable, assertCanBecomeVisible, resolveCompressPrefix, refuseIndex } from './indexes/IndexRules';
import { columnReferencesOf, columnsReferencedBy } from './security/SelectColumnUsage';
import { isPrivateTable, refusePrivatePrefix, refusePrivateTableIn, requirePrivateTableAllowed } from './temporary/PrivateTemporaryTables';
import { SessionTables } from '../engine/storage/SessionTables';
import { indexOwnerOf, indexedTableSchemaOf, SequenceExhausted } from '../engine/storage/BaseStorage';
import { createSequenceMeta, alterSequenceMeta, discardSequenceCache, restartSequence } from './sequences/SequenceRules';
import { lobTypeOfExpression, lobViolationOf } from './executor/LobRestrictions';
import { numericOperationsIn, numericOperandViolation, type NumericOperation } from './executor/NumericOperands';
import { forbidsChanges, isValidated, type CellValue, type HeldExtent, type StorageRow, type RowCandidates, type ColumnEncryption, type EncryptionKeyRecord, type ColumnMeta as StorageColMeta, type ConstraintMeta, type IndexMeta, type PartitionMeta, type TableMeta, type TriggerMeta, type ViewMeta } from '../engine/storage/BaseStorage';
import { isCharacterType } from '../engine/catalog/DataType';
import type { ColumnDataType } from '../engine/catalog/DataType';
import { parseOracleType } from '../engine/catalog/DataType';
import { OracleError } from '../engine/types/DatabaseError';
import { formatPlan, parseCursorPlanFormat, parsePlanFormat } from './plan/PlanFormatter';
import { displayedCursorLines } from './plan/CursorPlan';
import type { ExecutionPlan } from './plan/ExecutionPlan';
import { isConstantOperand } from './plan/ConstantOperand';
import { STATISTICAL_AGGREGATES, HYPOTHETICAL_AGGREGATES, isPairAggregate, singleValueAggregate, pairAggregate, percentile } from './functions/statisticalAggregates';
import { isAggregateFunction, isHypotheticalAggregate } from './functions/aggregateFunctions';
import { validateIndex } from './statistics/IndexValidation';
import { jsonArrayText, jsonObjectText, jsonAggregateNullHandling } from './functions/extendedFunctions';
import { changeIndexPartitions, changeIndexSubpartitions, followRenamedPartition, forgetIndexPartitions, indexPartitionOf, indexPartitions, subpartitionUnusable, replaceIndexPartitions, sameIndexShape } from './partitioning/IndexPartitions';
import { followSynonyms, isRelation, relationVisible, type ObjectName } from './naming/SynonymResolution';
import { sqlIdentity } from './views/sqlId';
import { ALL_OBJECT_PRIVILEGES, type GrantableObjectKind } from './security/objectPrivilegeKinds';
import { ANONYMOUS_BLOCK_COMMAND_TYPE, CALL_COMMAND_TYPE, FIRST_SQL_EXEC_ID, auditOrGrantAction, failsAtParse, statementCommandType, idleCursorAfter, opensSessionCursor, sharedCursorCommandType, type IdleCursor } from './cursor/cursorLifecycle';
import type { SqlIdentity } from './views/sqlId';
import { DeadlockError } from './lock/LockManager';
import { TransactionManager, type TransactionalChange } from './transaction/TransactionManager';
import { PrivilegeEnforcer, type DmlOperation } from './security/PrivilegeEnforcer';
import { collectSelectColumnUsage, collectExpressionColumns, BARE_STAR, type SelectColumnUsage } from './security/SelectColumnUsage';
import { UNIFIED_AUDIT_OWNER, UNIFIED_AUDIT_TABLE, UNIFIED_AUDIT_VIEW, type FgaPolicy } from './OracleCatalog';
import type { StaticCursor } from './plsql/staticSqlText';
import { auditedBinds, auditedValues, bindsOfCursor, type CursorBind } from './cursor/CursorBinds';
import { resolveRlsColumnMasks, resolveRlsPredicate, type RlsHost, type RlsOperation, type RlsPolicyRecord, type ReferencedColumns } from './security/RlsPredicateApplier';
import { compareValues as compareOracleValues } from './functions/valueUtils';
import { BINARY_FLOATING_CONSTANTS, NUMBER_LOWER_BOUND, NUMBER_UPPER_BOUND, binaryFloatingAsNumber, binaryFloatingText, binaryFloatingTypeOf, parseBinaryFloating, strongerBinaryFloatingType, toBinaryFloating } from './functions/binaryFloating';
import { dateTimeKindOf, isFullCellText, type DateTimeKind } from './plsql/DateTimeValue';
import { addMonths, attachTimeZone } from './functions/dateArithmetic';
import { formatDayToSecond, formatInterval, intervalArithmetic, intervalDays, parseIntervalOfKind, intervalPrecisionOf, parseIntervalText, withinLeadingPrecision, type IntervalPrecision, medianInterval } from './functions/intervalValue';
import { resolveWindowFunction, type FrameRange, type WindowPartition } from './functions/windowFunctions';
import {
  DEFAULT_TIMESTAMP_FORMAT, formatDateValue, coerceDateValue, parseDateText, parseTimestampText, parseZonedTimestampText, instantMsOf, isInstantText, wallLiteralText, wallTimestampOf, WallDate, zoneTextOf, fractionTextOf,
} from './functions/dateSupport';
import { renderDateFormat, tokenizeDateInputFormat } from './functions/dateFormatModel';
import { PLAN_TABLE_SYNONYM, isPlanTableFormat, lastPlanIn, planRowsFor } from './plan/PlanTable';
import { CheckConditionRules } from './executor/CheckConditionRules';
import { defaultErrorLogTableName, errorLogRow, RejectedCell, type ErrorLog } from './executor/ErrorLogging';
import { implicitCharacterText } from './functions/numberFormatModel';
import type { NlsSettings } from './nls/NlsSettings';
import { DEFAULT_MESSAGE_LANGUAGE } from './nls/MessageLanguage';
import { collationFor, type Collation } from './nls/Collation';
import { rowAddresses } from './storage/RowLocator';
import { inClusterOrder } from './clusters/SortedHashCluster';
import { ClusterExecutor } from './clusters/ClusterExecutor';
import { requireAlterableInCluster } from './clusters/ClusteredTableAlteration';
import { clusterSegments, currentExtents, describeSegments, highWaterBlocksOf, tableSegments, uniformBlocksOf, usedBlocksOf, type SegmentDescription } from './storage/SegmentCatalog';
import { blocksOf, extentUnit, requestedExtents, trimmedExtents } from './storage/HeldExtents';
import { EXTENT_BLOCKS, SpaceQuota, type QuotaRefusal, type TableGrowth } from './storage/SpaceQuota';
import { noteRowsBeforeFailure, rowsBeforeFailure } from '../engine/executor/FetchedBeforeFailure';
import { PendingReferences } from './constraints/PendingReferences';
import type { ParentRemoval } from './constraints/ConstraintValidator';
import { CorrelationNames } from './triggers/CorrelationNames';
import { timingPointOf } from './triggers/CompoundTrigger';
import type { CompoundTriggerRun } from './plsql';
import { MutatingTables } from './triggers/MutatingTables';
import { DbmsOutputBuffer } from './plsql/DbmsOutputBuffer';
import { composeExtendedRowid, decodeRowid, rowidFormat } from './executor/RowId';
import { DirectPathLoad, type DirectPathReply, type DirectPathRequest } from './sqlloader/DirectPathLoad';
import { conditionWrittenAs, ConstraintValidator } from './constraints/ConstraintValidator';
import { UserAdminExecutor } from './executor/UserAdminExecutor';
import { SecurityDclExecutor } from './executor/SecurityDclExecutor';
import { InstanceAdminExecutor } from './executor/InstanceAdminExecutor';
import { DEFAULT_BLOCK_SIZE, TABLESPACE_FILE_HEADER_BYTES, ROW_FOOTPRINT_BYTES } from './views/_fileSize';
import { CallResourceBudget, SessionResourceMeter, type ResourceLimits } from './executor/CallResourceBudget';
import { liveInternalIds, unusedColumnName } from './UnusedColumns';
import { unqualifiedTypeName } from './executor/DatetimeArithmetic';
import { commonType, expressionType, isInterval, isTemporal, maximumBytesPerCharacter } from './executor/ExpressionTypes';
import { allocateExtents, blocksOfRows, costedIndexBlocks } from './storage/BlockModel';
import { centiseconds, type StatisticName } from './statistics/SystemStatistics';
import { restoreRows, rowSignature, type UndoRecord } from './transaction/TransactionManager';
import type { HistoryMoment, TableHistory } from './flashback/TableHistory';
import { rowVersionsBetween, type RowVersion } from './flashback/RowVersions';
import { addsPlainColumnsOnly, leadingOperandOffset, rawTransactionId, VERSION_PSEUDO_COLUMNS, type SnapshotKind } from './flashback/VersionsClause';
import { numberStoredRows, serialOf } from '../engine/storage/RowIdentity';
import { renderRedoStream } from './storage/RedoStream';
import { segmentChanges } from './storage/SegmentRedo';
import { PartitionAdmin } from './partitioning/PartitionAdmin';
import { locatePartition } from './partitioning/PartitionRouter';


type RedactableColumn = {
  readonly _redaction?: RedactionColumn;
  readonly _policed?: string;
  readonly _computedFromPoliced?: { readonly offset: number | null };
};

type StatementWork = Map<StatisticName, number>;

interface ParsedCursor {
  readonly sqlId: string;
  readonly hashValue: number;
  readonly hardParse: boolean;
}

const quotedIdentifier = (name: string): string => name.split('.').map(part => `"${part}"`).join('.');

/**
 * Statement types Oracle classifies as DDL (SQL Language Reference,
 * "Types of SQL Statements"): CREATE/ALTER/DROP/TRUNCATE plus GRANT,
 * REVOKE, AUDIT, NOAUDIT, COMMENT, ANALYZE, FLASHBACK, PURGE. Each one
 * issues an implicit COMMIT before and after execution. Deliberately
 * excluded: ALTER SYSTEM (system control), ALTER SESSION (session
 * control), STARTUP/SHUTDOWN, LOCK TABLE and all TCL — none of those
 * end the current transaction in real Oracle.
 */
const DDL_STATEMENT_TYPES: ReadonlySet<string> = new Set([
  'CreateTableStatement', 'DropTableStatement', 'AlterTableStatement',
  'TruncateTableStatement',
  'CreateIndexStatement', 'DropIndexStatement', 'AlterIndexStatement',
  'CreateSequenceStatement', 'DropSequenceStatement', 'AlterSequenceStatement', 'AlterViewStatement',
  'CreateClusterStatement', 'AlterClusterStatement', 'DropClusterStatement', 'TruncateClusterStatement',
  'CreateViewStatement', 'DropViewStatement',
  'CreateMaterializedViewStatement', 'DropMaterializedViewStatement', 'AlterMaterializedViewStatement',
  'CreateMviewLogStatement', 'AlterMviewLogStatement', 'DropMviewLogStatement',
  'GrantStatement', 'RevokeStatement',
  'CreateUserStatement', 'AlterUserStatement', 'DropUserStatement',
  'CreateRoleStatement', 'AlterRoleStatement', 'DropRoleStatement',
  'CreateTriggerStatement', 'DropTriggerStatement', 'AlterTriggerStatement',
  'CreateSynonymStatement', 'DropSynonymStatement',
  'CreateTablespaceStatement', 'DropTablespaceStatement', 'AlterTablespaceStatement',
  'CreateDiskgroupStatement', 'DropDiskgroupStatement', 'AlterDiskgroupStatement',
  'CreateProfileStatement', 'AlterProfileStatement', 'AlterResourceCostStatement', 'DropProfileStatement',
  'CreateDbLinkStatement', 'DropDbLinkStatement',
  'CreateDirectoryStatement', 'DropDirectoryStatement',
  'CreateContextStatement', 'DropContextStatement',
  'CreateTypeStatement', 'AlterTypeStatement', 'AlterCompileStatement',
  'CreateFlashbackArchiveStatement', 'DropFlashbackArchiveStatement', 'CreateRestorePointStatement', 'DropRestorePointStatement',
  'CreateAuditPolicyStatement', 'AlterAuditPolicyStatement', 'AuditContextStatement', 'DropAuditPolicyStatement', 'AuditPolicyStatement',
  'AuditStatement', 'NoauditStatement', 'RenameStatement',
  'CommentStatement', 'AnalyzeStatement',
  'FlashbackStatement', 'PurgeStatement',
  'AlterDatabaseStatement', 'PluggableDatabaseStatement',
]);

const REQUIRES_OPEN_DATABASE: ReadonlySet<string> = new Set([
  'InsertStatement', 'UpdateStatement', 'DeleteStatement', 'MergeStatement',
  'CreateTableStatement', 'DropTableStatement', 'AlterTableStatement', 'TruncateTableStatement',
  'CreateIndexStatement', 'DropIndexStatement', 'AlterIndexStatement',
  'CreateSequenceStatement', 'DropSequenceStatement', 'AlterSequenceStatement', 'AlterViewStatement',
  'CreateClusterStatement', 'AlterClusterStatement', 'DropClusterStatement', 'TruncateClusterStatement',
  'CreateViewStatement', 'DropViewStatement',
  'CreateMaterializedViewStatement', 'DropMaterializedViewStatement', 'AlterMaterializedViewStatement',
  'CreateMviewLogStatement', 'AlterMviewLogStatement', 'DropMviewLogStatement',
  'CreateTriggerStatement', 'DropTriggerStatement', 'AlterTriggerStatement',
  'CreateSynonymStatement', 'DropSynonymStatement',
  'CreateTablespaceStatement', 'DropTablespaceStatement',
  'CreateTypeStatement', 'AlterTypeStatement', 'CommentStatement', 'AnalyzeStatement',
  'CreateDbLinkStatement', 'DropDbLinkStatement',
  'CreateDirectoryStatement', 'DropDirectoryStatement',
  'CreateContextStatement', 'DropContextStatement',
]);

function isDefaultKeyword(expr: Expression): boolean {
  return expr.type === 'Identifier' && !expr.table && expr.name.toUpperCase() === 'DEFAULT';
}

const CLOCK_PSEUDO_COLUMNS: Readonly<Record<string, keyof OracleClockReading>> = {
  SYSDATE: 'sysdate',
  CURRENT_DATE: 'currentDate',
  SYSTIMESTAMP: 'systimestamp',
  CURRENT_TIMESTAMP: 'currentTimestamp',
  LOCALTIMESTAMP: 'localTimestamp',
  DBTIMEZONE: 'dbTimeZone',
  SESSIONTIMEZONE: 'sessionTimeZone',
};
const PSEUDO_COLUMN_NAMES: readonly string[] = [...Object.keys(CLOCK_PSEUDO_COLUMNS), 'USER', 'UID', 'ROWNUM'];

interface EquiJoinKeys {
  readonly leftIndices: readonly number[];
  readonly rightIndices: readonly number[];
}

const NO_ROW: Expression = {
  type: 'BinaryExpr',
  operator: '=',
  left: { type: 'Literal', dataType: 'number', value: 1 },
  right: { type: 'Literal', dataType: 'number', value: 0 },
} as Expression;

const computesVirtualColumn = (table: TableMeta, column: string): boolean => {
  const named = new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${column.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i');
  return table.columns.some(other => other.virtual !== undefined && named.test(other.virtual.text));
};

interface VirtualColumn { expr: Expression; text: string }

const FETCH_FAILURES: ReadonlySet<number> = new Set([1427, 1476, 1722]);

function withoutRows(query: SelectStatement): SelectStatement {
  return { ...query, where: NO_ROW, having: undefined, setOp: query.setOp ? { ...query.setOp, right: withoutRows(query.setOp.right) } : undefined };
}

function joinKeyOf(row: StorageRow, indices: readonly number[]): string | null {
  let key = '';
  for (const index of indices) {
    const value = row[index];
    if (typeof value === 'number') key += `n${value}\u0000`;
    else if (typeof value === 'string') key += `s${value}\u0000`;
    else return null;
  }
  return key;
}

function keyKinds(rows: readonly StorageRow[], indices: readonly number[]): Array<'number' | 'string' | 'mixed' | undefined> {
  const kinds: Array<'number' | 'string' | 'mixed' | undefined> = indices.map(() => undefined);
  for (const row of rows) {
    indices.forEach((index, position) => {
      const value = row[index];
      if (value === null || value === undefined) return;
      const kind = typeof value === 'number' ? 'number' : typeof value === 'string' ? 'string' : 'mixed';
      kinds[position] = kinds[position] === undefined || kinds[position] === kind ? kind : 'mixed';
    });
  }
  return kinds;
}

function buildJoinIndex(
  leftRows: readonly StorageRow[], rightRows: readonly StorageRow[], keys: EquiJoinKeys,
): { candidates(leftRow: StorageRow): readonly number[] } | undefined {
  const left = keyKinds(leftRows, keys.leftIndices);
  const right = keyKinds(rightRows, keys.rightIndices);
  for (let position = 0; position < left.length; position++) {
    if (left[position] === 'mixed' || right[position] === 'mixed') return undefined;
    if (left[position] !== undefined && right[position] !== undefined && left[position] !== right[position]) return undefined;
  }
  const buckets = new Map<string, number[]>();
  rightRows.forEach((row, ri) => {
    const key = joinKeyOf(row, keys.rightIndices);
    if (key === null) return;
    const bucket = buckets.get(key);
    if (bucket === undefined) buckets.set(key, [ri]); else bucket.push(ri);
  });
  const none: readonly number[] = [];
  return {
    candidates(leftRow: StorageRow): readonly number[] {
      const key = joinKeyOf(leftRow, keys.leftIndices);
      return key === null ? none : buckets.get(key) ?? none;
    },
  };
}

const CONNECT_BY_LOOP_DEPTH = 10000;
const CONNECT_BY_MAX_ROWS = 2_000_000;
function rownumBound(condition: Expression): number {
  if (condition.type === 'ParenExpr') return rownumBound(condition.expr);
  if (condition.type !== 'BinaryExpr') return Infinity;
  if (condition.operator.toUpperCase() === 'AND') return Math.min(rownumBound(condition.left), rownumBound(condition.right));
  const { left, right, operator } = condition;
  if (left.type !== 'Identifier' || left.table !== undefined || left.name.toUpperCase() !== 'ROWNUM' || right.type !== 'Literal' || typeof right.value !== 'number') return Infinity;
  if (operator === '<') return Math.ceil(right.value) - 1;
  if (operator === '<=') return Math.floor(right.value);
  return operator === '=' && right.value === 1 ? 1 : Infinity;
}

const MERGE_STATEMENT_SAVEPOINT = '__MERGE_STATEMENT__';

function containsPrior(node: unknown): boolean {
  if (node === null || typeof node !== 'object') return false;
  const record = node as Record<string, unknown>;
  if (record.type === 'UnaryExpr' && record.operator === 'PRIOR') return true;
  return Object.values(record).some(containsPrior);
}

export interface CallScope {
  run<T>(run: () => T): T;
  end(): void;
}

const PASS_THROUGH_SCOPE: CallScope = {
  run: <T>(run: () => T): T => run(),
  end: () => undefined,
};

interface InIndex {
  readonly numbers: Set<number> | null;
  readonly strings: Set<string> | null;
  readonly hasNull: boolean;
}

interface InsertQueryJob {
  readonly subResult: ResultSet;
  next: number;
  inserted: number;
}

// Oracle SQL*Plus reports "<n> row[s] created." (not "inserted").
function rowsCreated(count: number): ResultSet {
  return emptyResult(`${count} row${count !== 1 ? 's' : ''} created.`, count);
}

type FgaAction = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';

interface FgaHit {
  readonly policy: FgaPolicy;
  readonly action: FgaAction;
}

interface RowsHeldElsewhere {
  readonly committed: readonly StorageRow[];
  readonly holderOf: (row: StorageRow) => string | undefined;
  readonly changedElsewhere: (row: StorageRow) => boolean;
}

interface GroupBucket { key: CellValue[]; rows: StorageRow[]; nulled?: ReadonlySet<string> }

interface GroupedWindows {
  readonly order: readonly number[];
  valueOf(expr: Expression, group: number, evaluate: (expr: Expression) => CellValue): CellValue;
}



const ANALYTIC_ONLY_FUNCTIONS = new Set(['LAG', 'LEAD', 'ROW_NUMBER', 'NTILE', 'FIRST_VALUE', 'LAST_VALUE', 'RATIO_TO_REPORT']);
const ANALYTIC_ONLY_WITHOUT_ARGUMENTS = new Set(['RANK', 'DENSE_RANK', 'CUME_DIST', 'PERCENT_RANK']);

const lacksItsWindow = (call: FunctionCallExpr): boolean => call.over === undefined && call.schema === undefined
  && (ANALYTIC_ONLY_FUNCTIONS.has(call.name.toUpperCase()) || (ANALYTIC_ONLY_WITHOUT_ARGUMENTS.has(call.name.toUpperCase()) && call.args.length === 0));
const ORDER_REQUIRED_WINDOW_FUNCTIONS = new Set(['ROW_NUMBER', 'RANK', 'DENSE_RANK', 'NTILE', 'LAG', 'LEAD', 'CUME_DIST', 'PERCENT_RANK']);

const NUMERIC_COLUMN_TYPE = /^(?:NUMBER|INTEGER|INT|FLOAT|SMALLINT|DECIMAL|NUMERIC|BINARY_FLOAT|BINARY_DOUBLE)$/;
const CONSTANT_PSEUDO_COLUMNS: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP', 'USER', 'UID', 'SESSIONTIMEZONE', 'DBTIMEZONE']);

const REGEXP_SYNTAX_CODES: ReadonlySet<number> = new Set([12725, 12726, 12727, 12728, 12729, 12732]);

function nthKeyKeywordOffset(sql: string, from: number, occurrence: number): number {
  const keywords = [...sql.slice(Math.max(0, from)).matchAll(/\b(?:primary\s+key|unique)\b/gi)];
  return Math.max(0, from) + (keywords[occurrence - 1]?.index ?? 0);
}

const CONSTRAINT_VIOLATION_CODES: ReadonlySet<string> = new Set(['ORA-00001', 'ORA-02290', 'ORA-02291', 'ORA-02292', 'ORA-02298', 'ORA-02437', 'ORA-02296']);
const VALIDATE_CONVERSION_TARGETS = new Set(['NUMBER', 'INTEGER', 'INT', 'DATE', 'TIMESTAMP', 'BINARY_FLOAT', 'BINARY_DOUBLE', 'INTERVAL', 'INTERVAL DAY TO SECOND', 'INTERVAL YEAR TO MONTH']);
const PSEUDO_NAMES = /^(ROWID|ROWNUM|LEVEL|SYSDATE|SYSTIMESTAMP|CURRENT_DATE|CURRENT_TIMESTAMP|LOCALTIMESTAMP|USER|UID|SESSIONTIMEZONE|DBTIMEZONE|NEXTVAL|CURRVAL|NULL|DUAL|CONNECT_BY_ISLEAF|CONNECT_BY_ISCYCLE|ORA_ROWSCN|VERSIONS_\w+|XMLDATA|COLUMN_VALUE|OBJECT_VALUE|DEFAULT|BINARY_DOUBLE_\w+|BINARY_FLOAT_\w+|SYS_GUID|SYSDATE)$/;

function medianDate(dates: readonly Date[]): Date {
  const sorted = dates.map(date => date.getTime()).sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return new Date(sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]);
}

function numberOutsideRange(value: number): boolean {
  return !Number.isFinite(value) || Math.abs(value) >= NUMBER_UPPER_BOUND || (value !== 0 && Math.abs(value) < NUMBER_LOWER_BOUND);
}

const COMPILATION_CODES = { from: 900, to: 999 };

function copiedColumn(query: SelectStatement | undefined, index: number): string | null {
  const items = query?.columns ?? [];
  const item = items.some((candidate) => candidate.expr.type === 'Star') ? undefined : items[index];
  return item?.expr.type === 'Identifier' ? item.expr.name.toUpperCase() : null;
}

const NUMBER_OPERATORS: ReadonlySet<string> = new Set(['+', '-', '*', '/']);

const REFUSED_AT_OPERATOR: ReadonlySet<string> = new Set([ORACLE_ERRORS.ORA_01839, ORACLE_ERRORS.ORA_01841, ORACLE_ERRORS.ORA_01873, ORACLE_ERRORS.ORA_01884]);
const EARLIEST_DATE_MS = Date.UTC(-4712, 0, 1);
const LATEST_DATE_MS = Date.UTC(9999, 11, 31, 23, 59, 59);

const SERVER_OUTPUT_FETCH = 'BEGIN DBMS_OUTPUT.GET_LINES(:LINES, :NUMLINES); END;';

const PLAN_TABLE_OUTPUT_LENGTH = 300;

const XPLAN_PARAMETERS: Readonly<Record<string, readonly string[]>> = {
  'DBMS_XPLAN.DISPLAY': ['TABLE_NAME', 'STATEMENT_ID', 'FORMAT', 'FILTER_PREDS'],
  'DBMS_XPLAN.DISPLAY_CURSOR': ['SQL_ID', 'CURSOR_CHILD_NO', 'FORMAT'],
};

function intervalForColumn(type: ColumnDataType, value: CellValue, offset?: number): string {
  const kind = unqualifiedTypeName(type) === 'INTERVAL YEAR TO MONTH' ? 'YEAR TO MONTH' : 'DAY TO SECOND';
  if (typeof value !== 'string') throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, `INTERVAL ${kind}`, typeof value === 'number' ? 'NUMBER' : 'DATE');
  const interval = parseIntervalOfKind(value, kind);
  const precision = intervalPrecisionOf(type.name);
  if (interval === null || precision === null) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_01867);
  try {
    return formatInterval(withinLeadingPrecision(interval, precision.leading), precision);
  } catch {
    throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_01873);
  }
}

function shiftedDateText(milliseconds: number): string {
  if (milliseconds >= LATEST_DATE_MS + 1000 || milliseconds < EARLIEST_DATE_MS) throw oracleFailure(ORACLE_ERRORS.ORA_01841);
  return formatDateValue(new Date(milliseconds));
}

function isArithmeticOnNull(expr: Expression): boolean {
  switch (expr.type) {
    case 'Literal': return expr.dataType === 'null';
    case 'ParenExpr': return isArithmeticOnNull(expr.expr);
    case 'UnaryExpr': return expr.operator === '-' ? isArithmeticOnNull(expr.operand) : expr.operator === '+' && expr.operand.type !== 'Literal' && isArithmeticOnNull(expr.operand);
    case 'BinaryExpr': return NUMBER_OPERATORS.has(expr.operator) && (isArithmeticOnNull(expr.left) || isArithmeticOnNull(expr.right));
    case 'FunctionCall': return expr.name.toUpperCase() === 'TO_NUMBER' && expr.args.length === 1 && isArithmeticOnNull(expr.args[0]);
    default: return false;
  }
}

function isNullLiteralItem(query: SelectStatement, index: number): boolean {
  const expression = query.columns[index]?.expr;
  return expression?.type === 'Literal' && expression.dataType === 'null';
}

function settledLiteral(value: CellValue | undefined, position: Expression['position']): Expression {
  if (value === null || value === undefined) return { type: 'Literal', position, dataType: 'null', value: null };
  const dataType = value instanceof Date ? 'date' : typeof value;
  return { type: 'Literal', position, dataType: dataType as LiteralExpr['dataType'], value };
}

type TypeFamily = 'CHAR' | 'NUMBER' | 'DATE';

function onlyFirstLike(wanted: StorageRow): (row: StorageRow) => boolean {
  const serialized = JSON.stringify(wanted);
  let found = false;
  return row => {
    if (found || JSON.stringify(row) !== serialized) return false;
    found = true;
    return true;
  };
}

function typeFamily(type: ColumnDataType): TypeFamily | null {
  if (isCharacterType(type)) return 'CHAR';
  if (dateTimeKindOf(type.name) !== null) return 'DATE';
  return ['NUMERIC', 'DECIMAL', 'INTEGER', 'SMALLINT', 'BIGINT'].includes(type.baseType) ? 'NUMBER' : null;
}


const INSTANCE_REFUSING_FUNCTIONS: Readonly<Record<string, string>> = { LENGTH: 'CHAR', DUMP: '-', TO_CHAR: 'NUMBER' };
const INSTANCE_EQUALITIES: ReadonlySet<string> = new Set(['=', '<>', '!=', '^=']);

const SECURITY_VIOLATION = 2004;

interface MergeSource {
  readonly rows: StorageRow[];
  readonly columns: StorageColMeta[];
}

interface ViewRestriction {
  readonly visible?: Expression;
  readonly check?: Expression;
}

const compoundRunKey = (trigger: TriggerMeta, event: string): string => `${trigger.schema}.${trigger.name}:${event}`;

type ComputedTableRef = import('../engine/parser/ASTNode').JsonTableRef | import('../engine/parser/ASTNode').XmlTableRef | import('../engine/parser/ASTNode').TableFunctionRef;
const isComputedTable = (ref: { type: string }): ref is ComputedTableRef => ref.type === 'JsonTableRef' || ref.type === 'XmlTableRef' || ref.type === 'TableFunctionRef';
const XML_GENERATORS: ReadonlySet<string> = new Set(['GETXML', 'GETXMLTYPE', 'CONVERT']);

const ACTIONS_ON_EXTERNAL_TABLES: ReadonlySet<string> = new Set(['EXTERNAL', 'ADD_COLUMN', 'MODIFY_COLUMN', 'DROP_COLUMN', 'RENAME_TABLE']);
const REPORTED_AS_COLUMN_FAULT: ReadonlySet<number> = new Set([ORACLE_ERRORS.ORA_04044, ORACLE_ERRORS.ORA_00904, ORACLE_ERRORS.ORA_22818, ORACLE_ERRORS.ORA_00976, ORACLE_ERRORS.ORA_00932_EXPRESSION].map(oracleErrorCode));
const DATE_COLUMN_TYPE = parseOracleType('DATE');
const UNWRITTEN_POSITION = { offset: 0, line: 1, column: 1 };

const UPDATED_TABLE = 'UPDATED_TABLE$';

export class OracleExecutor extends BaseExecutor {
  declare protected catalog: OracleCatalog;
  declare protected storage: OracleStorage;
  private instance: OracleInstance;
  /** Scalar SQL function evaluation, extracted to its own module (SRP).
   *  The host closures keep the executor's helpers private. */
  private readonly scalarFunctions = new ScalarFunctionEvaluator({
    evaluateExpression: (e, r, c) => this.evaluateExpression(e, r, c),
    expressionType: (e, c) => this.typeOfExpression(e, c),
    compareValues: (a, b) => this.compareValues(a, b),
    characterAsDateTime: (value, source, target, offset) => this.characterAsDateTime(value, source, target, offset),
    metadataFunction: (name, a) => this.metadataText(name, a, ['ORA-06512: at line 1']),
    schemaExists: name => this.catalog.userExists(name),
    objectVisible: (qualifier, name) => this.objectVisibleToAssert(qualifier, name),
    getContext: () => this.context,
    serverZone: () => this.serverZone(),
    clockText: () => this.oracleClock(),
    callStoredFunction: (n, a, names) =>
      this.commandHost ? this.callFromSql(n, a, names) : { handled: false, value: null },
    constructType: (n, a, call) => this.constructUserType(n, a, call),
    readBfile: (dir, file) => this.readBfileContent(dir, file),
    currentScn: () => this.instance.getCurrentScn(),
    scnAt: timeMs => this.instance.scnAt(timeMs),
    timeOfScn: scn => this.instance.timeOfScn(scn),
    packageExecutable: packageName => this.privileges.canExecuteSysPackage(packageName),
    activeTransactionId: () => (this.txn.isActive ? this.txn.activeTxId : null),
    userId: (name) => (this.catalog as OracleCatalog).getUser(name.toUpperCase())?.userId ?? null,
    applicationContextValue: (namespace, attribute) => this.applicationContextValue(namespace, attribute),
    callOut: () => this.utlNetwork,
    sysGuid: () => rawCell(this.instance.nextSysGuid((this.context.session as { sid?: number } | undefined)?.sid)),
  });

  private sessionRoleEnabled(role: string): boolean {
    const session = this.context.session as OracleSession | undefined;
    return rolesEnabledFor(this.catalog, session?.sessionUser ?? this.context.currentUser, session?.getEnabledRoles()).has(role);
  }

  private applicationContextValue(namespace: string, attribute: string): string | null {
    const session = this.context.session as import('./security/OracleSession').OracleSession | undefined;
    if (namespace === SESSION_ROLES_NAMESPACE) return this.sessionRoleEnabled(attribute) ? 'TRUE' : 'FALSE';
    const local = session?.contextValue(namespace, attribute);
    if (local !== undefined) return local;
    const user = session?.sessionUser ?? this.context.currentUser.toUpperCase();
    return this.instance.globalContexts.visibleValue(namespace, attribute, user, session?.clientIdentifier ?? null)?.value ?? null;
  }
  private _currentRowNum: number = 0;

  private statementClockAt: number | null = null;
  private clockReadingCache: {
    at: number; zone: string; database: OracleTimeZoneSpec;
    sessionZone: OracleTimeZoneSpec | null | undefined; reading: OracleClockReading;
  } | null = null;

  oracleClock(): OracleClockReading {
    const host = this.instance.hostClock();
    const at = this.statementClockAt ?? host.nowMs();
    const database = this.instance.timeZone;
    const sessionZone = (this.context.session as { timeZone?: OracleTimeZoneSpec | null } | undefined)?.timeZone;
    const zone = host.zoneName();
    const cached = this.clockReadingCache;
    if (cached && cached.at === at && cached.zone === zone
      && cached.database === database && cached.sessionZone === sessionZone) {
      return cached.reading;
    }
    const reading = this.readOracleClock(host, at, database, sessionZone);
    this.clockReadingCache = { at, zone, database, sessionZone, reading };
    return reading;
  }

  private readOracleClock(
    host: ReturnType<OracleInstance['hostClock']>, at: number,
    database: OracleTimeZoneSpec, sessionZone: OracleTimeZoneSpec | null | undefined,
  ): OracleClockReading {
    const hostOffset = offsetMinutesAt(hostZoneOf(host), at);
    const session = sessionZone ?? hostOffsetSpec(host);
    const sessionOffset = oracleOffsetMinutes(session, at);
    return {
      sysdate: oracleDateText(at, hostOffset),
      currentDate: oracleDateText(at, sessionOffset),
      systimestamp: oracleTimestampText(at, hostOffset),
      currentTimestamp: oracleTimestampText(at, sessionOffset),
      localTimestamp: oracleTimestampText(at, sessionOffset).replace(/ [+-]\d{2}:\d{2}$/, ''),
      dbTimeZone: oracleZoneLabel(database),
      sessionTimeZone: oracleZoneLabel(session),
    };
  }

  private castValue(value: CellValue, target: string, spec?: { precision?: number; scale?: number }): CellValue {
    if (value === null || value === undefined) return null;
    if (target === 'BINARY_DOUBLE' || target === 'BINARY_FLOAT') {
      const converted = typeof value === 'number' ? toBinaryFloating(value, target) : parseBinaryFloating(String(value), target);
      if (converted === undefined) throw invalidNumber();
      return converted;
    }
    if (/^(NUMBER|INTEGER|INT|SMALLINT|FLOAT|DECIMAL|NUMERIC|DOUBLE PRECISION|REAL)$/.test(target)) {
      const number = typeof value === 'number' ? binaryFloatingAsNumber(value) : Number(String(value).trim());
      if (Number.isNaN(number)) throw invalidNumber();
      if (/^(INTEGER|INT|SMALLINT)$/.test(target)) return roundNumber(number, 0);
      if (target === 'NUMBER' && spec?.precision !== undefined) {
        const scale = spec.scale ?? 0;
        const rounded = roundNumber(number, scale);
        if (Math.abs(rounded) >= 10 ** (spec.precision - scale)) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01438), ORACLE_ERRORS.ORA_01438.replace(/^ORA-\d+: /, ''));
        return rounded;
      }
      return number;
    }
    if (target === 'INTERVAL DAY TO SECOND' || target === 'INTERVAL YEAR TO MONTH') {
      const kind = target === 'INTERVAL YEAR TO MONTH' ? 'YEAR TO MONTH' : 'DAY TO SECOND';
      const interval = parseIntervalOfKind(String(value), kind);
      if (interval === null) throw oracleFailure(ORACLE_ERRORS.ORA_01867);
      return formatInterval(interval, { leading: spec?.precision ?? 2, fraction: kind === 'YEAR TO MONTH' ? 0 : spec?.scale ?? 6 });
    }
    const wall = (): WallDate => {
      const converted = coerceDateValue(value, this.serverZone());
      if (converted === null) throw new OracleError(1861, 'literal does not match format string');
      return converted;
    };
    if (target === 'DATE') return formatDateValue(wall());
    if (target === 'TIMESTAMP' || target === 'TIMESTAMP WITH LOCAL TIME ZONE') {
      return withFractionalPrecision(`${formatDateValue(wall())}${/\.\d+/.exec(String(value))?.[0] ?? '.000'}`, spec?.precision);
    }
    if (target === 'TIMESTAMP WITH TIME ZONE') {
      if (typeof value === 'string' && /[+-]\d{2}:\d{2}$/.test(value.trim())) return withFractionalPrecision(value, spec?.precision);
      return attachTimeZone(withFractionalPrecision(`${formatDateValue(wall())}${/\.\d+/.exec(String(value))?.[0] ?? ''}`, spec?.precision), this.oracleClock().sessionTimeZone);
    }
    if (/^(VARCHAR2|VARCHAR|NVARCHAR2|CHAR|NCHAR)$/.test(target)) {
      if (value instanceof Date) {
        const session = this.context.session as { nlsDateFormat?: string; nls?: NlsSettings } | undefined;
        const text = renderDateFormat(wall(), session?.nlsDateFormat ?? 'DD-MON-RR', 'date', { language: session?.nls?.get('NLS_DATE_LANGUAGE') });
        if (spec?.precision !== undefined && text.length > spec.precision) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01801), ORACLE_ERRORS.ORA_01801.replace(/^ORA-\d+: /, ''));
        return text;
      }
      const text = implicitCharacterText(value);
      if (spec?.precision === undefined) return text;
      if (text.length <= spec.precision) return target === 'CHAR' || target === 'NCHAR' ? text.padEnd(spec.precision) : text;
      if (typeof value === 'number') throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_25137), ORACLE_ERRORS.ORA_25137.replace(/^ORA-\d+: /, ''));
      return text.slice(0, spec.precision);
    }
    throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_00902), ORACLE_ERRORS.ORA_00902.replace(/^ORA-\d+: /, ''));
  }

  private clockPseudoColumn(name: string): string | undefined {
    const key = CLOCK_PSEUDO_COLUMNS[name];
    return key === undefined ? undefined : this.oracleClock()[key];
  }

  serverZone(): TimeZone {
    return hostZoneOf(this.instance.hostClock());
  }

  /** Implicit-transaction lifecycle (undo snapshots, savepoints, tx ids). */
  private readonly txn: TransactionManager;
  /** Centralized ORA-01031/00942/01917/01934 privilege decision rules. */
  private readonly privileges: PrivilegeEnforcer;
  /** Row-level integrity enforcement (NOT NULL, PK/UNIQUE, FK, CHECK, types). */
  private readonly constraints: ConstraintValidator;
  private readonly partitions: PartitionAdmin;
  /** Last NEXTVAL obtained per sequence IN THIS SESSION. CURRVAL is a
   *  session-scoped value in Oracle: another session's NEXTVAL must not
   *  change what this session sees. */
  private _sessionCurrval: Map<string, number> = new Map();
  private rowSequenceValues = new WeakMap<object, Map<string, number>>();
  private statementNextvals = new Set<string>();

  /** SQL*Plus / database session id (set by SQLPlusSession). */
  private _sessionId: string = '0';
  private readOnlyTransaction = false;
  private declaredReadOnly = false;
  private transactionDeclared = false;
  private constraintMode: 'DEFAULT' | 'IMMEDIATE' | 'DEFERRED' = 'DEFAULT';
  private autonomousReadOnlyStack: boolean[] = [];
  /** Delegate for SQL commands whose effect lives in OracleDatabase
   *  (manager-backed DDL: LOCK TABLE, flashback archive, in-memory, …). */
  private commandHost: import('./SqlCommandHost').SqlCommandHost | null = null;
  /** User/role/profile DCL handlers (extracted from this class — O7). */
  private readonly userAdmin: UserAdminExecutor;
  private readonly clusters: ClusterExecutor;
  private readonly nestedTables: NestedTables;
  private readonly typeEvolution: TypeEvolution;
  private readonly columnLayout: ColumnLayout;
  /** GRANT/REVOKE/AUDIT/TDE/COMMENT handlers (extracted — O7). */
  private readonly securityDcl: SecurityDclExecutor;
  /** Instance/tablespace/ASM administration handlers (extracted — O7). */
  private readonly instanceAdmin: InstanceAdminExecutor;

  constructor(
    storage: OracleStorage,
    catalog: OracleCatalog,
    instance: OracleInstance,
    context: ExecutionContext
  ) {
    super(storage, catalog, context);
    this.instance = instance;
    this.typeElements = new TypeElements(this.instance.types, {
      convert: (value, type) => {
        const spec: TypeSpec = { type: 'TypeSpec', position: { offset: 0, line: 1, column: 1 }, ...type };
        return this.castOperand(value, { type: 'Literal', position: spec.position, dataType: typeof value === 'number' ? 'number' : 'string', value } as Expression, spec, []);
      },
      characterLength: value => implicitCharacterText(value).length,
      shown: (value, type) => (type.name === 'DATE' && typeof value === 'string' ? this.implicitDateText(value) : value),
    });
    this.sessionTables = new SessionTables(() => this.boundSid);
    this.externalTables = new ExternalTables(this.externalTablePort());
    this.privileges = new PrivilegeEnforcer(catalog, context);
    this.indexedKeys = new IndexedKeys((expr, row, columns) => this.evaluateExpression(expr, row, columns) as CellValue);
    this.constraints = new ConstraintValidator(storage,
      // CHECK semantics: a row violates only when the predicate is FALSE
      // — UNKNOWN (NULL operands) passes, per the SQL standard / Oracle.
      (cond, row, columns) => this.evaluateCondition3VL(cond, row, columns) !== false,
      this.parentRemoval, this.indexedKeys);
    this.spaceQuota = new SpaceQuota(storage, catalog);
    this.partitions = new PartitionAdmin(storage, expression => this.evaluateExpression(expression, [], []));
    this.txn = new TransactionManager(storage, {
      onBegin: txId => this.emitTxnStarted(txId),
      onCommit: (txId, durationMs, settled) => {
        this.attributeChanges(settled);
        const changes = settled.filter(change => storage.getTableMeta(change.schema, change.table)?.temporary !== true);
        // Every commit advances the database SCN (V$DATABASE.CURRENT_SCN).
        const scn = instance.advanceScn();
        const journalises: typeof changes[number][] = [];
        const nonJournalises = new Map<string, number>();
        const placement = new Map<string, { ts: string | undefined; journalise: boolean }>();
        for (const change of changes) {
          const key = `${change.schema}.${change.table}`;
          let where = placement.get(key);
          if (where === undefined) {
            const ts = storage.tablespaceOfTable(change.schema, change.table);
            where = {
              ts,
              journalise: instance.forceLogging || ts === undefined || storage.tablespaceIsLogging(ts),
            };
            placement.set(key, where);
          }
          if (where.journalise) { journalises.push(change); continue; }
          nonJournalises.set(where.ts!, (nonJournalises.get(where.ts!) ?? 0) + 1);
        }
        this.tableHistory.record({ scn, timeMs: hostNowMs(), transactionId: rawTransactionId(txId), changes });
        const redo = storage.redoImagesOf(journalises);
        instance.appendRedo(journalises, scn, redo);
        this.noteCommittedRedo(changes.length, journalises, scn);
        if (instance.commitRedoSynchronously(redo.map((change) => ({ ...change, scn })), scn) === 'ABORTED') {
          throw oracleFailure(ORACLE_ERRORS.ORA_03113);
        }
        for (const [ts, blocs] of nonJournalises) {
          instance.recordNonlogged(ts, blocs, 'UNKNOWN');
        }
        this.emitTxnCommitted(txId, durationMs);
      },
      onRollback: txId => this.emitTxnRolledBack(txId),
    }, storage.getTransactionCoordinator(), () => this._sessionId || '0');
    this.userAdmin = new UserAdminExecutor({
      storage, catalog, instance, context,
      privileges: this.privileges,
      getSessionId: () => parseInt(this._sessionId, 10) || 0,
    });
    this.columnLayout = new ColumnLayout(this.instance.types, dataLengthOf);
    this.nestedTables = new NestedTables({
      storage, types: this.instance.types, layout: this.columnLayout,
      currentSchema: () => this.context.currentSchema,
      resolveTable: ref => this.resolveTableTarget(ref.schema, ref.name),
      select: query => this.executeSelect(query),
      selectionOf: (ref, meta, where) => this.dmlTarget(ref, meta, where, null),
      storeCell: (table, row, column, value) => this.storeCell(table, row, column, value),
      waitedFor: (table, row, retry) => this.waitedForRow(this.rowsHeldElsewhere(table.schema, table.name, table), table.schema, table.name, 0, candidate => candidate === row, retry),
      withoutUndo: run => { this.txn.begin(); return this.txn.unrecorded(run); },
      tableNameUsed: (schema, name) => this.schemaObjectNameUsed(schema, name),
      constraintOf: (definition, generatedName) => this.constraintFromDefinition(definition, (definition.constraintName ?? generatedName()).toUpperCase()),
      indexConstraints: table => {
        for (const constraint of table.constraints) if (constraint.type === 'PRIMARY_KEY' || constraint.type === 'UNIQUE') this.createConstraintIndex(table.schema, table.name, constraint, undefined, table.tablespace);
      },
      generatedConstraintName: () => this.generatedConstraintName(),
      objectIdOf: (schema, table) => (this.catalog as OracleCatalog).objectIdOf(schema, table),
    });
    this.typeEvolution = new TypeEvolution({
      types: this.instance.types, storage,
      resolve: (typeName, owner) => this.requireCommandHost().typeState(typeName, owner),
      addNestedStorage: (table, path) => this.nestedTables.addGeneratedStorage(table, path),
      dropNestedStorage: (table, item) => this.nestedTables.dropItems(table, held => held === item || held.startsWith(`${item}.`)),
      invalidateDependentsOf: (owner, name) => (this.catalog as OracleCatalog).invalidateDependentsOf(owner, name),
    });
    this.clusters = new ClusterExecutor({
      storage, catalog, privileges: this.privileges,
      resolveSchema: written => this.resolveSchema(written),
      defaultTablespaceOf: schema => this.defaultTablespaceOf(schema),
      requireTablespace: (name, offset) => this.requireTablespace(name, offset),
      requireRoom: (schema, tablespace, blocks) => this.requireRoom(schema, tablespace, blocks),
      typeOf: column => {
        this.assertTypeSpecInRange(column.dataType);
        return parseOracleType(column.dataType.name, column.dataType.precision, column.dataType.scale, column.dataType.lengthUnit);
      },
      indexAttributes: statement => (statement.physical ? this.indexPhysical(statement.physical) : {}),
      releaseForeignKeysOn: (schema, table, cascade) => this.releaseForeignKeysOn(schema, table, cascade),
      emptyTable: (schema, table, keepsExtents) => this.emptyTable(schema, table, keepsExtents ? 'REUSE' : 'DROP'),
      changeSpace: (cluster, change) => this.changeSpaceOf(() => clusterSegments(this.storage, cluster), cluster, null, { owner: cluster.schema, name: cluster.name, type: 'CLUSTER' }, change),
    });
    this.securityDcl = new SecurityDclExecutor({
      storage, catalog, context, privileges: this.privileges, instance,
      identifyGrantees: accounts => this.identifyGrantees(accounts),
    });
    this.instanceAdmin = new InstanceAdminExecutor({
      storage, catalog, instance, privileges: this.privileges,
      evaluate: (expression) => this.evaluateExpression(expression, [], []),
      serverPid: () => this.instance.getServerProcess(this.boundSid)?.pid ?? 0,
      auditShutdown: mode => this.commandHost?.auditShutdown(this.boundSid, mode),
      connectionLost: () => {
        const lost = this.commandHost?.connectionLostError(this.boundSid);
        return lost === undefined ? oracleFailure(ORACLE_ERRORS.ORA_03113) : new OracleError(lost.code, lost.message);
      },
      killSession: (sid, serial, termination) =>
        this.commandHost?.killSession(sid, serial, termination, this.boundSid) ?? null,
    });
  }

  /** Bind this executor to a session id for the oracle.session.* / tx events. */
  private readonly sessionTables: SessionTables;
  private readonly externalTables: ExternalTables;

  withinSessionTables<T>(run: () => T): T {
    this.instance.attachStatistics(this.storage).externalRows = table => this.externalRows(table, 0);
    return this.storage.withinSession(this.sessionTables, run);
  }

  setSessionId(sessionId: string): void { this._sessionId = sessionId; }

  get boundSid(): number { return parseInt(this._sessionId, 10) || 0; }

  /** Current container of the bound session (CDB$ROOT by default). */
  getCurrentContainer(): { name: string; id: number } {
    const sess = this.context.session as { containerName?: string; containerId?: number } | undefined;
    return { name: sess?.containerName ?? 'CDB$ROOT', id: sess?.containerId ?? 1 };
  }

  /** Inject the OracleDatabase delegate for manager-backed SQL commands. */
  setCommandHost(host: import('./SqlCommandHost').SqlCommandHost): void { this.commandHost = host; }

  private requireCommandHost(): import('./SqlCommandHost').SqlCommandHost {
    if (!this.commandHost) throw new OracleError(900, 'command host not configured');
    return this.commandHost;
  }

  private externalTablePort(): ExternalTablePort {
    const { instance } = this;
    const allowed = (directory: string, access: 'READ' | 'WRITE'): boolean => this.commandHost?.canAccessDirectory(this.context.currentUser, directory, access) ?? true;
    const text = (value: string): Expression => ({ type: 'Literal', position: UNWRITTEN_POSITION, dataType: 'string', value }) as Expression;
    const call = (name: string, ...args: Expression[]): FunctionCallExpr => ({ type: 'FunctionCall', position: UNWRITTEN_POSITION, name, args });
    const parsed = (written: string, format: DateFormat | null, timestamp: boolean): Expression => call(timestamp ? 'TO_TIMESTAMP' : 'TO_DATE', text(written), ...(format === null ? [] : [text(format.mask)]));
    const valueOf = (expression: Expression): CellValue => this.evaluateExpression(expression, [], []) as CellValue;
    const serverPid = (): number => this.instance.auditProcessOf(this.boundSid)?.spid ?? 0;
    return {
      get serverProcess() { return String(serverPid()); },
      now: hostNowDate,
      directoryPath: name => this.catalog.getDirectory(name)?.path,
      seesDirectory: name => allowed(name, 'READ'),
      mayWrite: directory => allowed(directory, 'WRITE'),
      mayExecute: (directory, owner) => this.commandHost?.canAccessDirectory(owner, directory, 'EXECUTE') ?? true,
      runProgram: (path, argument) => instance.runServerProgram(path, argument),
      fileExists: path => instance.deviceFileStatus(path).kind !== 'absent',
      readFile: path => instance.readDeviceFile(path),
      writeFile: (path, content) => { instance.writeDeviceFile(path, content); },
      dateOf: (written, format, column) => valueOf(parsed(written, format, format === null ? column.dataType.name.toUpperCase() !== 'DATE' : format.type === 'TIMESTAMP')),
      dateText: (written, format) => String(valueOf(call('TO_CHAR', parsed(written, format, format.type === 'TIMESTAMP'), text(format.mask)))),
      shownDate: value => this.implicitDateText(value),
      convert: (table, row) => this.validateStoredRow(table.schema, table.name, table, row),
    };
  }

  private refuseExternalSourceForUpdate(sources: NonNullable<SelectStatement['from']>): void {
    const external = sources.find((source): source is TableRef => source.type === 'TableRef' && this.storage.getTableMeta(this.resolveSchema(source.schema), source.name.toUpperCase())?.external !== undefined);
    if (external !== undefined) throw this.positionedFailure(this.offsetOfTableName(external), ORACLE_ERRORS.ORA_30655);
  }

  private externalRows(table: TableMeta, nameOffset: number): StorageRow[] {
    try {
      return this.externalTables.rows(table, table.external!, nameOffset);
    } catch (failure) {
      if (!(failure instanceof InterruptedFetch)) throw failure;
      if (!this.toleratesBrokenSource) throw failure.failure;
      this.brokenSource = failure.failure;
      return [...failure.rows];
    }
  }

  refuseExternalTable(schema: string | undefined, name: string): void {
    const resolved = this.resolveNamedTable(schema, name);
    this.refuseOnExternal(this.storage.getTableMeta(resolved.schema, resolved.name));
  }

  private refuseOnExternal(table: TableMeta | undefined, offset?: number): void {
    if (table?.external !== undefined) throw this.positionedFailure(offset ?? this.offsetOfWord(table.name, 0) ?? 0, ORACLE_ERRORS.ORA_30657);
  }

  private readBfileContent(dir: string, file: string): string | null {
    const d = this.catalog.getDirectory(dir);
    const engine = this.catalog.getSecurityEngine();
    const allowed = !!d && (!engine
      || engine.privileges.hasObjectPrivilege(this.context.currentUser, 'READ', 'SYS', dir.toUpperCase()));
    if (!d || !allowed) {
      throw new OracleError(22285, 'non-existent directory or file for FILEOPEN operation');
    }
    return this.instance.readDeviceFile(`${d.path.replace(/\/+$/, '')}/${file}`);
  }

  private get bus() { return this.instance.getBus(); }
  private get deviceId() { return this.instance.getDeviceId(); }
  private get sid() { return this.instance.config.sid; }
  private ref() { return { deviceId: this.deviceId, sid: this.sid, sessionId: this._sessionId }; }

  private emitDml(stmt: Statement, rowsAffected: number): void {
    const kind = stmt.type;
    let table = '';
    let tableSchema = this.context.currentSchema;
    if (kind === 'InsertStatement' || kind === 'UpdateStatement' || kind === 'DeleteStatement') {
      const s = stmt as unknown as { table?: { name?: string; schema?: string }; tableName?: string };
      table = s.table?.name ?? s.tableName ?? '';
      tableSchema = s.table?.schema ?? tableSchema;
    }
    // Materialized views reading this table are no longer fresh.
    if (table && rowsAffected > 0) {
      this.catalog.markMaterializedViewsStale(tableSchema, table);
    }
    if (table && (kind === 'InsertStatement' || kind === 'UpdateStatement' || kind === 'DeleteStatement')) {
      const operation = kind === 'InsertStatement' ? 'INSERT' : kind === 'UpdateStatement' ? 'UPDATE' : 'DELETE';
      this.instance.statistics?.recordModification(this.resolveSchema(tableSchema), table, operation, rowsAffected);
    }
    this.bus.publish({
      topic: 'oracle.dml.executed',
      payload: {
        ...this.ref(),
        schema: this.context.currentSchema,
        table,
        rowsAffected,
      },
    });
    this.publishUndoMeasure();
  }

  private localTransactionId(): string | null {
    if (!this.txn.isActive) return null;
    const { usn, slot, sqn } = transactionXid(this.txn.activeTxId);
    return `${usn}.${slot}.${sqn}`;
  }

  private undoIndexColumns(schema: string, table: string): string[][] {
    const meta = this.storage.getTableMeta(schema, table);
    if (!meta) return [];
    const keyed = meta.constraints.filter(c => (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE') && c.enabled !== false).map(c => c.columns);
    const explicit = this.storage.getIndexes(schema, table).map(i => i.columns);
    const seen = new Set<string>();
    return [...keyed, ...explicit].filter(columns => { const key = columns.join(','); if (seen.has(key)) return false; seen.add(key); return true; });
  }

  private undoStatementWeight(records: readonly import('./transaction/TransactionManager').UndoRecord[]): number {
    const groups = new Map<string, import('./transaction/TransactionManager').UndoRecord[]>();
    for (const record of records) {
      const key = `${record.schema}.${record.table}.${record.kind}`;
      const group = groups.get(key);
      if (group === undefined) groups.set(key, [record]); else group.push(record);
    }
    let total = 0;
    for (const group of groups.values()) {
      const first = group[0];
      const indexes = this.undoIndexColumns(first.schema, first.table);
      if (first.kind === 'insert') { total += 1 + indexes.length; continue; }
      if (first.kind === 'delete') { total += 1 + indexes.length * group.length; continue; }
      const meta = this.storage.getTableMeta(first.schema, first.table);
      for (const record of group) {
        if (record.kind !== 'update' || !meta) continue;
        const touched = indexes.filter(columns => columns.some(name => {
          const at = meta.columns.findIndex(c => c.name === name);
          return at >= 0 && record.before[at] !== record.after[at];
        })).length;
        if (touched > 0) total += 1 + 2 * touched;
      }
      if (group.every(record => record.kind === 'update' && meta !== undefined && !indexes.some(columns => columns.some(name => { const at = meta.columns.findIndex(c => c.name === name); return at >= 0 && (record as { before: unknown[]; after: unknown[] }).before[at] !== (record as { before: unknown[]; after: unknown[] }).after[at]; })))) total += 1;
    }
    return total;
  }

  private undoStatements: { txId: number; end: number; usedUrec: number }[] = [];

  private publishUndoMeasure(): void {
    if (!this.txn.isActive) { this.undoStatements = []; return; }
    const txId = this.txn.activeTxId;
    const log = this.txn.uncommittedChanges();
    if (this.undoStatements[0]?.txId !== txId) this.undoStatements = [];
    const measured = this.undoStatements;
    while (measured.length > 0 && measured[measured.length - 1].end > log.length) measured.pop();
    const previous = measured[measured.length - 1] ?? { end: 0, usedUrec: 0 };
    if (log.length > previous.end) measured.push({ txId, end: log.length, usedUrec: previous.usedUrec + this.undoStatementWeight(log.slice(previous.end)) });
    const usedUrec = measured[measured.length - 1]?.usedUrec ?? 0;
    this.bus.publish({
      topic: 'oracle.transaction.undo-measured',
      payload: { ...this.ref(), txId, usedUrec, usedUblk: usedUrec === 0 ? 0 : Math.max(1, Math.ceil(usedUrec / 80)) },
    });
  }

  private emitDdl(kind: string, name: string, owner?: string | null): void {
    this.staticPlans.clear();
    this.bus.publish({
      topic: 'oracle.ddl.executed',
      payload: { ...this.ref(), schema: this.context.currentSchema, kind, name, ...(owner === undefined ? {} : { owner }) },
    });
  }

  private pendingTransactionName: string | null = null;

  private emitTxnStarted(txId: number): void {
    const name = this.pendingTransactionName;
    this.pendingTransactionName = null;
    this.bus.publish({
      topic: 'oracle.transaction.started',
      payload: { ...this.ref(), txId, readOnly: this.readOnlyTransaction || this.declaredReadOnly, ...(name === null ? {} : { name }) },
    });
  }

  private emitTxnCommitted(txId: number, durationMs: number): void {
    this.bus.publish({
      topic: 'oracle.transaction.committed',
      payload: { ...this.ref(), txId, durationMs },
    });
  }

  private emitTxnRolledBack(txId: number): void {
    this.bus.publish({
      topic: 'oracle.transaction.rolled-back',
      payload: { ...this.ref(), txId },
    });
  }

  private emitError(code: number, message: string): void {
    this.bus.publish({
      topic: 'oracle.error.raised',
      payload: { ...this.ref(), code, message },
    });
  }

  execute(statement: Statement): ResultSet {
    return settle(this.executeSliced(statement, Infinity));
  }

  executeSliced(statement: Statement, sliceMs: number): ResultSet {
    if (this.executionDepth === 0) this.mviewLogs.purgeDue();
    this.uncorrelatedSubqueries.clear();
    const { rowid, rowScn } = this.pseudoColumnsOf(statement);
    this.rowidWanted = rowid;
    this.rowScnWanted = rowScn;
    const cursor = this.staticCursor;
    const staticText = cursor?.text;
    this.staticCursor = undefined;
    const parsed = this.emitSqlParsed(statement, staticText);
    this.privileges.takeUsedPrivileges();
    this.statementCounter += 1;
    const recursive = this.recursiveDepth > 0 || this.executionDepth > 0;
    const topLevelText = recursive || staticText !== undefined || parsed === null ? null : this._lastSqlText;
    const sessionCursor = (staticText !== undefined || !recursive) && parsed !== null && opensSessionCursor(statement);
    if (sessionCursor) this.openSessionCursor(parsed);
    this.executionDepth += 1;
    const freezesClock = this.statementClockAt === null;
    if (freezesClock) this.statementClockAt = this.instance.hostClock().nowMs();
    const releaseClock = (): void => {
      if (freezesClock) this.statementClockAt = null;
    };
    const fgaHits = this.prepareFga(statement);
    const work = this.openStatementWork(recursive);
    let activeMs = 0;
    return through<ResultSet>(
      (run) => {
        const startedAt = performance.now();
        try {
          return this.withinSlice(sliceMs, run);
        } catch (e: unknown) {
          const code = e instanceof OracleError ? parseInt(e.code.replace('ORA-', ''), 10) : 600;
          const message = e instanceof Error ? e.message : String(e);
          this.auditAs(cursor, () => this.recordAuditForStatement(statement, code, fgaHits));
          this.recordSysOperation(statement, topLevelText, code);
          this.executionDepth -= 1;
          releaseClock();
          this.closeStatementWork(work);
          if (parsed !== null) this.concludeCursor(parsed, sessionCursor, code, emptyResult(), activeMs + performance.now() - startedAt, work, 'released');
          this.emitError(code, message);
          throw e;
        } finally {
          activeMs += performance.now() - startedAt;
        }
      },
      () => this.executeWithDdlTriggers(statement),
      (result) => {
        this.closeStatementWork(work);
        if (parsed !== null) this.concludeCursor(parsed, sessionCursor, null, result, activeMs, work, idleCursorAfter(statement, result.rows.length));
        this.auditAs(cursor, () => this.recordAuditForStatement(statement, 0, fgaHits));
        this.recordSysOperation(statement, topLevelText, 0);
        this.executionDepth -= 1;
        releaseClock();
        this.emitForStatement(statement, result);
        return result;
      },
    );
  }

  private executeWithDdlTriggers(statement: Statement): ResultSet {
    if (this.commandHost === null || !DDL_STATEMENT_TYPES.has(statement.type)) return this.executeStatement(statement);
    return this.commandHost.withDdlTriggers(this, this._lastSqlText, () => this.ddlEventsOf(statement), () => this.executeStatement(statement));
  }

  private ddlEventsOf(statement: Statement): SystemEvent[] {
    const event = this.ddlEventOf(statement);
    if (event === null) return [];
    if (event.objectType === 'SNAPSHOT' && event.event === 'CREATE') return [{ ...event, event: 'COMMENT', objectType: 'TABLE' }, event];
    if (statement.type !== 'DropUserStatement') return [event];
    const dropped = (this.catalog as OracleCatalog).enumerateObjects()
      .filter(object => object.owner === event.objectName && object.subobject === null)
      .map((object): SystemEvent => ({ event: 'DROP', objectOwner: object.owner, objectName: object.name, objectType: object.type }));
    return [...dropped, event];
  }

  private ddlEventOf(statement: Statement): SystemEvent | null {
    if (statement.type === 'GrantStatement' || statement.type === 'RevokeStatement') return this.grantEventOf(statement);
    if (statement.type === 'AuditStatement' || statement.type === 'NoauditStatement') {
      return { event: statement.type === 'AuditStatement' ? 'AUDIT' : 'NOAUDIT', objectOwner: null, objectName: null, objectType: null };
    }
    const action = statement.type === 'AnalyzeStatement' ? 'ANALYZE' : this.getActionName(statement);
    if (action === null) return null;
    const { name, owner } = this.getObjInfo(statement);
    return schemaObjectEvent(action, (statement as { isPublic?: boolean }).isPublic === true ? 'PUBLIC' : owner, name);
  }

  private grantEventOf(statement: Statement): SystemEvent {
    const grant = statement as unknown as { objectName?: string; objectSchema?: string; privileges?: string[] };
    const event = statement.type === 'GrantStatement' ? 'GRANT' : 'REVOKE';
    if (grant.objectName !== undefined) {
      return { event, objectType: 'OBJECT PRIVILEGE', objectName: grant.objectName.toUpperCase(), objectOwner: (grant.objectSchema ?? this.context.currentSchema).toUpperCase() };
    }
    const everyOneIsRole = (grant.privileges ?? []).every(privilege => (this.catalog as OracleCatalog).roleExists(privilege.toUpperCase()));
    return { event, objectType: everyOneIsRole ? 'ROLE PRIVILEGE' : 'SYSTEM PRIVILEGE', objectName: null, objectOwner: null };
  }

  private raisedEvent: SystemEvent | null = null;

  get systemEvent(): SystemEvent | null { return this.raisedEvent; }

  duringSystemEvent<T>(event: SystemEvent, run: () => T): T {
    const outer = this.raisedEvent;
    this.raisedEvent = event;
    try { return run(); } finally { this.raisedEvent = outer; }
  }

  private recordSysOperation(statement: Statement, text: string | null, returncode: number): void {
    const sid = (this.context.session as OracleSession | undefined)?.sid;
    if (text === null || sid === undefined || statement.type === 'StartupStatement' || statement.type === 'ShutdownStatement') return;
    this.commandHost?.recordSysOperation(sid, withoutPasswords(transactionText(text.replace(/;\s*$/, ''))), statementCommandType(statement), returncode);
  }

  private sliceUntil = Infinity;

  withinSlice<T>(sliceMs: number, run: () => T): T {
    const previous = this.sliceUntil;
    this.sliceUntil = sliceMs === Infinity ? Infinity : performance.now() + sliceMs;
    try {
      return run();
    } finally {
      this.sliceUntil = previous;
    }
  }

  sliceSpent(): boolean {
    return performance.now() >= this.sliceUntil;
  }

  private suspended(next: () => ResultSet): ResultSet {
    return { ...emptyResult(), continuation: this.mutatingTables.resumed(next) };
  }

  private readonly mutatingTables = new MutatingTables();
  private repeatsBulkRow = false;

  runBulkRow<T>(repeats: boolean, run: () => T): T {
    this.repeatsBulkRow = repeats;
    try {
      return run();
    } finally {
      this.repeatsBulkRow = false;
    }
  }

  private storingElements<T>(run: () => T): T {
    try {
      return run();
    } catch (failure) {
      throw failure instanceof StoredElementRefusal ? failure.whenStored : failure;
    }
  }

  private callFromSql(name: string, args: CellValue[] = [], argumentNames?: (string | null)[]): { handled: boolean; value: CellValue } {
    try {
      return this.mutatingTables.duringCall(() => this.requireCommandHost().execScalarFunctionCall(this, name, args, argumentNames)) as { handled: boolean; value: CellValue };
    } catch (failure) {
      if (failure instanceof OracleError && /\nORA-06512: at "SYS\.\w+", line \d+$/.test(failure.message)) failure.message += '\nORA-06512: at line 1';
      throw failure;
    }
  }

  private cascadeTargets(schema: string, tableName: string, seen: ReadonlySet<string> = new Set([tableName])): string[] {
    return this.constraints.cascadedTables(schema, tableName).filter(child => !seen.has(child))
      .flatMap(child => [child, ...this.cascadeTargets(schema, child, new Set([...seen, child]))]);
  }

  private fireCascadeTriggers(schema: string, tables: readonly string[], timing: 'BEFORE' | 'AFTER'): void {
    for (const table of timing === 'BEFORE' ? tables : [...tables].reverse()) this.fireStatementTriggers(schema, table, this.requireTableMeta(schema, table), 'DELETE', timing);
  }

  private readonly parentRemoval: ParentRemoval = {
    deleteChildren: (schema, table, matches, pending) => {
      const meta = this.requireTableMeta(schema, table);
      for (const row of this.storage.getRows(schema, table).filter(matches)) {
        this.fireRowTriggers(schema, table, meta, 'DELETE', 'BEFORE', row, null);
        this.constraints.validateDeleteForeignKeys(schema, table, row, pending);
        this.fireRowTriggers(schema, table, meta, 'DELETE', 'AFTER', row, null);
      }
      this.storage.deleteRows(schema, table, matches);
    },
    updateChildren: (schema, table, columns, matches, changed) => {
      const meta = this.requireTableMeta(schema, table);
      this.fireStatementTriggers(schema, table, meta, 'UPDATE', 'BEFORE', columns);
      this.storage.updateRows(schema, table, matches, row => {
        const updated = changed(row);
        this.fireRowTriggers(schema, table, meta, 'UPDATE', 'BEFORE', row, updated, columns);
        this.fireRowTriggers(schema, table, meta, 'UPDATE', 'AFTER', row, updated, columns);
        return updated;
      });
      this.fireStatementTriggers(schema, table, meta, 'UPDATE', 'AFTER', columns);
    },
  };

  private changesRowsOf(schema: string, table: string, manyRows: boolean): void {
    this.requireSettledTable(schema, table);
    if (manyRows) this.mutatingTables.changes(schema, table);
  }

  private requireSettledTable(schema: string, table: string): void {
    if (this.mutatingTables.isMutating(schema, table)) throw oracleFailure(ORACLE_ERRORS.ORA_04091, schema, table);
  }

  private _lastSqlText = '';
  private cursorBinds: readonly CursorBind[] = [];

  private auditedBindText(): string | null {
    if (this.auditedCursor !== undefined) return auditedValues(this.auditedCursor.binds);
    return this.recursiveDepth > 0 || this.executionDepth > 1 ? null : auditedBinds(this.cursorBinds);
  }

  private staticCursor: StaticCursor | undefined = undefined;
  private auditedCursor: StaticCursor | undefined = undefined;

  private auditAs(cursor: StaticCursor | undefined, record: () => void): void {
    const outer = this.auditedCursor;
    this.auditedCursor = cursor;
    try { record(); } finally { this.auditedCursor = outer; }
  }

  private auditedSqlText(): string {
    return this.auditedCursor?.text ?? this._lastSqlText;
  }

  private readonly indexedKeys: IndexedKeys;
  private fetchesNothing = false;

  withoutFetching<T>(run: () => T): T {
    const outer = this.fetchesNothing;
    this.fetchesNothing = true;
    try { return run(); } finally { this.fetchesNothing = outer; }
  }

  private openedWithoutRows(query: SelectStatement): ResultSet {
    this.fetchesNothing = false;
    if (query.from?.length === 1 && query.from[0].type === 'TableRef') this.rejectTextAgainstNumberColumn(query.from[0], query.where);
    try {
      return this.executeSelect(withoutRows(query));
    } catch (failure) {
      if (failure instanceof OracleError && FETCH_FAILURES.has(oracleErrorCode(failure.code))) return emptyResult('');
      throw failure;
    }
  }

  withStaticCursor<T>(cursor: StaticCursor | undefined, run: () => T): T {
    const previous = this.staticCursor;
    this.staticCursor = cursor;
    try { return run(); } finally { this.staticCursor = previous; }
  }

  private readonly staticPlans = new Map<string, ExecutionPlan>();

  private emitSqlParsed(statement: Statement, cursorText: string | undefined): ParsedCursor | null {
    const executed = this.statementText(statement);
    const text = cursorText ?? executed;
    if (!text) return null;
    const identity = sqlIdentity(text);
    // Generate an ExecutionPlan now so V$SQL_PLAN / DBMS_XPLAN see it
    // for every parsed statement. Cached by SQL_ID with LRU eviction.
    const db = (this as { _db?: { planGenerator: import('./plan/PlanGenerator').PlanGenerator } })._db;
    if (db) {
      try {
        const planKey = cursorText === undefined ? null : `${this.context.currentSchema} ${identity.sqlId}`;
        const plan = (planKey === null ? undefined : this.staticPlans.get(planKey))
          ?? db.planGenerator.generate(statement, identity.sqlId, text, this.context.currentSchema);
        if (planKey !== null) this.staticPlans.set(planKey, plan);
        this.instance.planCache.put(plan);
        const monitor = (this.instance as unknown as {
          getIndexUsageMonitor?: () => { notePlanUsage: (nodes: ReadonlyArray<{ operation: string; objectName: string | null }>) => void } | null;
        }).getIndexUsageMonitor?.();
        monitor?.notePlanUsage(plan.nodes);
      } catch {
        // PlanGenerator is best-effort. Don't break the actual statement.
      }
    }
    return this.publishParsedCursor(text, identity, sharedCursorCommandType(statement), executed);
  }

  private publishParsedCursor(text: string, identity: SqlIdentity, commandType: number | null, executed = text): ParsedCursor {
    const { sqlId, hashValue } = identity;
    const hardParse = this.instance.getRuntimeState().sqlCache.get(sqlId)?.invalidated ?? true;
    this._lastSqlText = executed;
    const sessionCall = this.recursiveDepth === 0 && this.executionDepth === 0;
    const binds = sessionCall ? bindsOfCursor(text, this.sqlplusBinds) : [];
    if (sessionCall) this.cursorBinds = binds;
    const session = this.context.session as OracleSession | undefined;
    this.bus.publish({
      topic: 'oracle.sql.parsed',
      payload: {
        ...this.ref(),
        sqlId,
        hashValue,
        text,
        commandType,
        parsingSchema: this.context.currentSchema,
        module: session?.module ?? null,
        action: session?.action ?? null,
        hardParse,
        binds,
      },
    });
    return { sqlId, hashValue, hardParse };
  }

  runCursor(text: string, commandType: number, run: () => ResultSet): ResultSet {
    const parsed = this.publishParsedCursor(text, sqlIdentity(text), commandType);
    const sessionCursor = this.recursiveDepth === 0 && this.executionDepth === 0;
    if (sessionCursor) {
      this.openSessionCursor(parsed);
      this.statementCounter += 1;
      this._lastSqlText = text;
      this.blockText = text;
    }
    const audit = (returncode: number): void => {
      if (sessionCursor) this.blockText = null;
      const session = this.context.session as OracleSession | undefined;
      if (!sessionCursor || session === undefined) return;
      this._lastSqlText = text;
      this.recordUnifiedAction(commandType === CALL_COMMAND_TYPE ? 'CALL' : 'EXECUTE', { owner: null, name: null }, returncode, []);
      this.commandHost?.recordSysOperation(session.sid, text.replace(/\n$/, ' '), commandType, returncode);
    };
    const work: StatementWork = new Map();
    let activeMs = 0;
    return through<ResultSet>(
      (step) => {
        const startedAt = performance.now();
        try {
          return step();
        } catch (e: unknown) {
          const code = e instanceof OracleError ? oracleErrorCode(e.code) : 600;
          this.concludeCursor(parsed, sessionCursor, code, emptyResult(), activeMs + performance.now() - startedAt, work, 'released');
          audit(code);
          throw e;
        } finally {
          activeMs += performance.now() - startedAt;
        }
      },
      run,
      (result) => {
        const failure = /^ORA-\d{5}/.test(result.message ?? '') ? oracleErrorCode(result.message ?? '') : null;
        this.concludeCursor(parsed, sessionCursor, failure, result, activeMs, work, 'released');
        audit(failure ?? 0);
        return result;
      },
    );
  }

  fetchServerOutput(): void {
    if (this.context.serverOutput !== true) return;
    const parsed = this.publishParsedCursor(SERVER_OUTPUT_FETCH, sqlIdentity(SERVER_OUTPUT_FETCH), ANONYMOUS_BLOCK_COMMAND_TYPE, this._lastSqlText);
    this.openSessionCursor(parsed);
    this.concludeCursor(parsed, true, null, emptyResult(), 0, new Map(), 'released');
  }

  private openSessionCursor(cursor: ParsedCursor): void {
    const executions = this.instance.getRuntimeState().sqlCache.get(cursor.sqlId)?.executions ?? 0;
    this.catalog.getSecurityEngine()?.sessions.openCursor(String(this.boundSid), cursor.sqlId, cursor.hashValue, FIRST_SQL_EXEC_ID + executions);
  }

  private concludeCursor(
    cursor: ParsedCursor, sessionCursor: boolean, failure: number | null,
    result: ResultSet, elapsedMs: number, work: StatementWork, idle: IdleCursor,
  ): void {
    const sessions = sessionCursor ? this.catalog.getSecurityEngine()?.sessions : undefined;
    if (failure !== null && failsAtParse(failure)) {
      this.bus.publish({ topic: 'oracle.sql.parse-failed', payload: { ...this.ref(), sqlId: cursor.sqlId, hardParse: cursor.hardParse } });
      sessions?.abandonCursor(String(this.boundSid));
      return;
    }
    this.emitSqlExecuted(cursor.sqlId, result, elapsedMs, work);
    sessions?.closeCursor(String(this.boundSid), failure === null ? idle : 'released');
  }

  /** OracleDatabase injects itself so the executor can reach the
   *  PlanGenerator without a circular import. Optional — when unset
   *  the plan cache stays empty (matches a fresh database). */
  setDatabaseRef(db: { planGenerator: import('./plan/PlanGenerator').PlanGenerator }): void {
    (this as unknown as { _db: typeof db })._db = db;
  }

  private emitSqlExecuted(sqlId: string, result: ResultSet, elapsedMs: number, work: StatementWork): void {
    if (!sqlId) return;
    const elapsedMicros = Math.max(1, Math.round(elapsedMs * 1000));
    this.bus.publish({
      topic: 'oracle.sql.executed',
      payload: {
        ...this.ref(),
        sqlId,
        elapsedMicros,
        cpuMicros: elapsedMicros,
        bufferGets: work.get('session logical reads') ?? 0,
        diskReads: work.get('physical reads') ?? 0,
        rowsProcessed: result.affectedRows ?? result.rows.length,
      },
    });
  }

  private readonly statementWork: StatementWork[] = [];
  private lastAttributedChange = 0;

  private openStatementWork(recursive: boolean): StatementWork {
    const work: StatementWork = new Map([['execute count', 1]]);
    if (recursive) work.set('recursive calls', 1);
    this.statementWork.push(work);
    return work;
  }

  private closeStatementWork(work: StatementWork): void {
    this.attributeChanges(this.txn.uncommittedChanges());
    const at = this.statementWork.lastIndexOf(work);
    if (at >= 0) this.statementWork.splice(at, 1);
    this.publishStatistics([...work]);
  }

  private publishStatistics(increments: ReadonlyArray<readonly [StatisticName, number]>): void {
    this.bus.publish({ topic: 'oracle.statistics.noted', payload: { ...this.ref(), increments } });
  }

  private noteStatistic(name: StatisticName, amount: number): void {
    if (amount === 0) return;
    const work = this.statementWork[this.statementWork.length - 1];
    if (work === undefined) {
      this.publishStatistics([[name, amount]]);
      return;
    }
    work.set(name, (work.get(name) ?? 0) + amount);
  }

  private attributeChanges(changes: readonly UndoRecord[]): void {
    let newest = this.lastAttributedChange;
    for (let at = changes.length - 1; at >= 0 && changes[at].seq > this.lastAttributedChange; at--) {
      this.noteStatistic('db block gets', 1);
      this.noteStatistic('session logical reads', 1);
      newest = Math.max(newest, changes[at].seq);
    }
    this.lastAttributedChange = newest;
  }

  private noteCommittedRedo(changedBlocks: number, journalised: readonly UndoRecord[], scn: number): void {
    this.noteStatistic('db block changes', changedBlocks);
    this.noteStatistic('redo entries', journalised.length);
    this.noteStatistic('redo size', renderRedoStream(journalised.map(change => ({ ...change, scn }))).length);
  }

  private noteSegmentAccess(schema: string, tableName: string, rowCount: number, fullScan: boolean): void {
    const whole = highWaterBlocksOf(this.requireTableMeta(schema, tableName)).table;
    const throughIndex = fullScan ? null : this.blocksThroughIndex(schema, tableName, rowCount) ?? blocksOfRows(rowCount);
    const scanned = throughIndex === null || throughIndex >= whole;
    const blocks = scanned ? whole : throughIndex;
    this.noteLogicalReads(blocks);
    if (scanned) {
      this.noteStatistic('table scans (short tables)', 1);
      this.noteStatistic('table scan rows gotten', rowCount);
    }
    this.noteStatistic('physical reads', this.instance.bufferCache.read(`${schema}.${tableName}`, blocks));
  }

  private indexProbedLast: string | null = null;

  private blocksThroughIndex(schema: string, tableName: string, rowCount: number): number | null {
    const index = this.storage.getIndexes(schema, tableName).find(({ name }) => name === this.indexProbedLast);
    const statistics = index && this.instance.statistics?.getIndexStats(indexOwnerOf(index, schema), index.name);
    if (!statistics || statistics.numRows === 0) return null;
    const share = rowCount / statistics.numRows;
    return statistics.bLevel + Math.max(1, Math.ceil(statistics.leafBlocks * share)) + Math.min(rowCount, Math.ceil(statistics.clusterFactor * share));
  }

  private noteTableAccesses(stmt: SelectStatement, indexedRows: number | null): void {
    const references = [...(stmt.from ?? []), ...(stmt.joins ?? []).map(join => join.table)];
    for (const reference of references) {
      if (reference.type !== 'TableRef' || reference.dbLink) continue;
      const { schema, name } = this.resolveTableTarget(reference.schema, reference.name);
      if (!this.storage.tableExists(schema, name) || this.storage.getViewMeta(schema, name)) continue;
      const rowCount = indexedRows ?? this.storage.getRows(schema, name).length;
      this.noteSegmentAccess(schema, name, rowCount, indexedRows === null);
    }
  }

  private requireReadableTables(stmt: SelectStatement, indexedRows: StorageRow[] | null): void {
    const references = [...(stmt.from ?? []), ...(stmt.joins ?? []).map(join => join.table)];
    for (const reference of references) {
      if (reference.type !== 'TableRef' || reference.dbLink) continue;
      const { schema, name } = this.resolveTableTarget(reference.schema, reference.name);
      const meta = this.storage.getViewMeta(schema, name) ? undefined : this.storage.getTableMeta(schema, name);
      if (!meta) continue;
      this.requireReadableBlocks(schema, name, indexedRows, () => (references.length === 1
        ? this.indexCovering(meta, this.touchedColumns(collectSelectColumnUsage(stmt), reference, name, meta)) : undefined));
    }
  }

  private indexCovering(meta: TableMeta, touched: ReadonlySet<string>): string | undefined {
    const mandatory = (column: string): boolean => meta.columns.some(c => c.name.toUpperCase() === column.toUpperCase() && c.dataType.nullable === false)
      || meta.constraints.some(c => c.type === 'PRIMARY_KEY' && c.columns.some(key => key.toUpperCase() === column.toUpperCase()));
    return this.storage.getIndexes(meta.schema, meta.name).find(index => {
      if (index.unusable || index.expressions?.some(expression => expression != null)) return false;
      const columns = new Set(index.columns.map(column => column.toUpperCase()));
      return [...touched].every(column => columns.has(column)) && index.columns.some(mandatory);
    })?.name;
  }

  private requireReadableBlocks(
    schema: string, table: string, rows: readonly StorageRow[] | null, coveringIndex: () => string | undefined = () => undefined,
  ): void {
    const cache = this.instance.bufferCache;
    const segmentKey = `${schema}.${table}`.toUpperCase();
    const files = new Map(this.storage.datafilesOfTable(schema, table).map(file => [file.fileNo, file]));
    const damaged = [...files.values()].flatMap(file => this.instance.damagedBlocksOf(file.path).map(damage => ({ file, damage })));
    if (damaged.length === 0) {
      if (rows === null) cache.keepWhole(segmentKey);
      return;
    }
    if (cache.keepsWhole(segmentKey)) return;
    const meta = this.storage.getTableMeta(schema, table);
    if (!meta) return;
    const index = rows === null ? coveringIndex() : undefined;
    const read = rows === null
      ? usedBlocksOf(this.storage, schema, index ?? table, index === undefined ? 'TABLE' : 'INDEX')
      : rowAddresses(this.storage, meta, rows);
    const touched = new Set(read.map(({ fileNo, block }) => `${fileNo}:${block}`));
    const hit = damaged.find(({ file, damage }) => touched.has(`${file.fileNo}:${damage.block}`));
    if (hit !== undefined) {
      const tablespace = this.storage.tablespaceOf(meta);
      this.instance.reportCorruptBlock({
        ...hit, processId: this.instance.getServerProcess(this.boundSid)?.pid ?? 0,
        segment: {
          owner: schema, name: index ?? table, kind: index === undefined ? 'Table' : 'Index', objectId: (this.catalog as OracleCatalog).objectIdOf(schema, index ?? table) ?? 0,
          tablespace, tablespaceNo: this.storage.getTablespace(tablespace)?.number ?? 0,
        },
      });
      throw corruptBlockFailure(hit.file, hit.damage.block);
    }
    if (rows === null && index === undefined) cache.keepWhole(segmentKey);
  }

  private noteSort(rowCount: number): void {
    this.noteStatistic('sorts (memory)', 1);
    this.noteStatistic('sorts (rows)', rowCount);
  }

  endTopLevelCall(activeMs: number): void {
    const time = centiseconds(activeMs);
    this.publishStatistics([['user calls', 1], ['DB time', time], ['CPU used by this session', time]]);
  }

  noteClientRoundtrip(traffic: OracleNetTraffic): void {
    this.publishStatistics([
      ['bytes received via SQL*Net from client', traffic.received],
      ['bytes sent via SQL*Net to client', traffic.sent],
      ['SQL*Net roundtrips to/from client', 1],
    ]);
  }

  private journaledInAlert(statement: Statement, run: () => ResultSet): ResultSet {
    const text = this.statementText(statement).trim().replace(/;$/, '');
    if (this.instance.state === 'SHUTDOWN') return run();
    this.instance.logAlertEvent(text);
    try {
      const result = run();
      this.instance.logStatementCompletion(text);
      this.instance.noteDiagnosticMessageOf(this.boundSid);
      return result;
    } catch (failure) {
      if (failure instanceof Error && failure.message.startsWith('ORA-')) this.instance.logStatementFailure(text, failure.message);
      throw failure;
    }
  }

  private statementText(stmt: Statement): string {
    const s = stmt as unknown as { sourceText?: string; type: string };
    return s.sourceText ?? stmt.type;
  }

  /** Post-dispatch reactive emissions (DML rows, DDL kind/name). */
  private emitForStatement(statement: Statement, result: ResultSet): void {
    const t = statement.type;
    if (t === 'InsertStatement' || t === 'UpdateStatement' || t === 'DeleteStatement') {
      this.emitDml(statement, result.affectedRows ?? 0);
      return;
    }
    if (t === 'AlterSystemStatement') this.instance.noteDiagnosticMessageOf(this.boundSid);
    const ddlKind = this.getActionName(statement);
    if (ddlKind && t !== 'GrantStatement' && t !== 'RevokeStatement'
        && t !== 'AlterSystemStatement' && t !== 'AlterDatabaseStatement') {
      const obj = this.getObjInfo(statement);
      const fields = statement as unknown as Record<string, unknown>;
      const outsideSchemas = fields['username'] !== undefined || fields['roleName'] !== undefined || fields['profileName'] !== undefined;
      if (this.instance.isOpen) this.logSegmentChanges(outsideSchemas || !obj.name ? null : { schema: obj.owner ?? this.context.currentSchema, table: obj.name });
      this.emitDdl(ddlKind, obj.name ?? '', outsideSchemas ? null : obj.owner);
      if (obj.name && (t === 'AlterTableStatement' || t === 'DropTableStatement' || t === 'TruncateTableStatement')) this.invalidateCursorsOn(obj.owner ?? this.context.currentSchema, obj.name);
    }
  }

  private invalidateCursorsOn(schema: string, tableName: string): void {
    const [owner, table] = [schema.toUpperCase(), tableName.toUpperCase()];
    const objects = new Set([`${owner}.${table}`, ...this.storage.getIndexes(owner, table).map(index => `${indexOwnerOf(index, owner)}.${index.name}`)]);
    for (const cursor of this.instance.getRuntimeState().sqlCache.values()) {
      if (cursor.invalidated || !this.instance.planCache.get(cursor.sqlId)?.nodes.some(node => objects.has(`${node.objectOwner}.${node.objectName}`))) continue;
      cursor.invalidations++;
      cursor.invalidated = true;
    }
  }

  private logSegmentChanges(altered: { schema: string; table: string } | null): void {
    const now = this.storage.segmentTablespaces();
    this.instance.appendSegmentRedo(segmentChanges(this.storage, this.instance.exchangeLoggedSegments(now), now, altered));
  }

  private recordUnifiedAction(
    action: string,
    objInfo: AuditedObject,
    returncode: number,
    privilegesUsed: readonly string[],
    extra: Partial<UnifiedAuditEntry> & { mandatory?: boolean } = {},
  ): void {
    const { mandatory = false, ...details } = extra;
    const catalog = this.catalog as OracleCatalog;
    const session = this.context.session as OracleSession | undefined;
    const unifiedAudit = session?.unifiedAudit ?? null;
    const username = this.auditedUser();
    const privileges = unifiedAudit?.privilegesShown(privilegesUsed) ?? [...privilegesUsed];
    const event: UnifiedAuditEvent = {
      user: username, action, returncode, privilegesUsed: privileges,
      objectOwner: objInfo.owner, objectName: objInfo.name,
      objectType: objInfo.owner && objInfo.name ? catalog.resolveObjectType(objInfo.owner, objInfo.name) : null,
      component: 'Standard', topLevel: this.executionDepth + this.recursiveDepth <= 1,
      grantedRoles: () => catalog.getSecurityEngine()?.privileges.getGrantedRoles(username) ?? [],
    };
    const policies = catalog.unifiedPolicies.matching(event, policy => this.auditConditionHolds(policy), unifiedAudit?.enablements ?? null);
    if (policies.length === 0 && !mandatory) return;

    const fullSqlText = withoutPasswords(this.auditedSqlText());
    catalog.recordUnifiedAudit({
      applicationContexts: this.capturedContexts(username),
      sessionId: session?.auditSessionId ?? 0,
      username,
      actionName: action,
      objName: objInfo.name,
      objOwner: objInfo.owner,
      returncode,
      privUsed: privileges.join(', ') || null,
      sqlText: fullSqlText.length > 2000 ? fullSqlText.slice(0, 2000) : fullSqlText,
      sqlBind: this.auditedBindText(),
      statementType: action,
      osUsername: session?.osUser ?? 'oracle',
      userhost: session?.machine ?? 'localhost',
      terminal: session?.terminal ?? 'pts/0',
      timestamp: hostNowDate(),
      statementId: this.statementCounter,
      clientIdentifier: session?.clientIdentifier ?? null,
      policies: policies.join(', '),
      ...details,
    }, { process: session === undefined ? null : this.instance.auditProcessOf(session.sid), unifiedAudit });
  }

  private identifyGrantees(accounts: readonly { username: string; password: string }[]): void {
    const catalog = this.catalog as OracleCatalog;
    const position = { offset: 0, line: 1, column: 1 };
    const defined = accounts.map(({ username, password }) => {
      if (catalog.roleExists(username)) throw oracleFailure(ORACLE_ERRORS.ORA_01920, username);
      const exists = catalog.userExists(username);
      if (exists) this.userAdmin.executeAlterUser({ type: 'AlterUserStatement', position, username, password });
      else this.userAdmin.executeCreateUser({ type: 'CreateUserStatement', position, username, password });
      const action = exists ? 'ALTER USER' : 'CREATE USER';
      return { action, auditedAs: action, object: { owner: null, name: username } };
    });
    const used = this.privileges.takeUsedPrivileges();
    defined.forEach(({ action, object }, index) => {
      this.recordUnifiedAction(action, object, 0, [action], this.shownPrivileges(index === 0 ? used : []));
    });
    this.writeClassicAccesses(defined, 0, used);
  }

  private shownPrivileges(used: readonly string[]): Partial<UnifiedAuditEntry> {
    const session = this.context.session as OracleSession | undefined;
    return { privUsed: (session?.unifiedAudit?.privilegesShown(used) ?? used).join(', ') || null };
  }

  private auditedUser(): string {
    return ((this.context.session as OracleSession | undefined)?.sessionUser ?? this.context.currentUser).toUpperCase();
  }

  private recordUnifiedAuditForStatement(statement: Statement, action: string | null, found: AuditedObject, returncode: number, privilegesUsed: readonly string[]): void {
    const unifiedAction = auditedPolicyAction(statement) ?? sessionAction(statement) ?? (action === null ? null : unifiedActionName(action));
    if (unifiedAction === null) return;
    const object = unifiedObjectOf(statement, unifiedAction, found);
    if (statement.type === 'GrantStatement' && statement.passwords !== undefined) {
      this.recordUnifiedAction(unifiedAction, object, returncode, ['CREATE USER'], this.shownPrivileges([]));
      return;
    }
    const mandatory = mandatorilyAudited(statement);
    this.unifiedRowsOf(statement).forEach((details, index) => {
      this.recordUnifiedAction(unifiedAction, object, returncode, index === 0 ? privilegesUsed : [], { mandatory, ...details });
    });
  }

  private unifiedRowsOf(statement: Statement): readonly Partial<UnifiedAuditEntry>[] {
    if (statement.type === 'GrantStatement' || statement.type === 'RevokeStatement') {
      return this.grantsOf(statement).map(grant => ({
        targetUser: grant.grantee, role: grant.role, systemPrivilege: grant.systemPrivilege,
        objectPrivileges: statement.objectName === undefined ? grant.flags : `OP:${grant.flags}`,
      }));
    }
    if (statement.type === 'SetRoleStatement') {
      return [{ role: statement.mode === 'LIST' ? statement.roles.map(role => role.name.toUpperCase()).join(',') : statement.mode }];
    }
    const audited = auditedOptionsOf(statement);
    if (audited === null) return [{}];
    const users = audited.users.length === 0 ? [null] : audited.users;
    return users.flatMap(targetUser => audited.options.map(auditOption => ({ auditOption, targetUser })));
  }

  private grantsOf(statement: GrantStatement | RevokeStatement): AuditedGrant[] {
    const catalog = this.catalog as OracleCatalog;
    const kind = statement.objectName === undefined ? null
      : catalog.resolveObjectType(statement.objectSchema ?? this.context.currentSchema, statement.objectName) as GrantableObjectKind | null;
    return auditedGrants(statement, name => catalog.roleExists(name), kind !== null && kind in ALL_OBJECT_PRIVILEGES ? kind : null);
  }

  private readonly auditedRelations: RelationResolver = {
    resolve: ({ schema, name }) => {
      const upper = name.toUpperCase();
      const catalog = this.catalog as OracleCatalog;
      const written = { schema: (schema ?? this.context.currentSchema).toUpperCase(), name: upper };
      const target = followSynonyms(this.storage, written, {
        exists: candidate => isRelation(this.storage, catalog, candidate), publicFallback: schema === undefined,
      });
      if (isRelation(this.storage, catalog, target)) return { owner: target.schema, name: target.name };
      const belongsToSys = schema === undefined && (upper === 'DUAL' || catalog.catalogViewExists(upper, written.schema));
      return { owner: belongsToSys ? 'SYS' : written.schema, name: upper };
    },
    viewQuery: ({ owner, name }) => (owner === null || name === null ? undefined : this.storage.getViewMeta(owner, name)?.queryAST),
    viewColumns: ({ owner, name }) => (owner === null || name === null ? undefined : this.storage.getViewMeta(owner, name)?.columns),
  };

  recordSqlPlusLogonCalls(): void {
    const session = this.context.session as OracleSession | undefined;
    if (session === undefined || !isSqlPlusProgram(session.program) || this.instance.state === 'SHUTDOWN') return;
    const administrative = isAdministrativeMethod(session.authenticationMethod);
    if (!administrative) {
      this.statementCounter = SQLPLUS_USER_QUERY_STATEMENT;
      this._lastSqlText = SQLPLUS_LOGON_QUERY;
      this.auditObjectAction('SELECT', 'SYS', 'DUAL');
    }
    this.statementCounter = administrative ? SQLPLUS_ADMIN_LOGON_STATEMENTS : SQLPLUS_USER_LOGON_STATEMENTS;
    for (let call = 0; call < SQLPLUS_LOGON_COMMITS; call += 1) {
      this.recordUnifiedAction('COMMIT', { owner: null, name: null }, 0, [], { sqlText: null });
      this.commandHost?.recordSysOperation(session.sid, 'COMMIT', auditActionNumber('COMMIT'), 0);
    }
    this._lastSqlText = '';
  }

  runStoredCodeDefinition(action: string, object: AuditedObject, text: string, run: () => ResultSet): ResultSet {
    this.statementCounter += 1;
    this.privileges.takeUsedPrivileges();
    try {
      const result = run();
      this.auditStoredCode(action, object, text, /^ORA-\d{5}/.test(result.message ?? '') ? oracleErrorCode(result.message ?? '') : 0);
      return result;
    } catch (failure) {
      this.auditStoredCode(action, object, text, failure instanceof OracleError ? oracleErrorCode(failure.code) : 600);
      throw failure;
    }
  }

  private auditStoredCode(action: string, object: AuditedObject, text: string, returncode: number): void {
    this._lastSqlText = text;
    this.auditDefinition(action, object, returncode, this.privileges.takeUsedPrivileges());
    const session = this.context.session as OracleSession | undefined;
    if (session !== undefined && this.recursiveDepth === 0) this.commandHost?.recordSysOperation(session.sid, text, auditActionNumber(action), returncode);
  }

  private auditDefinition(action: string, object: AuditedObject, returncode: number, privilegesUsed: readonly string[]): void {
    const catalog = this.catalog as OracleCatalog;
    const decision = this.classicDecision({
      user: this.auditedUser(), action, returncode, objectOwner: object.owner, objectName: object.name,
      objectType: object.owner && object.name ? catalog.resolveObjectType(object.owner, object.name) : null, privilegesUsed,
    });
    this.recordUnifiedAction(action, object, returncode, privilegesUsed);
    this.writeClassicRecord(action, object, returncode, decision.audited, decision.privilegeUsed, this.auditedSqlText(), {});
  }

  private classicDecision(subject: AuditSubject): AuditDecision {
    const session = this.context.session as OracleSession | undefined;
    if (session !== undefined && isAdministrativeMethod(session.authenticationMethod)) return { audited: false, privilegeUsed: null };
    const decision = decideClassicAudit(subject, this.classicAuditSource());
    return { ...decision, audited: decision.audited && !(this.catalog as OracleCatalog).auditTrailMode().none };
  }

  private capturedContexts(user: string): string | null {
    const catalog = this.catalog as OracleCatalog;
    const parts: string[] = [];
    for (const c of catalog.unifiedPolicies.listContexts()) {
      if (c.user !== null && c.user !== user.toUpperCase()) continue;
      try {
        const tokens = new OracleLexer().tokenize(`SELECT SYS_CONTEXT('${c.namespace}', '${c.attribute}') FROM DUAL`);
        const parsed = new OracleParser().parse(tokens) as SelectStatement;
        const value = this.evaluateExpression(parsed.columns[0].expr, [], []);
        if (value !== null && value !== undefined) parts.push(`(${c.namespace},${c.attribute}=${String(value)})`);
      } catch {
        continue;
      }
    }
    return parts.length > 0 ? parts.join(';') : null;
  }

  private executionDepth = 0;

  private implicitResults: ResultSet[] = [];

  noteImplicitResult(result: ResultSet): void {
    this.implicitResults.push(result);
  }

  takeImplicitResults(): readonly ResultSet[] {
    const taken = this.implicitResults;
    this.implicitResults = [];
    return taken;
  }

  valueOfConstant(expression: Expression): CellValue {
    try {
      return this.evaluateExpression(expression, [], []);
    } catch (failure) {
      if (failure instanceof OracleError) return null;
      throw failure;
    }
  }

  describeQuery(query: SelectStatement): ResultSet['columns'] {
    return this.withPseudoColumnsOf(query, () => this.runRecursive(() => this.executeSelect(withoutRows(query))).columns);
  }

  private withPseudoColumnsOf<T>(query: SelectStatement, run: () => T): T {
    const outer = { rowid: this.rowidWanted, rowScn: this.rowScnWanted };
    const { rowid, rowScn } = this.pseudoColumnsOf(query);
    this.rowidWanted = rowid;
    this.rowScnWanted = rowScn;
    try {
      return run();
    } finally {
      this.rowidWanted = outer.rowid;
      this.rowScnWanted = outer.rowScn;
    }
  }

  private definingFromQuery = false;

  private definingObject<T>(run: () => T): T {
    const outer = this.definingFromQuery;
    this.definingFromQuery = true;
    try {
      return run();
    } finally {
      this.definingFromQuery = outer;
    }
  }

  private recursiveDepth = 0;

  private audits = true;

  withoutAudit<T>(run: () => T): T {
    const previous = this.audits;
    this.audits = false;
    try { return run(); } finally { this.audits = previous; }
  }

  runRecursive<T>(run: () => T): T {
    this.recursiveDepth += 1;
    try { return run(); } finally { this.recursiveDepth -= 1; }
  }

  private readonly sessionConditionResults = new Map<string, boolean>();

  auditConditionHolds(policy: UnifiedAuditPolicy): boolean {
    if (policy.condition === null) return true;
    const catalog = this.catalog as OracleCatalog;
    const scope = policy.evaluation ?? 'STATEMENT';
    const cache = scope === 'SESSION' ? this.sessionConditionResults : scope === 'INSTANCE' ? catalog.instanceConditionResults : null;
    const key = `${policy.name}|${policy.condition}`;
    const known = cache?.get(key);
    if (known !== undefined) return known;
    const holds = this.expressionHolds(policy.condition);
    cache?.set(key, holds);
    return holds;
  }

  private expressionHolds(condition: string): boolean {
    try {
      const tokens = new OracleLexer().tokenize(`SELECT 1 FROM DUAL WHERE ${condition}`);
      const parsed = new OracleParser().parse(tokens) as SelectStatement;
      return parsed.where !== undefined && this.evaluateCondition3VL(parsed.where, [], []) === true;
    } catch {
      return false;
    }
  }

  private readonly directPaths = new Map<string, DirectPathLoad>();

  private loadsDirectly(schema: string, table: string): boolean {
    return this.directPaths.size > 0 && this.directPaths.has(`${schema}.${table}`.toUpperCase());
  }

  serveDirectPath(request: DirectPathRequest): DirectPathReply {
    const { owner, table } = request;
    const key = `${owner}.${table}`.toUpperCase();
    if (request.phase === 'open') {
      try {
        this.privileges.requireTableOperation(owner, table, 'INSERT ANY TABLE', ['INSERT']);
      } catch (error) {
        this.auditDirectPathLoad(owner, table, 0, oracleErrorCode((error as Error).message));
        throw error;
      }
      const triggers = (['BEFORE', 'AFTER'] as const).flatMap(timing => [false, true].flatMap(forEachRow => this.triggersFor(owner, table, 'INSERT', timing, forEachRow)));
      (this.context.session as OracleSession | undefined)?.setModule(SQL_LOADER_MODULES.direct);
      const loaded = this.requireTableMeta(owner.toUpperCase(), table.toUpperCase());
      if (loaded.segmentCreated !== true && loaded.rowCount === 0) this.requireRoom(loaded.schema, this.storage.tablespaceOf(loaded), EXTENT_BLOCKS);
      const load = new DirectPathLoad(this.storage, owner, table);
      const opening = load.open([...new Set(triggers.map(trigger => trigger.name))]);
      if (opening.unusableIndex === null) this.directPaths.set(key, load);
      return { opening };
    }
    const load = this.directPaths.get(key);
    if (load === undefined) return {};
    this.directPaths.delete(key);
    this.auditDirectPathLoad(owner, table, request.columnsLoaded, 0);
    return { closing: load.close() };
  }

  private auditDirectPathLoad(owner: string, table: string, columnsLoaded: number, returncode: number): void {
    const catalog = this.catalog as OracleCatalog;
    const { audited } = this.classicDecision({
      user: this.auditedUser(), action: 'DIRECT PATH LOAD', returncode, objectOwner: owner.toUpperCase(),
      objectName: table.toUpperCase(), objectType: 'TABLE', privilegesUsed: [],
    });
    if (audited) {
      this.writeClassicRecord('DIRECT PATH LOAD', { owner: owner.toUpperCase(), name: table.toUpperCase() }, returncode, true,
        null, this._lastSqlText || '', {});
    }
    catalog.recordComponentAction(this.context.currentSchema, 'Direct path API', 'LOAD', {
      objOwner: owner.toUpperCase(), objName: table.toUpperCase(), returncode, directPathColumns: columnsLoaded,
    }, (this.context.session as OracleSession | undefined)?.unifiedAudit);
  }

  private recordAuditForStatement(statement: Statement, returncode: number, fgaHits: readonly FgaHit[]): void {
    if (!this.audits || (this.directPaths.size > 0 && statement.type === 'InsertStatement')) return;
    const catalog = this.catalog as OracleCatalog;
    const actionName = this.getActionName(statement);

    // Statement-level audit options (AUDIT CREATE TABLE, ...) trigger
    // recording for DML / SELECT too. Honour them by checking the
    // configured options; otherwise we only record DDL/DCL.
    const accesses = relationAccesses(statement, this.auditedRelations);
    if (accesses !== null) {
      this.recordRelationAccesses(accesses, returncode, this.privileges.takeUsedPrivileges());
      this.recordFgaHits(statement, fgaHits);
      return;
    }
    const objInfo = this.auditedObjectOf(statement, this.getObjInfo(statement));
    const effectiveAction = this.auditActionOf(statement, actionName);
    if (returncode === 0 && effectiveAction?.startsWith('CREATE ') && objInfo.owner && objInfo.name) {
      catalog.applyDefaultObjectAuditOptions(objInfo.owner, objInfo.name, catalog.resolveObjectType(objInfo.owner, objInfo.name));
    }
    const privilegesUsed = this.privileges.takeUsedPrivileges();
    const { audited, privilegeUsed } = effectiveAction === null ? { audited: false, privilegeUsed: null }
      : this.classicDecision({
        user: this.auditedUser(),
        action: effectiveAction,
        returncode,
        objectOwner: objInfo.owner,
        objectName: objInfo.name,
        objectType: objInfo.owner && objInfo.name ? catalog.resolveObjectType(objInfo.owner, objInfo.name) : null,
        privilegesUsed,
      });

    this.recordUnifiedAuditForStatement(statement, actionName, this.getObjInfo(statement), returncode, privilegesUsed);
    this.recordFgaHits(statement, fgaHits);
    if (effectiveAction === null) return;

    const text = this.auditedSqlText() || this.statementText(statement);
    if (statement.type === 'GrantStatement' || statement.type === 'RevokeStatement') {
      this.writeClassicGrants(statement, effectiveAction, objInfo, returncode, audited, privilegeUsed, text);
      return;
    }
    this.writeClassicRecord(effectiveAction, objInfo, returncode, audited, privilegeUsed, text, this.auditDetailsOf(statement));
    this.writeClassicAccesses(viewDefinitionReads(statement, this.auditedRelations), returncode, []);
  }

  private privilegesFor(object: AuditedObject, used: readonly string[]): readonly string[] {
    return object.owner === this.auditedUser() ? [] : used;
  }

  private auditedRefusal(accesses: readonly AuditedAccess[], returncode: number): number {
    if (returncode !== 942 && returncode !== 1031) return returncode;
    const exists = ({ owner, name }: AuditedObject): boolean => owner !== null && name !== null
      && (isRelation(this.storage, this.catalog as OracleCatalog, { schema: owner, name }) || owner === 'SYS');
    return accesses.length > 0 && accesses.every(({ object }) => exists(object)) ? SECURITY_VIOLATION : returncode;
  }

  private recordRelationAccesses(accesses: readonly AuditedAccess[], failure: number, privilegesUsed: readonly string[]): void {
    const returncode = this.auditedRefusal(accesses, failure);
    for (const { action, object } of accesses) {
      this.recordUnifiedAction(unifiedActionName(action), object, returncode, this.privilegesFor(object, privilegesUsed));
    }
    this.writeClassicAccesses(accesses, returncode, privilegesUsed);
  }

  private writeClassicAccesses(accesses: readonly AuditedAccess[], returncode: number, used: readonly string[]): void {
    const catalog = this.catalog as OracleCatalog;
    for (const { action, auditedAs, object } of accesses) {
      const { audited, privilegeUsed } = this.classicDecision({
        user: this.auditedUser(), action: auditedAs, returncode, objectOwner: object.owner, objectName: object.name,
        objectType: object.owner && object.name ? catalog.resolveObjectType(object.owner, object.name) : null,
        privilegesUsed: this.privilegesFor(object, used),
      });
      if (audited) this.writeClassicRecord(action, object, returncode, audited, privilegeUsed, this.auditedSqlText(), {});
    }
  }

  private writeClassicGrants(
    statement: GrantStatement | RevokeStatement, action: string, objInfo: AuditedObject, returncode: number, audited: boolean,
    privilegeUsed: string | null, text: string,
  ): void {
    const verb = statement.type === 'GrantStatement' ? 'GRANT' : 'REVOKE';
    this.grantsOf(statement).forEach((grant, index) => {
      const object = statement.objectName === undefined ? { owner: null, name: grant.role } : objInfo;
      this.writeClassicRecord(grant.role === null ? action : `${verb} ROLE`, object, returncode, audited, index === 0 ? privilegeUsed : null, text, {
        grantee: grant.grantee,
        ...(statement.objectName === undefined
          ? { sysPrivilege: grant.systemPrivilege, adminOption: (statement as GrantStatement).withAdminOption ? 'Y' : 'N' }
          : { objPrivilege: grant.flags }),
      });
    });
  }

  private prepareFga(statement: Statement): FgaHit[] {
    const catalog = this.catalog as OracleCatalog;
    if (statement.type === 'ExplainPlanStatement' || catalog.getFgaPolicies().length === 0 || this.auditedUser() === 'SYS') return [];
    const accesses = relationAccesses(statement, this.auditedRelations) ?? tableDefinitionReads(statement, this.auditedRelations);
    const hits: FgaHit[] = [];
    for (const access of [...accesses.filter(({ action }) => action === 'SELECT'), ...accesses.filter(({ action }) => action !== 'SELECT')]) {
      const { owner, name } = access.object;
      const action = access.action as FgaAction;
      if (owner === null || name === null) continue;
      for (const policy of catalog.matchFgaPolicies(owner, name, action)) {
        if (hits.some(hit => hit.policy === policy && hit.action === action)) continue;
        if (statement.type === 'MergeStatement' && action !== 'SELECT' && policy.policyText.trim() !== '') throw oracleFailure(ORACLE_ERRORS.ORA_28138);
        const used = this.fgaColumnsOf(access.within ?? statement, action);
        if (this.fgaColumnsApply(policy, used, action) && this.fgaConditionHolds(policy, access, statement)) hits.push({ policy, action });
      }
    }
    return hits;
  }

  private fgaColumnsOf(statement: Statement, action: FgaAction): { columns: Set<string>; all: boolean } {
    if (statement.type === 'SelectStatement') {
      const usage = collectSelectColumnUsage(statement);
      const columns = new Set(usage.unqualified);
      for (const names of usage.qualified.values()) for (const name of names) columns.add(name);
      return { columns, all: usage.stars.size > 0 };
    }
    if (action === 'INSERT') {
      const named = statement.type === 'MergeStatement' ? statement.whenNotMatched?.columns : (statement as InsertStatement).columns;
      return named !== undefined && named.length > 0 ? { columns: new Set(named.map(name => name.toUpperCase())), all: false } : { columns: new Set(), all: true };
    }
    const written = statement.type === 'MergeStatement' ? statement.whenMatched : statement as Partial<UpdateStatement>;
    const columns = collectExpressionColumns(written?.where);
    for (const assignment of written?.assignments ?? []) {
      columns.add(assignment.column.toUpperCase());
      for (const name of collectExpressionColumns(assignment.value)) columns.add(name);
    }
    return { columns, all: false };
  }

  private fgaColumnsApply(policy: FgaPolicy, used: { columns: Set<string>; all: boolean }, action: string): boolean {
    const wanted = policy.columns ?? [];
    if (wanted.length === 0 || action === 'DELETE' || used.all) return true;
    const present = (name: string): boolean => used.columns.has(name.toUpperCase());
    return policy.columnOptions === 'ALL_COLUMNS' ? wanted.every(present) : wanted.some(present);
  }

  private fgaConditionHolds(policy: FgaPolicy, access: AuditedAccess, statement: Statement): boolean {
    const condition = policy.policyText.trim();
    if (condition === '') return true;
    const schema = access.object.owner!;
    const table = access.object.name!;
    const meta = this.storage.getTableMeta(schema, table);
    if (!meta) return true;
    const columns = meta.columns.map((c, i) => ({ ...c, name: c.name, ordinalPosition: i, _qualifiedNames: [c.name, `${table}.${c.name}`] } as unknown as StorageColMeta));
    let predicate: Expression;
    let probe: SelectStatement;
    try {
      const tokens = new OracleLexer().tokenize(`SELECT 1 FROM DUAL WHERE ${condition}`);
      probe = new OracleParser().parse(tokens) as SelectStatement;
      predicate = probe.where!;
    } catch {
      throw oracleFailure(ORACLE_ERRORS.ORA_28138);
    }
    const holds = (row: StorageRow): boolean => {
      try { return this.evaluateCondition3VL(predicate, row, columns) === true; }
      catch { throw oracleFailure(ORACLE_ERRORS.ORA_28138); }
    };
    const readsColumns = [...namesUsedIn(probe) ?? []].some(name => meta.columns.some(column => column.name === name.toUpperCase()));
    if (access.action === 'SELECT' && !readsColumns) return holds([]);
    if (access.action === 'INSERT') return this.rowsToInsert(statement as InsertStatement, meta).some(holds);
    const where = access.action === 'SELECT' ? access.within?.where : (statement as UpdateStatement | DeleteStatement).where;
    const assignments = access.action === 'UPDATE' ? (statement as UpdateStatement).assignments : [];
    return this.storage.getRows(schema, table).some(row => {
      if (where) {
        try { if (this.evaluateCondition3VL(where, row, columns) !== true) return false; } catch { /* a WHERE this table cannot decide alone */ }
      }
      return holds(row) || (assignments.length > 0 && holds(this.rowAfter(assignments, row, columns)));
    });
  }

  private rowAfter(assignments: UpdateStatement['assignments'], row: StorageRow, columns: StorageColMeta[]): StorageRow {
    const changed = [...row] as StorageRow;
    for (const assignment of assignments) {
      const at = columns.findIndex(column => column.name.toUpperCase() === assignment.column.toUpperCase());
      if (at >= 0) changed[at] = this.evaluateExpression(assignment.value, row, columns);
    }
    return changed;
  }

  private rowsToInsert(insert: InsertStatement, meta: TableMeta): StorageRow[] {
    const named = insert.columns?.map(name => name.toUpperCase()) ?? meta.columns.map(column => column.name.toUpperCase());
    const given = insert.query === undefined
      ? (insert.values ?? []).map(values => values.map(value => this.evaluateExpression(value, [], [])))
      : this.runRecursive(() => this.executeSelect(insert.query!)).rows as StorageRow[];
    return given.map(values => meta.columns.map((column) => {
      const at = named.indexOf(column.name.toUpperCase());
      return at >= 0 && values[at] !== undefined ? values[at] : null;
    }));
  }

  private recordFgaHits(statement: Statement, hits: readonly FgaHit[]): void {
    const catalog = this.catalog as OracleCatalog;
    for (const { policy, action } of hits) {
      if (statement.type === 'MergeStatement' && action !== 'SELECT' && this.mergedRows[action] === 0) continue;
      const trail = policy.auditTrail ?? 'DB';
      const extended = trail.endsWith('EXTENDED');
      catalog.recordFgaAudit({
        sessionId: parseInt(this._sessionId, 10) || 0,
        timestamp: hostNowDate(),
        dbUser: this.auditedUser(),
        osUser: 'oracle',
        objectSchema: policy.objectSchema,
        objectName: policy.objectName,
        policyName: policy.policyName,
        sqlText: extended ? (this.auditedSqlText() || this.statementText(statement)) : null,
        sqlBind: extended ? this.auditedBindText() : null,
        statementType: action,
        trail: trail.startsWith('XML') ? 'XML' : 'DB',
        scn: this.instance.getCurrentScn(),
        statementId: this.statementCounter,
      });
      if (policy.handlerModule && this.commandHost) {
        this.runRecursive(() => this.commandHost!.runFgaHandler(this, policy.handlerSchema ?? '', policy.handlerModule!, policy.objectSchema, policy.objectName, policy.policyName));
      }
    }
  }


  private statementCounter = 0;
  private blockText: string | null = null;

  private auditDetailsOf(statement: Statement): Partial<AuditEntry> {
    if (statement.type === 'AuditStatement' || statement.type === 'NoauditStatement') {
      return { auditOption: (statement.auditOptions ?? []).join(',') || null };
    }
    return {};
  }

  private classicAuditSource(): ClassicAuditSource {
    const catalog = this.catalog as OracleCatalog;
    return {
      statementOptions: () => catalog.getStmtAuditOpts(),
      sessionOptions: () => this.securityDcl.sessionScopedAuditOptions(),
      objectMode: (owner, name, action) => catalog.getObjectAuditOption(owner, name, action),
    };
  }

  private writeClassicRecord(
    action: string, objInfo: { name: string | null; owner: string | null }, returncode: number, audited: boolean,
    privilegeUsed: string | null, fullSqlText: string, details: Partial<AuditEntry>,
  ): void {
    const catalog = this.catalog as OracleCatalog;
    const shownText = withoutPasswords(fullSqlText);
    const sqlText = shownText.length > 2000 ? shownText.slice(0, 2000) : shownText;
    const sessionIdNum = parseInt(this._sessionId, 10) || 0;
    const session = this.context.session as { osUser?: string; machine?: string; terminal?: string; auditSessionId?: number } | undefined;
    const osUsername = session?.osUser ?? 'oracle';
    const userhost = session?.machine ?? 'localhost';
    const terminal = session?.terminal ?? 'pts/0';
    const timestamp = hostNowDate();
    if (audited) {
      const sessionSid = (this.context.session as OracleSession | undefined)?.sid;
      catalog.recordAudit({
        sessionId: session?.auditSessionId ?? 0, username: this.auditedUser(), actionName: action, objName: objInfo.name,
        objOwner: objInfo.owner, returncode, privUsed: privilegeUsed, sqlText, sqlBind: this.auditedBindText(), statementType: action, osUsername,
        userhost, terminal, timestamp, statementId: this.statementCounter, scn: this.instance.getCurrentScn(), ...details,
      }, { process: sessionSid === undefined ? null : this.instance.auditProcessOf(sessionSid) });
    }
    const oracleSession = this.context.session as OracleSession | undefined;
    const sysOperation = oracleSession !== undefined && isAdministrativeMethod(oracleSession.authenticationMethod)
      && sysOperationsAudited(this.instance);
    this.bus.publish({
      topic: 'oracle.audit.recorded',
      payload: {
        deviceId: this.deviceId, sid: this.sid, sessionId: sessionIdNum, username: this.context.currentSchema,
        actionName: action, objName: objInfo.name ?? null, objOwner: objInfo.owner ?? null, returncode, sqlText,
        timestamp, osUsername, userhost, terminal, audited, sysOperation,
        spid: oracleSession === undefined ? null : this.instance.auditProcessOf(oracleSession.sid)?.spid ?? null,
      },
    });
  }

  private readonly objectActionsSeen = new Set<string>();

  auditObjectAction(action: string, owner: string, name: string, returncode = 0): void {
    const catalog = this.catalog as OracleCatalog;
    const key = `${this.callCounter}|${action}|${owner}|${name}`;
    if (this.objectActionsSeen.has(key)) return;
    this.objectActionsSeen.add(key);
    const { audited } = this.classicDecision({
      user: this.auditedUser(), action, returncode, objectOwner: owner.toUpperCase(), objectName: name.toUpperCase(),
      objectType: catalog.resolveObjectType(owner, name), privilegesUsed: [],
    });
    const info = { name: name.toUpperCase(), owner: owner.toUpperCase() };
    this.recordUnifiedAction(action === 'EXECUTE PROCEDURE' ? 'EXECUTE' : action, info, returncode, [], {
      mandatory: mandatorilyAuditedPackageOwner(name) !== null, ...(this.blockText === null ? {} : { sqlText: this.blockText }),
    });
    if (!audited) return;
    this.writeClassicRecord(action, info, returncode, true, null, this.auditedSqlText(), {});
  }

  private auditedObjectOf(statement: Statement, info: { name: string | null; owner: string | null }): { name: string | null; owner: string | null } {
    if (statement.type !== 'CreateIndexStatement') return info;
    const index = statement as unknown as { table: string; tableSchema?: string };
    return { name: index.table.toUpperCase(), owner: (index.tableSchema ?? this.context.currentSchema).toUpperCase() };
  }

  private auditActionOf(statement: Statement, named: string | null): string | null {
    return auditOrGrantAction(statement) ?? named;
  }

  private getActionName(stmt: Statement): string | null {
    const map: Record<string, string> = {
      CreateTableStatement: 'CREATE TABLE',
      DropTableStatement: 'DROP TABLE',
      AlterTableStatement: 'ALTER TABLE',
      TruncateTableStatement: 'TRUNCATE TABLE',
      GrantStatement: 'GRANT',
      RevokeStatement: 'REVOKE',
      CreateIndexStatement: 'CREATE INDEX',
      DropIndexStatement: 'DROP INDEX',
      CreateSequenceStatement: 'CREATE SEQUENCE',
      DropSequenceStatement: 'DROP SEQUENCE',
      CreateClusterStatement: 'CREATE CLUSTER',
      AlterClusterStatement: 'ALTER CLUSTER',
      DropClusterStatement: 'DROP CLUSTER',
      TruncateClusterStatement: 'TRUNCATE CLUSTER',
      CreateViewStatement: 'CREATE VIEW',
      DropViewStatement: 'DROP VIEW',
      CreateUserStatement: 'CREATE USER',
      AlterUserStatement: 'ALTER USER',
      DropUserStatement: 'DROP USER',
      CreateRoleStatement: 'CREATE ROLE',
      AlterRoleStatement: 'ALTER ROLE',
      DropRoleStatement: 'DROP ROLE',
      CreateTriggerStatement: 'CREATE TRIGGER',
      DropTriggerStatement: 'DROP TRIGGER',
      AlterTriggerStatement: 'ALTER TRIGGER',
      CreateSynonymStatement: 'CREATE SYNONYM',
      DropSynonymStatement: 'DROP SYNONYM',
      CreateTablespaceStatement: 'CREATE TABLESPACE',
      DropTablespaceStatement: 'DROP TABLESPACE',
      AlterTablespaceStatement: 'ALTER TABLESPACE',
      CreateDiskgroupStatement: 'CREATE DISKGROUP',
      DropDiskgroupStatement: 'DROP DISKGROUP',
      AlterDiskgroupStatement: 'ALTER DISKGROUP',
      AlterSystemStatement: 'ALTER SYSTEM',
      AlterDatabaseStatement: 'ALTER DATABASE',
      CreateProfileStatement: 'CREATE PROFILE',
      AlterProfileStatement: 'ALTER PROFILE',
      AlterResourceCostStatement: 'ALTER RESOURCE COST',
      DropProfileStatement: 'DROP PROFILE',
      AlterSequenceStatement: 'ALTER SEQUENCE',
      AlterViewStatement: 'ALTER VIEW',
      AlterIndexStatement: 'ALTER INDEX',
      SetRoleStatement: 'SET ROLE',
      CommentStatement: 'COMMENT',
      RenameStatement: 'RENAME',
      LockTableStatement: 'LOCK',
      CreateTypeStatement: 'CREATE TYPE', AlterTypeStatement: 'ALTER TYPE',
      CreateDbLinkStatement: 'CREATE DATABASE LINK',
      DropDbLinkStatement: 'DROP DATABASE LINK',
      CreateDirectoryStatement: 'CREATE DIRECTORY',
      DropDirectoryStatement: 'DROP DIRECTORY',
      CreateContextStatement: 'CREATE CONTEXT',
      DropContextStatement: 'DROP CONTEXT',
      CreateMaterializedViewStatement: 'CREATE MATERIALIZED VIEW',
      DropMaterializedViewStatement: 'DROP MATERIALIZED VIEW',
      AlterMaterializedViewStatement: 'ALTER MATERIALIZED VIEW',
      CreateMviewLogStatement: 'CREATE MATERIALIZED VIEW LOG',
      AlterMviewLogStatement: 'ALTER MATERIALIZED VIEW LOG',
      DropMviewLogStatement: 'DROP MATERIALIZED VIEW LOG',
    };
    return map[stmt.type] ?? null;
  }

  private stampDdlTimes(statement: Statement): void {
    const action = this.getActionName(statement);
    if (action === null) return;
    const { name, owner } = this.getObjInfo(statement);
    if (name === null || owner === null) return;
    (this.catalog as OracleCatalog).stampObjectDdl(action, owner, name, (statement as { orReplace?: boolean }).orReplace === true, addsPlainColumnsOnly(statement));
  }

  private getObjInfo(stmt: Statement): { name: string | null; owner: string | null } {
    const s = stmt as unknown as Record<string, unknown>;
    let name = (s['tableName'] ?? s['indexName'] ?? s['viewName'] ?? s['sequenceName']
      ?? s['username'] ?? s['roleName'] ?? s['triggerName'] ?? s['synonymName']
      ?? s['objectName'] ?? s['profileName'] ?? s['name'] ?? null) as string | null;
    if (name === null && typeof s['table'] === 'string') name = s['table'] as string;
    let owner = (s['objectSchema'] ?? s['schema'] ?? this.context.currentSchema) as string | null;

    // UPDATE/DELETE wrap their target in `table: TableRef`. SELECT uses
    // a `from` array. Reach into those shapes so audit/FGA records the
    // actual object instead of falling back to a synthetic name.
    if (!name && (stmt.type === 'UpdateStatement' || stmt.type === 'DeleteStatement' || stmt.type === 'InsertStatement')) {
      const table = s['table'] as { schema?: string; name?: string } | undefined;
      if (table?.name) {
        name = table.name;
        if (table.schema) owner = table.schema;
      }
    }
    if (!name && stmt.type === 'SelectStatement') {
      const from = (s['from'] as Array<{ type: string; schema?: string; name?: string }> | undefined);
      const first = from?.find(t => t.type === 'TableRef');
      if (first?.name) {
        name = first.name;
        if (first.schema) owner = first.schema;
      }
    }
    return { name: name?.toUpperCase() ?? null, owner: owner?.toUpperCase() ?? null };
  }

  readonly deterministicAnswers = new Map<string, CellValue>();

  private executeStatement(statement: Statement): ResultSet {
    this.deterministicAnswers.clear();
    // Oracle wraps every DDL statement in implicit COMMITs: one before
    // execution (it survives even when the DDL itself fails) and one
    // after success (SQL Language Reference, "Types of SQL Statements").
    // System/session control statements (ALTER SYSTEM / ALTER SESSION),
    // STARTUP/SHUTDOWN and TCL never commit.
    if (REQUIRES_OPEN_DATABASE.has(statement.type) && this.instance.state !== 'OPEN') {
      throw new OracleError(1109, 'database not open');
    }
    const isDdl = DDL_STATEMENT_TYPES.has(statement.type) && !this.concernsPrivateTable(statement);
    if (isDdl) this.endTransactionBeforeDdl();
    // Attribute every row mutation of this statement to this session's
    // transaction (row-level undo). Scoped save/restore keeps nested
    // executions (PL/SQL calling back into SQL) on the right session.
    const statementScope = statement.type === 'InsertStatement' || statement.type === 'UpdateStatement' || statement.type === 'DeleteStatement' || statement.type === 'MergeStatement'
      ? `__STATEMENT_${++this.statementScopeSerial}__` : null;
    if (statementScope !== null) this.txn.createSavepoint(statementScope);
    const growth: TableGrowth = new Map();
    return through<ResultSet>(
      (run) => {
        const prevSink = this.storage.setUndoSink(this.txn);
        this.txn.startStatement();
        const prevGrowth = this.tableGrowth;
        this.tableGrowth = growth;
        try {
          return this.withinSessionTables(run);
        } catch (error) {
          if (statementScope !== null) {
            this.abandonCallScope(statementScope);
            this.txn.releaseSavepoint(statementScope);
          }
          throw error;
        } finally {
          this.storage.setUndoSink(prevSink);
          this.tableGrowth = prevGrowth;
        }
      },
      () => this.mutatingTables.duringStatement(() => this.closingCompoundsOnFailure(() => (statementScope === null ? this.dispatchStatement(statement) : andThen(this.dispatchStatement(statement), (out) => {
        this.requireGrowthWithinQuota(growth, statement);
        return out;
      })))),
      (out) => {
        if (statementScope !== null) this.txn.releaseSavepoint(statementScope);
        if (isDdl) this.stampDdlTimes(statement);
        if (isDdl && this.txn.isActive) this.commitActiveTransaction();
        this.invalidateResultCacheForStatement(statement);
        return out;
      },
    );
  }

  private concernsPrivateTable(statement: Statement): boolean {
    if (statement.type === 'CreateTableStatement') return statement.privateDefinition !== undefined;
    if (statement.type !== 'DropTableStatement' && statement.type !== 'TruncateTableStatement') return false;
    return this.withinSessionTables(() => isPrivateTable(this.storage.getTableMeta(this.resolveSchema(statement.schema), statement.name)));
  }

  private endTransactionBeforeDdl(): void {
    if (this.txn.isActive) this.commitActiveTransaction();
    else this.sessionTables.endTransaction();
  }

  private readonly spaceQuota: SpaceQuota;
  private tableGrowth: TableGrowth = new Map();
  private roomChecked: { readonly meta: TableMeta; readonly growth: TableGrowth; readonly table: number; readonly index: number } | null = null;

  private quotaFailure(refusal: QuotaRefusal, writtenName?: string): OracleError {
    const offset = writtenName === undefined ? 0 : this.offsetOfWord(writtenName, 0) ?? 0;
    return this.positionedFailure(offset, refusal.template, refusal.tablespace);
  }

  private requireRoom(owner: string, tablespace: string, blocks: number, writtenName?: string): void {
    const refusal = blocks === 0 ? null : this.spaceQuota.refusalOf(owner, tablespace.toUpperCase(), blocks);
    if (refusal !== null) throw this.quotaFailure(refusal, writtenName);
  }

  private requireGrowthWithinQuota(growth: TableGrowth, statement: Statement): void {
    const over = this.spaceQuota.settle(growth);
    if (over === null) return;
    const written = statement.type === 'MergeStatement' ? statement.target.name : (statement as InsertStatement).table?.name;
    throw this.quotaFailure(over.refusal, written);
  }

  private createFilledTable(meta: TableMeta, rows: readonly StorageRow[], source: SelectStatement): void {
    this.storage.createTable(meta);
    for (const row of rows) this.storage.insertRow(meta.schema, meta.name, row);
    const stored = this.storage.getTableMeta(meta.schema, meta.name)!;
    const over = this.spaceQuota.refusalOfNew(stored);
    if (over === null) return;
    this.storage.dropTable(meta.schema, meta.name);
    const firstExtentRefused = this.spaceQuota.refusalOf(meta.schema, over.tablespace, EXTENT_BLOCKS) !== null;
    throw this.positionedFailure(firstExtentRefused ? this.sourceTableOffset(source) : 0, over.template, over.tablespace);
  }

  private refusePrivateTableIn(query: SelectStatement): void {
    refusePrivateTableIn(query, this.storage, written => this.resolveSchema(written), reference => this.offsetOfTableName(reference));
  }

  private sourceTableOffset(source: SelectStatement): number {
    const first = source.from?.find(reference => reference.type === 'TableRef');
    return first?.type === 'TableRef' ? first.position.offset : 0;
  }

  private invalidateResultCacheForStatement(stmt: Statement): void {
    const mgr = this.getResultCache();
    if (!mgr) return;
    const t = stmt.type;
    const target = (stmt as unknown as {
      table?: { name?: string; schema?: string } | string;
      tableName?: string; schema?: string;
    });
    let name: string | undefined;
    let schema: string | undefined;
    if (typeof target.table === 'string') name = target.table;
    else if (target.table) { name = target.table.name; schema = target.table.schema; }
    name = name ?? target.tableName;
    schema = schema ?? target.schema ?? this.context.currentSchema;
    if (!name) return;
    if (t === 'InsertStatement' || t === 'UpdateStatement' || t === 'DeleteStatement'
        || t === 'TruncateTableStatement' || t === 'AlterTableStatement'
        || t === 'DropTableStatement') {
      mgr.invalidateByObject(schema, name);
    }
  }

  private dispatchStatement(statement: Statement): ResultSet {
    this.rowSequenceValues = new WeakMap();
    this.statementNextvals = statement.type === 'SelectStatement' ? this.nextvalSequencesOf(statement.columns) : new Set();
    this.refuseFixedView(statement.type, writtenTarget(statement));
    switch (statement.type) {
      case 'SelectStatement':
        this.validateSelectNames(statement);
        return this.fetchesNothing && statement.forUpdate === undefined ? this.openedWithoutRows(statement) : this.driveSliced(this.selectSteps(statement));
      case 'InsertStatement':
      case 'UpdateStatement':
      case 'DeleteStatement': {
        if (statement.table.dbLink) return this.executeRemoteDml(statement);
        this.acquireDmlTableLock(statement.table);
        if (statement.type === 'InsertStatement') return this.storingElements(() => this.executeInsert(statement));
        if (statement.type === 'UpdateStatement') return this.storingElements(() => this.executeUpdate(statement));
        return this.executeDelete(statement);
      }
      case 'CreateTableStatement': return this.executeCreateTable(statement);
      case 'DropTableStatement': return this.executeDropTable(statement);
      case 'TruncateTableStatement': return this.executeTruncate(statement);
      case 'AlterTableStatement': return this.executeAlterTable(statement);
      case 'RenameStatement': {
        const renamedSchema = this.resolveSchema(statement.schema);
        const renamedName = statement.name.toUpperCase();
        if (isPrivateTable(this.storage.getTableMeta(renamedSchema, renamedName))) throw oracleFailure(ORACLE_ERRORS.ORA_04043, renamedName);
        if (!this.storage.getTableMeta(renamedSchema, renamedName) && this.storage.sequenceExists(renamedSchema, renamedName)) {
          if (this.schemaObjectNameUsed(renamedSchema, statement.newName.toUpperCase())) this.refuse(ORACLE_ERRORS.ORA_00955);
          this.storage.renameSequence(renamedSchema, renamedName, statement.newName);
          discardSequenceCache(this.storage.getSequence(renamedSchema, statement.newName)!);
          const issued = this._sessionCurrval.get(`${renamedSchema}.${renamedName}`);
          if (issued !== undefined) {
            this._sessionCurrval.delete(`${renamedSchema}.${renamedName}`);
            this._sessionCurrval.set(`${renamedSchema}.${statement.newName.toUpperCase()}`, issued);
          }
          return emptyResult('Table renamed.');
        }
        if (!this.storage.getTableMeta(renamedSchema, renamedName)) {
          const newUpper = statement.newName.toUpperCase();
          const view = this.storage.getViewMeta(renamedSchema, renamedName);
          const synonym = this.storage.getSynonym(renamedSchema, renamedName);
          if (view === undefined && synonym === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_04043, renamedName);
          if (this.schemaObjectNameUsed(renamedSchema, newUpper)) this.refuse(ORACLE_ERRORS.ORA_00955);
          if (view !== undefined) {
            this.storage.dropView(renamedSchema, renamedName);
            this.storage.createView({ ...view, name: newUpper });
            (this.catalog as OracleCatalog).renameComments(renamedSchema, renamedName, newUpper);
            (this.catalog as OracleCatalog).invalidateDependentsOf(renamedSchema, renamedName);
            (this.catalog as OracleCatalog).markStale('VIEW', renamedSchema, newUpper);
          } else if (synonym !== undefined) {
            this.storage.dropSynonym(renamedSchema, renamedName);
            this.storage.createSynonym({ ...synonym, name: newUpper });
          }
          return emptyResult('Table renamed.');
        }
        this.executeAlterTable({
          type: 'AlterTableStatement', position: statement.position, schema: statement.schema, name: statement.name,
          actions: [{ action: 'RENAME_TABLE', newName: statement.newName }],
        });
        return emptyResult('Table renamed.');
      }
      case 'CreateIndexStatement': return this.executeCreateIndex(statement);
      case 'DropIndexStatement': return this.executeDropIndex(statement);
      case 'CreateSequenceStatement': return this.executeCreateSequence(statement);
      case 'DropSequenceStatement': return this.executeDropSequence(statement);
      case 'CreateClusterStatement': return this.clusters.create(statement);
      case 'AlterClusterStatement': return this.clusters.alter(statement);
      case 'DropClusterStatement': return this.clusters.drop(statement);
      case 'TruncateClusterStatement': return this.clusters.truncate(statement);
      case 'CreateViewStatement': return this.executeCreateView(statement);
      case 'DropViewStatement': return this.executeDropView(statement);
      case 'GrantStatement': return this.securityDcl.executeGrant(statement);
      case 'RevokeStatement': return this.securityDcl.executeRevoke(statement);
      case 'CreateUserStatement': return this.userAdmin.executeCreateUser(statement);
      case 'AlterUserStatement': return this.userAdmin.executeAlterUser(statement);
      case 'DropUserStatement': return this.userAdmin.executeDropUser(statement);
      case 'CreateRoleStatement': return this.userAdmin.executeCreateRole(statement);
      case 'AlterRoleStatement': return this.userAdmin.executeAlterRole(statement);
      case 'DropRoleStatement': return this.userAdmin.executeDropRole(statement);
      case 'CommitStatement':
        if (statement.force !== undefined) this.refuseForcedTransaction(statement.force);
        return this.executeCommit();
      case 'RollbackStatement':
        if (statement.force !== undefined) this.refuseForcedTransaction(statement.force);
        return this.executeRollback(statement.savepoint);
      case 'SavepointStatement': return this.executeSavepoint(statement.name);
      case 'SetTransactionStatement':
        return this.executeSetTransaction(statement);
      case 'SetConstraintsStatement':
        return this.executeSetConstraints(statement);
      case 'SetRoleStatement':
        return this.executeSetRole(statement);
      case 'StartupStatement': return this.instanceAdmin.executeStartup(statement);
      case 'ShutdownStatement': return this.instanceAdmin.executeShutdown(statement);
      case 'AlterSystemStatement': return this.instanceAdmin.executeAlterSystem(statement);
      case 'AlterDatabaseStatement': return this.journaledInAlert(statement, () => this.instanceAdmin.executeAlterDatabase(statement));
      case 'CreateTablespaceStatement': return this.journaledInAlert(statement, () => this.instanceAdmin.executeCreateTablespace(statement));
      case 'DropTablespaceStatement': return this.journaledInAlert(statement, () => this.instanceAdmin.executeDropTablespace(statement));
      case 'AlterTablespaceStatement': return this.journaledInAlert(statement, () => this.instanceAdmin.executeAlterTablespace(statement));
      case 'AnalyzeStatement': {
        const s = statement as import('../engine/parser/ASTNode').AnalyzeStatement;
        const schema = this.resolveSchema(s.schema);
        const name = s.name.toUpperCase();
        if (s.target === 'TABLE') {
          this.privileges.requireTableOperation(schema, name, 'ANALYZE ANY', []);
          if (!this.storage.tableExists(schema, name) || isPrivateTable(this.storage.getTableMeta(schema, name))) {
            throw missingRelation();
          }
          this.refuseOnExternal(this.storage.getTableMeta(schema, name));
          if (s.action === 'LIST_CHAINED_ROWS' && !this.storage.tableExists(schema, (s.chainedRowsTable ?? 'CHAINED_ROWS').toUpperCase())) {
            this.refuse(ORACLE_ERRORS.ORA_01495);
          }
          if (s.readsIndexes === true) {
            const unusable = this.storage.getIndexes(schema, name).find(index => index.unusable === true);
            if (unusable) throw oracleFailure(ORACLE_ERRORS.ORA_01502, indexOwnerOf(unusable, schema), unusable.name);
          }
          if (s.action === 'COMPUTE_STATISTICS' || s.action === 'ESTIMATE_STATISTICS') {
            this.instance.attachStatistics(this.storage).gatherTableStats(schema, name, 1.0, undefined, true);
          } else if (s.action === 'DELETE_STATISTICS') {
            this.instance.attachStatistics(this.storage).deleteTableStats(schema, name);
          }
        }
        if (s.target === 'CLUSTER') this.clusters.analyze(s, this.instance.attachStatistics(this.storage));
        if (s.target === 'INDEX') this.analyzeIndex(schema, name, s.action);
        return emptyResult(`${s.target === 'TABLE' ? 'Table' : s.target === 'INDEX' ? 'Index' : 'Cluster'} analyzed.`);
      }
      case 'FlashbackStatement': {
        const s = statement as import('../engine/parser/ASTNode').FlashbackStatement;
        if (s.target === 'DATABASE') return this.journaledInAlert(statement, () => this.instanceAdmin.executeFlashbackDatabase(s));
        if (s.target === 'TABLE' && (s.toKind === 'RESTORE_POINT' || ((s.toKind === 'SCN' || s.toKind === 'TIMESTAMP') && s.toExpr))) {
          const point = s.toKind === 'RESTORE_POINT' ? this.instance.getRestorePoints().find(p => p.name === s.restorePoint) : undefined;
          if (s.toKind === 'RESTORE_POINT' && !point) throw oracleFailure(ORACLE_ERRORS.ORA_38780, s.restorePoint ?? '');
          const asOf = point !== undefined
            ? { kind: 'SCN' as const, expr: { type: 'Literal', dataType: 'number', value: point.scn } as unknown as Expression }
            : { kind: s.toKind as 'SCN' | 'TIMESTAMP', expr: s.toExpr as Expression };
          const owner = this.resolveSchema(s.schema);
          const name = s.name!.toUpperCase();
          const flashbackMeta = this.requireTableMeta(owner, name);
          const nameOffset = /^\s*flashback\s+table\s+(?:[\w$#"]+\s*\.\s*)?/i.exec((statement as unknown as { sourceText?: string }).sourceText ?? '')?.[0].length;
          if (owner === 'SYS') throw this.flashbackFailure(ORACLE_ERRORS.ORA_08185, nameOffset);
          if (this.catalog.getMaterializedView(owner, name)) throw this.flashbackFailure(ORACLE_ERRORS.ORA_08194, nameOffset);
          if (flashbackMeta.rowMovement !== true) throw this.flashbackFailure(ORACLE_ERRORS.ORA_08189, nameOffset);
          const past = this.flashbackRowsAt(owner, name, asOf, nameOffset);
          if (past) {
            this.txn.begin();
            this.storage.deleteRows(owner, name, () => true);
            for (const row of past) this.storage.insertRow(owner, name, row);
            this.txn.commit();
          }
          this.instance.logAlertEvent(`FLASHBACK TABLE ${owner}.${name} ${s.to}`);
          return emptyResult('Flashback complete.');
        }
        if (s.target === 'TABLE' && (s.toKind === 'BEFORE_DROP' || /BEFORE\s+DROP/i.test(s.to))) {
          const owner = this.resolveSchema(s.schema);
          const name = s.name!.toUpperCase();
          const catalog = this.catalog as OracleCatalog;
          this.requireObjectChange(owner, name, 'DROP ANY TABLE');
          const entry = catalog.recyclebinFindLatest(owner, name);
          if (!entry || !entry.payload) {
            throw oracleFailure(ORACLE_ERRORS.ORA_38305);
          }
          this.storage.ensureSchema(owner);
          const restoredName = s.renameTo?.toUpperCase() ?? name;
          if (this.storage.tableExists(owner, restoredName)) this.refuse(ORACLE_ERRORS.ORA_38312);
          const restored = restoreRecycledTable(entry, catalog.getRecyclebin(), restoredName);
          this.storage.createTable({ ...restored.meta, schema: owner });
          this.storage.insertRows(owner, restoredName, restored.rows);
          restoreNestedStorage(this.storage, owner, restored.nested);
          for (const { owner: indexOwner, index } of restored.indexes) this.storage.createIndex(indexOwner, index);
          for (const trigger of restored.triggers) this.storage.createTrigger(trigger);
          this.instance.statistics?.renameTable(owner, entry.objectName, restoredName);
          catalog.recyclebinRemove(entry.objectName);
        }
        this.instance.logAlertEvent(`FLASHBACK ${s.target}${s.name ? ' ' + (s.schema ? s.schema + '.' : '') + s.name : ''} ${s.to}`);
        return emptyResult(`Flashback complete.`);
      }
      case 'PurgeStatement': {
        const s = statement as import('../engine/parser/ASTNode').PurgeStatement;
        const catalog = this.catalog as OracleCatalog;
        if (s.target === 'RECYCLEBIN' || s.target === 'USER') {
          catalog.recyclebinPurgeAll(this.context.currentSchema);
        } else if (s.target === 'DBA_RECYCLEBIN') {
          this.privileges.requireSystemPrivilege('PURGE DBA_RECYCLEBIN');
          catalog.recyclebinPurgeAll();
        } else if ((s.target === 'TABLE' || s.target === 'INDEX') && s.name) {
          const owner = this.resolveSchema(s.schema);
          const wanted = s.name.toUpperCase();
          this.requireObjectChange(owner, wanted, s.target === 'TABLE' ? 'DROP ANY TABLE' : 'DROP ANY INDEX');
          const entry = catalog.getRecyclebin().filter(e => e.owner === owner && e.type === s.target && (e.objectName.toUpperCase() === wanted || e.originalName === wanted)).pop();
          if (!entry) this.refuse(ORACLE_ERRORS.ORA_38307);
          catalog.recyclebinRemove(entry.objectName);
          return emptyResult(s.target === 'TABLE' ? 'Table purged.' : 'Index purged.');
        } else if (s.target === 'TABLESPACE' && s.name) {
          if (!(this.storage as OracleStorage).tablespaceExists(s.name.toUpperCase())) this.refuse(ORACLE_ERRORS.ORA_00959, s.name.toUpperCase());
          const owner = (s.schema ?? this.context.currentSchema).toUpperCase();
          this.requireObjectChange(owner, '', 'DROP ANY TABLE');
          for (const entry of catalog.getRecyclebin().filter(e => e.owner === owner && e.tsName === s.name!.toUpperCase())) catalog.recyclebinRemove(entry.objectName);
          return emptyResult('Tablespace purged.');
        }
        return emptyResult('Recyclebin purged.');
      }
      case 'CreateControlFileStatement': return this.journaledInAlert(statement, () => this.instanceAdmin.executeCreateControlFile(statement));
      case 'CreatePfileSpfileStatement': return this.instanceAdmin.executeCreatePfileSpfile(statement);
      case 'CreateDiskgroupStatement': return this.instanceAdmin.executeCreateDiskgroup(statement);
      case 'DropDiskgroupStatement': return this.instanceAdmin.executeDropDiskgroup(statement);
      case 'AlterDiskgroupStatement': return this.instanceAdmin.executeAlterDiskgroup(statement);
      case 'MergeStatement': return this.executeMerge(statement);
      case 'ExplainPlanStatement': return this.executeExplainPlan(statement);
      case 'CreateTriggerStatement': return this.executeCreateTrigger(statement);
      case 'DropTriggerStatement': return this.executeDropTrigger(statement);
      case 'AlterTriggerStatement': return this.executeAlterTrigger(statement);
      case 'CreateSynonymStatement': return this.executeCreateSynonym(statement);
      case 'DropSynonymStatement': return this.executeDropSynonym(statement);
      case 'AlterSequenceStatement': return this.executeAlterSequence(statement);
      case 'AlterViewStatement': return this.executeAlterView(statement);
      case 'AlterIndexStatement': return this.executeAlterIndex(statement);
      case 'CreateDbLinkStatement': return this.executeCreateDbLink(statement);
      case 'DropDbLinkStatement': return this.executeDropDbLink(statement);
      case 'CreateDirectoryStatement': return this.executeCreateDirectory(statement);
      case 'DropDirectoryStatement': return this.executeDropDirectory(statement);
      case 'CreateContextStatement': return this.executeCreateContext(statement);
      case 'DropContextStatement': return this.executeDropContext(statement);
      case 'CreateMaterializedViewStatement': return this.executeCreateMaterializedView(statement);
      case 'DropMaterializedViewStatement': return this.executeDropMaterializedView(statement);
      case 'AlterMaterializedViewStatement': return this.executeAlterMaterializedView(statement);
      case 'CreateMviewLogStatement': return this.executeCreateMviewLog(statement);
      case 'AlterMviewLogStatement': return this.executeAlterMviewLog(statement);
      case 'DropMviewLogStatement': return this.executeDropMviewLog(statement);
      case 'CreateProfileStatement': return this.userAdmin.executeCreateProfile(statement);
      case 'AlterProfileStatement': return this.userAdmin.executeAlterProfile(statement);
      case 'AlterResourceCostStatement': return this.userAdmin.executeAlterResourceCost(statement);
      case 'DropProfileStatement': return this.userAdmin.executeDropProfile(statement);
      case 'AuditStatement': return this.securityDcl.executeAudit(statement);
      case 'NoauditStatement': return this.securityDcl.executeNoaudit(statement);
      case 'CreateAuditPolicyStatement': return this.securityDcl.executeCreateAuditPolicy(statement);
      case 'DropAuditPolicyStatement': return this.securityDcl.executeDropAuditPolicy(statement);
      case 'AuditPolicyStatement': return this.securityDcl.executeAuditPolicy(statement);
      case 'AlterAuditPolicyStatement': return this.securityDcl.executeAlterAuditPolicy(statement);
      case 'AuditContextStatement': return this.securityDcl.executeAuditContext(statement);
      case 'AdministerKeyManagementStatement': return this.securityDcl.executeAdministerKeyManagement(statement);
      case 'LockTableStatement': {
        const lock = statement as import('../engine/parser/ASTNode').LockTableStatement;
        if (lock.lockMode === 'INVALID') throw this.positionedFailure(lock.modeOffset ?? 0, ORACLE_ERRORS.ORA_01737);
        this.privileges.requireTableOperation(this.resolveSchema(lock.schema), lock.table, 'LOCK ANY TABLE', ['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
        this.refuseNestedStorage(this.resolveSchema(lock.schema), lock.table.toUpperCase(), lock.table);
        this.txn.begin();
        return this.requireCommandHost().execLockTable(statement, this.context);
      }
      case 'CreateFlashbackArchiveStatement': return this.requireCommandHost().execCreateFlashbackArchive(statement, this.context);
      case 'DropFlashbackArchiveStatement': return this.requireCommandHost().execDropFlashbackArchive(statement, this.context);
      case 'CreateRestorePointStatement':
      case 'DropRestorePointStatement': return this.instanceAdmin.executeRestorePoint(statement);
      case 'PluggableDatabaseStatement': return this.requireCommandHost().execPluggableDatabase(statement, this.context);
      case 'CreateTypeStatement': {
        const type = statement as import('../engine/parser/ASTNode').CreateTypeStatement;
        this.privileges.requireCreatePrivilege(this.resolveSchema(type.schema), 'CREATE TYPE', 'CREATE ANY TYPE');
        refusePrivatePrefix(this.instance, type.name);
        return this.requireCommandHost().execCreateType(statement, this.context);
      }
      case 'AlterSessionStatement':
        this.staticPlans.clear();
        if (statement.invalidOption === true) throw oracleFailure(ORACLE_ERRORS.ORA_00922);
        return this.requireCommandHost().execAlterSession(statement, this.context, this.boundSid);
      case 'AlterTypeStatement': {
        const owner = this.resolveSchema(statement.schema);
        this.requireObjectChange(owner, statement.name, 'ALTER ANY TYPE');
        const written = (statement as unknown as { sourceText?: string }).sourceText ?? this._lastSqlText;
        this.typeEvolution.alter(owner, statement, written.trim().replace(/\s*;\s*$/, ''));
        this.staticPlans.clear();
        return emptyResult('Type altered.');
      }
      case 'AlterCompileStatement':
        if (statement.objectKind !== 'SYNONYM') this.requireObjectChange(this.resolveSchema(statement.schema), statement.name, statement.objectKind === 'TYPE' ? 'ALTER ANY TYPE' : 'ALTER ANY PROCEDURE');
        return this.requireCommandHost().execAlterCompile(statement, this.context);
      case 'CommentStatement': return this.securityDcl.executeComment(statement);
      default:
        throw new OracleError(900, `Unsupported statement type: ${statement.type}`);
    }
  }

  // ── Transaction control ──────────────────────────────────────────

  private executeCommit(): ResultSet {
    this.commitActiveTransaction();
    return emptyResult('Commit complete.');
  }

  private executeSetTransaction(
    stmt: import('../engine/parser/ASTNode').SetTransactionStatement,
  ): ResultSet {
    if (this.txn.isActive && (this.transactionDeclared || this.txn.uncommittedChanges().length > 0)) {
      throw new OracleError(1453, 'SET TRANSACTION must be first statement of transaction');
    }
    this.transactionDeclared = true;
    if (stmt.rollbackSegment !== undefined) return emptyResult('Transaction set.');
    const administrator = this.context.currentUser.toUpperCase() === 'SYS';
    if (administrator && stmt.isolationLevel === 'SERIALIZABLE') this.refuse(ORACLE_ERRORS.ORA_08178);
    this.pendingTransactionName = stmt.name ?? null;
    this.readOnlyTransaction = stmt.readOnly === true && !administrator;
    this.declaredReadOnly = stmt.readOnly === true;
    this.txn.begin();
    return emptyResult('Transaction set.');
  }

  /**
   * `SET ROLE` — replaces the session's enabled-role set wholesale.
   *
   * Only roles actually granted to the session user may be enabled;
   * anything else is ORA-01924, and the statement is refused as a whole
   * so a session never ends up half-switched. A role created
   * `IDENTIFIED BY` demands its password (ORA-01979).
   */
  private executeSetRole(
    stmt: import('../engine/parser/ASTNode').SetRoleStatement,
  ): ResultSet {
    const session = this.context.session as
      { setEnabledRoles?: (roles: Iterable<string> | null) => void; mayEnableRole?: (role: string) => boolean; underDefinerRights?: boolean } | undefined;
    if (session?.underDefinerRights === true) throw oracleFailure(ORACLE_ERRORS.ORA_06565, 'SET ROLE');
    const catalog = this.catalog as OracleCatalog;
    const engine = catalog.getSecurityEngine();
    const user = this.context.currentUser;
    const granted = new Set((engine ? engine.privileges.getGrantedRoles(user) : []).filter(role => session?.mayEnableRole?.(role) ?? true));

    const enabledByName = stmt.mode === 'LIST' ? stmt.roles : [];
    for (const { name, password } of enabledByName) {
      if (!granted.has(name)) {
        if (catalog.roleExists(name)) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_01924, name);
        throw oracleFailure(ORACLE_ERRORS.ORA_01924, name);
      }
      if (catalog.getAllRoles().some(r => r.name === name && r.authenticationType === 'APPLICATION')) {
        throw new OracleError(28201, oracleError(ORACLE_ERRORS.ORA_28201, name).replace(/^ORA-\d+: /, ''));
      }
      const required = catalog.getRolePassword(name);
      if (required !== undefined && required !== password) {
        throw oracleFailure(ORACLE_ERRORS.ORA_01979, name);
      }
    }

    if (stmt.mode === 'NONE') {
      session?.setEnabledRoles?.([]);
    } else if (stmt.mode === 'ALL') {
      // `ALL` never reaches into a password-protected role: it would hand
      // over exactly what the password was put there to withhold.
      const excluded = new Set(stmt.roles.map(r => r.name));
      session?.setEnabledRoles?.([...granted].filter(
        r => !excluded.has(r) && !catalog.roleNeedsAuthentication(r)));
    } else {
      session?.setEnabledRoles?.(stmt.roles.map(r => r.name));
    }
    return emptyResult('Role set.');
  }

  private callScopeSerial = 0;
  private statementScopeSerial = 0;

  openCallScope(): string {
    const name = `__PLSQL_CALL_${++this.callScopeSerial}__`;
    this.txn.createSavepoint(name);
    return name;
  }

  abandonCallScope(name: string): void {
    try {
      this.txn.rollbackToSavepoint(name);
    } catch (error) {
      if (!(error instanceof OracleError) || error.code !== 'ORA-01086') throw error;
    }
  }

  private refuseForcedTransaction(transactionId: string): never {
    this.privileges.requireSystemPrivilege('FORCE TRANSACTION', 'FORCE ANY TRANSACTION');
    throw oracleFailure(ORACLE_ERRORS.ORA_02058, transactionId);
  }

  private requireWritableTransaction(): void {
    if (this.readOnlyTransaction) throw oracleFailure(ORACLE_ERRORS.ORA_01456);
  }

  beginAutonomousScope(): void {
    this.autonomousReadOnlyStack.push(this.readOnlyTransaction);
    this.readOnlyTransaction = false;
    this.txn.enterAutonomous();
    this.mutatingTables.enterAutonomous();
  }

  endAutonomousScope(): void {
    this.mutatingTables.exitAutonomous();
    this.txn.exitAutonomous();
    this.readOnlyTransaction = this.autonomousReadOnlyStack.pop() ?? false;
  }

  enlistInTransaction(change: TransactionalChange): void {
    this.txn.enlist(change);
  }

  commitTransaction(): void {
    if (this.txn.isActive) this.commitActiveTransaction();
  }

  commitOnLogoff(): void {
    if (!this.txn.isActive) return;
    try {
      this.commitActiveTransaction();
    } catch {
      this.txn.rollback();
    }
  }

  get hasActiveTransaction(): boolean { return this.txn.isActive; }

  /**
   * Abrupt termination path: unlike `commitOnLogoff` (a clean client
   * exit, which commits), a session whose underlying connection has
   * simply vanished — network cut, dead-connection detection — must
   * never commit work the client never asked to keep. Mirrors real
   * Oracle PMON cleanup of an aborted session.
   */
  rollbackOnDeadConnection(): boolean {
    if (!this.txn.isActive) return false;
    this.withinSessionTables(() => this.txn.rollback());
    this.catalog.discardMaterializedViewStaleness();
    return true;
  }

  private isConstraintDeferred(c: import('../engine/storage/BaseStorage').ConstraintMeta): boolean {
    if (!c.deferrable) return false;
    if (this.constraintMode === 'IMMEDIATE') return false;
    if (this.constraintMode === 'DEFERRED') return true;
    return c.initiallyDeferred === true;
  }

  private readonly deferredConstraintPredicate = (
    c: import('../engine/storage/BaseStorage').ConstraintMeta,
  ): boolean => this.isConstraintDeferred(c);

  private executeSetConstraints(
    stmt: import('../engine/parser/ASTNode').SetConstraintsStatement,
  ): ResultSet {
    (stmt.names ?? []).forEach((name, index) => {
      const known = this.storage.getAllTables().some(table => table.constraints.some(c => c.name === name));
      if (!known) throw this.positionedFailure(stmt.nameOffsets?.[index] ?? 0, ORACLE_ERRORS.ORA_02448);
    });
    if (stmt.mode === 'IMMEDIATE') {
      const violated = this.constraints.findDeferredViolation(
        c => c.deferrable === true && (stmt.all || (c.name && stmt.names?.includes(c.name))) === true,
      );
      if (violated) throw new OracleError(violated.code, violated.text);
      this.constraintMode = 'IMMEDIATE';
    } else {
      this.constraintMode = 'DEFERRED';
    }
    return emptyResult('Constraint set.');
  }

  private dbLinkCaller(): import('./SqlCommandHost').DbLinkCaller {
    return { sid: this.boundSid, currentUser: this.context.currentUser };
  }

  private executeRemoteDml(
    stmt: import('../engine/parser/ASTNode').InsertStatement
      | import('../engine/parser/ASTNode').UpdateStatement
      | import('../engine/parser/ASTNode').DeleteStatement,
  ): ResultSet {
    const { dbLink, ...table } = stmt.table;
    return this.requireCommandHost().execDbLinkDml(
      this.dbLinkCaller(), dbLink!, { ...stmt, table });
  }

  private flashbackFailure(template: string, offset: number | undefined): OracleError {
    return offset === undefined
      ? new OracleError(oracleErrorCode(template), oracleError(template).replace(/^ORA-\d+: /, ''))
      : this.positionedFailure(offset, template);
  }

  private get tableHistory(): TableHistory {
    return (this.catalog as OracleCatalog).tableHistory;
  }

  private snapshotScn(value: CellValue, offset: number | undefined): number {
    const scn = Number(value);
    if (!Number.isFinite(scn) || scn < this.instance.getInitialScn() || scn > this.instance.getCurrentScn()) {
      throw this.flashbackFailure(ORACLE_ERRORS.ORA_08181, offset);
    }
    return scn;
  }

  private snapshotInstant(value: CellValue, offset: number | undefined): number {
    const ms = instantMsOf(value, this.serverZone());
    if (ms === null || ms > hostNowMs()) throw this.flashbackFailure(ORACLE_ERRORS.ORA_08186, offset);
    return ms;
  }

  private requireKeptHistory(schema: string, table: string, moment: number, kind: SnapshotKind, offset: number | undefined): void {
    const start = this.tableHistory.startOf(schema, table);
    if (moment >= (kind === 'SCN' ? start.scn : start.timeMs)) return;
    if (start.reason === 'DEFINITION') throw this.flashbackFailure(ORACLE_ERRORS.ORA_01466, offset);
    const { usn } = transactionXid(this.txn.activeTxId);
    throw oracleFailure(ORACLE_ERRORS.ORA_01555, String(usn), undoSegmentName(usn));
  }

  private snapshotMoment(schema: string, table: string,
    { kind, expr }: NonNullable<import('../engine/parser/ASTNode').TableRef['asOf']>, offset: number | undefined): (commit: HistoryMoment) => boolean {
    const value = this.evaluateExpression(expr, [], []);
    const moment = kind === 'SCN' ? this.snapshotScn(value, offset) : this.snapshotInstant(value, offset);
    if (kind === 'TIMESTAMP' && moment < MAINTAINED_ACCOUNTS_CREATED_19C.getTime()) throw this.flashbackFailure(ORACLE_ERRORS.ORA_08180, offset);
    this.requireKeptHistory(schema, table, moment, kind, offset);
    return commit => (kind === 'SCN' ? commit.scn : commit.timeMs) > moment;
  }

  private flashbackRowsAt(schema: string, table: string,
    asOf: NonNullable<import('../engine/parser/ASTNode').TableRef['asOf']>, offset?: number): StorageRow[] {
    const isLater = this.snapshotMoment(schema, table, asOf, offset);
    numberStoredRows(this.requireTableMeta(schema, table), this.storage.getRows(schema, table));
    const rows = this.storage.committedRows(schema, table);
    restoreRows(rows, this.tableHistory.commitsNewestFirst(schema, table).filter(isLater).flatMap(commit => [...commit.changes].reverse()));
    return rows;
  }

  private versionBound(kind: SnapshotKind, expr: Expression, offset: number | undefined): number {
    if (expr.type === 'Identifier' && expr.table === undefined && (expr.name.toUpperCase() === 'MINVALUE' || expr.name.toUpperCase() === 'MAXVALUE')) {
      throw this.positionedFailure(expr.position?.offset ?? 0, ORACLE_ERRORS.ORA_00904, expr.name.toUpperCase());
    }
    const value = this.evaluateExpression(expr, [], []) as CellValue;
    if (value === null) throw this.flashbackFailure(ORACLE_ERRORS.ORA_30055, offset);
    if (kind === 'TIMESTAMP') return this.snapshotInstant(value, offset);
    if (Number.isNaN(Number(value))) throw this.flashbackFailure(ORACLE_ERRORS.ORA_01722, leadingOperandOffset(expr));
    return this.snapshotScn(value, offset);
  }

  private rowVersionsOf(schema: string, table: string, ref: import('../engine/parser/ASTNode').TableRef, offset: number | undefined): RowVersion[] {
    const { kind, low, high } = ref.versions!;
    const upper = high === null ? Number.POSITIVE_INFINITY : this.versionBound(kind, high, offset);
    const lower = low === null ? Number.NEGATIVE_INFINITY : this.versionBound(kind, low, offset);
    if (upper < lower) throw this.flashbackFailure(ORACLE_ERRORS.ORA_30054, offset);
    if (low !== null) this.requireKeptHistory(schema, table, lower, kind, leadingOperandOffset(low));
    const isPastSnapshot = ref.asOf === undefined ? () => false : this.snapshotMoment(schema, table, ref.asOf, offset);
    const momentOf = (commit: HistoryMoment): number => (kind === 'SCN' ? commit.scn : commit.timeMs);
    numberStoredRows(this.requireTableMeta(schema, table), this.storage.getRows(schema, table));
    return rowVersionsBetween(
      this.storage.committedRows(schema, table), this.tableHistory.commitsNewestFirst(schema, table),
      commit => momentOf(commit) > upper || isPastSnapshot(commit), commit => momentOf(commit) >= lower);
  }

  private commitActiveTransaction(): void {
    this.withinSessionTables(() => this.settleTransaction());
  }

  private settleTransaction(): void {
    const violated = this.constraints.findDeferredViolation(c => c.deferrable === true);
    if (violated) {
      this.readOnlyTransaction = false;
      this.declaredReadOnly = false;
      this.transactionDeclared = false;
      this.constraintMode = 'DEFAULT';
      this.txn.rollback();
      throw new OracleError(2091,
        `transaction rolled back\nORA-${String(violated.code).padStart(5, '0')}: ${violated.text}`);
    }
    this.readOnlyTransaction = false;
    this.declaredReadOnly = false;
    this.transactionDeclared = false;
    this.constraintMode = 'DEFAULT';
    this.commandHost?.settleDbLinkTransactions('COMMIT', this.boundSid);
    this.txn.commit();
    this.sessionTables.endTransaction();
    this.catalog.commitMaterializedViewStaleness();
    for (const mv of this.catalog.getMaterializedViews()) {
      if (mv.refreshMode !== 'COMMIT' || mv.staleness !== 'NEEDS_COMPILE') continue;
      if (mv.refreshMethod === 'FAST' && this.fastRefreshRefusalOf(mv) !== null) continue;
      this.refreshMaterializedView(mv.owner, mv.name);
    }
  }

  private executeRollback(savepoint?: string): ResultSet {
    if (savepoint) {
      // Throws ORA-01086 when never established; transaction stays active.
      this.txn.rollbackToSavepoint(savepoint);
      this.publishUndoMeasure();
      return emptyResult('Rollback complete.');
    }
    this.readOnlyTransaction = false;
    this.declaredReadOnly = false;
    this.transactionDeclared = false;
    this.constraintMode = 'DEFAULT';
    this.commandHost?.settleDbLinkTransactions('ROLLBACK', this.boundSid);
    const job = this.txn.beginRollback();
    const rollbackSlice = (): ResultSet => {
      if (!job.advance(() => this.sliceSpent())) return this.suspended(rollbackSlice);
      job.finish();
      this.sessionTables.endTransaction();
      this.catalog.discardMaterializedViewStaleness();
      return emptyResult('Rollback complete.');
    };
    return rollbackSlice();
  }

  private executeSavepoint(name: string): ResultSet {
    this.txn.createSavepoint(name);
    return emptyResult('Savepoint created.');
  }

  // ── SELECT ────────────────────────────────────────────────────────

  private executeSelect(stmt: SelectStatement): ResultSet {
    return this.runToCompletion(this.selectSteps(stmt));
  }

  private runToCompletion(steps: Generator<void, ResultSet, void>): ResultSet {
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  }

  private driveSliced(steps: Generator<void, ResultSet, void>): ResultSet {
    const step = steps.next();
    return step.done ? step.value : { ...this.suspended(() => this.driveSliced(steps)), waiting: this.instance.lockManager.rowWait(this._sessionId || '0') !== undefined };
  }

  private *selectSteps(stmt: SelectStatement): Generator<void, ResultSet, void> {
    const cached = this.tryResultCacheHit(stmt);
    if (cached) return cached;
    const result = yield* this.selectInnerSteps(stmt);
    this.maybeStoreInResultCache(stmt, result);
    return result;
  }

  private *selectInnerSteps(stmt: SelectStatement): Generator<void, ResultSet, void> {
    const outerRowNum = this._currentRowNum;
    const outerProjecting = this.projecting;
    this.projecting = false;
    try {
      return this.withBinaryFloatPrecision(yield* this.selectBlockSteps(stmt));
    } catch (failure) {
      const fetched = rowsBeforeFailure(failure);
      if (fetched !== undefined) noteRowsBeforeFailure(failure, fetched.query === stmt.columns ? { ...fetched, result: this.withBinaryFloatPrecision(fetched.result) } : undefined);
      throw failure;
    } finally {
      this._currentRowNum = outerRowNum;
      this.projecting = outerProjecting;
    }
  }

  private *selectBlockSteps(stmt: SelectStatement): Generator<void, ResultSet, void> {
    const defersRedaction = this.defersRedaction;
    this.defersRedaction = false;
    for (const column of stmt.columns) {
      if (column.expr.type === 'FunctionCall' && column.expr.name.toUpperCase() === 'JSON_EXISTS') {
        const failure = oracleFailure(ORACLE_ERRORS.ORA_40458);
        throw new OracleError(oracleErrorCode(failure.message), failure.message, column.expr.position.offset);
      }
    }
    for (const column of stmt.columns) {
      const priorLevel = this.findPriorPseudocolumn(column.expr);
      if (priorLevel !== null) throw this.positionedFailure(priorLevel.position.offset, ORACLE_ERRORS.ORA_00976);
    }
    // Handle WITH (CTE) clause — materialize CTEs as temporary tables, execute inner SELECT, then clean up
    if (stmt.withClause) {
      return this.executeWithCTE(stmt);
    }

    // Handle set operations (UNION, INTERSECT, MINUS)
    if (stmt.setOp) {
      return this.executeSetOperation(stmt);
    }

    if (stmt.orderSiblings && !stmt.connectBy) throw this.positionedFailure(this.offsetOfWord('SIBLINGS', 0) ?? 0, ORACLE_ERRORS.ORA_30929);

    // DUAL has its own minimal pipeline (no JOIN/GROUP BY etc.), but
    // the row-generator idiom `SELECT … FROM DUAL CONNECT BY LEVEL <= N`
    // needs the full hierarchical pipeline.
    if (stmt.from && stmt.from.length === 1 && stmt.from[0].type === 'TableRef'
        && stmt.from[0].dbLink === undefined && !stmt.connectBy && !stmt.groupBy && !stmt.where && !stmt.orderBy && !this.selectHasAggregates(stmt.columns) && !this.selectHasWindow(stmt.columns)) {
      const firstName = stmt.from[0].name.toUpperCase();
      if (firstName === 'DUAL') {
        return this.executeSelectFromDual(stmt);
      }
    }

    // Every other table reference — catalog dictionary views included —
    // flows through `executeSelectFromTable`, which knows about JOIN,
    // GROUP BY, aggregates, HAVING, DISTINCT, ORDER BY, and FETCH.
    // `loadTable` materialises catalog views as virtual row sources so
    // `SELECT COUNT(*) FROM v$log` etc. evaluate correctly.
    return yield* this.selectFromTableSteps(stmt, defersRedaction);
  }

  /** Detect the RESULT_CACHE optimizer hint in the original source SQL. */
  private hasResultCacheHint(stmt: SelectStatement): boolean {
    const src = (stmt as unknown as { sourceText?: string }).sourceText ?? '';
    return /\/\*\+[^*]*\bRESULT_CACHE\b/i.test(src);
  }

  /** Hash a SELECT source text + current user into a stable cache key. */
  private resultCacheKey(stmt: SelectStatement): string {
    const src = (stmt as unknown as { sourceText?: string }).sourceText ?? '';
    return `${this.context.currentUser}|${src.replace(/\s+/g, ' ').trim()}`;
  }

  private getResultCache(): import('./resultcache/ResultCache').ResultCacheManager | null {
    return (this.instance as unknown as {
      resultCache?: import('./resultcache/ResultCache').ResultCacheManager;
    }).resultCache ?? null;
  }

  private tryResultCacheHit(stmt: SelectStatement): ResultSet | null {
    if (!this.hasResultCacheHint(stmt)) return null;
    const mgr = this.getResultCache();
    if (!mgr || !mgr.enabled) return null;
    const hit = mgr.lookup(this.resultCacheKey(stmt));
    if (!hit) return null;
    const payload = hit.payload as ResultSet;
    return { ...payload, rows: payload.rows.map((r) => r.slice()) };
  }

  private maybeStoreInResultCache(stmt: SelectStatement, result: ResultSet): void {
    if (!this.hasResultCacheHint(stmt)) return;
    const mgr = this.getResultCache();
    if (!mgr || !mgr.enabled) return;
    const key = this.resultCacheKey(stmt);
    const deps = this.collectFromTableDeps(stmt);
    const name = ((stmt as unknown as { sourceText?: string }).sourceText ?? 'cached')
      .replace(/\s+/g, ' ').trim().slice(0, 120);
    mgr.store(key, result, name, deps, {
      rowCount: result.rows.length,
      columnCount: result.columns.length,
      rowSize: 80, creator: this.context.currentUser,
    });
  }

  private collectFromTableDeps(stmt: SelectStatement): Array<{ owner: string; name: string; type: string }> {
    const out: Array<{ owner: string; name: string; type: string }> = [];
    const visit = (s: SelectStatement): void => {
      for (const f of s.from ?? []) {
        if (f.type === 'TableRef') {
          const owner = this.resolveSchema(f.schema);
          const name = f.name.toUpperCase();
          if (name !== 'DUAL') out.push({ owner, name, type: 'TABLE' });
        } else if (f.type === 'SubqueryTableRef') {
          visit(f.query);
        }
      }
      for (const j of s.joins ?? []) {
        if (j.table.type === 'TableRef') {
          const owner = this.resolveSchema(j.table.schema);
          const name = j.table.name.toUpperCase();
          if (name !== 'DUAL') out.push({ owner, name, type: 'TABLE' });
        }
      }
    };
    visit(stmt);
    return out;
  }

  /** Invalidate all cached results whose dependencies touch (schema, table). */
  invalidateResultCacheFor(schema: string, table: string): void {
    const mgr = this.getResultCache();
    mgr?.invalidateByObject(schema, table);
  }

  private projecting = false;
  private defersRedaction = false;
  private redactedValueRead = false;

  private policedColumns(schema: string, tableName: string): ReadonlyMap<string, RedactableColumn> {
    const redaction = this.instance.redaction;
    const policy = redaction.findPolicy(schema, tableName);
    if (policy === undefined || !policy.enabled || this.exemptFromRedaction()) return new Map();
    const byDefault = this.expressionHolds(policy.expression);
    const ownExpressionOf = (column: RedactionColumn): string | undefined =>
      column.expressionName == null ? undefined : redaction.findExpression(column.expressionName)?.expression;
    const applies = (column: RedactionColumn): boolean => {
      const own = ownExpressionOf(column);
      return own === undefined ? byDefault : this.expressionHolds(own);
    };
    return new Map([...redaction.maskedColumnsOf(schema, tableName)]
      .map(([name, column]) => [name, { _policed: redactionSignature(column, ownExpressionOf(column) ?? policy.expression), ...(applies(column) ? { _redaction: column } : {}) }]));
  }

  private policingOf(expr: Expression, column: RedactableColumn | undefined, columns: StorageColMeta[], query: SelectStatement): RedactableColumn {
    if (column !== undefined) {
      const { _policed, _computedFromPoliced } = column;
      return { ...(_policed === undefined ? {} : { _policed }), ...(_computedFromPoliced === undefined ? {} : { _computedFromPoliced }) };
    }
    const read = this.columnsReadBy(expr, columns);
    const inherited = read.find(source => source._computedFromPoliced !== undefined)?._computedFromPoliced;
    if (inherited !== undefined) return { _computedFromPoliced: inherited };
    return read.some(source => source._policed !== undefined) ? { _computedFromPoliced: { offset: this.relationOffset(query) } } : {};
  }

  private policed(result: ResultSet, query: SelectStatement, columns: StorageColMeta[], isRowSource: boolean): ResultSet {
    if (!columns.some(column => (column as RedactableColumn)._policed !== undefined || (column as RedactableColumn)._computedFromPoliced !== undefined)) return result;
    const policing = this.expandSelectItems(query.columns, columns)
      .map(item => this.policingOf(item.expr!, item.colIndex < 0 ? undefined : columns[item.colIndex] as RedactableColumn, columns, query));
    if (!isRowSource) {
      const refused = policing.find((item, index) => item._computedFromPoliced !== undefined && this.readsComputedColumn(query, columns, index));
      if (refused !== undefined) throw this.positionedFailure(refused._computedFromPoliced!.offset ?? this.relationOffset(query), ORACLE_ERRORS.ORA_28094);
    }
    return { ...result, columns: result.columns.map((column, index) => ({ ...column, ...policing[index] })) };
  }

  private readsComputedColumn(query: SelectStatement, columns: StorageColMeta[], index: number): boolean {
    const item = this.expandSelectItems(query.columns, columns)[index];
    if (item.colIndex >= 0) return true;
    return this.columnsReadBy(item.expr!, columns).some(source => source._computedFromPoliced !== undefined);
  }

  private columnsReadBy(expr: Expression, columns: StorageColMeta[]): RedactableColumn[] {
    const references = new Set(columnReferencesOf(expr));
    return columns.filter(column => (column as unknown as { _qualifiedNames?: string[] })._qualifiedNames?.some(name => references.has(name.toUpperCase()))) as RedactableColumn[];
  }

  private refuseUnlikePolicedOperands(query: SelectStatement, left: ResultSet, right: ResultSet): void {
    const isColumn = (operand: SelectStatement, index: number): boolean => {
      const expression = operand.columns.some(item => item.expr.type === 'Star') ? undefined : operand.columns[index]?.expr;
      return expression === undefined || expression.type === 'Identifier';
    };
    const unlike = left.columns.some((column, index) => {
      const policedLeft = (column as RedactableColumn)._policed;
      const policedRight = (right.columns[index] as RedactableColumn)._policed;
      return policedLeft !== policedRight && isColumn(policedLeft === undefined ? query : query.setOp!.right, index);
    });
    if (unlike) throw this.positionedFailure(this.relationOffset(this.lastDistinctOperand(query)), ORACLE_ERRORS.ORA_28094);
  }

  private lastDistinctOperand(query: SelectStatement): SelectStatement {
    const right = query.setOp!.right;
    const [first, second] = [query, right].map(({ from }) => (from?.[0]?.type === 'TableRef' ? this.resolveTableTarget(from[0].schema, from[0].name) : null));
    return second === null || (first !== null && first.schema === second.schema && first.name === second.name) ? query : right;
  }

  private exemptFromRedaction(): boolean {
    const session = this.context.session as { sessionUser?: string; getEnabledRoles?: () => ReadonlySet<string> | null } | undefined;
    const user = (session?.sessionUser ?? this.context.currentUser).toUpperCase();
    if (user === 'SYS' || this.context.currentUser.toUpperCase() === 'SYS') return true;
    const privileges = (this.catalog as OracleCatalog).getSecurityEngine()?.privileges;
    return privileges?.hasSystemPrivilege(user, 'EXEMPT REDACTION POLICY', session?.getEnabledRoles?.() ?? null) ?? false;
  }

  private presented(value: CellValue, column: StorageColMeta | undefined): CellValue {
    const redaction = (column as RedactableColumn | undefined)?._redaction;
    if (redaction === undefined) return value;
    this.redactedValueRead = true;
    return redactedValue(value, redaction, column!.dataType) as CellValue;
  }

  private whileProjecting<T>(evaluate: () => T): T {
    const outer = this.projecting;
    this.projecting = true;
    try {
      return evaluate();
    } finally {
      this.projecting = outer;
    }
  }

  private selectAsRowSource(query: SelectStatement): ResultSet {
    this.defersRedaction = true;
    try {
      return this.executeSelect(query);
    } finally {
      this.defersRedaction = false;
    }
  }

  private redactionOfResult(column: ColumnMeta, isInCallerText = true): RedactableColumn {
    const { _redaction, _policed, _computedFromPoliced } = column as RedactableColumn;
    return {
      ...(_redaction === undefined ? {} : { _redaction }),
      ...(_policed === undefined ? {} : { _policed }),
      ...(_computedFromPoliced === undefined ? {} : { _computedFromPoliced: isInCallerText ? _computedFromPoliced : { offset: null } }),
    };
  }

  private refusingRedactedValues<T>(query: SelectStatement | null, run: () => T): T {
    const outer = this.redactedValueRead;
    this.redactedValueRead = false;
    try {
      const result = run();
      this.requireNoRedactedValue(query);
      return result;
    } finally {
      this.redactedValueRead = outer;
    }
  }

  private requireNoRedactedValue(query: SelectStatement | null): void {
    if (!this.redactedValueRead) return;
    this.redactedValueRead = false;
    throw this.positionedFailure(this.relationOffset(query), ORACLE_ERRORS.ORA_28081);
  }

  private relationOffset(query: SelectStatement | null): number {
    const source = query?.from?.[0];
    if (source?.type !== 'TableRef' || source.position === undefined) return 0;
    return source.position.offset + (source.schema === undefined ? 0 : source.schema.length + 1);
  }

  // ── WITH / CTE ──────────────────────────────────────────────────

  private executeWithCTE(stmt: SelectStatement): ResultSet {
    requireSoundFactoring(stmt.withClause!.ctes);
    const cteSchema = factoredSchemaAt(this.factoredDepth++);
    const cteNames: string[] = [];

    try {
      // Materialize each CTE as a temporary table
      for (const cte of stmt.withClause!.ctes) {
        const cteName = cte.name.toUpperCase();
        if (cteNames.includes(cteName)) continue;

        // Patch CTE inner query to reference already-materialized CTEs
        const patchedQuery = cteNames.length > 0
          ? readingFactoredQueries(cte.query, cteNames, cteSchema)
          : cte.query;

        const recursive = recursiveQuery(cte);
        const cteResult = recursive !== null
          ? this.executeRecursiveCte(cteName, cteSchema, cte.columns, recursive, cteNames, cte)
          : this.selectAsRowSource(patchedQuery);
        const orderingColumns = recursive === null ? 0 : [cte.search, cte.cycle].filter(clause => clause !== undefined).length;

        if (cte.columns !== undefined && cte.columns.length + orderingColumns !== cteResult.columns.length) throw this.positionedFailure(this.relationOffset(cte.query), ORACLE_ERRORS.ORA_32038);
        cteNames.push(cteName);

        // Create a temporary table in a special CTE schema
        const columns: StorageColMeta[] = cteResult.columns.map((col, i) => ({
          name: cte.columns ? cte.columns[i]?.toUpperCase() || col.name : col.name,
          dataType: col.dataType,
          ordinalPosition: i,
          ...this.redactionOfResult(col, false),
        }));

        this.storage.createTable({
          schema: cteSchema, name: cteName, columns, constraints: [],
          tablespace: 'SYSTEM', temporary: true, rowCount: 0,
        });
        for (const row of cteResult.rows) {
          this.storage.insertRow(cteSchema, cteName, row as StorageRow);
        }
      }

      // Execute the main SELECT with CTEs available. Temporarily make CTE tables
      // visible by patching FROM references to use the CTE schema.
      return this.executeSelect(readingFactoredQueries({ ...stmt, withClause: undefined }, cteNames, cteSchema));
    } finally {
      this.factoredDepth--;
      // Clean up CTE tables
      for (const cteName of cteNames) {
        try { this.storage.dropTable(cteSchema, cteName); } catch { /* ignore */ }
      }
    }
  }

  private executeRecursiveCte(name: string, cteSchema: string, columnNames: string[] | undefined, parts: { anchor: SelectStatement; step: SelectStatement }, earlier: string[], definition?: CTEDefinition): ResultSet {
    if (definition?.search !== undefined || definition?.cycle !== undefined) return this.executeRecursiveCteWithLineage(name, cteSchema, columnNames, parts, earlier, definition);
    const anchor = this.executeSelect(earlier.length > 0 ? readingFactoredQueries(parts.anchor, earlier, cteSchema) : parts.anchor);
    const columns: StorageColMeta[] = anchor.columns.map((col, i) => ({ name: columnNames?.[i]?.toUpperCase() || col.name, dataType: col.dataType, ordinalPosition: i }));
    this.storage.createTable({ schema: cteSchema, name, columns, constraints: [], tablespace: 'SYSTEM', temporary: true, rowCount: 0 });
    try {
      const all: Row[] = [...anchor.rows];
      let working: Row[] = [...anchor.rows];
      const step = readingFactoredQueries(parts.step, [...earlier, name], cteSchema);
      for (let depth = 0; working.length > 0; depth++) {
        if (depth >= CONNECT_BY_LOOP_DEPTH || all.length > CONNECT_BY_MAX_ROWS) throw new OracleError(32044, 'cycle detected while executing recursive WITH query');
        this.storage.rewriteRows(cteSchema, name, rows => replaceContents(rows, working.map(row => [...row] as StorageRow)));
        working = this.executeSelect(step).rows;
        append(all, working);
      }
      return { columns: anchor.columns.map((col, i) => ({ ...col, name: columnNames?.[i]?.toUpperCase() || col.name })), rows: all } as ResultSet;
    } finally {
      try { this.storage.dropTable(cteSchema, name); } catch { /* ignore */ }
    }
  }

  private executeRecursiveCteWithLineage(name: string, cteSchema: string, columnNames: string[] | undefined, parts: { anchor: SelectStatement; step: SelectStatement }, earlier: string[], definition: CTEDefinition): ResultSet {
    const anchor = this.executeSelect(earlier.length > 0 ? readingFactoredQueries(parts.anchor, earlier, cteSchema) : parts.anchor);
    const names = anchor.columns.map((col, i) => columnNames?.[i]?.toUpperCase() || col.name.toUpperCase());
    const { search, cycle } = definition;
    const indexOf = (column: string): number => names.indexOf(column.toUpperCase());
    for (const key of search?.keys ?? []) {
      if (key.expr.type !== 'Identifier' || indexOf(key.expr.name) < 0) throw this.positionedFailure(key.expr.position.offset, ORACLE_ERRORS.ORA_32489);
    }
    if (search !== undefined && indexOf(search.setName) >= 0) throw this.positionedFailure(search.setOffset, ORACLE_ERRORS.ORA_32046);
    (cycle?.columns ?? []).forEach((column, position) => {
      if (indexOf(column) < 0) throw this.positionedFailure(cycle!.columnOffsets[position], ORACLE_ERRORS.ORA_32485);
    });
    const columns: StorageColMeta[] = anchor.columns.map((col, i) => ({ name: names[i], dataType: col.dataType, ordinalPosition: i }));
    this.storage.createTable({ schema: cteSchema, name, columns, constraints: [], tablespace: 'SYSTEM', temporary: true, rowCount: 0 });
    interface Lineage { row: Row; parent: Lineage | null; level: number; cyclic: boolean }
    const nodes: Lineage[] = anchor.rows.map(row => ({ row, parent: null, level: 1, cyclic: false }));
    const cycleIndexes = (cycle?.columns ?? []).map(indexOf);
    const sameCycleKey = (left: Row, right: Row): boolean => cycleIndexes.every(index => left[index] === right[index]);
    try {
      const step = readingFactoredQueries(parts.step, [...earlier, name], cteSchema);
      for (let at = 0; at < nodes.length; at++) {
        const node = nodes[at];
        if (node.cyclic) continue;
        if (node.level >= CONNECT_BY_LOOP_DEPTH || nodes.length > CONNECT_BY_MAX_ROWS) throw new OracleError(32044, 'cycle detected while executing recursive WITH query');
        this.storage.rewriteRows(cteSchema, name, rows => { rows.splice(0, rows.length, [...node.row] as StorageRow); });
        for (const row of this.executeSelect(step).rows) {
          let cyclic = false;
          if (cycle !== undefined) for (let ancestor: Lineage | null = node; ancestor !== null && !cyclic; ancestor = ancestor.parent) cyclic = sameCycleKey(ancestor.row, row);
          nodes.push({ row, parent: node, level: node.level + 1, cyclic });
        }
      }
    } finally {
      try { this.storage.dropTable(cteSchema, name); } catch { /* ignore */ }
    }
    const sequence = new Map<Lineage, number>();
    let ordered = nodes;
    if (search !== undefined) {
      const compareSiblings = (left: Lineage, right: Lineage): number => {
        for (const key of search.keys) {
          const index = indexOf((key.expr as IdentifierExpr).name);
          const order = this.compareWithOrderSpec(left.row[index], right.row[index], key);
          if (order !== 0) return order;
        }
        return 0;
      };
      if (search.breadthFirst) {
        ordered = [...nodes].sort((left, right) => left.level - right.level || compareSiblings(left, right));
      } else {
        const children = new Map<Lineage | null, Lineage[]>();
        for (const node of nodes) children.set(node.parent, [...(children.get(node.parent) ?? []), node]);
        ordered = [];
        const walk = (node: Lineage): void => { ordered.push(node); for (const child of (children.get(node) ?? []).sort(compareSiblings)) walk(child); };
        for (const root of (children.get(null) ?? []).sort(compareSiblings)) walk(root);
      }
      ordered.forEach((node, position) => sequence.set(node, position + 1));
    }
    const mark = cycle === undefined ? null : this.evaluateExpression(cycle.markValue, [], []);
    const unmarked = cycle === undefined ? null : this.evaluateExpression(cycle.defaultValue, [], []);
    const resultColumns: ColumnMeta[] = anchor.columns.map((col, i) => ({ ...col, name: names[i] }));
    if (search !== undefined) resultColumns.push({ name: search.setName.toUpperCase(), dataType: parseOracleType('NUMBER') });
    if (cycle !== undefined) resultColumns.push({ name: cycle.setName.toUpperCase(), dataType: parseOracleType('VARCHAR2', 1) });
    const rows = ordered.map(node => [...node.row, ...(search !== undefined ? [sequence.get(node) ?? null] : []), ...(cycle !== undefined ? [String(node.cyclic ? mark : unmarked)] : [])] as Row);
    return { columns: resultColumns, rows } as ResultSet;
  }

  private executeSelectFromDual(stmt: SelectStatement): ResultSet {
    for (const ordered of stmt.orderBy ?? []) {
      if (ordered.expr.type === 'Literal' && ordered.expr.dataType === 'number' && (Number(ordered.expr.value) < 1 || Number(ordered.expr.value) > stmt.columns.length)) {
        throw oracleFailure(ORACLE_ERRORS.ORA_01785);
      }
    }
    this.validateWindowSpecifications(stmt);
    this.rejectNonNumericOperands(stmt, stmt.columns.map(item => item.expr), []);
    const sample = stmt.from?.[0]?.type === 'TableRef' ? stmt.from[0].sample : undefined;
    if (sample !== undefined) this.sampleRows([], sample);
    const columns: ColumnMeta[] = [];
    const row: CellValue[] = [];
    const dualRow: StorageRow = ['X'];

    for (const item of stmt.columns) {
      if (item.expr.type === 'Star') {
        columns.push({ name: 'DUMMY', dataType: parseOracleType('VARCHAR2', 1) });
        row.push('X');
        continue;
      }
      const isDummy = item.expr.type === 'Identifier' && item.expr.name.toUpperCase() === 'DUMMY';
      const colName = item.alias || (isDummy ? 'DUMMY' : item.expr.type === 'Identifier' && item.expr.table ? item.expr.name.toUpperCase() : writtenName(item.sourceText || this.exprToString(item.expr)).toUpperCase());
      const dualAlias = stmt.from?.[0]?.type === 'TableRef' ? stmt.from[0].alias?.toUpperCase() : undefined;
      const dualColumns = [{
        name: 'DUMMY', dataType: parseOracleType('VARCHAR2', 1), ordinalPosition: 0,
        _qualifiedNames: ['DUMMY', 'DUAL.DUMMY', ...(dualAlias ? [`${dualAlias}.DUMMY`] : [])],
      }] as unknown as StorageColMeta[];
      const value = item.expr.type === 'Identifier' && item.expr.name.toUpperCase() === 'DUMMY' ? 'X' : this.projectExpression(item.expr, dualRow, dualColumns);
      const dataType = isDummy && !item.alias ? parseOracleType('VARCHAR2', 1) : this.selectItemType(item.expr, dualColumns);
      columns.push({ name: colName, dataType });
      row.push(value);
    }

    return queryResult(columns, stmt.fetch ? this.applyFetchClause([row], stmt.fetch) : [row]);
  }

  private toleratesBrokenSource = false;
  private brokenSource: unknown;

  private sourceUntilFailure<T>(tolerates: boolean, resolve: () => T): { fromResult: T; brokenSource: unknown } {
    const outer = { tolerates: this.toleratesBrokenSource, broken: this.brokenSource };
    this.toleratesBrokenSource = tolerates;
    this.brokenSource = undefined;
    try {
      return { fromResult: resolve(), brokenSource: this.brokenSource };
    } finally {
      this.toleratesBrokenSource = outer.tolerates;
      this.brokenSource = outer.broken;
    }
  }

  private inlineViewRows(query: SelectStatement): ResultSet {
    const tolerates = this.toleratesBrokenSource;
    try {
      return this.selectAsRowSource(query);
    } catch (failure) {
      const fetched = rowsBeforeFailure(failure);
      if (!tolerates || fetched === undefined) throw failure;
      this.brokenSource = failure;
      return fetched.result;
    }
  }

  private deliversWhileReading(stmt: SelectStatement, columns: readonly StorageColMeta[]): boolean {
    return stmt.distinct !== true && !stmt.orderBy?.length && !stmt.groupBy && !stmt.having && !stmt.forUpdate
      && !this.selectHasAggregates(stmt.columns) && !this.selectHasWindow(stmt.columns)
      && !columns.some(column => (column as RedactableColumn)._policed !== undefined || (column as RedactableColumn)._redaction !== undefined || (column as RedactableColumn)._computedFromPoliced !== undefined);
  }

  private *selectFromTableSteps(source: SelectStatement, defersRedaction: boolean): Generator<void, ResultSet, void> {
    const stmt = withOuterJoins(source, { sqlText: this._lastSqlText, columnNames: reference => (reference.type === 'TableRef' || reference.type === 'SubqueryTableRef' ? this.relationColumnNames(reference) : null) });
    if (!stmt.from || stmt.from.length === 0) {
      return this.executeSelectFromDual(stmt);
    }

    this.prepareSelectColumnScope(stmt);

    // ── Step 1: Build combined row set (FROM + JOINs) ──────────────
    if (stmt.forUpdate !== undefined) this.refuseExternalSourceForUpdate(stmt.from);
    const readsInlineView = this.deliversWhileReading(stmt, []) && !stmt.connectBy && stmt.from.length === 1 && !stmt.joins?.length && ((stmt.from[0].type === 'SubqueryTableRef' && stmt.from[0].pivot === undefined) || stmt.from[0].type === 'TableRef');
    const { fromResult, brokenSource } = this.sourceUntilFailure(readsInlineView, () => this.resolveFromClause(stmt));
    let rows = fromResult.rows;
    const columns = fromResult.columns;
    this.rejectNonNumericOperands(stmt, [stmt.columns.map(item => item.expr), stmt.where, stmt.groupBy, stmt.having, stmt.orderBy], columns);

    const violation = xmlOperandViolation(stmt, columns, expression => this.typeOfExpression(expression, columns));
    if (violation !== null) throw this.positionedFailure(violation.offset, violation.message);

    let indexed = false;
    if (stmt.where && stmt.from!.length === 1 && (!stmt.joins || stmt.joins.length === 0)) {
      const narrowed = this.tryIndexAccessPath(stmt.from![0], stmt.where, rows);
      if (narrowed) {
        rows = narrowed.positions.map(position => narrowed.source[position]);
        indexed = true;
      }
    }
    this.requireReadableTables(stmt, indexed ? rows : null);
    this.noteTableAccesses(stmt, indexed ? rows.length : null);
    if (rows.length === 0 && columns.length > 0) {
      const probed: Expression[] = [];
      if (stmt.where) probed.push(stmt.where);
      for (const ob of stmt.orderBy ?? []) probed.push(this.withAliasesResolved(ob.expr, stmt.columns));
      this.assertIdentifiersResolve(probed, columns);
    }

    // ── Step 2: WHERE filter ───────────────────────────────────────
    const delivers = this.deliversWhileReading(stmt, columns);
    let interrupted: unknown;
    let satisfied = false;
    if (stmt.where && !stmt.connectBy) {
      const filtered: StorageRow[] = [];
      const wanted = delivers ? rownumBound(stmt.where) : Infinity;
      satisfied = wanted <= 0;
      for (let scanned = 0; scanned < rows.length; scanned++) {
        if ((scanned & 255) === 255 && this.sliceSpent()) yield;
        const row = rows[scanned];
        this._currentRowNum = filtered.length + 1;
        try {
          if (this.evaluateCondition(stmt.where!, row, columns)) filtered.push(row);
          if (filtered.length >= wanted) {
            satisfied = true;
            break;
          }
        } catch (failure) {
          if (!delivers || filtered.length === 0) throw failure;
          interrupted = failure;
          break;
        }
      }
      rows = filtered;
    }

    // ── Step 2a: FOR UPDATE row-level locking (single table) ───────
    if (stmt.forUpdate && stmt.from!.length === 1 && stmt.from![0].type === 'TableRef'
        && (!stmt.joins || stmt.joins.length === 0)) {
      const locked = this.lockForUpdateRows(stmt.from![0], rows, stmt.forUpdate);
      if (locked === null) {
        yield;
        return yield* this.selectSteps(stmt);
      }
      rows = locked;
    }

    // ── Step 2b: CONNECT BY (hierarchical query) ─────────────────
    if (stmt.connectBy) {
      this.rejectWindowsIn(stmt.connectBy);
      if (!stmt.connectBy.noCycle) {
        const cycleReference = this.findIdentifierNamed([stmt.columns.map(item => item.expr), stmt.where, stmt.orderBy?.map(item => item.expr)], 'CONNECT_BY_ISCYCLE');
        if (cycleReference !== null) throw oracleFailure(ORACLE_ERRORS.ORA_30930);
      }
      if (stmt.orderSiblings) this.rejectPseudocolumnsInSiblingsOrder(stmt);
      rows = yield* this.connectBySteps(rows.map(row => [...row]), columns, stmt.connectBy, stmt.orderSiblings ? stmt.orderBy : undefined);
      if (stmt.where) rows = rows.filter(row => this.evaluateCondition(stmt.where!, row, columns));
    }

    // ── Step 3: GROUP BY + aggregation ─────────────────────────────
    this.validateWindowSpecifications(stmt);
    const hasAggregates = this.selectHasAggregates(stmt.columns);
    if (stmt.groupBy || hasAggregates || stmt.having) {
      if (stmt.forUpdate) throw new OracleError(1786, 'FOR UPDATE cannot be used with aggregate function');
      // ORA-00979: validate that non-aggregate SELECT items are in GROUP BY
      const nested = this.whileProjecting(() => this.nestedAggregateResult(rows, columns, stmt));
      if (nested !== null) return this.policed(nested, stmt, columns, defersRedaction);
      this.validateGroupByExpressions(stmt, columns);
      const grouped = this.performGroupBy(rows, columns, stmt);
      // HAVING filter on groups
      if (stmt.having) {
        const filteredGroups: GroupBucket[] = [];
        for (const group of grouped) {
          this.nulledGroupingKeys = group.nulled ?? null;
          const keep = this.evaluateConditionAggregate(stmt.having, group.rows, columns);
          this.nulledGroupingKeys = null;
          if (keep) filteredGroups.push(group);
        }
        return this.policed(this.projectGroupedRows(filteredGroups, columns, stmt), stmt, columns, defersRedaction);
      }
      return this.policed(this.projectGroupedRows(grouped, columns, stmt), stmt, columns, defersRedaction);
    }

    // ── Step 4: SELECT columns (with window function support) ─────
    const selectCols = this.expandSelectItems(stmt.columns, columns);
    const redactionAt = (index: number): RedactionColumn | undefined => (index < 0 ? undefined : (columns[index] as RedactableColumn | undefined)?._redaction);
    const defers = defersRedaction && !stmt.distinct;
    const resultColumns: ColumnMeta[] = selectCols.map(col => ({ name: col.alias || col.name, dataType: col.dataType, ...(defers && redactionAt(col.colIndex) !== undefined ? { _redaction: redactionAt(col.colIndex) } : {}) }));

    // Check for window functions
    const windowColIndices: number[] = [];
    for (let i = 0; i < stmt.columns.length; i++) {
      if (stmt.columns[i].expr.type === 'FunctionCall' && (stmt.columns[i].expr as Expression & { over?: unknown }).over) {
        windowColIndices.push(i);
      }
    }

    const nestedWindows = this.nestedWindowCalls(stmt.columns);
    const nestedValues: Row[] = nestedWindows.length === 0 ? [] : rows.map(() => new Array(nestedWindows.length).fill(null));
    if (nestedWindows.length > 0) {
      this.whileProjecting(() => this.evaluateWindowFunctions(nestedValues, rows, columns, nestedWindows.map(call => ({ expr: call }) as SelectItem), nestedWindows.map((_, index) => index)));
    }

    if (interrupted === undefined && !satisfied) interrupted = brokenSource;
    const lastWanted = delivers && stmt.fetch?.count !== undefined && !stmt.fetch.percent ? this.fetchBounds(stmt.fetch, 0).end : Infinity;
    if (rows.length >= lastWanted) {
      rows = rows.slice(0, lastWanted);
      interrupted = undefined;
    }

    let resultRows: Row[] = [];
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      if ((rowIndex & 255) === 255 && this.sliceSpent()) yield;
      const row = rows[rowIndex];
      this._currentRowNum = rowIndex + 1;
      try {
        resultRows.push(this.whileProjecting(() => selectCols.map(col => {
          if (col.colIndex >= 0) return defers ? row[col.colIndex] : this.presented(row[col.colIndex], columns[col.colIndex]);
          if (col.expr) {
            // Skip window function evaluation here — handled below
            if (col.expr.type === 'FunctionCall' && (col.expr as FunctionCallExpr).over) return null;
            if (nestedWindows.length > 0) return this.projectExpression(this.withWindowValues(col.expr, nestedWindows, nestedValues[rowIndex], columns), row, columns);
            return this.projectExpression(col.expr, row, columns);
          }
          return null;
        })));
      } catch (failure) {
        interrupted = failure;
        break;
      }
    }
    if (interrupted !== undefined) {
      noteRowsBeforeFailure(interrupted, delivers ? { query: stmt.columns, result: queryResult(resultColumns, resultRows) } : undefined);
      throw interrupted;
    }

    // ── Step 4b: Evaluate window functions ────────────────────────
    if (windowColIndices.length > 0) {
      this.whileProjecting(() => this.evaluateWindowFunctions(resultRows, rows, columns, stmt.columns, windowColIndices));
      if (!stmt.orderBy?.length) resultRows = this.inFirstWindowOrder(resultRows, rows, columns, (stmt.columns[windowColIndices[0]].expr as FunctionCallExpr).over!);
    }

    // ── Step 5: DISTINCT ───────────────────────────────────────────
    if (stmt.distinct) {
      resultRows = this.withoutDuplicates(resultRows);
    }

    // ── Step 6: ORDER BY ───────────────────────────────────────────
    if (stmt.orderBy && stmt.orderBy.length > 0 && !stmt.orderSiblings) {
      // ORA-01791: DISTINCT requires ORDER BY expressions to be in SELECT list
      const selectedMetas = resultColumns.map((column, index) => ({ ...column, ordinalPosition: index })) as unknown as StorageColMeta[];
      if (stmt.distinct) {
        for (const ob of stmt.orderBy) {
          const idx = this.resolveOrderByIndex(ob.expr, selectCols, columns);
          if (idx < 0 && !this.readsOnlySelected(ob.expr, selectedMetas)) {
            throw new OracleError(1791, 'not a SELECTed expression');
          }
        }
      }
      const resolved = stmt.orderBy.map(ob => this.resolveOrderByIndex(ob.expr, selectCols, columns));
      const hiddenKeys = stmt.orderBy.map((ob, position) => {
        if (stmt.distinct) return resolved[position] < 0 ? resultRows.map(row => this.evaluateExpression(ob.expr, row, selectedMetas)) : null;
        if (resolved[position] < 0 && this.mentionsAlias(ob.expr, stmt.columns)) {
          const aliases = new Set(stmt.columns.map(item => item.alias?.toUpperCase()));
          const visible = [...selectedMetas, ...columns.map(column => (aliases.has(column.name) ? { ...column, name: '' } : column))];
          return rows.map((source, index) => this.evaluateExpression(ob.expr, [...resultRows[index], ...source], visible));
        }
        if (resolved[position] < 0) return this.orderingValues(ob.expr, rows, columns);
        const selected = selectCols[resolved[position]].colIndex;
        return redactionAt(selected) === undefined ? null : rows.map(source => source[selected]);
      });
      const order = resultRows.map((_, position) => position);
      this.noteSort(order.length);
      const compare = (left: number, right: number): number => {
        for (let position = 0; position < stmt.orderBy!.length; position++) {
          const ob = stmt.orderBy![position];
          const hidden = hiddenKeys[position];
          const cmp = hidden !== null
            ? this.compareWithOrderSpec(hidden[left], hidden[right], ob)
            : resolved[position] >= 0
              ? this.compareWithOrderSpec(resultRows[left][resolved[position]], resultRows[right][resolved[position]], ob)
              : 0;
          if (cmp !== 0) return cmp;
        }
        return 0;
      };
      order.sort(compare);
      const kept = stmt.fetch ? this.applyFetchClause(order, stmt.fetch, (last, candidate) => compare(last, candidate) === 0) : order;
      return this.policed(queryResult(resultColumns, kept.map(position => resultRows[position])), stmt, columns, defersRedaction);
    }

    // ── Step 7: FETCH/OFFSET ───────────────────────────────────────
    if (stmt.fetch) resultRows = this.applyFetchClause(resultRows, stmt.fetch);

    return this.policed(queryResult(resultColumns, resultRows), stmt, columns, defersRedaction);
  }

  // ── FROM + JOIN resolution ─────────────────────────────────────

  private fetchBounds(fetch: NonNullable<SelectStatement['fetch']>, available: number): { offset: number; end: number } {
    const offset = fetch.offset ? Math.max(0, Number(this.evaluateExpression(fetch.offset, [], []))) : 0;
    if (!fetch.count) return { offset, end: Infinity };
    const requested = Number(this.evaluateExpression(fetch.count, [], []));
    return { offset, end: offset + (fetch.percent ? Math.ceil(available * Math.max(0, Math.min(100, requested)) / 100) : Math.max(0, requested)) };
  }

  private applyFetchClause<T>(rows: T[], fetch: NonNullable<SelectStatement['fetch']>, tied?: (last: T, candidate: T) => boolean): T[] {
    const { offset, end: bound } = this.fetchBounds(fetch, rows.length);
    let end = bound;
    if (fetch.withTies === true && tied !== undefined && end > offset) while (end < rows.length && tied(rows[end - 1], rows[end])) end++;
    return rows.slice(offset, end);
  }

  private withoutDuplicates(rows: Row[]): Row[] {
    const seen = new Set<string>();
    return rows.filter(row => {
      const key = this.collatedKey(row);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private resolveFromClause(stmt: SelectStatement): { rows: StorageRow[]; columns: StorageColMeta[] } {
    const firstRef = stmt.from![0];
    let { rows, columns } = this.loadTableReference(firstRef);

    // Handle additional FROM references (comma-separated → implicit CROSS JOIN)
    for (let i = 1; i < stmt.from!.length; i++) {
      const crossJoin = {
        joinType: 'CROSS',
        table: stmt.from![i],
      };
      const reference = stmt.from![i];
      if ((reference.type === 'XmlTableRef' || reference.type === 'TableFunctionRef') && reference.optional === true) crossJoin.joinType = 'LEFT';
      if (isComputedTable(reference)) {
        const applied = this.applyComputedTable(rows, columns, reference, crossJoin as unknown as import('../engine/parser/ASTNode').JoinClause);
        rows = applied.rows;
        columns = applied.columns;
        continue;
      }
      if (reference.type === 'SubqueryTableRef' && reference.lateral === true) {
        const applied = this.applyLateral(rows, columns, reference, crossJoin as unknown as import('../engine/parser/ASTNode').JoinClause);
        rows = applied.rows;
        columns = applied.columns;
        continue;
      }
      const right = this.loadTableReference(stmt.from![i]);
      const result = this.performJoin(rows, columns, right.rows, right.columns, crossJoin as unknown as import('../engine/parser/ASTNode').JoinClause);
      rows = result.rows;
      columns = result.columns;
    }

    // Process JOINs
    if (stmt.joins) {
      for (const join of stmt.joins) {
        if (isComputedTable(join.table)) {
          const applied = this.applyComputedTable(rows, columns, join.table, join);
          rows = applied.rows;
          columns = applied.columns;
          continue;
        }
        if (join.table.type === 'SubqueryTableRef' && join.table.lateral === true) {
          const applied = this.applyLateral(rows, columns, join.table, join);
          rows = applied.rows;
          columns = applied.columns;
          continue;
        }
        const right = this.loadTableReference(join.table);
        this.requireSharedColumns(stmt, join, columns, right.columns);
        const result = this.performJoin(rows, columns, right.rows, right.columns, join);
        rows = result.rows;
        columns = result.columns;
      }
    }

    return { rows, columns };
  }

  private indexedRowSet(
    ref: import('../engine/parser/ASTNode').TableRef, schema: string, tableName: string, where: Expression | undefined,
  ): (RowCandidates & { readonly rows: ReadonlySet<StorageRow> }) | null {
    if (where === undefined) return null;
    const candidates = this.tryIndexAccessPath({ ...ref, schema, name: tableName }, where, this.storage.getRows(schema, tableName));
    return candidates === null ? null : { ...candidates, rows: new Set(candidates.positions.map(position => candidates.source[position])) };
  }

  private requireOwnRowids(schema: string, tableName: string, tableOffset: number, where: Expression): void {
    if (where.type !== 'BinaryExpr') return;
    if (where.operator.toUpperCase() === 'AND') { this.requireOwnRowids(schema, tableName, tableOffset, where.left); this.requireOwnRowids(schema, tableName, tableOffset, where.right); return; }
    if (where.operator !== '=') return;
    const isRowid = (side: Expression): side is IdentifierExpr => side.type === 'Identifier' && side.name.toUpperCase() === 'ROWID';
    const [rowid, sought] = isRowid(where.left) ? [where.left, where.right] : [where.right, where.left];
    if (!isRowid(rowid)) return;
    const packageValue = sought.type === 'Identifier' && sought.table !== undefined && this.isStoredFunctionName(`${sought.table}.${sought.name}`);
    if (sought.type !== 'Literal' && !packageValue) return;
    const value = this.evaluateExpression(sought, [], []);
    if (value === null) return;
    const text = String(value);
    if (!/^[A-Za-z0-9+/]{18}$/.test(text)) {
      if (rowidFormat(text) === null) throw this.positionedFailure(sought.position.offset, ORACLE_ERRORS.ORA_01410);
      return;
    }
    if (decodeRowid(text)?.objectId !== (this.catalog as OracleCatalog).objectIdOf(schema, tableName)) throw this.positionedFailure(tableOffset, ORACLE_ERRORS.ORA_01410);
  }

  private tryIndexAccessPath(
    ref: import('../engine/parser/ASTNode').TableReference,
    where: Expression,
    loadedRows: StorageRow[],
  ): RowCandidates | null {
    if (ref.type !== 'TableRef' || ref.dbLink || ref.asOf || ref.versions || ref.partition || ref.partitionFor || ref.subpartition) return null;
    const schema = this.resolveSchema(ref.schema);
    const tableName = ref.name.toUpperCase();
    if (!this.storage.tableExists(schema, tableName)) return null;
    if (this.rowidWanted) this.requireOwnRowids(schema, tableName, ref.position.offset, where);
    if (loadedRows !== this.storage.getRows(schema, tableName)) return null;
    const meta = this.storage.getTableMeta(schema, tableName);
    if (!meta) return null;
    const alias = ref.alias?.toUpperCase();

    const qualifierMatches = (id: IdentifierExpr): boolean => {
      if (id.schema && id.schema.toUpperCase() !== schema) return false;
      if (id.table) {
        const qualifier = id.table.toUpperCase();
        if (qualifier !== tableName && qualifier !== alias) return false;
      }
      return true;
    };
    const equalities = new Map<number, CellValue>();
    const collect = (expr: Expression): void => {
      if (expr.type === 'ParenExpr') { collect(expr.expr); return; }
      if (expr.type !== 'BinaryExpr') return;
      if (expr.operator.toUpperCase() === 'AND') { collect(expr.left); collect(expr.right); return; }
      if (expr.operator !== '=') return;
      let id: IdentifierExpr | null = null;
      let constant: Expression | null = null;
      if (expr.left.type === 'Identifier' && isConstantOperand(expr.right)) { id = expr.left; constant = expr.right; }
      else if (expr.right.type === 'Identifier' && isConstantOperand(expr.left)) { id = expr.right; constant = expr.left; }
      if (!id || !constant || !qualifierMatches(id)) return;
      const ordinal = meta.columns.findIndex(c => c.name.toUpperCase() === id!.name.toUpperCase());
      if (ordinal < 0 || equalities.has(ordinal)) return;
      const probe = this.evaluateExpression(constant, [], []) as CellValue;
      if (probe !== null && (meta.columns[ordinal].dataType.baseType === 'NUMERIC') !== (typeof probe === 'number')) return;
      equalities.set(ordinal, probe);
    };
    collect(where);
    if (equalities.size === 0) return null;

    const indexes = this.storage.getIndexes(schema, tableName)
      .filter(ix => !ix.expressions?.some(e => e != null) && ix.unusable !== true && ix.visible !== false)
      .sort((a, b) => Number(b.unique) - Number(a.unique));
    for (const ix of indexes) {
      const ordinals = ix.columns.map(cn => meta.columns.findIndex(c => c.name.toUpperCase() === cn.toUpperCase()));
      if (ordinals.some(o => o < 0 || !equalities.has(o))) continue;
      const values = ordinals.map(o => equalities.get(o)!);
      if (values.some(v => v === null)) continue;
      const candidates = this.storage.findCandidatesByKey(schema, tableName, ordinals, values);
      if (candidates) { this.indexProbedLast = ix.name; return candidates; }
    }
    return null;
  }

  /**
   * TM lock for ordinary DML, taken before the statement touches storage
   * (previously only acquired after the fact, reactively, off the
   * oracle.dml.executed event — see LockActor). A real conflicting table
   * lock now denies the statement outright instead of writing through
   * regardless; see LockManager.acquireDmlLock.
   */
  private acquireDmlTableLock(ref: import('../engine/parser/ASTNode').TableRef): void {
    const schema = this.resolveSchema(ref.schema);
    const table = ref.name.toUpperCase();
    if (!this.storage.getTableMeta(schema, table)) return;
    const sessionId = this._sessionId || '0';
    const sid = parseInt(sessionId, 10) || 0;
    this.instance.lockManager.acquireDmlLock({ sessionId, sid, schema, table, txId: sid });
  }

  /**
   * Acquire row-level TX locks for a `… FOR UPDATE` over a single table.
   * SKIP LOCKED drops a conflicting row from the result; NOWAIT, WAIT n,
   * and a plain FOR UPDATE all deny immediately instead of blocking real
   * Oracle would wait indefinitely (plain) or up to n seconds (WAIT n)
   * for the holder to commit/rollback, but this simulator's execution
   * engine is synchronous and cannot suspend a statement mid-flight, so
   * denying is the honest simplification over silently granting a lock
   * two sessions would both believe they hold. Rows are keyed by primary
   * key when present, else by full content. Self re-locks are fine.
   */
  private rowKeyOf(meta: TableMeta): (row: StorageRow) => string {
    const pk = meta.constraints.find(c => c.type === 'PRIMARY_KEY');
    const pkIdx = pk?.columns.map(cn => meta.columns.findIndex(c => c.name === cn.toUpperCase())) ?? null;
    return row => (pkIdx ? pkIdx.map(i => (i >= 0 ? String(row[i]) : '')).join(String.fromCharCode(1)) : JSON.stringify(row));
  }

  private rowsHeldElsewhere(schema: string, table: string, meta: TableMeta): RowsHeldElsewhere | null {
    const lm = this.instance.lockManager;
    const sessionId = this._sessionId || '0';
    const writers = this.txn.otherWritersOf(schema, table);
    const locked = lm.hasRowLocksOfOthers(sessionId, schema, table);
    if (writers.length === 0 && !locked) return null;
    const rows = this.storage.getRows(schema, table);
    numberStoredRows(meta, rows);
    const committed = this.txn.visibleRows(schema, table) ?? rows;
    const stored = new Map(rows.map(row => [serialOf(row), row]));
    const committedBySerial = new Map(committed.map(row => [serialOf(row), row]));
    const holders = new Map<string, string>();
    const writerOf = (signature: string): string => (writers.find(writer => writer.undoRecordsFor(schema, table)
      .some(record => record.kind !== 'insert' && rowSignature(record.kind === 'update' ? record.before : record.row) === signature)) ?? writers[0]).sessionId;
    for (const row of writers.length === 0 ? [] : committed) {
      const present = stored.get(serialOf(row));
      const signature = rowSignature(row);
      if (present === undefined || rowSignature(present) !== signature) holders.set(signature, writerOf(signature));
    }
    const keyOf = this.rowKeyOf(meta);
    return {
      committed,
      holderOf: row => {
        const byLock = locked ? lm.rowLockHolder(schema, table, keyOf(row)) : undefined;
        return byLock !== undefined && byLock !== sessionId ? byLock : holders.get(rowSignature(row));
      },
      changedElsewhere: row => {
        const before = committedBySerial.get(serialOf(row));
        return before === undefined || (before !== row && rowSignature(before) !== rowSignature(row));
      },
    };
  }

  private waitForRowOf(holder: string, schema: string, table: string, at: number): void {
    if (this.sliceUntil === Infinity) throw this.positionedFailure(at, ORACLE_ERRORS.ORA_00054);
    const sessionId = this._sessionId || '0';
    try {
      this.instance.lockManager.waitForRow({ sessionId, sid: parseInt(sessionId, 10) || 0, holder, schema, table });
    } catch (failure) {
      if (failure instanceof DeadlockError) throw this.positionedFailure(at, ORACLE_ERRORS.ORA_00060);
      throw failure;
    }
  }

  private waitedForRow(
    held: RowsHeldElsewhere | null, schema: string, table: string, at: number, targeted: (row: StorageRow) => boolean, retry: () => ResultSet,
  ): ResultSet | null {
    const holder = held?.committed.map(row => ({ row, holder: held.holderOf(row) }))
      .find(candidate => candidate.holder !== undefined && targeted(candidate.row))?.holder;
    if (holder === undefined) {
      this.instance.lockManager.endRowWait(this._sessionId || '0');
      return null;
    }
    if (holder === (this._sessionId || '0')) throw oracleFailure(ORACLE_ERRORS.ORA_00060);
    this.waitForRowOf(holder, schema, table, at);
    return { ...this.suspended(retry), waiting: true };
  }

  private refuseRowOfPausedStatement(schema: string, table: string, targeted: (row: StorageRow) => boolean): void {
    if (this.mutatingTables.rowsOfPausedStatements(schema, table).some(targeted)) throw oracleFailure(ORACLE_ERRORS.ORA_00060);
  }

  private offsetOfTableName(ref: import('../engine/parser/ASTNode').TableRef): number {
    return ref.position.offset + (ref.schema === undefined ? 0 : ref.schema.length + 1);
  }

  private lockForUpdateRows(
    ref: import('../engine/parser/ASTNode').TableRef,
    rows: StorageRow[],
    forUpdate: NonNullable<SelectStatement['forUpdate']>,
  ): StorageRow[] {
    const schema = this.resolveSchema(ref.schema);
    const table = ref.name.toUpperCase();
    const meta = this.storage.getTableMeta(schema, table);
    if (!meta) return rows;
    for (const column of forUpdate.columns ?? []) {
      const bare = column.split('.').pop()!.toUpperCase();
      if (!meta.columns.some(candidate => candidate.name.toUpperCase() === bare)) throw oracleFailure(ORACLE_ERRORS.ORA_00904, bare);
    }
    const sessionId = this._sessionId || '0';
    const lm = this.instance.lockManager;
    const keyOf = this.rowKeyOf(meta);
    const held = this.rowsHeldElsewhere(schema, table, meta);

    const out: StorageRow[] = [];
    for (const row of rows) {
      const key = keyOf(row);
      const holder = held?.holderOf(row);
      if (holder !== undefined) {
        if (forUpdate.wait === 'SKIP_LOCKED') continue;
        if (forUpdate.wait === undefined && this.sliceUntil !== Infinity) {
          this.waitForRowOf(holder, schema, table, this.offsetOfTableName(ref));
          return null;
        }
        throw this.positionedFailure(this.offsetOfTableName(ref), typeof forUpdate.wait === 'number' ? ORACLE_ERRORS.ORA_30006 : ORACLE_ERRORS.ORA_00054);
      }
      // FOR UPDATE opens a transaction; COMMIT/ROLLBACK is what releases
      // the row locks (via the transaction.* events the lock actor hears).
      this.txn.begin();
      lm.acquireRowLock(sessionId, schema, table, key);
      out.push(row);
    }
    lm.endRowWait(sessionId);
    return out;
  }

  /**
   * Narrows a row source to what the object's VPD policies allow.
   *
   * Applied where the base table's rows are read, so a policy reaches
   * joins, subqueries and view bodies alike, and — as in real Oracle —
   * filters the base rows before any join rather than the join product.
   */
  private applyRlsPredicate(
    schema: string, tableName: string, operation: RlsOperation,
    rows: StorageRow[], columns: StorageColMeta[], referenced?: ReferencedColumns,
  ): StorageRow[] {
    const predicate = resolveRlsPredicate(
      this.rlsHost, schema, tableName, operation, referenced);
    if (!predicate) return rows;
    return rows.filter(row => this.evaluateCondition(predicate, row, columns));
  }

  private maskRlsColumns(schema: string, tableName: string, rows: StorageRow[], columns: StorageColMeta[], referenced?: ReferencedColumns): StorageRow[] {
    const masks = resolveRlsColumnMasks(this.rlsHost, schema, tableName, referenced)
      .map(({ predicate, columns: hidden }) => ({ predicate, hidden: columns.flatMap((column, index) => (hidden.includes(column.name.toUpperCase()) ? [index] : [])) }));
    if (masks.length === 0) return rows;
    return rows.map((row) => {
      const blanked = new Set(masks.filter(({ predicate }) => !this.evaluateCondition(predicate, row, columns)).flatMap(({ hidden }) => hidden));
      return blanked.size === 0 ? row : row.map((cell, index) => (blanked.has(index) ? null : cell)) as StorageRow;
    });
  }

  /**
   * A row test for the policies guarding a write, or `null` when none
   * apply. `UPDATE`/`DELETE` use it on the rows they would touch; with
   * `withCheckOption` it instead tests the row about to be written.
   */
  private rlsRowGuard(
    schema: string, tableName: string, operation: RlsOperation,
    columns: StorageColMeta[], withCheckOption = false,
  ): ((row: StorageRow) => boolean) | null {
    const predicate = resolveRlsPredicate(
      this.rlsHost, schema, tableName, operation, undefined, withCheckOption);
    if (!predicate) return null;
    return (row: StorageRow) => this.evaluateCondition(predicate, row, columns);
  }

  private readonly rlsHost: RlsHost = {
    policies: () => (this.catalog as OracleCatalog).getRlsPolicies() as readonly RlsPolicyRecord[],
    currentUser: () => this.context.currentUser,
    isExempt: (user) => {
      const engine = (this.catalog as OracleCatalog).getSecurityEngine();
      if (!engine) return false;
      const session = this.context.session as
        { getEnabledRoles?: () => ReadonlySet<string> | null } | undefined;
      return engine.privileges.hasSystemPrivilege(
        user, 'EXEMPT ACCESS POLICY', session?.getEnabledRoles?.() ?? null);
    },
    callFunction: (name, args) =>
      this.commandHost
        ? this.callFromSql(name, args)
        : { handled: false, value: null },
  };

  /**
   * Which columns of each FROM table the statement reads, keyed by the
   * table reference that named them. Two questions need this answer —
   * column privileges and a policy's `sec_relevant_cols` — and computing
   * it twice would let them drift apart. Keyed by AST node identity, so
   * nested statements never collide and nothing needs clearing.
   */
  private readonly selectColumnScope =
    new WeakMap<import('../engine/parser/ASTNode').TableRef, ReadonlySet<string>>();

  /**
   * Records the read scope of each FROM table, and refuses a SELECT that
   * reads a column the session was never granted.
   *
   * The usage walk runs only for a table where the answer changes
   * something — a column restriction to enforce, or a policy scoped to
   * particular columns. Every ordinary case costs two lookups.
   *
   * A bare column name is attributed to any FROM table that carries it.
   * A name carried by two of them would be ORA-00918 in real Oracle, so
   * the attribution is unambiguous wherever the query is legal at all.
   * Views and dictionary sources have no storage metadata to enumerate
   * and are left to the object-level check.
   */
  private prepareSelectColumnScope(stmt: SelectStatement): void {
    const refs: import('../engine/parser/ASTNode').TableRef[] = [];
    for (const ref of stmt.from ?? []) if (ref.type === 'TableRef') refs.push(ref);
    for (const join of stmt.joins ?? []) if (join.table.type === 'TableRef') refs.push(join.table);

    let usage: SelectColumnUsage | null = null;
    for (const ref of refs) {
      const { schema, name: tableName } = this.resolveTableTarget(ref.schema, ref.name);
      this.nestedTables.refuseDirectAccess(this.storage.getTableMeta(schema, tableName), ref.position.offset);
      const granted = this.privileges.columnRestriction(schema, tableName, 'SELECT');
      const meta = this.storage.getTableMeta(schema, tableName);
      if (granted === null && !this.hasColumnScopedPolicy(schema, tableName) && meta?.encryptionKey === undefined) continue;
      if (!meta) continue;

      usage ??= collectSelectColumnUsage(stmt);
      const touched = this.touchedColumns(usage, ref, tableName, meta);
      this.selectColumnScope.set(ref, touched);
      if (granted !== null) {
        this.privileges.requireColumnAccess(schema, tableName, 'SELECT', touched);
      }
    }
  }

  private touchedColumns(usage: SelectColumnUsage, ref: import('../engine/parser/ASTNode').TableRef, tableName: string, meta: TableMeta): Set<string> {
    const tableColumns = meta.columns.map(c => c.name.toUpperCase());
    const qualifiers = new Set<string>([tableName]);
    if (ref.alias) qualifiers.add(ref.alias.toUpperCase());

    const touched = new Set<string>();
    for (const [qualifier, cols] of usage.qualified) {
      if (qualifiers.has(qualifier)) for (const col of cols) touched.add(col);
    }
    for (const col of usage.unqualified) {
      if (tableColumns.includes(col)) touched.add(col);
    }
    for (const star of usage.stars) {
      if (star === BARE_STAR || qualifiers.has(star)) {
        for (const col of tableColumns) touched.add(col);
      }
    }
    return touched;
  }

  /** True when some policy on the object only arms for certain columns. */
  private hasColumnScopedPolicy(schema: string, tableName: string): boolean {
    return (this.catalog as OracleCatalog).getRlsPolicies().some(p =>
      p.enabled && p.secRelevantCols.length > 0
      && p.objectOwner === schema && p.objectName === tableName);
  }

  private loadTableReference(ref: import('../engine/parser/ASTNode').TableReference): { rows: StorageRow[]; columns: StorageColMeta[] } {
    if (isComputedTable(ref)) return this.computedTableFor(ref, [], []);
    if (ref.type === 'TableRef') {
      const loaded = this.loadTable(ref);
      return ref.pivot ? applyPivot(loaded, ref.pivot, (ref.alias ?? ref.name).toUpperCase(), name => this.offsetOfWord(name, Math.max(0, this._lastSqlText.search(/\bunpivot\b/i)))) as typeof loaded : loaded;
    }
    // SubqueryTableRef — inline view
    const result = this.inlineViewRows(ref.query);
    const alias = ref.alias?.toUpperCase() || 'SUBQUERY';
    const columns: StorageColMeta[] = result.columns.map((c: ColumnMeta, i: number) => ({
      name: c.name,
      dataType: c.dataType || 'VARCHAR2',
      ordinalPosition: i,
      _qualifiedNames: [c.name, `${alias}.${c.name}`],
      ...this.redactionOfResult(c),
    } as unknown as StorageColMeta & { _qualifiedNames: string[] }));
    const rows: StorageRow[] = result.rows.map((r: Row) => [...r]);
    return ref.pivot ? applyPivot({ rows, columns }, ref.pivot, alias, name => this.offsetOfWord(name, Math.max(0, this._lastSqlText.search(/\bunpivot\b/i)))) as { rows: StorageRow[]; columns: StorageColMeta[] } : { rows, columns };
  }

  private collectionShapeOf(source: Expression, columns: StorageColMeta[]): CollectionShape | undefined {
    const shapeNamed = (name: string | undefined): CollectionShape | undefined =>
      (name === undefined ? undefined : shapeOfCollection(this.instance.types, name, this.context.currentSchema));
    if (source.type === 'CastExpr') return shapeNamed(source.targetType.written ?? source.targetType.name);
    if (source.type === 'FunctionCall') {
      const name = source.schema === undefined ? source.name : `${source.schema}.${source.name}`;
      return shapeNamed(name) ?? shapeNamed(this.commandHost?.collectionTypeReturnedBy(this, name));
    }
    for (const scope of [columns, ...[...this.outerColumnScopes].reverse()]) {
      const user = this.objectTypeOf(source, scope);
      if (user !== undefined) return shapeNamed(`${user.type.owner}.${user.type.typeName}`);
    }
    return shapeNamed(this.typeOfExpression(source, columns)?.name);
  }

  private suppliedCollectionShape(qualified: readonly string[]): CollectionShape | undefined {
    const supplied = qualified.length === 1 || (qualified.length === 2 && qualified[0] === 'SYS');
    const element = supplied ? ODCI_COLLECTION_TYPES[qualified[qualified.length - 1]] : undefined;
    return element === undefined ? undefined : { element };
  }

  private elementColumnsFor(shape: CollectionShape, alias: string | undefined): StorageColMeta[] {
    const qualifier = alias?.toUpperCase();
    return elementColumns(shape).map(({ name, dataType }, index) => ({
      name, dataType, ordinalPosition: index,
      _qualifiedNames: qualifier === undefined ? [name] : [name, `${qualifier}.${name}`],
      ...(shape.object === undefined ? {} : { _elementOf: { alias: qualifier, object: shape.object } }),
    } as unknown as StorageColMeta));
  }

  private elementObjectOf(column: StorageColMeta): { alias?: string; object: NonNullable<CollectionShape['object']> } | undefined {
    return (column as { _elementOf?: { alias?: string; object: NonNullable<CollectionShape['object']> } })._elementOf;
  }

  private namesElementObject(expr: Expression, columns: StorageColMeta[]): boolean {
    return expr.type === 'Identifier' && expr.name === 'COLUMN_VALUE' && expr.table !== undefined
      && columns.some(column => this.elementObjectOf(column)?.alias === expr.table!.toUpperCase());
  }

  private attributeOfColumn(expr: IdentifierExpr, columns: StorageColMeta[]): AttributeExpr | null {
    if (expr.table === undefined) return null;
    if (columns.length > 0 && !('_qualifiedNames' in columns[0])) {
      const rooted = this.rootedAt(columns, expr) as Expression;
      return rooted.type === 'AttributeExpr' ? rooted : null;
    }
    if (expr.schema === undefined) return null;
    const holder: IdentifierExpr = { type: 'Identifier', position: expr.position, table: expr.schema, name: expr.table };
    const at = this.resolveColumnIndex(holder, columns);
    return at < 0 || (columns[at] as { unaliased?: boolean }).unaliased === true ? null : { type: 'AttributeExpr', position: expr.position, expr: holder, attribute: expr.name.toUpperCase() };
  }

  private unknownAttribute(expr: AttributeExpr): OracleError {
    const path = this.fullPath(expr);
    return path === null ? oracleFailureAt(expr.position.offset, ORACLE_ERRORS.ORA_00904_UNNAMED) : this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_00904, path.join('"."'));
  }

  private fullPath(expr: Expression): string[] | null {
    if (expr.type === 'Identifier') return [expr.schema, expr.table, expr.name].filter((part): part is string => part !== undefined).map(part => part.toUpperCase());
    const holder = expr.type === 'AttributeExpr' ? this.fullPath(expr.expr) : null;
    return holder === null ? null : [...holder, (expr as AttributeExpr).attribute];
  }

  private objectTypeOf(expr: Expression, columns: StorageColMeta[]): UserType | undefined {
    if (expr.type === 'Identifier') {
      const attribute = this.attributeOfColumn(expr, columns);
      if (attribute !== null) return this.objectTypeOf(attribute, columns);
      const at = this.resolveColumnIndex(expr, columns);
      return at < 0 ? undefined : this.userTypeOfColumn(columns[at]);
    }
    if (expr.type === 'FunctionCall') return findUserType(this.instance.types, expr.schema === undefined ? expr.name : `${expr.schema}.${expr.name}`, this.context.currentSchema);
    if (expr.type !== 'AttributeExpr') return undefined;
    const attribute = this.attributeDeclared(expr, columns);
    return attribute === undefined ? undefined : findUserType(this.instance.types, attribute.typeName, this.context.currentSchema);
  }

  private attributeDeclared(expr: AttributeExpr, columns: StorageColMeta[]): ObjectTypeAttribute | undefined {
    const holder = this.objectTypeOf(expr.expr, columns);
    return holder?.form === 'object' ? holder.type.attributes.find(attribute => attribute.name === expr.attribute) : undefined;
  }

  private objectBehindAlias(written: string, row: StorageRow, columns: StorageColMeta[]): CellValue {
    const alias = written.toUpperCase();
    const at = columns.flatMap((column, index) => (this.elementObjectOf(column)?.alias === alias ? [index] : []));
    return objectOfRow(this.elementObjectOf(columns[at[0]])!.object, at.map(index => row[index]));
  }

  private calledWithoutParentheses(ref: import('../engine/parser/ASTNode').TableFunctionRef, outerColumns: StorageColMeta[]): import('../engine/parser/ASTNode').TableFunctionRef | null {
    const { source } = ref;
    if (source.type !== 'Identifier' || [outerColumns, ...this.outerColumnScopes].some(scope => this.resolveColumnIndex(source, scope) >= 0 || this.attributeOfColumn(source, scope) !== null)) return null;
    const qualifier = [source.schema, source.table].filter((part): part is string => part !== undefined);
    const call: FunctionCallExpr = { type: 'FunctionCall', position: source.position, name: source.name.toUpperCase(), args: [], ...(qualifier.length === 0 ? {} : { schema: qualifier.join('.') }) };
    return { ...ref, source: call, name: [...qualifier, source.name], args: [] };
  }

  private tableFunctionFor(ref: import('../engine/parser/ASTNode').TableFunctionRef, outerRow: StorageRow, outerColumns: StorageColMeta[]): { rows: StorageRow[]; columns: StorageColMeta[] } {
    const call = this.calledWithoutParentheses(ref, outerColumns);
    if (call !== null) return this.tableFunctionFor(call, outerRow, outerColumns);
    const qualified = ref.name.map(part => part.toUpperCase());
    const supplied = this.suppliedCollectionShape(qualified);
    if (supplied !== undefined) {
      return { rows: ref.args.map(arg => [this.evaluateExpression(arg, outerRow, outerColumns)]) as StorageRow[], columns: this.elementColumnsFor(supplied, ref.alias) };
    }
    const declared = this.collectionShapeOf(ref.source, outerColumns);
    if (declared !== undefined && declared.object === undefined && ref.source.type === 'FunctionCall' && findUserType(this.instance.types, qualified.join('.'), this.context.currentSchema) !== undefined) {
      return { rows: ref.args.map(arg => [this.evaluateExpression(arg, outerRow, outerColumns)]) as StorageRow[], columns: this.elementColumnsFor(declared, ref.alias) };
    }
    if (declared !== undefined || ref.source.type !== 'FunctionCall') {
      const collection = asTypeInstance(this.evaluateExpression(ref.source, outerRow, outerColumns));
      const shape = declared ?? (collection === null ? undefined : shapeOfCollection(this.instance.types, `${collection.owner}.${collection.typeName}`, this.context.currentSchema));
      if (shape === undefined) throw this.positionedFailure(ref.source.position.offset, ORACLE_ERRORS.ORA_22905);
      return { rows: elementRows(shape, collection?.values ?? []) as StorageRow[], columns: this.elementColumnsFor(shape, ref.alias) };
    }
    const routine = (qualified[0] === 'SYS' ? qualified.slice(1) : qualified).join('.');
    const parameters = XPLAN_PARAMETERS[routine];
    if (parameters === undefined) {
      throw this.positionedFailure(this.offsetOfWord(qualified[0], Math.max(0, this._lastSqlText.search(/\btable\s*\(/i))) ?? 0, ORACLE_ERRORS.ORA_00904, qualified.join('"."'));
    }
    const given = new Map<string, Expression>(ref.args.map((arg, index) => [ref.argNames?.[index] ?? parameters[index] ?? '', arg]));
    if ([...given.keys()].some(name => !parameters.includes(name))) {
      throw this.positionedFailure(this.offsetOfWord(ref.name[0], ref.position.offset) ?? 0, ORACLE_ERRORS.ORA_06553, qualified[qualified.length - 1]);
    }
    const [first, second, format] = parameters.map(name => {
      const arg = given.get(name);
      const value = arg === undefined ? null : this.evaluateExpression(arg, [], []);
      return value === null || value === undefined ? null : String(value);
    });
    const columns = [{ name: 'PLAN_TABLE_OUTPUT', dataType: parseOracleType('VARCHAR2', PLAN_TABLE_OUTPUT_LENGTH), ordinalPosition: 0, _qualifiedNames: ['PLAN_TABLE_OUTPUT', ...(ref.alias === undefined ? [] : [`${ref.alias.toUpperCase()}.PLAN_TABLE_OUTPUT`])] }] as unknown as StorageColMeta[];
    const lines = routine === 'DBMS_XPLAN.DISPLAY' ? this.displayedPlanLines(first, second, format) : this.displayedCursorLines(first, second, format, given.get('CURSOR_CHILD_NO')?.position.offset);
    return { rows: lines.map(line => [line]) as StorageRow[], columns };
  }

  private planTableNamed(written: string): TableMeta | undefined {
    const [name, owner] = written.toUpperCase().split('.').reverse();
    const target = this.resolveTableTarget(owner, name);
    return this.storage.getTableMeta(target.schema, target.name);
  }

  private planTableFor(stmt: ExplainPlanStatement): TableMeta {
    const written = stmt.targetTable === undefined ? PLAN_TABLE_SYNONYM : `${stmt.targetSchema === undefined ? '' : `${stmt.targetSchema}.`}${stmt.targetTable}`;
    const table = this.planTableNamed(written);
    if (table === undefined) throw this.positionedFailure(stmt.targetTableOffset ?? 0, ORACLE_ERRORS.ORA_02404);
    if (!isPlanTableFormat(table)) throw this.positionedFailure(stmt.targetTableOffset ?? this.lastParsedOffset(stmt.statement), ORACLE_ERRORS.ORA_02403);
    this.privileges.requireObjectAccess(table.schema, table.name, 'INSERT');
    return table;
  }

  private lastParsedOffset(statement: import('../engine/parser/ASTNode').Statement): number {
    if (statement.type === 'SelectStatement') return statement.columns[statement.columns.length - 1]?.position.offset ?? 0;
    return statement.type === 'InsertStatement' ? this.offsetOfTableName(statement.table) : 0;
  }

  private recordExplainedPlan(stmt: ExplainPlanStatement, table: TableMeta, plan: ExecutionPlan): void {
    const rows = planRowsFor(table, {
      statementId: stmt.statementId ?? null, planId: this.instance.nextPlanId(), schema: this.context.currentSchema,
      sampled: this.plannedWithoutStatistics(plan), explainedAt: this.oracleClock().sysdate, plan,
    });
    this.txn.begin();
    for (const row of rows) this.insertRowChecked(table.schema, table.name, table, row, null);
    this.publishUndoMeasure();
  }

  private displayedPlanLines(tableName: string | null, statementId: string | null, format: string | null): string[] {
    const table = this.planTableNamed(tableName ?? PLAN_TABLE_SYNONYM);
    if (table === undefined) {
      return [oracleError(DBMS_XPLAN_ERRORS.NO_PLAN_TABLE, String(tableName).toUpperCase(), ORACLE_ERRORS.ORA_00942)];
    }
    const options = parsePlanFormat(format);
    if (options === null) return [oracleError(DBMS_XPLAN_ERRORS.FORMAT_NOT_VALID, format ?? '')];
    const wanted = lastPlanIn(table, this.storage.getRows(table.schema, table.name), statementId === '' ? null : statementId);
    if (wanted === null) {
      return [statementId ? oracleError(DBMS_XPLAN_ERRORS.NO_PLAN_FOR_STATEMENT, statementId) : DBMS_XPLAN_ERRORS.NO_LAST_PLAN];
    }
    return formatPlan(wanted.plan, options, wanted.sampled);
  }

  private plannedWithoutStatistics(plan: ExecutionPlan): boolean {
    const statistics = this.instance.statistics;
    return plan.nodes.some(node => node.operation === 'TABLE ACCESS' && !(node.objectOwner === 'SYS' && node.objectName === 'DUAL')
      && !(node.objectOwner && node.objectName && statistics?.getTableStats(node.objectOwner, node.objectName)));
  }

  private displayedCursorLines(sqlId: string | null, child: string | null, format: string | null, childOffset: number | undefined): string[] {
    if (child !== null && Number.isNaN(Number(child))) throw oracleFailureAt(childOffset, ORACLE_ERRORS.ORA_01722);
    const readable = (view: string): boolean => this.catalog.canQueryDictionaryView(this.context.currentUser, view);
    const refused = sqlId !== null ? ['V$SQL', 'V$SQL_PLAN'].find(view => !readable(view))
      : !readable('V$SESSION') ? 'V$SESSION' : readable('V$SQL_PLAN') && readable('V$SQL') ? undefined : 'V$SQL_PLAN';
    if (refused !== undefined) return [oracleError(DBMS_XPLAN_ERRORS.NO_SELECT_PRIVILEGE, refused)];
    const options = parseCursorPlanFormat(format);
    if (options === null) return [oracleError(DBMS_XPLAN_ERRORS.CURSOR_FORMAT_NOT_VALID, format ?? '')];
    const wanted = sqlId ?? this.catalog.getSecurityEngine()?.sessions.previousSqlId(this.boundSid) ?? '';
    const cached = this.instance.getRuntimeState().sqlCache.get(wanted);
    const childNumber = Number(child ?? 0);
    if (sqlId !== null && (cached === undefined || childNumber !== 0)) return [oracleError(DBMS_XPLAN_ERRORS.CURSOR_NOT_FOUND, wanted, String(childNumber)), ' '];
    const plan = cached === undefined ? undefined : this.instance.planCache.get(wanted);
    return displayedCursorLines({ sqlId: wanted, childNumber, text: cached?.text ?? null, plan }, options, plan !== undefined && this.plannedWithoutStatistics(plan));
  }

  private jsonTableColumns(ref: import('../engine/parser/ASTNode').JsonTableRef): StorageColMeta[] {
    const alias = ref.alias?.toUpperCase();
    const leaves: import('../engine/parser/ASTNode').JsonTableColumn[] = [];
    const collect = (columns: import('../engine/parser/ASTNode').JsonTableColumn[]): void => {
      for (const column of columns) {
        if (column.kind === 'NESTED') collect(column.nested ?? []); else leaves.push(column);
      }
    };
    collect(ref.columns);
    return leaves.map((column, index) => ({
      name: column.name,
      dataType: column.kind === 'ORDINALITY' || (column.kind === 'EXISTS' && column.type === undefined) ? parseOracleType('NUMBER') : parseOracleType(column.type!.name, column.type!.precision, column.type!.scale),
      ordinalPosition: index,
      _qualifiedNames: alias === undefined ? [column.name] : [column.name, `${alias}.${column.name}`],
    } as unknown as StorageColMeta));
  }

  private jsonTableCell(column: import('../engine/parser/ASTNode').JsonTableColumn, context: JsonValue): CellValue {
    const type = column.type;
    const found = jsonPathMatches(context, column.path ?? '$')[0];
    if (column.kind === 'EXISTS') {
      const exists = found !== undefined;
      return type !== undefined && /CHAR/i.test(type.name) ? (exists ? 'true' : 'false') : (exists ? 1 : 0);
    }
    if (found === undefined) return column.defaultOnEmpty ?? null;
    if (found === null || typeof found === 'object') return null;
    const name = type?.name.toUpperCase() ?? 'VARCHAR2';
    if (/CHAR/.test(name)) {
      const text = typeof found === 'boolean' ? String(found) : String(found);
      return type?.precision !== undefined && text.length > type.precision ? null : text;
    }
    if (name === 'NUMBER' || name === 'INTEGER' || name === 'FLOAT') {
      const number = typeof found === 'number' ? found : typeof found === 'string' && found.trim() !== '' ? Number(found) : Number.NaN;
      return Number.isNaN(number) ? null : number;
    }
    return typeof found === 'boolean' ? String(found) : found;
  }

  private jsonTableRowsOf(columns: import('../engine/parser/ASTNode').JsonTableColumn[], contexts: JsonValue[]): CellValue[][] {
    const rows: CellValue[][] = [];
    contexts.forEach((context, index) => {
      let partial: CellValue[][] = [[]];
      for (const column of columns) {
        if (column.kind === 'NESTED') {
          const nestedContexts = jsonPathMatches(context, column.path ?? '$');
          const nestedRows = this.jsonTableRowsOf(column.nested ?? [], nestedContexts);
          const width = this.jsonTableWidth(column.nested ?? []);
          const expansion = nestedRows.length > 0 ? nestedRows : [new Array<CellValue>(width).fill(null)];
          partial = partial.flatMap(prefix => expansion.map(row => [...prefix, ...row]));
        } else {
          const cell = column.kind === 'ORDINALITY' ? index + 1 : this.jsonTableCell(column, context);
          partial = partial.map(prefix => [...prefix, cell]);
        }
      }
      append(rows, partial);
    });
    return rows;
  }

  private jsonTableWidth(columns: import('../engine/parser/ASTNode').JsonTableColumn[]): number {
    return columns.reduce((sum, column) => sum + (column.kind === 'NESTED' ? this.jsonTableWidth(column.nested ?? []) : 1), 0);
  }

  private jsonTableFor(ref: import('../engine/parser/ASTNode').JsonTableRef, outerRow: StorageRow, outerColumns: StorageColMeta[]): { rows: StorageRow[]; columns: StorageColMeta[] } {
    const columns = this.jsonTableColumns(ref);
    const document = this.evaluateExpression(ref.document, outerRow, outerColumns);
    const parsed = document === null || document === undefined ? undefined : parseJson(String(document));
    if (parsed === undefined) return { rows: [], columns };
    return { rows: this.jsonTableRowsOf(ref.columns, jsonPathMatches(parsed, ref.path)) as StorageRow[], columns };
  }

  private computedTableFor(ref: ComputedTableRef, outerRow: StorageRow, outerColumns: StorageColMeta[]): { rows: StorageRow[]; columns: StorageColMeta[] } {
    if (ref.type === 'TableFunctionRef') return this.tableFunctionFor(ref, outerRow, outerColumns);
    return ref.type === 'JsonTableRef' ? this.jsonTableFor(ref, outerRow, outerColumns) : this.xmlTableFor(ref, outerRow, outerColumns);
  }

  private xmlTableColumns(ref: import('../engine/parser/ASTNode').XmlTableRef): StorageColMeta[] {
    const alias = ref.alias?.toUpperCase();
    const declared = ref.columns ?? [{ name: 'COLUMN_VALUE', type: null, path: undefined }];
    return declared.map(({ name, type, path }, index) => ({
      name, dataType: type !== null ? parseOracleType(type.name, type.precision, type.scale) : parseOracleType(path === null ? 'NUMBER' : 'XMLTYPE'), ordinalPosition: index,
      _qualifiedNames: alias === undefined ? [name] : [name, `${alias}.${name}`],
    } as unknown as StorageColMeta));
  }

  private xmlTableFor(ref: import('../engine/parser/ASTNode').XmlTableRef, outerRow: StorageRow, outerColumns: StorageColMeta[]): { rows: StorageRow[]; columns: StorageColMeta[] } {
    const columns = this.xmlTableColumns(ref);
    const values = ref.passed.map(({ expr }) => this.evaluateExpression(expr, outerRow, outerColumns));
    const types = ref.passed.map(({ expr }) => this.typeOfExpression(expr, outerColumns));
    if (values.length > 0 && values[0] === null) return { rows: [], columns };
    const items = queriedValues(ref.query, passedValues(ref.passed.map(({ name }) => name), values, types, ref.namespaces));
    const rows = items.map((item, index): StorageRow => (ref.columns === null ? [serializedValues([item])] : ref.columns.map((column): CellValue => {
      if (column.path === null) return index + 1;
      const found = valuesWithin(item, column.path, ref.namespaces ?? {});
      if (found.length === 0) return column.defaultValue === null ? null : this.evaluateExpression(column.defaultValue, outerRow, outerColumns);
      if (column.type!.name.toUpperCase() === 'XMLTYPE') return serializedValues(found);
      if (found.length > 1) throw oracleFailureAt(ref.position.offset, ORACLE_ERRORS.ORA_19279);
      return this.xmlScalar(valueText(found[0]), column.type!, outerColumns);
    })));
    return { rows, columns };
  }

  private computedTableColumns(ref: ComputedTableRef, outerColumns: StorageColMeta[]): StorageColMeta[] {
    if (ref.type === 'JsonTableRef') return this.jsonTableColumns(ref);
    if (ref.type === 'XmlTableRef') return this.xmlTableColumns(ref);
    const shape = this.suppliedCollectionShape(ref.name.map(part => part.toUpperCase())) ?? this.collectionShapeOf(ref.source, outerColumns);
    return shape === undefined ? this.tableFunctionFor(ref, outerColumns.map(() => null), outerColumns).columns : this.elementColumnsFor(shape, ref.alias);
  }

  private applyComputedTable(
    leftRows: StorageRow[], leftColumns: StorageColMeta[], ref: ComputedTableRef,
    join: import('../engine/parser/ASTNode').JoinClause,
  ): { rows: StorageRow[]; columns: StorageColMeta[] } {
    let columns = leftColumns;
    const rows: StorageRow[] = [];
    for (const row of leftRows) {
      const right = this.computedTableFor(ref, row, leftColumns);
      const joined = this.performJoin([row], leftColumns, right.rows, right.columns, join);
      columns = joined.columns;
      append(rows, joined.rows);
    }
    if (leftRows.length === 0) columns = [...leftColumns, ...this.computedTableColumns(ref, leftColumns)];
    return { rows, columns };
  }

  private applyLateral(
    leftRows: StorageRow[], leftColumns: StorageColMeta[], ref: import('../engine/parser/ASTNode').SubqueryTableRef,
    join: import('../engine/parser/ASTNode').JoinClause,
  ): { rows: StorageRow[]; columns: StorageColMeta[] } {
    const alias = ref.alias.toUpperCase();
    let columns = leftColumns;
    const rows: StorageRow[] = [];
    for (const row of leftRows) {
      const result = this.executeSubquery(ref.query, row, leftColumns);
      const rightColumns: StorageColMeta[] = result.columns.map((c: ColumnMeta, i: number) => ({
        name: c.name, dataType: c.dataType || 'VARCHAR2', ordinalPosition: i, _qualifiedNames: [c.name, `${alias}.${c.name}`],
      } as unknown as StorageColMeta & { _qualifiedNames: string[] }));
      const joined = this.performJoin([row], leftColumns, result.rows.map((r: Row) => [...r]), rightColumns, join);
      columns = joined.columns;
      append(rows, joined.rows);
    }
    return { rows, columns };
  }

  private throughRemoteSynonym(ref: import('../engine/parser/ASTNode').TableRef): import('../engine/parser/ASTNode').TableRef {
    if (ref.dbLink !== undefined || ref.schema !== undefined) return ref;
    const name = ref.name.toUpperCase();
    if (this.storage.tableExists(this.resolveSchema(undefined), name) || this.storage.viewExists(this.resolveSchema(undefined), name)) return ref;
    const synonym = this.storage.getSynonym(this.resolveSchema(undefined), name) ?? this.storage.getSynonym('PUBLIC', name);
    if (synonym?.dbLink === undefined) return ref;
    return { ...ref, schema: synonym.tableOwner ?? undefined, name: synonym.tableName, dbLink: synonym.dbLink, alias: ref.alias ?? ref.name };
  }

  private loadTable(written: import('../engine/parser/ASTNode').TableRef): { rows: StorageRow[]; columns: StorageColMeta[] } {
    const ref = this.throughRemoteSynonym(written);
    const { schema, name: tableName } = this.resolveTableTarget(ref.schema, ref.name);
    const alias = ref.alias?.toUpperCase();

    // table@dblink — the rows live on ANOTHER database. Used to be
    // silently ignored (the local table answered for the remote one).
    if (ref.dbLink) {
      const remote = this.requireCommandHost().fetchDbLinkRows(
        this.dbLinkCaller(), ref.dbLink, ref.schema, ref.name);
      const prefix = alias || tableName;
      const columns: StorageColMeta[] = remote.columns.map((c, i) => ({
        name: c.name,
        dataType: c.dataType,
        ordinalPosition: i,
        _qualifiedNames: [c.name, `${prefix}.${c.name}`],
      } as unknown as StorageColMeta & { _qualifiedNames: string[] }));
      return { rows: remote.rows.map(r => [...r] as StorageRow), columns };
    }

    const relation = this.requireRelationAccess(ref, schema, tableName, 'SELECT');
    const nameOffset = ref.position === undefined ? undefined : ref.position.offset + (ref.schema ? ref.schema.length + 1 : 0);
    if (ref.versions !== undefined && relation.kind !== 'table' && tableName !== 'DUAL') throw this.flashbackFailure(ORACLE_ERRORS.ORA_30051, nameOffset);
    if (relation.kind === 'view') return this.loadView(relation.view, alias || tableName);
    if (relation.kind === 'catalog') {
      const catalogResult = relation.result;
      const prefix = alias || tableName;
      const columns: StorageColMeta[] = catalogResult.columns.map((c, i) => ({
        name: c.name,
        dataType: c.dataType,
        ordinalPosition: i,
        _qualifiedNames: [c.name, `${prefix}.${c.name}`],
      } as unknown as StorageColMeta & { _qualifiedNames: string[] }));
      const rows: StorageRow[] = catalogResult.rows.map(r => [...r] as StorageRow);
      return { rows, columns };
    }

    const meta = relation.meta;
    this.requireSettledTable(schema, tableName);
    this.requireTablespaceOnline(schema, tableName);
    this.requireDecipherableColumns(meta, this.selectColumnScope.get(ref) ?? null);
    let storageRows = meta.external !== undefined ? this.externalRows(meta, nameOffset ?? 0) : this.txn.visibleRows(schema, tableName) ?? this.storage.getRows(schema, tableName);
    const versions = ref.versions === undefined ? null : this.rowVersionsOf(schema, tableName, ref, nameOffset);
    if (versions !== null) storageRows = versions.map(version => version.row);
    else if (ref.asOf) storageRows = this.flashbackRowsAt(schema, tableName, ref.asOf, nameOffset);
    const partitionMatcher = this.partitions.targetMatcher(meta, ref.partition, ref.partitionFor, ref.subpartition);
    if (partitionMatcher !== null) storageRows = storageRows.filter(partitionMatcher);
    if (ref.sample) storageRows = this.sampleRows(storageRows, ref.sample);
    storageRows = this.applyRlsPredicate(
      schema, tableName, 'SELECT', storageRows, meta.columns, this.selectColumnScope.get(ref));
    const rows = meta.cluster === undefined ? storageRows : inClusterOrder(storageRows, meta, this.storage.getCluster(meta.cluster.schema, meta.cluster.name));
    storageRows = rows;
    const policed = this.policedColumns(schema, tableName);

    // Prefix column names with alias or table name for disambiguation
    const prefix = alias || tableName;
    const columns: StorageColMeta[] = meta.columns.map((c, i) => ({
      ...c,
      name: c.name,
      ordinalPosition: i,
      _qualifiedNames: [c.name, `${prefix}.${c.name}`],
      ...(ref.alias === undefined ? { unaliased: true } : {}),
      ...policed.get(c.name.toUpperCase()),
    } as unknown as StorageColMeta & { _qualifiedNames: string[] }));

    const pseudoColumn = (name: string, type: string, length?: number): void => {
      columns.push({
        name, dataType: parseOracleType(type, length), ordinalPosition: columns.length, invisible: true,
        _qualifiedNames: [name, `${prefix}.${name}`],
      } as unknown as StorageColMeta);
    };
    let shown = this.maskRlsColumns(schema, tableName, rows, meta.columns, this.selectColumnScope.get(ref));
    if (this.rowidWanted && rows.length === storageRows.length) {
      const rowids = this.rowidsOf(schema, tableName, meta, storageRows);
      pseudoColumn('ROWID', 'ROWID');
      shown = shown.map((row, index) => [...row, rowids[index]] as StorageRow);
    }
    if (this.rowScnWanted) {
      const scn = this.instance.lastChangeScn(schema, tableName);
      pseudoColumn('ORA_ROWSCN', 'NUMBER');
      shown = shown.map(row => [...row, scn] as StorageRow);
    }
    if (versions !== null) {
      const versionOf = new Map(versions.map(version => [version.row, version]));
      const pseudoCells = storageRows.map(row => this.versionPseudoCells(versionOf.get(row)!));
      for (const [name, type, length] of VERSION_PSEUDO_COLUMNS) pseudoColumn(name, type, length);
      shown = shown.map((row, index) => [...row, ...pseudoCells[index]] as StorageRow);
    }
    return { rows: shown, columns };
  }

  private catalogNameOf(ref: import('../engine/parser/ASTNode').TableRef, name: string): string {
    return ref.schema?.toUpperCase() === 'SYS' ? `SYS.${name}` : name;
  }

  private shadowsDictionary(ref: import('../engine/parser/ASTNode').TableRef, schema: string, name: string): boolean {
    if (schema !== 'SYS' && this.storage.getTableMeta(schema, name) !== undefined) return true;
    return ref.schema !== undefined && !ownsSuppliedViews(schema);
  }

  private requireRelationAccess(ref: import('../engine/parser/ASTNode').TableRef, schema: string, name: string, operation: DmlOperation):
    { kind: 'view'; view: import('../engine/storage/BaseStorage').ViewMeta } | { kind: 'catalog'; result: ResultSet & { isQuery?: boolean } } | { kind: 'table'; meta: TableMeta } {
    const view = this.storage.getViewMeta(schema, name);
    if (view) {
      this.privileges.requireObjectAccess(schema, name, operation);
      return { kind: 'view', view };
    }
    if (operation === 'SELECT' && !this.shadowsDictionary(ref, schema, name)) {
      if (/^G?V_\$/.test(name) && schema !== 'SYS') throw missingRelation();
      const catalogName = this.catalogNameOf(ref, name);
      const session = this.context.session as
        { getEnabledRoles?: () => ReadonlySet<string> | null; nls?: import('./nls/NlsSettings').NlsSettings } | undefined;
      const result = (this.catalog as OracleCatalog).withQuerySession({ nls: session?.nls, sid: this.boundSid || undefined, containerId: this.getCurrentContainer().id }, () => (this.catalog as OracleCatalog).queryCatalogView(
        catalogName, this.context.currentUser, session?.getEnabledRoles?.() ?? null, this.instance));
      if (result && result.isQuery) {
        if (this.privileges.ignoresRoles() && !(this.catalog as OracleCatalog).readsDictionaryViewWithoutRoles(this.context.currentUser, name)) throw missingRelation();
        return { kind: 'catalog', result: withWrittenNames(result) };
      }
    }
    const meta = this.requireTableMeta(schema, name);
    this.privileges.requireObjectAccess(schema, name, operation);
    return { kind: 'table', meta };
  }

  private versionPseudoCells({ start, end, operation }: RowVersion): CellValue[] {
    const instantOf = (commit: HistoryMoment | null): CellValue => (commit === null ? null
      : wallTimestampOf(this.instance.timeOfScn(commit.scn) ?? commit.timeMs, this.serverZone()));
    return [start?.scn ?? null, instantOf(start), end?.scn ?? null, instantOf(end), start === null ? null : rawCell(start.transactionId), operation];
  }

  private rowidWanted = false;
  private rowScnWanted = false;
  private readonly pseudoColumnMentions = new WeakMap<Statement, { rowid: boolean; rowScn: boolean }>();

  private pseudoColumnsOf(statement: Statement): { rowid: boolean; rowScn: boolean } {
    const known = this.pseudoColumnMentions.get(statement);
    if (known !== undefined) return known;
    const mentions = { rowid: false, rowScn: false };
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const child of node) visit(child); return; }
      const { type, name } = node as { type?: unknown; name?: unknown };
      if (type === 'Identifier' && typeof name === 'string') {
        const upper = name.toUpperCase();
        if (upper === 'ROWID') mentions.rowid = true;
        else if (upper === 'ORA_ROWSCN') mentions.rowScn = true;
      }
      for (const key in node) visit((node as Record<string, unknown>)[key]);
    };
    visit(statement);
    this.pseudoColumnMentions.set(statement, mentions);
    return mentions;
  }

  private rowidsOf(schema: string, table: string, meta: TableMeta, rows: readonly StorageRow[]): string[] {
    const objectId = (this.catalog as OracleCatalog).objectIdOf(schema, table) ?? 0;
    return rowAddresses(this.storage, meta, rows).map(({ fileNo, block, slot }) =>
      composeExtendedRowid({ objectId, fileNumber: fileNo, blockNumber: block, rowNumber: slot }));
  }

  private loadView(viewMeta: import('../engine/storage/BaseStorage').ViewMeta, prefix: string): { rows: StorageRow[]; columns: StorageColMeta[] } {
    // Execute the stored query AST
    if (!viewMeta.queryAST) {
      throw new OracleError(942, `view ${viewMeta.name} has no query`);
    }
    let result: ResultSet;
    const wasInvalid = (this.catalog as OracleCatalog).getCompilationErrors(viewMeta.schema, viewMeta.name, 'VIEW') !== undefined;
    try {
      result = this.withRightsOf(viewMeta.schema, () => this.selectAsRowSource(viewMeta.queryAST as SelectStatement));
    } catch (error) {
      if (error instanceof OracleError && (error.code === 'ORA-00942' || error.code === 'ORA-04063' || (wasInvalid && error.code === 'ORA-00904'))) {
        throw new OracleError(4063, `view "${viewMeta.schema}.${viewMeta.name}" has errors`);
      }
      throw error;
    }

    if (wasInvalid) (this.catalog as OracleCatalog).clearCompilationErrors(viewMeta.schema, viewMeta.name, 'VIEW');
    // Convert ResultSet rows back to StorageRow format
    const columns: StorageColMeta[] = result.columns.map((c: ColumnMeta, i: number) => {
      const colName = viewMeta.columns?.[i] || c.name;
      return {
        name: colName,
        dataType: c.dataType || 'VARCHAR2',
        ordinalPosition: i,
        _qualifiedNames: [colName, `${prefix}.${colName}`],
        ...this.redactionOfResult(c, false),
      } as StorageColMeta & { _qualifiedNames: string[] };
    });
    const rows: StorageRow[] = result.rows.map((r: Row) => [...r]);

    return { rows, columns };
  }

  private requireSharedColumns(stmt: SelectStatement, join: import('../engine/parser/ASTNode').JoinClause, left: readonly StorageColMeta[], right: readonly StorageColMeta[]): void {
    const joins = stmt.joins!;
    const at = joins.indexOf(join);
    const named = (reference: TableReference): string => ((reference as { alias?: string }).alias ?? (reference as { name?: string }).name ?? '').toUpperCase();
    const joinedBefore = stmt.from!.length + 2 * at;
    const before = at === 0 ? named(stmt.from![stmt.from!.length - 1]) : `from$_subquery$_${String(joinedBefore).padStart(3, '0')}`;
    for (const column of join.using ?? []) {
      const lacking = [{ owner: named(join.table), columns: right }, { owner: before, columns: left }].find(({ columns }) => !columns.some(({ name }) => name.toUpperCase() === column.toUpperCase()));
      if (lacking === undefined) continue;
      const clauses = [...this._lastSqlText.matchAll(/\busing\s*\(/gi)];
      const clause = clauses[joins.slice(0, at).filter(({ using }) => using !== undefined).length];
      throw this.positionedFailure(this.offsetOfWord(column, clause?.index ?? 0) ?? 0, ORACLE_ERRORS.ORA_00904, `${lacking.owner}"."${column.toUpperCase()}`);
    }
    this.refuseQualifiedSharedColumns(stmt, join, left, right);
  }

  private refuseQualifiedSharedColumns(stmt: SelectStatement, join: import('../engine/parser/ASTNode').JoinClause, left: readonly StorageColMeta[], right: readonly StorageColMeta[]): void {
    const { natural, using } = join;
    if (natural !== true && using === undefined) return;
    const onLeft = new Set(left.map(({ name }) => name.toUpperCase()));
    const shared = new Set(using?.map(column => column.toUpperCase()) ?? right.map(({ name }) => name.toUpperCase()).filter(name => onLeft.has(name)));
    const refused = natural === true ? ORACLE_ERRORS.ORA_25155 : ORACLE_ERRORS.ORA_25154;
    if (shared.size === 0) return;
    for (const { expr } of stmt.columns) if (expr.type === 'Star' && expr.table !== undefined) throw this.positionedFailure(expr.position.offset + expr.table.length + 1, refused);
    const [written] = identifiersIn([stmt.columns, stmt.joins!.map(({ on }) => on), stmt.where, stmt.groupBy, stmt.having, stmt.orderBy]).filter(({ table, name }) => table !== undefined && shared.has(name.toUpperCase()));
    if (written !== undefined) throw this.positionedFailure(written.position.offset, refused);
  }

  private performJoin(
    leftRows: StorageRow[], leftCols: StorageColMeta[],
    rightRows: StorageRow[], rightCols: StorageColMeta[],
    join: import('../engine/parser/ASTNode').JoinClause
  ): { rows: StorageRow[]; columns: StorageColMeta[] } {
    // Determine common columns for USING or NATURAL join
    let usingCols: string[] | undefined = join.using;
    if (join.natural === true) {
      // NATURAL: find all columns with the same name in both sides
      const leftNames = new Set(leftCols.map(c => c.name.toUpperCase()));
      usingCols = rightCols.map(c => c.name.toUpperCase()).filter(n => leftNames.has(n));
    }

    // For USING / NATURAL: build combined columns with shared columns appearing once
    let combinedCols: StorageColMeta[];
    let rightColIndices: number[]; // indices into rightCols that appear in output
    if (usingCols && usingCols.length > 0) {
      const order = usingCols.map(shared => leftCols.findIndex(column => column.name.toUpperCase() === shared.toUpperCase())).filter(index => index >= 0);
      if (order.some((index, at) => index !== at)) {
        const reordered = [...order, ...leftCols.keys()].filter((index, at, all) => all.indexOf(index) === at);
        leftCols = reordered.map(index => leftCols[index]);
        leftRows = leftRows.map(row => reordered.map(index => row[index]));
      }
      const usingSet = new Set(usingCols.map(c => c.toUpperCase()));
      // Shared columns come from left side only (deduplicated)
      combinedCols = leftCols.map((c, i) => ({ ...c, ordinalPosition: i }));
      // Add right-side columns that are NOT in the USING set
      rightColIndices = [];
      for (let i = 0; i < rightCols.length; i++) {
        if (!usingSet.has(rightCols[i].name.toUpperCase())) {
          rightColIndices.push(i);
          combinedCols.push({ ...rightCols[i], ordinalPosition: combinedCols.length });
        }
      }
    } else {
      combinedCols = [
        ...leftCols.map((c, i) => ({ ...c, ordinalPosition: i })),
        ...rightCols.map((c, i) => ({ ...c, ordinalPosition: leftCols.length + i })),
      ];
      rightColIndices = rightCols.map((_, i) => i);
    }

    const nullRight = new Array(rightColIndices.length).fill(null);
    const nullLeft = new Array(leftCols.length).fill(null);

    // Build effective ON condition for USING/NATURAL
    const onCondition = join.on;
    if (usingCols && usingCols.length > 0 && !onCondition) {
      // Build ON condition: left.col = right.col AND ...
      // We match by column name in the combined row
      const conditions: Array<{ leftIdx: number; rightIdx: number }> = [];
      for (const col of usingCols) {
        const li = leftCols.findIndex(c => c.name.toUpperCase() === col.toUpperCase());
        const ri = rightCols.findIndex(c => c.name.toUpperCase() === col.toUpperCase());
        if (li >= 0 && ri >= 0) conditions.push({ leftIdx: li, rightIdx: ri });
      }
      // Use a custom evaluator for USING/NATURAL instead of AST condition
      const evalUsing = (leftRow: StorageRow, rightRow: StorageRow): boolean => {
        return conditions.every(({ leftIdx, rightIdx }) => {
          const lv = leftRow[leftIdx];
          const rv = rightRow[rightIdx];
          if (lv == null || rv == null) return false;
          return this.compareValues(lv, rv) === 0;
        });
      };

      // Execute join with custom condition
      return this.executeJoinLoop(leftRows, leftCols, rightRows, rightColIndices, combinedCols, nullRight, nullLeft, join.joinType, evalUsing,
        { leftIndices: conditions.map(c => c.leftIdx), rightIndices: conditions.map(c => c.rightIdx) }, conditions);
    }

    if (join.joinType === 'CROSS') {
      const rows: StorageRow[] = [];
      for (const l of leftRows) {
        for (const r of rightRows) {
          const rightVals = rightColIndices.map(i => r[i]);
          rows.push([...l, ...rightVals]);
        }
      }
      return { rows, columns: combinedCols };
    }

    // Standard ON-based join
    const allRightCols = [...leftCols.map((c, i) => ({ ...c, ordinalPosition: i })), ...rightCols.map((c, i) => ({ ...c, ordinalPosition: leftCols.length + i }))];
    const evalOn = (leftRow: StorageRow, rightRow: StorageRow): boolean => {
      const fullCombined = [...leftRow, ...rightRow];
      return !onCondition || this.evaluateCondition(onCondition, fullCombined, allRightCols);
    };

    return this.executeJoinLoop(leftRows, leftCols, rightRows, rightColIndices, combinedCols, nullRight, nullLeft, join.joinType, evalOn,
      onCondition ? this.equiJoinKeys(onCondition, allRightCols, leftCols.length) : undefined);
  }

  private equiJoinKeys(condition: Expression, combined: StorageColMeta[], leftWidth: number): EquiJoinKeys | undefined {
    const conjuncts: Expression[] = [];
    const flatten = (expr: Expression): void => {
      if (expr.type === 'BinaryExpr' && expr.operator === 'AND') { flatten(expr.left); flatten(expr.right); } else conjuncts.push(expr);
    };
    flatten(condition);
    const leftIndices: number[] = [];
    const rightIndices: number[] = [];
    for (const conjunct of conjuncts) {
      if (conjunct.type !== 'BinaryExpr' || conjunct.operator !== '=') continue;
      if (conjunct.left.type !== 'Identifier' || conjunct.right.type !== 'Identifier') continue;
      let a: number;
      let b: number;
      try {
        a = this.resolveColumnIndex(conjunct.left, combined);
        b = this.resolveColumnIndex(conjunct.right, combined);
      } catch {
        return undefined;
      }
      if (a < 0 || b < 0) continue;
      if (a < leftWidth && b >= leftWidth) { leftIndices.push(a); rightIndices.push(b - leftWidth); }
      else if (b < leftWidth && a >= leftWidth) { leftIndices.push(b); rightIndices.push(a - leftWidth); }
    }
    return leftIndices.length > 0 ? { leftIndices, rightIndices } : undefined;
  }

  private executeJoinLoop(
    leftRows: StorageRow[], leftCols: StorageColMeta[],
    rightRows: StorageRow[], rightColIndices: number[],
    combinedCols: StorageColMeta[],
    nullRight: null[], nullLeft: null[],
    joinType: string,
    evalCondition: (leftRow: StorageRow, rightRow: StorageRow) => boolean,
    equiKeys?: EquiJoinKeys,
    shared: ReadonlyArray<{ leftIdx: number; rightIdx: number }> = [],
  ): { rows: StorageRow[]; columns: StorageColMeta[] } {
    const resultRows: StorageRow[] = [];
    const rightMatched = new Set<number>();
    const index = equiKeys === undefined ? undefined : buildJoinIndex(leftRows, rightRows, equiKeys);
    const everyRight = rightRows.map((_, ri) => ri);

    for (let li = 0; li < leftRows.length; li++) {
      let matched = false;
      const candidates = index === undefined ? everyRight : index.candidates(leftRows[li]);
      for (const ri of candidates) {
        if (evalCondition(leftRows[li], rightRows[ri])) {
          const rightVals = rightColIndices.map(i => rightRows[ri][i]);
          resultRows.push([...leftRows[li], ...rightVals]);
          rightMatched.add(ri);
          matched = true;
        }
      }
      if (!matched && (joinType === 'LEFT' || joinType === 'FULL')) {
        resultRows.push([...leftRows[li], ...nullRight]);
      }
    }

    if (joinType === 'RIGHT' || joinType === 'FULL') {
      for (let ri = 0; ri < rightRows.length; ri++) {
        if (!rightMatched.has(ri)) {
          const rightVals = rightColIndices.map(i => rightRows[ri][i]);
          const leftSide: StorageRow = [...nullLeft];
          for (const { leftIdx, rightIdx } of shared) leftSide[leftIdx] = rightRows[ri][rightIdx];
          resultRows.push([...leftSide, ...rightVals]);
        }
      }
    }

    return { rows: resultRows, columns: combinedCols };
  }

  // ── GROUP BY + Aggregation ─────────────────────────────────────

  private assertIdentifiersResolve(expressions: readonly Expression[], columns: StorageColMeta[]): void {
    const nullRow: StorageRow = columns.map(() => null);
    for (const expression of expressions) {
      try {
        this.evaluateExpression(expression, nullRow, columns);
      } catch (failure) {
        if (failure instanceof OracleError && (failure.code === 'ORA-00904' || failure.code === 'ORA-00918')) throw failure;
      }
    }
  }

  private selectHasWindow(items: SelectItem[]): boolean {
    const visit = (node: unknown): boolean => {
      if (Array.isArray(node)) return node.some(visit);
      if (node === null || typeof node !== 'object') return false;
      const candidate = node as Expression;
      if (candidate.type === 'SubqueryExpr') return false;
      if (candidate.type === 'FunctionCall' && candidate.over !== undefined) return true;
      return Object.entries(node).some(([key, value]) => key !== 'position' && visit(value));
    };
    return items.some(item => item.expr.type !== 'Star' && visit(item.expr));
  }

  private selectHasAggregates(items: SelectItem[]): boolean {
    return items.some(item => this.exprHasAggregate(item.expr));
  }

  private exprHasAggregate(expr: Expression): boolean {
    if (expr.type === 'SubqueryExpr' || expr.type === 'Literal' || expr.type === 'Identifier') return false;
    if (expr.type === 'FunctionCall') {
      if ((expr as FunctionCallExpr).over) return false;
      if (isAggregateFunction(expr.name.toUpperCase()) || isHypotheticalAggregate(expr)) return true;
    }
    const children = (node: unknown): boolean => {
      if (Array.isArray(node)) return node.some(children);
      if (node === null || typeof node !== 'object') return false;
      const candidate = node as Expression;
      return typeof candidate.type === 'string' ? this.exprHasAggregate(candidate) : Object.values(node).some(children);
    };
    return Object.entries(expr).some(([key, value]) => key !== 'position' && children(value));
  }

  private readonly numericOperations = new WeakMap<object, readonly NumericOperation[]>();

  private rejectNonNumericOperands(statement: object, expressions: unknown, columns: StorageColMeta[]): void {
    let operations = this.numericOperations.get(statement);
    if (operations === undefined) this.numericOperations.set(statement, operations = numericOperationsIn(expressions));
    const violation = operations.length === 0 ? null : numericOperandViolation(operations, expression => this.typeOfExpression(expression, columns));
    if (violation === null) return;
    if (violation.error === 'ORA_00932_EXPRESSION') throw this.positionedFailure(violation.offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, violation.expected, violation.found);
    throw this.positionedFailure(violation.offset, ORACLE_ERRORS[violation.error]);
  }

  private rejectNonNumericDmlOperands(stmt: UpdateStatement | DeleteStatement): void {
    const meta = this.storage.getTableMeta((stmt.table.schema ?? this.context.currentSchema).toUpperCase(), stmt.table.name.toUpperCase());
    if (!meta) return;
    const columns = stmt.table.alias === undefined ? meta.columns : this.qualifiedForAlias(meta.columns, stmt.table.alias.toUpperCase());
    this.rejectNonNumericOperands(stmt, [stmt.type === 'UpdateStatement' ? stmt.assignments.map(assignment => assignment.value) : [], stmt.where], columns);
  }

  private validateWindowSpecifications(stmt: SelectStatement): void {
    this.rejectWindowsIn([stmt.having, stmt.groupBy]);
    const visit = (node: unknown): void => {
      if (Array.isArray(node)) { node.forEach(visit); return; }
      if (node === null || typeof node !== 'object') return;
      const candidate = node as Expression;
      if (candidate.type === 'SubqueryExpr') return;
      if (candidate.type === 'FunctionCall' && candidate.over !== undefined) this.validateWindowOf(candidate);
      if (candidate.type === 'FunctionCall' && (candidate.over !== undefined || isAggregateFunction(candidate.name.toUpperCase()))) this.rejectWindowsIn(candidate.args);
      if (candidate.type === 'FunctionCall' && lacksItsWindow(candidate)) throw this.positionedFailure(candidate.position.offset, ORACLE_ERRORS.ORA_30484);
      for (const [key, value] of Object.entries(node)) if (key !== 'position') visit(value);
    };
    for (const item of stmt.columns) if (item.expr.type !== 'Star') visit(item.expr);
  }

  private rejectWindowsIn(node: unknown): void {
    if (Array.isArray(node)) { node.forEach(child => this.rejectWindowsIn(child)); return; }
    if (node === null || typeof node !== 'object') return;
    const candidate = node as Expression | SelectStatement;
    if (candidate.type === 'SubqueryExpr' || candidate.type === 'SelectStatement') return;
    if (candidate.type === 'FunctionCall' && candidate.over !== undefined) throw this.positionedFailure(candidate.position.offset, ORACLE_ERRORS.ORA_30483);
    if (candidate.type === 'FunctionCall' && lacksItsWindow(candidate)) throw this.positionedFailure(candidate.position.offset, ORACLE_ERRORS.ORA_30484);
    for (const [key, value] of Object.entries(node)) if (key !== 'position') this.rejectWindowsIn(value);
  }

  private validateWindowOf(call: FunctionCallExpr): void {
    const over = call.over!;
    const ordered = (over.orderBy?.length ?? 0) > 0;
    const frame = over.frame;
    const frameRank: Record<string, number> = { UNBOUNDED_PRECEDING: 0, PRECEDING: 1, CURRENT_ROW: 2, FOLLOWING: 3, UNBOUNDED_FOLLOWING: 4 };
    const needsOrder = ORDER_REQUIRED_WINDOW_FUNCTIONS.has(call.name.toUpperCase())
      || (frame !== undefined && (frame.start.value !== undefined || frame.end?.value !== undefined));
    if (needsOrder && !ordered) throw this.positionedFailure(call.position.offset, ORACLE_ERRORS.ORA_30485);
    if (frame?.end !== undefined && frameRank[frame.start.type] > frameRank[frame.end.type]) throw this.positionedFailure(call.position.offset, ORACLE_ERRORS.ORA_30486);
    if (frame?.type === 'RANGE' && (frame.start.value !== undefined || frame.end?.value !== undefined) && (over.orderBy?.length ?? 0) > 1) throw this.positionedFailure(call.position.offset, ORACLE_ERRORS.ORA_30486);
    const name = call.name.toUpperCase();
    const bucketArgument = name === 'NTILE' ? call.args[0] : name === 'NTH_VALUE' ? call.args[1] : undefined;
    if (bucketArgument?.type === 'Literal' && bucketArgument.dataType === 'number' && Number(bucketArgument.value) < 1) throw this.positionedFailure(bucketArgument.position.offset, ORACLE_ERRORS.ORA_01428, String(bucketArgument.value));
  }

  private validateGroupByExpressions(stmt: SelectStatement, columns: StorageColMeta[]): void {
    const withoutGroupBy = !stmt.groupBy || stmt.groupBy.length === 0;
    if (withoutGroupBy && !stmt.having && !stmt.columns.some(item => item.expr.type !== 'Star' && this.exprHasAggregate(item.expr))) return;
    // Collect normalized GROUP BY expression keys
    this.rejectAliasInGrouping(stmt, columns);
    const groupByKeys = new Set<string>();
    for (const gExpr of stmt.groupBy ?? []) {
      groupByKeys.add(this.normalizeExprKey(gExpr));
    }
    if (withoutGroupBy && stmt.having) this.validateExprInGroupBy(stmt.having, groupByKeys, false);
    for (const item of stmt.columns) {
      if (item.expr.type === 'Star') continue; // SELECT * with GROUP BY is unusual but skip validation
      this.validateExprInGroupBy(item.expr, groupByKeys, withoutGroupBy);
    }
    if (stmt.having) {
      const havingKeys = new Set(groupByKeys);
      for (const key of groupByKeys) havingKeys.add(key.slice(key.lastIndexOf('.') + 1));
      this.validateExprInGroupBy(stmt.having, havingKeys, false);
    }
  }

  private rejectAliasInGrouping(stmt: SelectStatement, columns: StorageColMeta[]): void {
    const aliases = new Set(stmt.columns.map(item => item.alias?.toUpperCase()));
    const unresolved = (node: unknown): IdentifierExpr | null => {
      if (node === null || typeof node !== 'object') return null;
      const candidate = node as Expression;
      if (candidate.type === 'SubqueryExpr') return null;
      if (candidate.type === 'Identifier') {
        const known = candidate.table !== undefined || !aliases.has(candidate.name.toUpperCase()) || this.resolveColumnIndex(candidate, columns) >= 0;
        return known ? null : candidate;
      }
      for (const [key, value] of Object.entries(node)) {
        const found = key === 'position' ? null : unresolved(value);
        if (found !== null) return found;
      }
      return null;
    };
    const alias = unresolved([stmt.groupBy, stmt.having]);
    if (alias !== null) throw this.positionedFailure(alias.position.offset, ORACLE_ERRORS.ORA_00904, alias.name.toUpperCase());
  }

  private validateExprInGroupBy(expr: Expression, groupByKeys: Set<string>, withoutGroupBy = false): void {
    if (expr.type === 'FunctionCall' && expr.over === undefined && (isAggregateFunction(expr.name.toUpperCase()) || isHypotheticalAggregate(expr))) return;
    if (expr.type === 'FunctionCall' && expr.over !== undefined) {
      for (const arg of expr.args) this.validateExprInGroupBy(arg, groupByKeys, withoutGroupBy);
      return;
    }
    // If it's a literal, it's fine
    if (expr.type === 'Literal') return;
    // If the whole expression matches a GROUP BY key, it's fine
    if (groupByKeys.has(this.normalizeExprKey(expr))) return;
    // Binary expression: check both sides
    if (expr.type === 'BinaryExpr') {
      this.validateExprInGroupBy(expr.left, groupByKeys, withoutGroupBy);
      this.validateExprInGroupBy(expr.right, groupByKeys, withoutGroupBy);
      return;
    }
    // Function call (non-aggregate): check args
    if (expr.type === 'FunctionCall') {
      for (const arg of expr.args) this.validateExprInGroupBy(arg, groupByKeys, withoutGroupBy);
      return;
    }
    if (expr.type === 'UnaryExpr') {
      this.validateExprInGroupBy(expr.operand, groupByKeys, withoutGroupBy);
      return;
    }
    if (expr.type === 'CastExpr') {
      this.validateExprInGroupBy(expr.expr, groupByKeys, withoutGroupBy);
      return;
    }
    // Paren expression
    if (expr.type === 'ParenExpr') {
      this.validateExprInGroupBy(expr.expr, groupByKeys, withoutGroupBy);
      return;
    }
    // Case expression
    if (expr.type === 'CaseExpr') return; // CASE is complex; skip deep validation
    if (expr.type === 'Identifier' && (expr as IdentifierExpr).table === undefined && CONSTANT_PSEUDO_COLUMNS.has(expr.name.toUpperCase())) return;
    // Identifier that's not in GROUP BY
    if (expr.type === 'Identifier') {
      if (withoutGroupBy) throw new OracleError(937, 'not a single-group group function', expr.position.offset);
      const qualifier = (expr as IdentifierExpr).table;
      throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_00979);
    }
  }

  private normalizeExprKey(expr: Expression): string {
    if (expr.type === 'Identifier') {
      const tbl = (expr as IdentifierExpr).table?.toUpperCase() || '';
      return tbl ? `${tbl}.${expr.name.toUpperCase()}` : expr.name.toUpperCase();
    }
    if (expr.type === 'Literal') return `LIT:${expr.value}`;
    if (expr.type === 'FunctionCall') return `FN:${expr.name.toUpperCase()}(${expr.args.map(a => this.normalizeExprKey(a)).join(',')})`;
    if (expr.type === 'BinaryExpr') return `${this.normalizeExprKey(expr.left)}${expr.operator}${this.normalizeExprKey(expr.right)}`;
    return `?:${expr.type}`;
  }

  private performGroupBy(rows: StorageRow[], columns: StorageColMeta[], stmt: SelectStatement): GroupBucket[] {
    if (!stmt.groupingSets && (!stmt.groupBy || stmt.groupBy.length === 0)) {
      // No GROUP BY but has aggregates — treat all rows as one group
      return [{ key: [], rows }];
    }

    if (stmt.groupingSets) {
      const buckets: GroupBucket[] = [];
      for (const set of stmt.groupingSets) {
        const kept = new Set(set.map(expr => this.normalizeExprKey(expr)));
        const nulled = new Set(stmt.groupBy!.map(expr => this.normalizeExprKey(expr)).filter(key => !kept.has(key)));
        const perSet = new Map<string, GroupBucket>();
        for (const row of rows) {
          const keyValues = set.map(expr => this.evaluateExpression(expr, row, columns));
          const keyStr = this.collatedKey(keyValues);
          if (!perSet.has(keyStr)) perSet.set(keyStr, { key: keyValues, rows: [], nulled });
          perSet.get(keyStr)!.rows.push(row);
        }
        append(buckets, [...perSet.values()]);
      }
      return buckets;
    }

    const groupMap = new Map<string, GroupBucket>();
    for (const row of rows) {
      const keyValues = stmt.groupBy!.map(expr => this.evaluateExpression(expr, row, columns));
      const keyStr = this.collatedKey(keyValues);
      if (!groupMap.has(keyStr)) {
        groupMap.set(keyStr, { key: keyValues, rows: [] });
      }
      groupMap.get(keyStr)!.rows.push(row);
    }

    return Array.from(groupMap.values());
  }

  private selectItemType(expr: Expression, columns: StorageColMeta[]): ColumnDataType {
    return this.isPredicateExpression(expr) ? parseOracleType('BOOLEAN') : this.typeOfExpression(expr, columns);
  }

  private attributeDataType(attribute: AttributeExpr, columns: StorageColMeta[]): ColumnDataType | undefined {
    const declared = this.attributeDeclared(attribute, columns);
    if (declared === undefined) return undefined;
    const type = sizedType(declared.typeName, declared);
    return parseOracleType(type.name, type.precision, type.scale);
  }

  private typeOfExpression(expr: Expression, columns: StorageColMeta[]): ColumnDataType {
    const session = this.context.session as { nlsDateFormat?: string; nlsTimestampFormat?: string; nlsTimestampTzFormat?: string } | undefined;
    return expressionType(expr, {
      columnType: identifier => {
        try {
          const attribute = this.attributeOfColumn(identifier, columns);
          if (attribute !== null) return this.attributeDataType(attribute, columns);
          const index = this.resolveColumnIndex(identifier, columns);
          return index >= 0 ? columns[index].dataType : undefined;
        } catch {
          return undefined;
        }
      },
      subqueryType: query => {
        try {
          return this.executeSubquery(query, [], columns).columns[0]?.dataType;
        } catch {
          return undefined;
        }
      },
      constantValue: constant => {
        try {
          return { value: this.evaluateExpression(constant, [], []) };
        } catch {
          return undefined;
        }
      },
      attributeType: attribute => this.attributeDataType(attribute, columns),
      storedFunctionReturnType: name => this.commandHost?.storedFunctionReturnType(this, name),
      dateFormat: session?.nlsDateFormat ?? 'DD-MON-RR',
      timestampFormat: session?.nlsTimestampFormat ?? 'DD-MON-RR HH.MI.SSXFF AM',
      timestampTzFormat: session?.nlsTimestampTzFormat ?? 'DD-MON-RR HH.MI.SSXFF AM TZR',
      bytesPerCharacter: this.bytesPerCharacter(),
    });
  }

  private bytesPerCharacter(): number {
    return maximumBytesPerCharacter(String(this.instance.getParameter('nls_characterset') ?? ''));
  }

  private nestedAggregateResult(rows: StorageRow[], columns: StorageColMeta[], stmt: SelectStatement): ResultSet | null {
    const calls = stmt.columns.map(item => {
      const expr = item.expr;
      return expr.type === 'FunctionCall' && expr.over === undefined && (isAggregateFunction(expr.name.toUpperCase()) || isHypotheticalAggregate(expr)) && expr.args.some(arg => this.exprHasAggregate(arg)) ? expr : null;
    });
    if (calls.length === 0 || calls.every(call => call === null)) return null;
    const plain = stmt.columns.find((_, index) => calls[index] === null);
    if (plain !== undefined) throw new OracleError(937, 'not a single-group group function', plain.expr.position.offset);
    if (!stmt.groupBy || stmt.groupBy.length === 0) this.refuse(ORACLE_ERRORS.ORA_00978);
    const groups = this.performGroupBy(rows, columns, stmt);
    const synthetic: StorageColMeta[] = [{ name: '__NESTED__', dataType: parseOracleType('NUMBER'), ordinalPosition: 0 }];
    const resultColumns: ColumnMeta[] = stmt.columns.map(item => {
      const text = this.exprToString(item.expr);
      return { name: item.alias || writtenName(item.sourceText ?? text).toUpperCase(), dataType: parseOracleType('NUMBER') };
    });
    const row = calls.map(call => {
      const outer = call as FunctionCallExpr;
      const perGroup = groups.map(group => [this.evaluateExpressionGrouped(outer.args[0], group.rows, columns)] as StorageRow);
      const reference = { type: 'Identifier', position: outer.position, name: '__NESTED__' } as Expression;
      return this.evaluateAggregate(outer.name.toUpperCase(), { ...outer, args: [reference] }, perGroup, synthetic);
    });
    return queryResult(resultColumns, [row]);
  }

  private identifierHeading(expr: IdentifierExpr, columns: StorageColMeta[]): string {
    const index = this.resolveColumnIndex(expr, columns);
    return index >= 0 && !columns[index].name.startsWith('__CONNECT_BY') ? columns[index].name : expr.name.toUpperCase();
  }

  private windowsOverGroups(groups: GroupBucket[], columns: StorageColMeta[], stmt: SelectStatement): GroupedWindows | null {
    const expressions = [...stmt.columns.map(item => item.expr), ...(stmt.orderBy ?? []).map(item => item.expr)];
    const calls = this.nestedWindowCalls(expressions.map(expr => ({ expr: { type: 'ParenExpr', position: expr.position, expr } as Expression }) as SelectItem));
    if (calls.length === 0) return null;
    const leaves: Expression[] = [];
    const leafOf = (expr: Expression): Expression => {
      if (expr.type === 'Star' || expr.type === 'Literal') return expr;
      leaves.push(expr);
      return { type: 'Identifier', position: expr.position, name: `__GROUPED_${leaves.length}__` } as Expression;
    };
    const grounded = calls.map(call => ({
      ...call,
      args: call.args.map(leafOf),
      over: {
        ...call.over!,
        ...(call.over!.partitionBy === undefined ? {} : { partitionBy: call.over!.partitionBy.map(leafOf) }),
        ...(call.over!.orderBy === undefined ? {} : { orderBy: call.over!.orderBy.map(item => ({ ...item, expr: leafOf(item.expr) })) }),
      },
    }) as FunctionCallExpr);
    const leafColumns: StorageColMeta[] = leaves.map((leaf, index) => ({ name: `__GROUPED_${index + 1}__`, dataType: this.selectItemType(leaf, columns), ordinalPosition: index }));
    const leafRows = groups.map(group => {
      this.nulledGroupingKeys = group.nulled ?? null;
      const row = leaves.map(leaf => this.evaluateExpressionGrouped(leaf, group.rows, columns)) as StorageRow;
      this.nulledGroupingKeys = null;
      return row;
    });
    const values: Row[] = groups.map(() => new Array(calls.length).fill(null));
    this.evaluateWindowFunctions(values, leafRows, leafColumns, grounded.map(expr => ({ expr }) as SelectItem), grounded.map((_, index) => index));
    const unordered = groups.map((_, index) => [index] as Row);
    return {
      order: this.inFirstWindowOrder(unordered, leafRows, leafColumns, grounded[0].over!).map(([index]) => index as number),
      valueOf: (expr, group, evaluate) => {
        const direct = calls.indexOf(expr as FunctionCallExpr);
        return direct >= 0 ? values[group][direct] : evaluate(this.withWindowValues(expr, calls, values[group], columns));
      },
    };
  }

  private projectGroupedRows(
    groups: GroupBucket[],
    columns: StorageColMeta[],
    stmt: SelectStatement
  ): ResultSet {
    const resultColumns: ColumnMeta[] = [];
    let resultRows: Row[] = [];

    // Build column metadata from first call
    for (const item of stmt.columns) {
      const text = this.exprToString(item.expr);
      const name = item.alias || (item.expr.type === 'Identifier' ? this.identifierHeading(item.expr, columns) : writtenName(item.sourceText ?? text).toUpperCase());
      resultColumns.push({ name, dataType: this.selectItemType(item.expr, columns) });
    }

    const windows = this.windowsOverGroups(groups, columns, stmt);
    const groupValue = (expr: Expression, group: GroupBucket): CellValue => {
      const evaluate = (grounded: Expression): CellValue => this.whileProjecting(() => this.evaluateExpressionGrouped(grounded, group.rows, columns));
      return windows === null ? evaluate(expr) : windows.valueOf(expr, positionOf.get(group)!, evaluate);
    };
    const positionOf = new Map(groups.map((group, index) => [group, index]));
    if (windows !== null && !stmt.orderBy?.length) groups = windows.order.map(index => groups[index]);

    for (const group of groups) {
      const row: CellValue[] = [];
      this.nulledGroupingKeys = group.nulled ?? null;
      for (const item of stmt.columns) {
        const value = groupValue(item.expr, group);
        row.push(this.isPredicateExpression(item.expr) && (value === 0 || value === 1) ? value === 1 : value);
      }
      this.nulledGroupingKeys = null;
      resultRows.push(row);
    }
    if (stmt.distinct) {
      const distinct = new Set(this.withoutDuplicates(resultRows));
      groups = groups.filter((_, index) => distinct.has(resultRows[index]));
      resultRows = [...distinct];
    }

    // ORDER BY on grouped results
    if (stmt.orderBy && stmt.orderBy.length > 0) {
      const resolved = stmt.orderBy.map(ob => this.resolveOrderByIndexGrouped(ob.expr, stmt.columns, columns));
      const hiddenKeys = stmt.orderBy.map((ob, position) => (resolved[position] >= 0
        ? null
        : groups.map(group => {
          this.nulledGroupingKeys = group.nulled ?? null;
          const value = groupValue(this.withAliasesResolved(ob.expr, stmt.columns), group);
          this.nulledGroupingKeys = null;
          return value;
        })));
      const order = resultRows.map((_, position) => position);
      this.noteSort(order.length);
      const compare = (left: number, right: number): number => {
        for (let position = 0; position < stmt.orderBy!.length; position++) {
          const ob = stmt.orderBy![position];
          const hidden = hiddenKeys[position];
          const cmp = hidden !== null
            ? this.compareWithOrderSpec(hidden[left], hidden[right], ob)
            : this.compareWithOrderSpec(resultRows[left][resolved[position]], resultRows[right][resolved[position]], ob);
          if (cmp !== 0) return cmp;
        }
        return 0;
      };
      order.sort(compare);
      const kept = stmt.fetch ? this.applyFetchClause(order, stmt.fetch, (last, candidate) => compare(last, candidate) === 0) : order;
      return queryResult(resultColumns, kept.map(position => resultRows[position]));
    }

    return queryResult(resultColumns, stmt.fetch ? this.applyFetchClause(resultRows, stmt.fetch) : resultRows);
  }

  // ── Window Function Evaluation ──────────────────────────────────

  private inFirstWindowOrder(resultRows: Row[], sourceRows: StorageRow[], sourceColumns: StorageColMeta[], spec: NonNullable<FunctionCallExpr['over']>): Row[] {
    const items = [...(spec.partitionBy ?? []).map(expr => ({ expr, direction: 'ASC' as const, nullsPosition: undefined })), ...(spec.orderBy ?? [])];
    if (items.length === 0 || resultRows.length !== sourceRows.length) return resultRows;
    const keys = sourceRows.map(row => items.map(item => this.evaluateExpression(item.expr, row, sourceColumns)));
    const order = resultRows.map((_, position) => position);
    order.sort((left, right) => {
      for (let k = 0; k < items.length; k++) {
        const cmp = this.compareWithOrderSpec(keys[left][k], keys[right][k], items[k] as never);
        if (cmp !== 0) return cmp;
      }
      return left - right;
    });
    return order.map(position => resultRows[position]);
  }

  private evaluateWindowFunctions(
    resultRows: Row[],
    sourceRows: StorageRow[],
    sourceColumns: StorageColMeta[],
    selectItems: SelectItem[],
    windowColIndices: number[]
  ): void {
    const sortedSpecs = new Set<string>();
    for (const colIdx of windowColIndices) {
      const funcExpr = selectItems[colIdx].expr as FunctionCallExpr;
      const windowSpec = funcExpr.over!;
      const funcName = funcExpr.name.toUpperCase();
      const sortKey = [
        ...(windowSpec.partitionBy ?? []).map(expr => this.exprToString(expr)),
        ...(windowSpec.orderBy ?? []).map(order => `${this.exprToString(order.expr)} ${order.direction ?? ''}`),
      ].join(',');
      if (sortKey !== '' && !sortedSpecs.has(sortKey)) {
        sortedSpecs.add(sortKey);
        this.noteSort(sourceRows.length);
      }

      // Build array of { sourceRowIdx, partitionKey }
      const rowInfos: { srcIdx: number; partKey: string }[] = sourceRows.map((row, i) => {
        const partValues = (windowSpec.partitionBy || []).map(e => this.evaluateExpression(e, row, sourceColumns));
        return { srcIdx: i, partKey: JSON.stringify(partValues) };
      });

      // Group by partition key
      const partitions = new Map<string, number[]>();
      for (let i = 0; i < rowInfos.length; i++) {
        const key = rowInfos[i].partKey;
        if (!partitions.has(key)) partitions.set(key, []);
        partitions.get(key)!.push(i);
      }

      const impl = resolveWindowFunction(funcName);
      // Real Oracle rejects an unknown analytic function instead of
      // silently producing NULLs.
      if (!impl) throw new OracleError(904, `${quotedIdentifier(funcName)}: invalid identifier`);

      // For each partition, sort indices by window ORDER BY and compute
      for (const [, indices] of partitions) {
        // Sort within partition
        if (windowSpec.orderBy && windowSpec.orderBy.length > 0) {
          const orderBy = windowSpec.orderBy;
          const keyed = indices.map(index => ({
            index,
            keys: orderBy.map(ob => this.evaluateExpression(ob.expr, sourceRows[index], sourceColumns)),
          }));
          keyed.sort((a, b) => {
            for (let k = 0; k < orderBy.length; k++) {
              const cmp = this.compareWithOrderSpec(a.keys[k], b.keys[k], orderBy[k]);
              if (cmp !== 0) return cmp;
            }
            return 0;
          });
          for (let k = 0; k < keyed.length; k++) indices[k] = keyed[k].index;
        }

        const peers = this.windowPeers(windowSpec, indices, sourceRows, sourceColumns);
        const keptRows = funcExpr.keep !== undefined && (windowSpec.orderBy?.length ?? 0) === 0 ? new Set(this.keptRows(funcExpr, indices.map(index => sourceRows[index]), sourceColumns)) : null;
        const partition: WindowPartition = {
          size: indices.length,
          argCount: funcExpr.args.length,
          star: funcExpr.args.length === 0 || funcExpr.args[0]?.type === 'Star',
          arg: (i, pos) => (keptRows !== null && !keptRows.has(sourceRows[indices[pos]]) ? null : this.evaluateExpression(funcExpr.args[i], sourceRows[indices[pos]], sourceColumns)),
          frame: (pos) => this.resolveFrameRange(windowSpec, indices.length, pos, peers),
          rowsEqual: (a, b) => this.windowRowsEqual(windowSpec, sourceRows[indices[a]], sourceRows[indices[b]], sourceColumns),
          compare: (a, b) => this.compareValues(a, b),
          ignoreNulls: funcExpr.ignoreNulls,
          fromLast: funcExpr.fromLast,
        };
        const values = impl(partition);
        for (let pos = 0; pos < indices.length; pos++) {
          resultRows[indices[pos]][colIdx] = values[pos];
        }
      }
    }
  }

  private windowRowsEqual(
    windowSpec: import('../engine/parser/ASTNode').WindowSpec,
    rowA: StorageRow,
    rowB: StorageRow,
    columns: StorageColMeta[]
  ): boolean {
    if (!windowSpec.orderBy) return true;
    for (const ob of windowSpec.orderBy) {
      const va = this.evaluateExpression(ob.expr, rowA, columns);
      const vb = this.evaluateExpression(ob.expr, rowB, columns);
      if (this.compareValues(va, vb) !== 0) return false;
    }
    return true;
  }

  private windowPeers(
    windowSpec: import('../engine/parser/ASTNode').WindowSpec,
    indices: number[],
    sourceRows: StorageRow[],
    sourceColumns: StorageColMeta[],
  ): { start: number[]; end: number[]; key: (position: number) => CellValue } {
    const size = indices.length;
    const start: number[] = new Array(size);
    const end: number[] = new Array(size);
    for (let position = 0; position < size; position++) {
      start[position] = position > 0 && this.windowRowsEqual(windowSpec, sourceRows[indices[position - 1]], sourceRows[indices[position]], sourceColumns) ? start[position - 1] : position;
    }
    for (let position = size - 1; position >= 0; position--) {
      end[position] = position < size - 1 && this.windowRowsEqual(windowSpec, sourceRows[indices[position]], sourceRows[indices[position + 1]], sourceColumns) ? end[position + 1] : position;
    }
    const first = windowSpec.orderBy?.[0];
    return {
      start, end,
      key: position => (first === undefined ? null : this.evaluateExpression(first.expr, sourceRows[indices[position]], sourceColumns)),
    };
  }

  private resolveFrameRange(
    windowSpec: import('../engine/parser/ASTNode').WindowSpec,
    partitionSize: number,
    posInPartition: number,
    peers: { start: number[]; end: number[]; key: (position: number) => CellValue },
  ): FrameRange {
    const frame = windowSpec.frame;
    const hasOrderBy = windowSpec.orderBy !== undefined && windowSpec.orderBy.length > 0;
    if (!frame) return { start: 0, end: hasOrderBy ? peers.end[posInPartition] : partitionSize - 1 };
    const range = frame.type === 'RANGE';
    const descending = windowSpec.orderBy?.[0]?.direction === 'DESC';
    const offsetOf = (bound: import('../engine/parser/ASTNode').FrameBound): number => (bound.value ? Number(this.evaluateExpression(bound.value, [], [])) : 1);
    const resolveBound = (bound: import('../engine/parser/ASTNode').FrameBound, isEnd: boolean): number => {
      switch (bound.type) {
        case 'UNBOUNDED_PRECEDING': return 0;
        case 'UNBOUNDED_FOLLOWING': return partitionSize - 1;
        case 'CURRENT_ROW': return range ? (isEnd ? peers.end[posInPartition] : peers.start[posInPartition]) : posInPartition;
        case 'PRECEDING': case 'FOLLOWING': {
          const n = offsetOf(bound);
          const key = range ? peers.key(posInPartition) : null;
          if (range && (key === null || key === undefined)) return isEnd ? peers.end[posInPartition] : peers.start[posInPartition];
          if (!range || typeof key !== 'number') return bound.type === 'PRECEDING' ? posInPartition - n : posInPartition + n;
          const sign = (bound.type === 'PRECEDING' ? -1 : 1) * (descending ? -1 : 1);
          const target = key + sign * n;
          const within = (position: number): boolean => {
            const value = peers.key(position);
            if (typeof value !== 'number') return false;
            return descending ? value <= target : value >= target;
          };
          if (!isEnd) {
            for (let position = 0; position < partitionSize; position++) if (within(position)) return position;
            return partitionSize;
          }
          for (let position = partitionSize - 1; position >= 0; position--) {
            const value = peers.key(position);
            if (typeof value === 'number' && (descending ? value >= target : value <= target)) return position;
          }
          return -1;
        }
      }
    };
    const start = resolveBound(frame.start, false);
    const end = frame.end ? resolveBound(frame.end, true) : (range ? peers.end[posInPartition] : posInPartition);
    return { start: Math.max(0, start), end: Math.min(partitionSize - 1, end) };
  }

  private nulledGroupingKeys: ReadonlySet<string> | null = null;

  private nestedWindowCalls(items: SelectItem[]): FunctionCallExpr[] {
    const found: FunctionCallExpr[] = [];
    const walk = (node: unknown, top: boolean): void => {
      if (Array.isArray(node)) { node.forEach(child => walk(child, false)); return; }
      if (node === null || typeof node !== 'object') return;
      const candidate = node as Expression & { over?: unknown };
      if (candidate.type === 'SubqueryExpr') return;
      if (candidate.type === 'FunctionCall' && candidate.over !== undefined && !top) { found.push(candidate as FunctionCallExpr); return; }
      for (const value of Object.values(node)) walk(value, false);
    };
    for (const item of items) {
      const expression = item.expr as Expression & { over?: unknown };
      if (expression.type === 'FunctionCall' && expression.over !== undefined) {
        for (const argument of (expression as FunctionCallExpr).args) walk(argument, false);
      } else walk(expression, true);
    }
    return found;
  }

  private orderingValues(expression: Expression, rows: StorageRow[], columns: StorageColMeta[]): CellValue[] {
    const windows = expression.type === 'FunctionCall' && expression.over !== undefined ? [expression] : this.nestedWindowCalls([{ expr: expression } as SelectItem]);
    if (windows.length === 0) return rows.map(source => this.evaluateExpression(expression, source, columns));
    const values: Row[] = rows.map(() => new Array(windows.length).fill(null));
    this.evaluateWindowFunctions(values, rows, columns, windows.map(call => ({ expr: call }) as SelectItem), windows.map((_, index) => index));
    return rows.map((source, index) => this.evaluateExpression(this.withWindowValues(expression, windows, values[index], columns), source, columns));
  }

  private withWindowValues(expr: Expression, calls: FunctionCallExpr[], values: Row, columns: StorageColMeta[]): Expression {
    const walk = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(walk);
      if (node === null || typeof node !== 'object') return node;
      const index = calls.indexOf(node as FunctionCallExpr);
      if (index >= 0) return { ...settledLiteral(values[index], (node as Expression).position), settledAs: this.typeOfExpression(calls[index], columns) };
      if ((node as Expression).type === 'SubqueryExpr' || (node as Expression).type === 'Literal') return node;
      return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, walk(child)]));
    };
    return walk(expr) as Expression;
  }

  private groundGrouped(expr: Expression, groupRows: StorageRow[], columns: StorageColMeta[]): Expression {
    const walk = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(walk);
      if (node === null || typeof node !== 'object') return node;
      const candidate = node as Expression & { over?: unknown };
      if (typeof candidate.type === 'string') {
        if (candidate.type === 'SubqueryExpr' || candidate.type === 'Literal') return node;
        if (this.nulledGroupingKeys?.has(this.normalizeExprKey(candidate))) return settledLiteral(null, candidate.position);
        if (candidate.type === 'FunctionCall' && candidate.over === undefined) {
          const name = candidate.name.toUpperCase();
          if (name === 'GROUPING' || name === 'GROUPING_ID' || isAggregateFunction(name) || isHypotheticalAggregate(candidate)) {
            const settled = { ...settledLiteral(this.evaluateExpressionGrouped(candidate, groupRows, columns), candidate.position), settledAs: this.typeOfExpression(candidate, columns) };
            return name === 'XMLAGG' || name === 'SYS_XMLAGG' ? { ...settled, aggregatedXml: true } : settled;
          }
        }
      }
      return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, walk(value)]));
    };
    return walk(expr) as Expression;
  }

  private evaluateExpressionGrouped(expr: Expression, groupRows: StorageRow[], columns: StorageColMeta[]): CellValue {
    if (this.nulledGroupingKeys !== null && expr.type !== 'FunctionCall' && this.nulledGroupingKeys.has(this.normalizeExprKey(expr))) return null;
    if (expr.type === 'FunctionCall') {
      const name = expr.name.toUpperCase();
      if (name === 'GROUPING' && expr.args.length === 1) return this.nulledGroupingKeys?.has(this.normalizeExprKey(expr.args[0])) ? 1 : 0;
      if (name === 'GROUPING_ID') return expr.args.reduce((bits: number, arg) => bits * 2 + (this.nulledGroupingKeys?.has(this.normalizeExprKey(arg)) ? 1 : 0), 0);
      if (isAggregateFunction(name) || isHypotheticalAggregate(expr)) {
        return this.evaluateAggregate(name, expr, groupRows, columns);
      }
      return this.evaluateExpression(this.groundGrouped(expr, groupRows, columns), groupRows[0] || [], columns);
    }
    return this.evaluateExpression(expr.type === 'Identifier' ? expr : this.groundGrouped(expr, groupRows, columns), groupRows[0] || [], columns);
  }

  private keptRows(expr: FunctionCallExpr, groupRows: StorageRow[], columns: StorageColMeta[]): StorageRow[] {
    const keep = expr.keep;
    if (keep === undefined || groupRows.length === 0) return groupRows;
    const compareRows = (a: StorageRow, b: StorageRow): number => {
      for (const item of keep.orderBy) {
        const order = this.compareWithOrderSpec(this.evaluateExpression(item.expr, a, columns), this.evaluateExpression(item.expr, b, columns), item);
        if (order !== 0) return order;
      }
      return 0;
    };
    const sign = keep.rank === 'FIRST' ? 1 : -1;
    const best = groupRows.reduce((current, row) => (sign * compareRows(row, current) < 0 ? row : current));
    return groupRows.filter(row => compareRows(row, best) === 0);
  }

  private aggregateOperand(expr: FunctionCallExpr, value: CellValue): number {
    const argument = expr.args[0];
    if (typeof value !== 'string' || (value.trim() !== '' && Number.isFinite(Number(value)))) return Number(value);
    const failure = invalidNumber();
    throw new OracleError(oracleErrorCode(failure.message), failure.message, argument.position.offset);
  }

  private evaluateAggregate(requested: string, expr: FunctionCallExpr, allRows: StorageRow[], columns: StorageColMeta[]): CellValue {
    const name = requested === 'APPROX_MEDIAN' ? 'MEDIAN' : requested;
    const groupRows = this.keptRows(expr, allRows, columns);
    if (name === 'COUNT') {
      if (expr.args.length === 0 || (expr.args[0] && expr.args[0].type === 'Star')) {
        return groupRows.length;
      }
      if (expr.distinct) {
        const unique = new Set<string>();
        for (const row of groupRows) {
          const val = this.evaluateExpression(expr.args[0], row, columns);
          if (val != null) unique.add(JSON.stringify(val));
        }
        return unique.size;
      }
      let count = 0;
      for (const row of groupRows) {
        if (this.evaluateExpression(expr.args[0], row, columns) != null) count++;
      }
      return count;
    }

    if (HYPOTHETICAL_AGGREGATES.has(name) && expr.withinGroup !== undefined) return this.hypotheticalRank(name, expr, groupRows, columns);
    if (STATISTICAL_AGGREGATES.has(name)) return this.evaluateStatisticalAggregate(name, expr, groupRows, columns);
    if (name === 'XMLAGG' || name === 'SYS_XMLAGG') return xmlAggregate(name, this.orderedByWithinGroup(expr, groupRows, columns).map(row => this.evaluateExpression(expr.args[0], row, columns)), this.typeOfExpression(expr.args[0], columns));
    if (name === 'COLLECT') return this.collectedRows(expr, groupRows, columns);
    if (name === 'JSON_ARRAYAGG' || name === 'JSON_OBJECTAGG') return this.evaluateJsonAggregate(name, expr, groupRows, columns);

    // Collect non-null values
    if (expr.distinct && name === 'MEDIAN') throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_30482), ORACLE_ERRORS.ORA_30482.replace(/^ORA-\d+: /, ''), expr.position.offset);
    if (name === 'ANY_VALUE') {
      if (expr.args.length !== 1) throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_00909);
      return groupRows.map(row => this.evaluateExpression(expr.args[0], row, columns)).find(value => value !== null) ?? null;
    }
    if (name === 'MEDIAN') {
      const type = this.typeOfExpression(expr.args[0], columns);
      if (isInterval(type)) return medianInterval(groupRows.map(row => this.evaluateExpression(expr.args[0], row, columns)).filter(value => typeof value === 'string'));
      if (isCharacterType(type)) throw this.positionedFailure(expr.args[0].position.offset, ORACLE_ERRORS.ORA_30495);
      if (type.baseType === 'DATE' || type.baseType === 'TIMESTAMP') {
        const dates = groupRows.flatMap(row => coerceDateValue(this.evaluateExpression(expr.args[0], row, columns)) ?? []);
        return dates.length === 0 ? null : formatDateValue(medianDate(dates));
      }
    }
    const values: number[] = [];
    const distinctSeen = new Set<string>();
    for (const row of groupRows) {
      const val = this.evaluateExpression(expr.args[0], row, columns);
      if (val == null) continue;
      if (expr.distinct && name !== 'MIN' && name !== 'MAX') {
        const identity = JSON.stringify(val);
        if (distinctSeen.has(identity)) continue;
        distinctSeen.add(identity);
      }
      values.push(name === 'SUM' || name === 'AVG' || name === 'MEDIAN' ? this.aggregateOperand(expr, val) : Number(val));
    }

    if (values.length === 0) return null;

    switch (name) {
      case 'SUM': return values.reduce((a, b) => a + b, 0);
      case 'AVG': return values.reduce((a, b) => a + b, 0) / values.length;
      case 'MIN': {
        // Support string comparison
        const allVals = groupRows
          .map(row => this.evaluateExpression(expr.args[0], row, columns))
          .filter(v => v != null);
        return allVals.reduce((a, b) => this.compareValues(a, b) <= 0 ? a : b);
      }
      case 'MAX': {
        const allVals = groupRows
          .map(row => this.evaluateExpression(expr.args[0], row, columns))
          .filter(v => v != null);
        return allVals.reduce((a, b) => this.compareValues(a, b) >= 0 ? a : b);
      }
      case 'MEDIAN': {
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      }
      case 'STDDEV': {
        const avg = values.reduce((a, b) => a + b, 0) / values.length;
        const variance = values.reduce((s, v) => s + (v - avg) ** 2, 0) / (values.length - 1);
        return values.length === 1 ? 0 : Math.sqrt(variance);
      }
      case 'VARIANCE': {
        const avg = values.reduce((a, b) => a + b, 0) / values.length;
        return values.length === 1 ? 0 : values.reduce((s, v) => s + (v - avg) ** 2, 0) / (values.length - 1);
      }
      case 'LISTAGG': {
        // LISTAGG(expr, delimiter) — collect string values
        const strVals: string[] = [];
        const ordered = this.orderedByWithinGroup(expr, groupRows, columns);
        for (const row of ordered) {
          const val = this.evaluateExpression(expr.args[0], row, columns);
          if (val != null) strVals.push(String(val));
        }
        const delimiter = expr.args.length > 1
          ? String(this.evaluateExpression(expr.args[1], groupRows[0], columns) ?? ',')
          : '';
        const joined = strVals.join(delimiter);
        if (joined.length <= 4000) return joined;
        const overflow = expr.listaggOverflow;
        if (overflow === undefined || !overflow.truncate) throw oracleFailure(ORACLE_ERRORS.ORA_01489);
        let kept = 0;
        let text = '';
        while (kept < strVals.length) {
          const candidate = text + strVals[kept] + delimiter;
          const suffix = overflow.indicator + (overflow.withCount ? `(${strVals.length - kept - 1})` : '');
          if (candidate.length + suffix.length > 4000) break;
          text = candidate;
          kept++;
        }
        return text + overflow.indicator + (overflow.withCount ? `(${strVals.length - kept})` : '');
      }
      default: return null;
    }
  }

  private castToUserType(operand: CellValue, source: Expression, target: UserType, assigned = false, expected?: string): CellValue {
    if (operand === null) return null;
    const instance = asTypeInstance(operand);
    const { owner, typeName } = target.type;
    if (instance === null || (instance.kind === 'OBJECT') !== (target.form === 'object') || (assigned && instance.typeName !== typeName)) {
      throw oracleFailureAt(source.position.offset, ORACLE_ERRORS.ORA_00932, expected ?? `${owner}.${typeName}`, instance === null ? typeof operand === 'number' ? 'NUMBER' : 'CHAR' : `${instance.owner}.${instance.typeName}`);
    }
    if (instance.owner === owner && instance.typeName === typeName) return operand;
    const wanted = target.form === 'collection' ? elementTypeOf(target.type).precision : undefined;
    if (instance.elementLength !== undefined && wanted !== undefined && instance.elementLength > wanted) throw oracleFailureAt(source.position.offset, ORACLE_ERRORS.ORA_22814);
    return this.typeElements.instanceOf(target, instance.values.map(value => ({ value: value as CellValue, position: source.position.offset })), source.position.offset);
  }

  private implicitDate(text: string): string {
    const session = this.context.session as { nlsDateFormat?: string; nls?: NlsSettings } | undefined;
    return parseDateText(text, tokenizeDateInputFormat(session?.nlsDateFormat ?? 'DD-MON-RR'), session?.nls?.dateTextLocale());
  }

  private implicitDateTime(text: string, kind: DateTimeKind): string {
    if (kind === 'DATE') return this.implicitDate(text);
    const session = this.context.session as { nlsTimestampFormat?: string; nlsTimestampTzFormat?: string; nls?: NlsSettings } | undefined;
    const locale = session?.nls?.dateTextLocale();
    if (kind !== 'TIMESTAMP WITH TIME ZONE') return parseTimestampText(text, session?.nlsTimestampFormat ?? DEFAULT_TIMESTAMP_FORMAT, locale);
    const { wall, zone } = parseZonedTimestampText(text, session?.nlsTimestampTzFormat ?? `${DEFAULT_TIMESTAMP_FORMAT} TZR`, locale);
    return attachTimeZone(wall, zone === '' ? this.oracleClock().sessionTimeZone : zone);
  }

  private characterAsDateTime(value: CellValue, source: ColumnDataType, target: ColumnDataType, offset: number | undefined): CellValue {
    const kind = dateTimeKindOf(target.name);
    if (typeof value !== 'string' || kind === null || !isCharacterType(source)) return value;
    try {
      return this.implicitDateTime(value, kind);
    } catch (error) {
      if (!(error instanceof OracleError) || error.position !== undefined || offset === undefined) throw error;
      throw new OracleError(oracleErrorCode(error.message), error.message, offset);
    }
  }

  private castOperand(operand: CellValue, source: Expression, targetType: TypeSpec, columns: StorageColMeta[]): CellValue {
    if (operand === null || asTypeInstance(operand) !== null) {
      const target = findUserType(this.instance.types, targetType.written ?? targetType.name, this.context.currentSchema);
      if (target !== undefined) return this.castToUserType(operand, source, target);
    }
    if (targetType.name.toUpperCase() === 'DATE' && typeof operand === 'string' && isCharacterType(this.typeOfExpression(source, columns))) {
      return this.implicitDate(operand);
    }
    return this.castValue(operand, targetType.name.toUpperCase(), targetType);
  }

  private orderedByWithinGroup(expr: FunctionCallExpr, groupRows: StorageRow[], columns: StorageColMeta[]): StorageRow[] {
    const items = expr.withinGroup;
    if (items === undefined) return groupRows;
    return [...groupRows].sort((a, b) => {
      for (const item of items) {
        const order = this.compareWithOrderSpec(this.evaluateExpression(item.expr, a, columns), this.evaluateExpression(item.expr, b, columns), item);
        if (order !== 0) return order;
      }
      return 0;
    });
  }

  private evaluateJsonAggregate(name: string, expr: FunctionCallExpr, groupRows: StorageRow[], columns: StorageColMeta[]): CellValue {
    if (groupRows.length === 0) return null;
    const clause = expr.args[expr.args.length - 1];
    const marker = clause?.type === 'Literal' && typeof clause.value === 'string' && clause.value.startsWith('\u0001') ? JSON.parse(clause.value.slice(1)) as Array<{ text: string; quoted: boolean }> : [];
    const operands = marker.length > 0 ? expr.args.slice(0, -1) : expr.args;
    const ordered = this.orderedByWithinGroup(expr, groupRows, columns);
    if (name === 'JSON_ARRAYAGG') {
      const values = ordered.map(row => this.evaluateExpression(operands[0], row, columns));
      return jsonArrayText(values, jsonAggregateNullHandling(marker, 'ABSENT') === 'NULL');
    }
    const pairs = ordered.map((row): [CellValue, CellValue] => [this.evaluateExpression(operands[0], row, columns), this.evaluateExpression(operands[1], row, columns)]);
    return jsonObjectText(pairs, jsonAggregateNullHandling(marker, 'NULL') === 'ABSENT');
  }

  private hypotheticalRank(name: string, expr: FunctionCallExpr, groupRows: StorageRow[], columns: StorageColMeta[]): CellValue {
    const order = expr.withinGroup!;
    const hypothetical = expr.args.map(arg => this.evaluateExpression(arg, [], []));
    const keyOf = (row: StorageRow): CellValue[] => order.map(item => this.evaluateExpression(item.expr, row, columns));
    const compare = (left: CellValue[], right: CellValue[]): number => {
      for (let position = 0; position < order.length; position++) {
        const outcome = this.compareWithOrderSpec(left[position], right[position], order[position]);
        if (outcome !== 0) return outcome;
      }
      return 0;
    };
    const keys = groupRows.map(keyOf);
    const before = keys.filter(key => compare(key, hypothetical) < 0);
    if (name === 'RANK') return before.length + 1;
    if (name === 'DENSE_RANK') return new Set(before.map(key => JSON.stringify(key))).size + 1;
    if (name === 'PERCENT_RANK') return keys.length === 0 ? 0 : before.length / keys.length;
    return (keys.filter(key => compare(key, hypothetical) <= 0).length + 1) / (keys.length + 1);
  }

  private evaluateStatisticalAggregate(name: string, expr: FunctionCallExpr, groupRows: StorageRow[], columns: StorageColMeta[]): CellValue {
    if (name === 'PERCENTILE_CONT' || name === 'PERCENTILE_DISC') {
      const fraction = Number(this.evaluateExpression(expr.args[0], [], []));
      const order = expr.withinGroup?.[0];
      if (!order) return null;
      const values = groupRows.map(row => this.evaluateExpression(order.expr, row, columns)).filter(v => v != null).map(Number).sort((a, b) => a - b);
      if (order.direction === 'DESC') values.reverse();
      return percentile(name, fraction, values);
    }
    if (isPairAggregate(name)) {
      const ys: number[] = [];
      const xs: number[] = [];
      for (const row of groupRows) {
        const y = this.evaluateExpression(expr.args[0], row, columns);
        const x = this.evaluateExpression(expr.args[1], row, columns);
        if (y != null && x != null) { ys.push(Number(y)); xs.push(Number(x)); }
      }
      return pairAggregate(name, ys, xs);
    }
    const raw = groupRows.map(row => this.evaluateExpression(expr.args[0], row, columns)).filter(v => v != null);
    return singleValueAggregate(name, raw.map(Number), raw);
  }

  private evaluateConditionAggregate(expr: Expression, groupRows: StorageRow[], columns: StorageColMeta[]): boolean {
    return this.evaluateCondition(this.groundGrouped(expr, groupRows, columns), groupRows[0] || [], columns);
  }

  private mentionsAlias(expr: Expression, items: readonly SelectItem[]): boolean {
    return this.withAliasesResolved(expr, items) !== expr;
  }

  private withAliasesResolved(expr: Expression, items: readonly SelectItem[]): Expression {
    const replaced = (node: unknown): unknown => {
      if (node === null || typeof node !== 'object') return node;
      if (Array.isArray(node)) {
        const copies = node.map(replaced);
        return copies.some((copy, index) => copy !== node[index]) ? copies : node;
      }
      const candidate = node as Expression;
      if (candidate.type === 'SubqueryExpr') return node;
      if (candidate.type === 'Identifier') {
        const item = candidate.table === undefined ? items.find(selected => selected.alias?.toUpperCase() === candidate.name.toUpperCase()) : undefined;
        return item === undefined ? node : item.expr;
      }
      const copies = Object.entries(node).map(([key, value]) => [key, key === 'position' ? value : replaced(value)] as const);
      return copies.some(([key, value]) => value !== (node as unknown as Record<string, unknown>)[key]) ? Object.fromEntries(copies) : node;
    };
    return replaced(expr) as Expression;
  }

  private readsOnlySelected(expr: Expression, selected: StorageColMeta[]): boolean {
    try {
      this.assertIdentifiersResolve([expr], selected);
      return true;
    } catch {
      return false;
    }
  }

  private resolveOrderByIndex(
    expr: Expression,
    selectCols: { name: string; alias?: string; colIndex: number; expr?: Expression }[],
    sourceCols: StorageColMeta[]
  ): number {
    // By column position number
    if (expr.type === 'Literal' && expr.dataType === 'number') {
      const position = Number(expr.value);
      if (position < 1 || position > selectCols.length) throw new OracleError(1785, 'ORDER BY item must be the number of a SELECT-list expression');
      return position - 1;
    }
    // By name/alias in SELECT list first
    if (expr.type === 'Identifier') {
      const name = expr.name.toUpperCase();
      const table = expr.table?.toUpperCase();

      // If qualified (e.g. E.DEPARTMENT_ID), try to match in select cols directly
      if (!table) {
        const idx = selectCols.findIndex(c => (c.alias || c.name).toUpperCase() === name || c.name.toUpperCase() === name);
        if (idx >= 0) return idx;
      }

      // Fall through to source columns — use resolveColumnIndex for ambiguity detection
      // This will throw ORA-00918 if the column is ambiguous in source
      const srcIdx = this.resolveColumnIndex(expr, sourceCols);
      if (srcIdx >= 0) {
        // Map source column index to select column index if possible
        const selIdx = selectCols.findIndex(c => c.colIndex === srcIdx);
        if (selIdx >= 0) return selIdx;
      }
    }
    return -1;
  }

  private resolveOrderByIndexGrouped(
    expr: Expression,
    selectItems: SelectItem[],
    sourceCols: StorageColMeta[]
  ): number {
    if (expr.type === 'Literal' && expr.dataType === 'number') {
      const position = Number(expr.value);
      if (position < 1 || position > selectItems.length) throw new OracleError(1785, 'ORDER BY item must be the number of a SELECT-list expression');
      return position - 1;
    }
    if (expr.type === 'Identifier') {
      const name = expr.name.toUpperCase();
      const idx = selectItems.findIndex(item => {
        if (item.alias && item.alias.toUpperCase() === name) return true;
        if (item.expr.type === 'Identifier' && item.expr.name.toUpperCase() === name) return true;
        return false;
      });
      if (idx >= 0) return idx;
    }
    return -1;
  }

  // ── Set Operations ─────────────────────────────────────────────

  private executeSetOperation(stmt: SelectStatement): ResultSet {
    const tailOf = (query: SelectStatement): SelectStatement => query.setOp ? tailOf(query.setOp.right) : query;
    const tail = tailOf(stmt);
    if (tail.orderBy === undefined && tail.fetch === undefined) return this.combineSetOperation(stmt);
    const order = tail.orderBy ?? [];
    const withoutTail = (query: SelectStatement): SelectStatement => query.setOp
      ? { ...query, setOp: { ...query.setOp, right: withoutTail(query.setOp.right) } }
      : { ...query, orderBy: undefined, fetch: undefined };
    const combined = this.combineSetOperation(withoutTail(stmt), order.length === 0);
    let rows = combined.rows;
    const positions = order.map(item => {
      const key = item.expr;
      if (key.type === 'Literal' && typeof key.value === 'number') {
        if (!Number.isInteger(key.value) || key.value < 1 || key.value > combined.columns.length) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01785), ORACLE_ERRORS.ORA_01785.replace(/^ORA-\d+: /, ''), key.position.offset);
        return key.value - 1;
      }
      const position = key.type === 'Identifier' && key.table === undefined && !stmt.columns.some(selected => selected.expr.type === 'Star')
        ? combined.columns.findIndex(column => column.name.toUpperCase() === key.name.toUpperCase())
        : -1;
      if (position < 0) {
        if (key.type === 'Identifier') throw new OracleError(904, `${quotedIdentifier(key.name.toUpperCase())}: invalid identifier`, key.position.offset);
        throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01785), ORACLE_ERRORS.ORA_01785.replace(/^ORA-\d+: /, ''), key.position.offset);
      }
      return position;
    });
    const compare = (left: Row, right: Row): number => {
      for (let index = 0; index < order.length; index++) {
        const outcome = this.compareWithOrderSpec(left[positions[index]], right[positions[index]], order[index]);
        if (outcome !== 0) return outcome;
      }
      return 0;
    };
    if (order.length > 0) {
      rows = [...rows];
      this.noteSort(rows.length);
      rows.sort(compare);
    }
    if (tail.fetch) rows = this.applyFetchClause(rows, tail.fetch, order.length > 0 ? (last, candidate) => compare(last, candidate) === 0 : undefined);
    return queryResult(combined.columns, rows);
  }

  private combineSetOperation(stmt: SelectStatement, delivers = true): ResultSet {
    const operands: SelectStatement[] = [];
    const operators: SetOperator[] = [];
    for (let query: SelectStatement | undefined = stmt; query !== undefined; query = query.setOp?.right) {
      operands.push({ ...query, setOp: undefined });
      if (query.setOp !== undefined) operators.push(query.setOp.op);
    }
    const results: ResultSet[] = [];
    const combined = (): Row[] => results.slice(1).reduce((rows, result, at) => this.combineRows(operators[at], rows, result.rows), results[0]?.rows ?? []);
    for (const [at, operand] of operands.entries()) {
      try {
        results.push(this.executeSelect(operand));
      } catch (failure) {
        const partial = rowsBeforeFailure(failure)?.result;
        const described = results[0] ?? partial;
        const concatenates = delivers && operators.slice(Math.max(0, at - 1)).every(operator => operator === 'UNION_ALL');
        const rows = concatenates ? [...combined(), ...(partial?.rows ?? [])] : [];
        noteRowsBeforeFailure(failure, concatenates && described !== undefined ? { query: stmt.columns, result: queryResult(described.columns, rows) } : undefined);
        throw failure;
      }
    }
    const [first] = results;
    for (const { expr: ordered } of operands.flatMap(({ orderBy }) => orderBy ?? [])) {
      if (ordered.type === 'Identifier' && ordered.table === undefined && (stmt.columns.some(selected => selected.expr.type === 'Star') || !first.columns.some(column => column.name.toUpperCase() === ordered.name.toUpperCase()))) {
        throw new OracleError(904, `${quotedIdentifier(ordered.name.toUpperCase())}: invalid identifier`, ordered.position.offset);
      }
    }
    this.requireLikeOperands(operands, results);
    if (operators.some(operator => operator !== 'UNION_ALL') && first.columns.some(column => column.dataType.baseType === 'XMLTYPE')) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_22950);
    const columns = first.columns.map((column, index) => {
      const typed = results.filter((_, at) => !isNullLiteralItem(operands[at], index)).map(result => result.columns[index].dataType);
      return { ...column, dataType: typed.length === 0 ? results[results.length - 1].columns[index].dataType : commonType(typed, 'union', this.bytesPerCharacter()) };
    });
    return queryResult(columns, combined());
  }

  private requireLikeOperands(operands: readonly SelectStatement[], results: readonly ResultSet[]): void {
    const following: (string | null)[] = results[0].columns.map(() => null);
    for (let at = operands.length - 1; at >= 0; at--) {
      const { columns } = results[at];
      if (at < operands.length - 1) {
        if (columns.length !== results[at + 1].columns.length) throw new OracleError(1789, 'query block has incorrect number of result columns');
        this.refuseUnlikePolicedOperands({ ...operands[at], setOp: { op: 'UNION_ALL', right: operands[at + 1] } }, results[at], results[at + 1]);
      }
      columns.forEach((column, index) => {
        const family = isNullLiteralItem(operands[at], index) ? null : typeFamily(column.dataType);
        if (family !== null && (following[index] ?? null) !== null && family !== following[index]) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01790), ORACLE_ERRORS.ORA_01790.replace(/^ORA-\d+: /, ''), operands[at].columns[index]?.expr.position.offset);
        following[index] = family ?? following[index] ?? null;
      });
    }
  }

  private combineRows(operator: SetOperator, left: readonly Row[], right: readonly Row[]): Row[] {
    if (operator === 'UNION_ALL') return [...left, ...right];
    const seen = new Set<string>();
    const onRight = operator === 'UNION' ? null : new Set(right.map(row => this.collatedKey(row)));
    return (onRight === null ? [...left, ...right] : left).filter((row) => {
      const key = this.collatedKey(row);
      if (seen.has(key) || (onRight !== null && onRight.has(key) !== (operator === 'INTERSECT'))) return false;
      seen.add(key);
      return true;
    });
  }

  // ── CONNECT BY (hierarchical queries) ────────────────────────────

  private *connectBySteps(rows: StorageRow[], columns: StorageColMeta[], connectBy: ConnectByClause, siblingsOrder?: OrderByItem[]): Generator<void, StorageRow[], void> {
    // Find root rows (matching START WITH if present)
    let rootRows: StorageRow[];
    if (connectBy.startWith) {
      rootRows = rows.filter(row => this.evaluateCondition(connectBy.startWith!, row, columns));
    } else {
      rootRows = [...rows];
    }

    // Add a LEVEL pseudo-column to column metadata if not present
    const levelColName = '__CONNECT_BY_LEVEL__';
    const hasLevelCol = columns.some(c => c.name === levelColName);
    if (!hasLevelCol) {
      columns.push({
        name: levelColName,
        dataType: parseOracleType('NUMBER'),
        ordinalPosition: columns.length,
        _qualifiedNames: ['LEVEL', levelColName],
      } as StorageColMeta & { _qualifiedNames: string[] });
      // Extend existing rows with null for the new column
      for (const row of rows) row.push(null);
    }
    const levelIdx = columns.findIndex(c => c.name === levelColName);
    const hiddenIndex = (name: string, alias: string): number => {
      const existing = columns.findIndex(c => c.name === name);
      if (existing >= 0) return existing;
      columns.push({ name, dataType: parseOracleType('NUMBER'), ordinalPosition: columns.length, _qualifiedNames: [alias, name] } as StorageColMeta & { _qualifiedNames: string[] });
      for (const row of rows) row.push(null);
      return columns.length - 1;
    };
    const leafIdx = hiddenIndex('__CONNECT_BY_ISLEAF__', 'CONNECT_BY_ISLEAF');
    const cycleIdx = hiddenIndex('__CONNECT_BY_ISCYCLE__', 'CONNECT_BY_ISCYCLE');
    const rootIdx = hiddenIndex('__CONNECT_BY_ROOT__', '__CONNECT_BY_ROOT__');
    const pathIdx = hiddenIndex('__CONNECT_BY_PATH__', '__CONNECT_BY_PATH__');
    const siblingKeys = (row: StorageRow): CellValue[] => (siblingsOrder ?? []).map(item => this.evaluateExpression(item.expr, row, columns));
    const siblingOrder = (a: StorageRow, b: StorageRow): number => {
      for (let i = 0; i < (siblingsOrder?.length ?? 0); i++) {
        const order = this.compareWithOrderSpec(siblingKeys(a)[i], siblingKeys(b)[i], siblingsOrder![i]);
        if (order !== 0) return order;
      }
      return 0;
    };

    const result: StorageRow[] = [];
    const visited = new Set<string>();
    const referencesPrior = containsPrior(connectBy.condition);
    const depthCap = referencesPrior ? CONNECT_BY_LOOP_DEPTH : Number.POSITIVE_INFINITY;

    interface Walk { row: StorageRow; level: number; next: number; key: string | null; children?: StorageRow[]; hadChild: boolean }
    const stack: Walk[] = [];

    const origins = new WeakMap<StorageRow, StorageRow>();
    const enter = (row: StorageRow, level: number, parent?: StorageRow): void => {
      if (referencesPrior && !connectBy.noCycle && stack.some(walk => origins.get(walk.row) === origins.get(row))) throw oracleFailure(ORACLE_ERRORS.ORA_01436);
      const key = connectBy.noCycle ? JSON.stringify(row.map((value, position) => (position === levelIdx || position === rootIdx || position === pathIdx || position === leafIdx || position === cycleIdx ? null : value))) : null;
      if (key !== null && visited.has(key)) { if (parent !== undefined) parent[cycleIdx] = 1; return; }
      if (level > depthCap) return;
      if (key !== null) visited.add(key);
      result.push(row);
      if (result.length > CONNECT_BY_MAX_ROWS) throw new OracleError(30009, 'Not enough memory for CONNECT BY operation');
      stack.push({ row, level, next: 0, key, hadChild: false });
    };

    const orderedRoots = siblingsOrder ? [...rootRows].sort(siblingOrder) : rootRows;
    for (const root of orderedRoots) {
      const rootWithLevel = [...root];
      origins.set(rootWithLevel, root);
      rootWithLevel[levelIdx] = 1;
      rootWithLevel[rootIdx] = rootWithLevel as unknown as CellValue;
      rootWithLevel[pathIdx] = { row: rootWithLevel, parent: null } as unknown as CellValue;
      enter(rootWithLevel, 1);
      let walked = 0;
      while (stack.length > 0) {
        if ((++walked & 255) === 0 && this.sliceSpent()) yield;
        const top = stack[stack.length - 1];
        if (top.children === undefined) {
          const matching: StorageRow[] = [];
          for (const candidate of rows) {
            const childWithLevel = [...candidate];
            origins.set(childWithLevel, candidate);
            childWithLevel[levelIdx] = top.level + 1;
            if (this.evaluateConnectByCondition(connectBy.condition, top.row, childWithLevel, columns)) {
              childWithLevel[rootIdx] = top.row[rootIdx];
              childWithLevel[pathIdx] = { row: childWithLevel, parent: top.row[pathIdx] } as unknown as CellValue;
              matching.push(childWithLevel);
            }
          }
          top.children = siblingsOrder ? matching.sort(siblingOrder) : matching;
        }
        if (top.next >= top.children.length) {
          if (top.key !== null) visited.delete(top.key);
          top.row[leafIdx] = top.hadChild ? 0 : 1;
          if (top.row[cycleIdx] !== 1) top.row[cycleIdx] = 0;
          stack.pop();
          continue;
        }
        const next = top.children[top.next++];
        const before = result.length;
        enter(next, top.level + 1, top.row);
        if (result.length > before) top.hadChild = true;
      }
    }

    return result;
  }

  private evaluateConnectByCondition(
    expr: Expression, parentRow: StorageRow, childRow: StorageRow, columns: StorageColMeta[]
  ): boolean {
    // Handle PRIOR keyword: In CONNECT BY PRIOR x = y, PRIOR binds to the parent row
    if (expr.type === 'BinaryExpr') {
      if (expr.operator === 'AND') {
        return this.evaluateConnectByCondition(expr.left, parentRow, childRow, columns)
            && this.evaluateConnectByCondition(expr.right, parentRow, childRow, columns);
      }
      if (expr.operator === 'OR') {
        return this.evaluateConnectByCondition(expr.left, parentRow, childRow, columns)
            || this.evaluateConnectByCondition(expr.right, parentRow, childRow, columns);
      }

      // For comparison operators, resolve PRIOR references to parent row
      const left = this.evaluateConnectByExpr(expr.left, parentRow, childRow, columns);
      const right = this.evaluateConnectByExpr(expr.right, parentRow, childRow, columns);
      return this.applyComparison(expr.operator, left, right);
    }
    return this.evaluateCondition(expr, childRow, columns);
  }

  private evaluateConnectByExpr(
    expr: Expression, parentRow: StorageRow, childRow: StorageRow, columns: StorageColMeta[]
  ): CellValue {
    // PRIOR identifier → evaluate against parent row
    if (expr.type === 'UnaryExpr' && expr.operator === 'PRIOR') {
      return this.evaluateExpression(expr.operand, parentRow, columns);
    }
    // Regular expression → evaluate against child row
    return this.evaluateExpression(expr, childRow, columns);
  }

  // ── MERGE ──────────────────────────────────────────────────────────

  private executeMerge(stmt: MergeStatement): ResultSet {
    this.requireWritableTransaction();
    const { schema, name } = this.resolveDmlTarget(stmt.target.schema, stmt.target.name);
    const view = this.storage.getViewMeta(schema, name);
    if (view) return this.executeViewMerge(stmt, schema, view);
    return this.mergeIntoTable(stmt, schema, name, () => this.mergeSource(stmt));
  }

  private executeViewMerge(stmt: MergeStatement, schema: string, view: ViewMeta, loaded?: MergeSource, above: ViewRestriction = {}): ResultSet {
    this.targetPrivileges(() => this.requireMergeTarget(stmt, schema, view.name, stmt.target.name));
    const targetOffset = this.offsetOfWord(stmt.target.name, 0) ?? 0;
    if (this.storage.getTriggersForTable(schema, view.name).some(trigger => trigger.timing === 'INSTEAD OF')) {
      throw this.positionedFailure(this.mergeSourceOffset(stmt), ORACLE_ERRORS.ORA_38106);
    }
    if (this.joinViewFor(schema, view.name) !== null) throw this.positionedFailure(targetOffset, ORACLE_ERRORS.ORA_38106);
    const classification = classifyViewForDml(view, query => this.selectHasAggregates(query.columns));
    if (classification.kind === 'READ_ONLY') throw this.positionedFailure(targetOffset, ORACLE_ERRORS.ORA_42399);
    if (classification.kind === 'NOT_UPDATABLE') throw this.positionedFailure(0, ORACLE_ERRORS.ORA_01446);
    const target = classification.view;
    const source = loaded ?? this.mergeSource(stmt);
    const correlation = (stmt.target.alias ?? stmt.target.name).toUpperCase();
    this.validateMergeAssignments(stmt, { columns: target.viewColumns.map(name => ({ name })) } as unknown as TableMeta, correlation, source.columns);
    const merged: MergedViewTarget = {
      correlation, sourceColumns: new Set(source.columns.map(column => column.name.toUpperCase())),
      unknownColumn: written => this.positionedFailure(written.position.offset, ORACLE_ERRORS.ORA_00904, `${written.table!.toUpperCase()}"."${written.name.toUpperCase()}`),
    };
    const inBase = (expr: Expression): Expression => substituteMergedColumns(expr, target, merged);
    const optional = (expr: Expression | undefined): Expression | undefined => (expr === undefined ? undefined : inBase(expr));
    const baseColumn = (written: { column: string; position: { offset: number } }): string => {
      const base = target.baseColumns[target.viewColumns.findIndex(column => column.toUpperCase() === written.column.toUpperCase())];
      if (base === null) throw this.positionedFailure(this.offsetOfWord(written.column, written.position.offset) ?? 0, ORACLE_ERRORS.ORA_01733);
      return base;
    };
    const { whenMatched, whenNotMatched } = stmt;
    const rewritten: MergeStatement = {
      ...stmt,
      target: { ...this.viewBaseRef(stmt.target, target, schema), alias: correlation },
      on: inBase(stmt.on),
      whenMatched: whenMatched && {
        assignments: whenMatched.assignments.map(assignment => ({ ...assignment, column: baseColumn(assignment), value: inBase(assignment.value) })),
        where: optional(whenMatched.where), deleteWhere: optional(whenMatched.deleteWhere),
      },
      whenNotMatched: whenNotMatched && {
        ...whenNotMatched,
        columnTargets: whenNotMatched.columnTargets.map(written => ({ ...written, column: baseColumn(written) })),
        columns: (whenNotMatched.columns.length > 0 ? whenNotMatched.columns : target.viewColumns).map(column => baseColumn({ column, position: { offset: targetOffset } })),
      },
    };
    const restriction: ViewRestriction = {
      visible: conjunction(target.where === undefined ? undefined : correlatedTo(target.where, correlation), optional(above.visible)),
      check: conjunction(target.checkOption ? target.where : undefined, above.check === undefined ? undefined : substituteViewColumns(above.check, target)),
    };
    const previous = this.viewDmlOwner;
    this.viewDmlOwner = schema;
    try {
      const base = this.resolveDmlTarget(rewritten.target.schema, rewritten.target.name);
      const nested = this.storage.getViewMeta(base.schema, base.name);
      if (nested) return this.executeViewMerge(rewritten, base.schema, nested, source, restriction);
      return this.mergeIntoTable(rewritten, base.schema, base.name, () => source, restriction);
    } finally {
      this.viewDmlOwner = previous;
    }
  }

  private mergeSourceOffset(stmt: MergeStatement): number {
    const source = stmt.source.type === 'TableRef' ? this.offsetOfWord(stmt.source.name, Math.max(0, this._lastSqlText.search(/\busing\b/i))) : null;
    return source ?? this.offsetOfWord(stmt.target.name, 0) ?? 0;
  }

  private mergeSource(stmt: MergeStatement): MergeSource {
    let sourceRows: StorageRow[];
    let sourceCols: StorageColMeta[];
    if (stmt.source.type === 'TableRef') {
      const loaded = this.loadTable(stmt.source);
      sourceRows = loaded.rows;
      sourceCols = loaded.columns;
      if (sourceCols.some(column => (column as RedactableColumn)._redaction !== undefined)) this.refuse(ORACLE_ERRORS.ORA_28081);
    } else if (isComputedTable(stmt.source)) {
      const loaded = this.loadTableReference(stmt.source);
      sourceRows = loaded.rows;
      sourceCols = loaded.columns;
    } else {
      const sourceQuery = stmt.source.query;
      const subResult = this.refusingRedactedValues(sourceQuery, () => this.executeSelect(sourceQuery));
      sourceRows = subResult.rows as StorageRow[];
      sourceCols = subResult.columns.map((c, i) => ({
        name: c.name, dataType: c.dataType, ordinalPosition: i,
      }));
    }
    return { rows: sourceRows, columns: sourceCols };
  }

  private mergeIntoTable(stmt: MergeStatement, targetSchema: string, targetName: string, loadSource: () => MergeSource, restriction: ViewRestriction = {}): ResultSet {
    const targetMeta = this.requireTableMeta(targetSchema, targetName);
    this.changesRowsOf(targetSchema, targetName, true);
    this.targetPrivileges(() => this.requireMergeTarget(stmt, targetSchema, targetName, stmt.target.name));
    this.requireTableWritable(targetMeta);
    if (targetMeta.cluster !== undefined) this.clusters.requireUsable(targetMeta, this.offsetOfWord(targetName, 0) ?? 0);
    const { rows: sourceRows, columns: sourceCols } = loadSource();
    const touchedTargets = new Set<number>();
    const targetAlias = (stmt.target.alias || stmt.target.name).toUpperCase();
    this.validateMergeAssignments(stmt, targetMeta, targetAlias, sourceCols);
    this.txn.begin();
    this.txn.createSavepoint(MERGE_STATEMENT_SAVEPOINT);
    const updatedColumns = stmt.whenMatched?.assignments.map(assignment => assignment.column.toUpperCase());
    const fireAroundRows = (timing: 'BEFORE' | 'AFTER'): void => {
      if (stmt.whenNotMatched !== undefined) this.fireStatementTriggers(targetSchema, targetName, targetMeta, 'INSERT', timing, updatedColumns);
      if (stmt.whenMatched !== undefined) this.fireStatementTriggers(targetSchema, targetName, targetMeta, 'UPDATE', timing, updatedColumns);
      if (stmt.whenMatched?.deleteWhere !== undefined) this.fireStatementTriggers(targetSchema, targetName, targetMeta, 'DELETE', timing, updatedColumns);
    };
    try {
      const references = this.referencesOf(stmt);
      fireAroundRows('BEFORE');
      const merged = this.applyMerge(stmt, { targetSchema, targetName, targetMeta, targetAlias, sourceRows, sourceCols, touchedTargets, references, ...restriction });
      references?.settle();
      fireAroundRows('AFTER');
      return merged;
    } catch (error) {
      this.txn.rollbackToSavepoint(MERGE_STATEMENT_SAVEPOINT);
      throw error;
    }
  }

  private requireMergeTarget(stmt: MergeStatement, schema: string, table: string, written: string): void {
    try {
      this.requireMergePrivileges(stmt, schema, table);
    } catch (refusal) {
      if (!(refusal instanceof OracleError)) throw refusal;
      throw oracleFailureAt(this.offsetOfWord(written, 0) ?? 0, refusal.message);
    }
  }

  private requireMergePrivileges(stmt: MergeStatement, schema: string, table: string): void {
    const { whenMatched, whenNotMatched } = stmt;
    if (whenMatched !== undefined) {
      this.privileges.requireObjectAccess(schema, table, 'UPDATE');
      this.privileges.requireColumnAccess(schema, table, 'UPDATE', whenMatched.assignments.map(assignment => assignment.column));
      if (whenMatched.deleteWhere !== undefined) this.privileges.requireObjectAccess(schema, table, 'DELETE');
    }
    if (whenNotMatched === undefined) return;
    this.privileges.requireObjectAccess(schema, table, 'INSERT');
    this.privileges.requireColumnAccess(schema, table, 'INSERT', whenNotMatched.columns);
  }

  private namesAnObject(name: string): boolean {
    if (SYS_PACKAGE_NAMES.has(name) || builtinPackageRegistry.list().some(entry => entry.fullName.toUpperCase().startsWith(`${name}.`))) return true;
    if (this.catalog.getStoredUnits().some(unit => unit.name.toUpperCase() === name || unit.name.toUpperCase().startsWith(`${name}.`))) return true;
    if (this.catalog.userExists(name)) return true;
    const schema = this.context.currentSchema.toUpperCase();
    return this.storage.getSequence?.(schema, name) != null || this.storage.getSequence?.('SYS', name) != null;
  }

  private rejectAggregateIn(condition: Expression | undefined): void {
    if (condition === undefined) return;
    const find = (node: unknown): FunctionCallExpr | null => {
      if (node === null || typeof node !== 'object') return null;
      if (Array.isArray(node)) { for (const child of node) { const hit = find(child); if (hit !== null) return hit; } return null; }
      const candidate = node as { type?: string; name?: string; over?: unknown };
      if (candidate.type === 'SubqueryExpr' || candidate.type === 'SelectStatement') return null;
      if (candidate.type === 'FunctionCall' && !lacksItsWindow(node as FunctionCallExpr) && (isAggregateFunction(String(candidate.name).toUpperCase()) || isHypotheticalAggregate(candidate))) return node as FunctionCallExpr;
      for (const [key, value] of Object.entries(node)) { if (key === 'position') continue; const hit = find(value); if (hit !== null) return hit; }
      return null;
    };
    const aggregate = find(condition);
    if (aggregate !== null) throw this.positionedFailure(aggregate.position.offset, ORACLE_ERRORS.ORA_00934);
    this.rejectWindowsIn(condition);
  }

  private rejectPseudocolumnsInSiblingsOrder(stmt: SelectStatement): void {
    const pseudocolumns = ['LEVEL', 'ROWNUM', 'CONNECT_BY_ISLEAF', 'CONNECT_BY_ISCYCLE'];
    for (const item of stmt.orderBy ?? []) {
      for (const name of pseudocolumns) {
        const direct = this.findIdentifierNamed(item.expr, name);
        if (direct !== null) throw this.positionedFailure(direct.position.offset, ORACLE_ERRORS.ORA_00976);
      }
      if (item.expr.type !== 'Identifier' || item.expr.table !== undefined) continue;
      const written = item.expr.name.toUpperCase();
      const aliased = stmt.columns.find(column => column.alias?.toUpperCase() === written);
      if (aliased !== undefined && pseudocolumns.some(name => this.findIdentifierNamed(aliased.expr, name) !== null)) throw this.positionedFailure(item.expr.position.offset, ORACLE_ERRORS.ORA_00976);
    }
  }

  private findIdentifierNamed(node: unknown, name: string): IdentifierExpr | null {
    if (node === null || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const child of node) { const hit = this.findIdentifierNamed(child, name); if (hit !== null) return hit; } return null; }
    const candidate = node as { type?: string; name?: string };
    if (candidate.type === 'SubqueryExpr' || candidate.type === 'SelectStatement') return null;
    if (candidate.type === 'Identifier' && candidate.name?.toUpperCase() === name) return node as IdentifierExpr;
    for (const [key, value] of Object.entries(node)) { if (key === 'position') continue; const hit = this.findIdentifierNamed(value, name); if (hit !== null) return hit; }
    return null;
  }

  private findPriorPseudocolumn(node: unknown): IdentifierExpr | null {
    if (node === null || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const child of node) { const hit = this.findPriorPseudocolumn(child); if (hit !== null) return hit; } return null; }
    const candidate = node as { type?: string; operator?: string; operand?: { type?: string; name?: string } };
    if (candidate.type === 'SubqueryExpr' || candidate.type === 'SelectStatement') return null;
    if (candidate.type === 'UnaryExpr' && candidate.operator === 'PRIOR' && candidate.operand?.type === 'Identifier' && candidate.operand.name?.toUpperCase() === 'LEVEL') return candidate.operand as IdentifierExpr;
    for (const [key, value] of Object.entries(node)) { if (key === 'position') continue; const hit = this.findPriorPseudocolumn(value); if (hit !== null) return hit; }
    return null;
  }

  private operandOffset(expr: Expression): number {
    return expr.type === 'ParenExpr' ? this.operandOffset(expr.expr) : expr.position.offset;
  }

  refuseFixedView(kind: Statement['type'], target: WrittenTarget | null): void {
    if (target === null || !isFixedViewName(target.name)) return;
    const name = target.name.toUpperCase();
    const schema = this.resolveSchema(target.schema);
    const catalog = this.catalog as OracleCatalog;
    if (!catalog.isFixedView(name) || (schema !== 'SYS' && (target.schema !== undefined || this.schemaObjectNameUsed(schema, name)))) return;
    const isSys = this.context.currentUser.toUpperCase() === 'SYS';
    const refusal = fixedViewRefusal(kind, target, { isSys, inSysSchema: schema === 'SYS', readsTheView: catalog.canQueryDictionaryView(this.context.currentUser, name) }, this._lastSqlText);
    if (refusal !== null) throw this.positionedFailure(refusal.offset, refusal.template);
  }

  private positionedFailure(offset: number, template: string, ...values: string[]): OracleError {
    const message = oracleError(template, ...values);
    return new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''), offset);
  }

  private findNodeOfType<T extends { type: string }>(parts: unknown, type: T['type']): T | null {
    const find = (node: unknown): T | null => {
      if (node === null || typeof node !== 'object') return null;
      if (Array.isArray(node)) { for (const child of node) { const hit = find(child); if (hit !== null) return hit; } return null; }
      if ((node as { type?: string }).type === type) return node as T;
      for (const [key, value] of Object.entries(node)) { if (key === 'position') continue; const hit = find(value); if (hit !== null) return hit; }
      return null;
    };
    return find(parts);
  }

  private rejectBindIn(parts: unknown): void {
    if (this.findNodeOfType(parts, 'BindVariable') !== null) this.refuse(ORACLE_ERRORS.ORA_01027);
  }

  private rejectSequenceIn(parts: unknown): void {
    const sequence = this.findNodeOfType<SequenceExpr>(parts, 'SequenceExpr');
    if (sequence === null) return;
    const qualifier = sequence.schema === undefined ? 0 : sequence.schema.length + 1;
    throw this.positionedFailure(sequence.position.offset + qualifier + sequence.sequenceName.length + 1, ORACLE_ERRORS.ORA_02287);
  }

  private writtenCheck(from: number): string | null {
    const span = this.writtenCheckSpan(from);
    return span === null ? null : this._lastSqlText.slice(span.open, span.close);
  }

  private writtenCheckSpan(from: number): { readonly open: number; readonly close: number } | null {
    const text = this._lastSqlText;
    const keyword = /\bcheck\s*\(/i.exec(text.slice(Math.max(0, from)));
    if (keyword === null) return null;
    const open = Math.max(0, from) + keyword.index + keyword[0].length;
    let depth = 1;
    let quoted = false;
    for (let index = open; index < text.length; index++) {
      const ch = text[index];
      if (ch === "'") quoted = !quoted;
      if (quoted) continue;
      if (ch === '(') depth++;
      if (ch === ')' && --depth === 0) return { open, close: index };
    }
    return null;
  }

  private lobTypeName(column: { dataType: { name?: string } } | undefined): string | null {
    const name = String(column?.dataType.name ?? '').toUpperCase();
    return /^(?:CLOB|NCLOB|BLOB)$/.test(name) ? name : null;
  }

  private offsetOfWord(word: string, from: number): number | null {
    const text = this._lastSqlText;
    const found = new RegExp(`(?<![\\w$#"])"?${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?(?![\\w$#\\uE000-\\uEFFF])`, 'i').exec(text.slice(from));
    return found === null ? null : from + found.index;
  }

  private unconstrainableType(typeName: string): string | null {
    const user = NATIVE_COLUMN_TYPES.has(typeName) ? undefined : findUserType(this.instance.types, typeName, this.context.currentSchema);
    if (user === undefined) return null;
    return user.form === 'object' ? 'ADT' : user.type.collType === 'TABLE' ? 'Named Table Type' : 'Named Array Type';
  }

  private refuseMandatoryNestedTable(column: import('../engine/parser/ASTNode').ColumnDefinition, typeName: string): void {
    const mandatory = column.constraints.find(constraint => constraint.constraintType === 'NOT_NULL');
    const refused = mandatory === undefined ? null : this.unconstrainableType(typeName.toUpperCase());
    if (refused === 'Named Table Type') throw this.positionedFailure(mandatory!.position.offset, ORACLE_ERRORS.ORA_02331, refused);
  }

  private rejectLobKey(columns: readonly { name: string; dataType: { name?: string } }[], keyColumns: readonly string[], from: number): void {
    for (const name of keyColumns) {
      const column = columns.find(candidate => candidate.name.toUpperCase() === name.toUpperCase());
      const refused = this.lobTypeName(column) !== null ? 'LOB' : this.unconstrainableType(String(column?.dataType.name ?? '').toUpperCase());
      if (refused !== null) throw this.positionedFailure(this.offsetOfWord(name, from) ?? 0, ORACLE_ERRORS.ORA_02329, refused);
    }
  }

  private declaredColumnsOf(statement: SelectStatement): StorageColMeta[] {
    return [...(statement.from ?? []), ...(statement.joins ?? []).map(join => join.table)].flatMap(reference => {
      if (reference.type !== 'TableRef' || reference.dbLink !== undefined) return [];
      const target = this.resolveTableTarget(reference.schema, reference.name);
      const columns = this.storage.getTableMeta(target.schema, target.name)?.columns ?? [];
      return this.qualifiedForAlias(columns, (reference.alias ?? reference.name).toUpperCase());
    });
  }

  attributesListed(typeName: string): string | undefined {
    const user = findUserType(this.instance.types, typeName, this.context.currentSchema);
    if (user === undefined) return undefined;
    if (user.form === 'collection') return this.attributesListed(user.type.elemTypeName.includes('.') ? user.type.elemTypeName : `${user.type.owner}.${user.type.elemTypeName}`) ?? '';
    return `(${user.type.attributes.map(attribute => `${attribute.name}${this.attributesListed(`${user.type.owner}.${attribute.typeName}`) ?? ''}`).join(', ')})`;
  }

  private nestedTableRestrictionIn(statement: SelectStatement): void {
    if (this.instance.types.getCollectionTypes().length === 0) return;
    const nestedTable = (written: string): string | null => {
      const user = findUserType(this.instance.types, written, this.context.currentSchema);
      return user?.form === 'collection' && user.type.collType === 'TABLE' ? `${user.type.owner}.${user.type.typeName}` : null;
    };
    const typeIn = (scope: SelectStatement) => (expression: Expression): string | null => {
      if (expression.type === 'FunctionCall') return nestedTable(expression.schema === undefined ? expression.name : `${expression.schema}.${expression.name}`);
      if (expression.type === 'CastExpr') return nestedTable(expression.targetType.written ?? expression.targetType.name);
      if (expression.type === 'Identifier' || expression.type === 'AttributeExpr') {
        const user = this.objectTypeOf(expression, this.declaredColumnsOf(scope));
        if (user?.form === 'collection' && user.type.collType === 'TABLE') return `${user.type.owner}.${user.type.typeName}`;
      }
      if (expression.type !== 'Identifier') return null;
      for (const reference of [...(scope.from ?? []), ...(scope.joins ?? []).map(join => join.table)]) {
        if (reference.type !== 'SubqueryTableRef' || (expression.table !== undefined && expression.table.toUpperCase() !== reference.alias?.toUpperCase())) continue;
        const { query } = reference;
        const item = query.columns.find(candidate => (candidate.alias ?? (candidate.expr.type === 'Identifier' ? candidate.expr.name : '')).toUpperCase() === expression.name.toUpperCase());
        if (item !== undefined) return lobTypeOfExpression(item.expr, typeIn(query));
      }
      return null;
    };
    const violation = lobViolationOf(statement, typeIn(statement), () => null, true);
    if (violation !== null) throw this.positionedFailure(violation.offset, violation.template, ...violation.values);
  }

  private rejectInstanceArgument(name: string, expr: FunctionCallExpr, row: StorageRow, columns: StorageColMeta[]): void {
    const expected = INSTANCE_REFUSING_FUNCTIONS[name];
    if (expected === undefined || expr.args.length === 0) return;
    const value = this.evaluateExpression(expr.args[0], row, columns);
    if (asTypeInstance(value) !== null) throw oracleFailureAt(expr.args[0].position.offset, ORACLE_ERRORS.ORA_00932, expected, typeOfCell(value));
  }

  private lobRestrictionIn(statement: SelectStatement): void {
    const sources: Array<{ names: string[]; columns: Array<{ name: string; type: string | null }> }> = [];
    const references = [...(statement.from ?? []), ...(statement.joins ?? []).map(join => join.table)];
    for (const reference of references) {
      if (reference.type !== 'TableRef' || reference.dbLink !== undefined) continue;
      const schema = (reference.schema ?? this.context.currentSchema).toUpperCase();
      const meta = this.storage.getTableMeta(schema, reference.name.toUpperCase());
      if (meta === undefined || meta === null) continue;
      const names = [reference.name.toUpperCase(), ...(reference.alias === undefined ? [] : [reference.alias.toUpperCase()])];
      sources.push({ names, columns: meta.columns.map(column => ({ name: column.name.toUpperCase(), type: /^(?:CLOB|NCLOB|BLOB)$/i.test(String(column.dataType.name)) ? String(column.dataType.name).toUpperCase() : null })) });
    }
    if (!sources.some(source => source.columns.some(column => column.type !== null))) return;
    const typeOf = (identifier: Expression): string | null => {
      if (identifier.type !== 'Identifier') return null;
      const scope = identifier.table === undefined ? sources : sources.filter(source => source.names.includes(identifier.table!.toUpperCase()));
      return scope.flatMap(source => source.columns).find(column => column.name === identifier.name.toUpperCase())?.type ?? null;
    };
    const starType = (qualifier: string | undefined): string | null => {
      const scope = qualifier === undefined ? sources : sources.filter(source => source.names.includes(qualifier.toUpperCase()));
      return scope.flatMap(source => source.columns).find(column => column.type !== null)?.type ?? null;
    };
    const violation = lobViolationOf(statement, typeOf, starType);
    if (violation !== null) throw this.positionedFailure(violation.offset, violation.template, ...violation.values);
  }

  private rejectTimeFieldOfDate(statement: SelectStatement): void {
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const candidate = node as { type?: string; name?: string; args?: Expression[] };
      if (candidate.type === 'SelectStatement' || candidate.type === 'SubqueryExpr') return;
      if (candidate.type === 'FunctionCall' && candidate.name?.toUpperCase() === 'EXTRACT' && candidate.args?.length === 2) {
        const [field, source] = candidate.args;
        const fieldName = field.type === 'Literal' ? String(field.value).toUpperCase() : '';
        if (/^(?:HOUR|MINUTE|SECOND|TIMEZONE_\w+)$/.test(fieldName) && this.typeOfExpression(source, []).baseType === 'DATE') throw oracleFailure(ORACLE_ERRORS.ORA_30076);
      }
      Object.entries(node).forEach(([key, value]) => { if (key !== 'position') visit(value); });
    };
    visit(statement.columns);
    visit(statement.where);
  }

  private requireMatchingSubqueryArity(node: unknown): void {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(item => this.requireMatchingSubqueryArity(item)); return; }
    const candidate = node as { type?: string; expr?: Expression; left?: Expression; right?: Expression; values?: unknown };
    const suppliedBy = (query: SelectStatement): number | undefined => (query.columns.some(column => (column as { expr?: { type?: string } }).expr?.type === 'Star') ? undefined : query.columns.length);
    const compare = (wanted: Expression | undefined, query: SelectStatement | undefined): void => {
      if (wanted === undefined || query === undefined) return;
      const supplied = suppliedBy(query);
      const size = wanted.type === 'TupleExpr' ? wanted.items.length : 1;
      if (supplied === undefined) return;
      if (supplied < size) this.refuse(ORACLE_ERRORS.ORA_00947);
      if (supplied > size) this.refuse(ORACLE_ERRORS.ORA_00913);
    };
    if (candidate.type === 'InExpr' && candidate.values !== undefined && !Array.isArray(candidate.values)) compare(candidate.expr, candidate.values as SelectStatement);
    if (candidate.type === 'BinaryExpr' && candidate.right?.type === 'SubqueryExpr') compare(candidate.left, candidate.right.query);
    Object.entries(node).forEach(([key, value]) => { if (key !== 'position') this.requireMatchingSubqueryArity(value); });
  }

  private rejectTextAgainstNumberColumn(table: import('../engine/parser/ASTNode').TableRef | undefined, condition: unknown): void {
    if (table === undefined || table.inlineQuery !== undefined || table.dbLink !== undefined) return;
    const meta = this.storage.getTableMeta(this.resolveSchema(table.schema), table.name.toUpperCase());
    if (meta === undefined || meta === null) return;
    const numeric = new Set(meta.columns.filter(column => column.dataType.baseType === 'NUMERIC').map(column => column.name.toUpperCase()));
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const candidate = node as { type?: string; operator?: string; left?: Expression; right?: Expression };
      if (candidate.type === 'SelectStatement' || candidate.type === 'SubqueryExpr') return;
      if (candidate.type === 'BinaryExpr' && /^(=|<>|!=|<|>|<=|>=)$/.test(candidate.operator ?? '') && candidate.left !== undefined && candidate.right !== undefined) {
        for (const [column, literal] of [[candidate.left, candidate.right], [candidate.right, candidate.left]] as const) {
          if (column.type === 'Identifier' && column.table === undefined && numeric.has(column.name.toUpperCase()) && literal.type === 'Literal' && literal.dataType === 'string' && typeof literal.value === 'string' && (literal.value.trim() === '' || !Number.isFinite(Number(literal.value)))) {
            throw this.positionedFailure(literal.position.offset, ORACLE_ERRORS.ORA_01722);
          }
        }
      }
      Object.entries(node).forEach(([key, value]) => { if (key !== 'position') visit(value); });
    };
    visit(condition);
  }

  private relationColumnNames(table: import('../engine/parser/ASTNode').TableRef | SubqueryTableRef): Set<string> | null {
    const meta = table.type === 'SubqueryTableRef' ? undefined : this.storage.getTableMeta(this.resolveSchema(table.schema), table.name.toUpperCase());
    if (meta !== undefined && meta !== null) return new Set(meta.columns.map(column => column.name.toUpperCase()));
    const position = table.position;
    const never: Expression = { type: 'BinaryExpr', operator: '=', left: { type: 'Literal', dataType: 'number', value: 1, position }, right: { type: 'Literal', dataType: 'number', value: 0, position }, position };
    try {
      const described = this.executeSelect({ type: 'SelectStatement', position, columns: [{ type: 'SelectItem', position, expr: { type: 'Star', position } as Expression }], from: [table.type === 'SubqueryTableRef' ? table : { ...table, alias: undefined }], where: never });
      return new Set(described.columns.map(column => column.name.toUpperCase()));
    } catch {
      return null;
    }
  }

  private misplacedAttribute(node: IdentifierExpr | AttributeExpr, table: import('../engine/parser/ASTNode').TableRef, known: ReadonlySet<string>): string[] | null {
    const path = this.fullPath(node);
    if (path === null) return null;
    const [head, second] = path;
    if (table.alias !== undefined && head === table.alias.toUpperCase()) return known.has(second) ? null : path;
    const named = table.name.toUpperCase();
    return known.has(head) || head === named || (head === this.resolveSchema(table.schema) && second === named && path.length > 3) ? path : null;
  }

  private lastUnresolvedColumn(table: import('../engine/parser/ASTNode').TableRef | undefined, expressions: readonly unknown[], extraNames: ReadonlyArray<{ name: string; offset: number; display?: string }> = [], aliases: ReadonlySet<string> = new Set()): void {
    if (table === undefined || table.inlineQuery !== undefined || table.dbLink !== undefined || table.pivot !== undefined) return;
    const known = this.relationColumnNames(table);
    if (known === null) return;
    const owners = new Set([table.name.toUpperCase(), (table.alias ?? '').toUpperCase()]);
    let last: { name: string; offset: number; display: string } | undefined;
    let complex = false;
    const consider = (name: string, offset: number, display: string): void => {
      if (last === undefined || offset >= last.offset) last = { name, offset, display };
    };
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object' || complex) return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const candidate = node as { type?: string; name?: unknown; table?: unknown; schema?: unknown; position?: { offset: number } };
      if (candidate.type === 'SelectStatement' || candidate.type === 'SubqueryExpr' || candidate.type === 'WindowFunction' || candidate.type === 'Star' || candidate.type === 'CaseExpr' && false) { complex = candidate.type !== 'Star'; return; }
      if (candidate.type === 'AttributeExpr' && candidate.position !== undefined) {
        const attribute = node as AttributeExpr;
        const path = this.misplacedAttribute(attribute, table, known);
        if (path !== null) consider(path[path.length - 1], candidate.position.offset, path.join('"."'));
        else if (attribute.expr.type !== 'Identifier' && attribute.expr.type !== 'AttributeExpr') visit(attribute.expr);
        return;
      }
      if (candidate.type === 'Identifier' && typeof candidate.name === 'string' && candidate.position !== undefined) {
        const upper = candidate.name.toUpperCase();
        const misplaced = candidate.schema === undefined ? null : this.misplacedAttribute(node as IdentifierExpr, table, known);
        if (misplaced !== null) { consider(upper, candidate.position.offset, misplaced.join('"."')); return; }
        if (candidate.schema !== undefined) { complex = true; return; }
        if (typeof candidate.table === 'string') {
          if (!owners.has(candidate.table.toUpperCase())) { complex = true; return; }
          if (!known.has(upper) && !PSEUDO_NAMES.test(upper)) consider(upper, candidate.position.offset, `${candidate.table.toUpperCase()}"."${upper}`);
        } else if (!known.has(upper) && !PSEUDO_NAMES.test(upper) && !aliases.has(upper) && !this.isStoredFunctionName(upper)) consider(upper, candidate.position.offset, upper);
        return;
      }
      Object.entries(node).forEach(([key, value]) => { if (key !== 'position') visit(value); });
    };
    visit(expressions);
    if (complex) return;
    for (const extra of extraNames) if (!known.has(extra.name.toUpperCase())) consider(extra.name.toUpperCase(), extra.offset, extra.display ?? extra.name.toUpperCase());
    const found = last as { name: string; offset: number; display: string } | undefined;
    if (found !== undefined) throw this.positionedFailure(found.offset, ORACLE_ERRORS.ORA_00904, found.display);
  }

  private assignmentTargetName(assignment: { readonly qualifier?: string; readonly column: string }): string {
    return [...(assignment.qualifier === undefined ? [] : assignment.qualifier.split('.')), assignment.column].map(part => part.toUpperCase()).join('"."');
  }

  private requireAssignmentTargets(assignments: ReadonlyArray<{ readonly qualifier?: string; readonly column: string; readonly position: import('../engine/lexer/Token').SourcePosition }>, table: import('../engine/parser/ASTNode').TableRef): void {
    const owner = (table.alias ?? table.name).toUpperCase();
    const schema = (table.schema ?? this.context.currentSchema).toUpperCase();
    for (const assignment of assignments) {
      if (assignment.qualifier === undefined) continue;
      const parts = assignment.qualifier.toUpperCase().split('.');
      if (parts.length === 1 ? parts[0] === owner : parts[0] === schema && parts[1] === owner) continue;
      throw this.positionedFailure(assignment.position.offset, ORACLE_ERRORS.ORA_00904, this.assignmentTargetName(assignment));
    }
  }

  private requireDmlColumnNames(stmt: InsertStatement | UpdateStatement | DeleteStatement): void {
    if (stmt.type === 'InsertStatement') {
      if (stmt.columnTargets !== undefined) {
        this.requireAssignmentTargets(stmt.columnTargets, stmt.table);
        this.lastUnresolvedColumn(stmt.table, [], stmt.columnTargets.map(target => ({ name: target.column, offset: target.position.offset, display: this.assignmentTargetName(target) })));
        return;
      }
      const listStart = this._lastSqlText.indexOf('(');
      if (stmt.columns !== undefined) this.lastUnresolvedColumn(stmt.table, [], stmt.columns.flatMap(column => { const offset = listStart < 0 ? null : this.offsetOfWord(column, listStart); return offset === null ? [] : [{ name: column, offset }]; }));
      return;
    }
    if (stmt.type === 'UpdateStatement') {
      this.requireAssignmentTargets(stmt.assignments, stmt.table);
      this.lastUnresolvedColumn(stmt.table, [stmt.assignments.map(assignment => assignment.value), stmt.where], stmt.assignments.map(assignment => ({ name: assignment.column, offset: assignment.position.offset, display: this.assignmentTargetName(assignment) })));
      return;
    }
    this.lastUnresolvedColumn(stmt.table, [stmt.where]);
  }

  private resolveSelectColumns(statement: SelectStatement): void {
    if (statement.setOp !== undefined || statement.withClause !== undefined || statement.connectBy !== undefined || (statement.joins?.length ?? 0) > 0 || statement.from?.length !== 1 || statement.from[0].type !== 'TableRef') return;
    const aliases = new Set(statement.columns.map(item => (item.alias ?? '').toUpperCase()).filter(alias => alias !== ''));
    this.lastUnresolvedColumn(statement.from[0], [statement.columns.map(item => item.expr), statement.where, statement.groupBy, statement.having]);
    this.lastUnresolvedColumn(statement.from[0], [statement.orderBy?.map(item => item.expr)], [], aliases);
    this.rejectTextAgainstNumberColumn(statement.from[0], statement.where);
  }

  private rejectConditionOnlyFunctions(statement: SelectStatement): void {
    const visit = (expr: Expression): void => {
      switch (expr.type) {
        case 'FunctionCall':
          if (expr.name.toUpperCase() === 'REGEXP_LIKE') throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_00904, 'REGEXP_LIKE');
          expr.args.forEach(visit);
          return;
        case 'ParenExpr': visit(expr.expr); return;
        case 'BinaryExpr': visit(expr.left); visit(expr.right); return;
        default:
      }
    };
    statement.columns.forEach(item => visit(item.expr));
  }

  private namesColumnOfFrom(statement: SelectStatement, name: string): boolean {
    return (statement.from ?? []).some(reference => reference.type === 'TableRef' && this.relationColumnNames(reference)?.has(name) === true);
  }

  private missingJoinConditionOffset(sqlText: string): number {
    const text = sqlText.replace(/[\s;]+$/, '');
    const stop = /^(?:where|order|group|having|connect|union|minus|intersect|fetch|offset|for|inner|left|right|full|cross|natural|join|on|using)$/i;
    for (const join of text.matchAll(/\bjoin\s+(?:"?[\w$#\uE000-\uEFFF]+"?\.)?"?[\w$#\uE000-\uEFFF]+"?/gi)) {
      let at = join.index! + join[0].length;
      for (let step = 0; step < 2; step++) {
        const token = /^\s*("?[\w$#\uE000-\uEFFF]+"?)/.exec(text.slice(at));
        if (token === null) return text.length - 1;
        if (/^(?:on|using)$/i.test(token[1])) break;
        if (step === 1 || stop.test(token[1])) return at + token[0].length - token[1].length;
        at += token[0].length;
      }
    }
    return text.length - 1;
  }

  private rejectDuplicateSourceNames(statement: SelectStatement): void {
    const sources = [...(statement.from ?? []), ...(statement.joins ?? []).map(join => join.table)];
    const seen = new Set<string>();
    const duplicated = new Set<string>();
    for (const source of sources) {
      const reference = source as { type?: string; alias?: string; name?: unknown };
      const name = (reference.alias ?? (typeof reference.name === 'string' ? reference.name : '')).toUpperCase();
      if (name === '' || reference.type !== 'TableRef') continue;
      if (seen.has(name)) duplicated.add(name);
      seen.add(name);
    }
    if (duplicated.size === 0) return;
    const hit = (node: unknown): number | null => {
      if (node === null || typeof node !== 'object') return null;
      if (Array.isArray(node)) { for (const child of node) { const found = hit(child); if (found !== null) return found; } return null; }
      const candidate = node as { type?: string; table?: string; position?: { offset: number } };
      if (candidate.type === 'SelectStatement' || candidate.type === 'SubqueryExpr') return null;
      if ((candidate.type === 'Star' || candidate.type === 'Identifier') && candidate.position !== undefined
        && (candidate.table === undefined ? candidate.type === 'Star' : duplicated.has(candidate.table.toUpperCase()))) return candidate.position.offset;
      for (const [key, value] of Object.entries(node)) { if (key === 'position') continue; const found = hit(value); if (found !== null) return found; }
      return null;
    };
    const offset = hit([statement.columns.map(item => item.expr), statement.where, statement.groupBy, statement.having, statement.orderBy?.map(item => item.expr)]);
    if (offset !== null) throw this.positionedFailure(offset, ORACLE_ERRORS.ORA_00918);
  }

  private rejectAmbiguousJoinCondition(statement: SelectStatement): void {
    const joins = (statement.joins ?? []).filter(join => join.on !== undefined);
    if (joins.length === 0) return;
    const sources = [...(statement.from ?? []), ...(statement.joins ?? []).map(join => join.table)];
    if (sources.some(source => source.type !== 'TableRef')) return;
    const columnSets = sources.map(source => this.relationColumnNames(source as import('../engine/parser/ASTNode').TableRef));
    if (columnSets.some(columns => columns === null)) return;
    const found: IdentifierExpr[] = [];
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const candidate = node as { type?: string; table?: string; schema?: string; name?: string };
      if (candidate.type === 'SelectStatement' || candidate.type === 'SubqueryExpr') return;
      if (candidate.type === 'Identifier' && candidate.table === undefined && candidate.schema === undefined && typeof candidate.name === 'string'
        && columnSets.filter(columns => columns!.has(candidate.name!.toUpperCase())).length > 1) found.push(node as IdentifierExpr);
      Object.entries(node).filter(([key]) => key !== 'position').forEach(([, value]) => visit(value));
    };
    joins.forEach(join => visit(join.on));
    if (found.length > 0) throw this.positionedFailure(found[found.length - 1].position.offset, ORACLE_ERRORS.ORA_00918);
  }

  private validateSelectNames(statement: SelectStatement): void {
    this.resolveSelectColumns(statement);
    this.rejectAmbiguousJoinCondition(statement);
    this.rejectDuplicateSourceNames(statement);
    this.requireMatchingSubqueryArity(statement.where);
    this.rejectAggregateIn(statement.where);
    this.rejectTimeFieldOfDate(statement);
    this.rejectConditionOnlyFunctions(statement);
    this.lobRestrictionIn(statement);
    this.nestedTableRestrictionIn(statement);
    this.rejectSequenceIn([statement.where, statement.groupBy, statement.having, statement.orderBy]);
    if (statement.distinct === true || statement.setOp !== undefined) this.rejectSequenceIn(statement.columns);
    if (statement.setOp !== undefined) this.rejectSequenceIn(statement.setOp.right.columns);
    this.rejectSequenceIn([statement.from, statement.joins].flat().filter(reference => (reference as { type?: string } | undefined)?.type === 'SubqueryTableRef' || (reference as { type?: string } | undefined)?.type === 'JoinClause'));
    const defined = new Set<string>();
    const qualified: Array<{ qualifier: string; name: string }> = [];
    let incompleteJoin = false;
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const candidate = node as { type?: string; alias?: string; name?: unknown; table?: unknown; schema?: string; joinType?: string; on?: unknown; using?: unknown; natural?: boolean; ctes?: unknown };
      if (candidate.type === 'TableRef' || candidate.type === 'SubqueryTableRef' || candidate.type === 'JsonTableRef' || candidate.type === 'XmlTableRef' || candidate.type === 'TableFunctionRef') {
        if (typeof candidate.alias === 'string') defined.add(candidate.alias.toUpperCase());
        if (typeof candidate.name === 'string') defined.add(candidate.name.toUpperCase());
        if (Array.isArray(candidate.name)) defined.add(String(candidate.name[candidate.name.length - 1]).toUpperCase());
      } else if (candidate.type === 'JoinClause') {
        if (candidate.natural !== true && candidate.on === undefined && candidate.using === undefined && (candidate.table as { lateral?: boolean } | undefined)?.lateral !== true && /^(INNER|LEFT|RIGHT|FULL)$/.test(candidate.joinType ?? '')) incompleteJoin = true;
      } else if (candidate.type === 'Identifier' && typeof candidate.table === 'string' && typeof candidate.name === 'string' && candidate.schema === undefined && !/^(NEXTVAL|CURRVAL)$/i.test(candidate.name)) {
        qualified.push({ qualifier: candidate.table.toUpperCase(), name: candidate.name.toUpperCase() });
      } else if (candidate.type === 'Star' && typeof candidate.table === 'string') {
        qualified.push({ qualifier: candidate.table.toUpperCase(), name: '*' });
      }
      Object.values(node).forEach(visit);
    };
    visit(statement);
    if (incompleteJoin) throw this.positionedFailure(this.missingJoinConditionOffset(this._lastSqlText), ORACLE_ERRORS.ORA_00905);
    const unknown = qualified.find(reference => !defined.has(reference.qualifier) && !this.namesAnObject(reference.qualifier));
    if (unknown !== undefined && unknown.name === '*' && this.namesColumnOfFrom(statement, unknown.qualifier)) throw oracleFailure(ORACLE_ERRORS.ORA_00964);
    if (unknown !== undefined) throw oracleFailure(ORACLE_ERRORS.ORA_00904, unknown.name === '*' ? unknown.qualifier : `${unknown.qualifier}"."${unknown.name}`);
  }

  private validateMergeAssignments(stmt: MergeStatement, targetMeta: TableMeta, targetAlias: string, sourceCols: StorageColMeta[]): void {
    const assignments = stmt.whenMatched?.assignments ?? [];
    this.requireAssignmentTargets(assignments, stmt.target);
    const sourceNames = new Set(sourceCols.map(c => c.name.toUpperCase()));
    const targetNames = new Set(targetMeta.columns.map(c => c.name.toUpperCase()));
    const updated = new Set(assignments.map(a => a.column.toUpperCase()));
    const referenced: Array<{ table?: string; name: string }> = [];
    const collect = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(collect); return; }
      const candidate = node as { type?: string; table?: string; name?: string };
      if (candidate.type === 'Identifier' && typeof candidate.name === 'string') referenced.push({ table: candidate.table, name: candidate.name });
      Object.values(node).forEach(collect);
    };
    collect(stmt.on);
    for (const ref of referenced) {
      const name = ref.name.toUpperCase();
      const ofTarget = ref.table !== undefined ? ref.table.toUpperCase() === targetAlias : targetNames.has(name) && !sourceNames.has(name);
      if (ofTarget && updated.has(name)) {
        throw oracleFailure(ORACLE_ERRORS.ORA_38104, ref.table !== undefined ? `"${ref.table.toUpperCase()}"."${name}"` : `"${name}"`);
      }
    }
    const inserted = stmt.whenNotMatched?.columnTargets ?? [];
    this.requireAssignmentTargets(inserted, stmt.target);
    const unknownInserted = inserted.find(target => !targetNames.has(target.column.toUpperCase()));
    if (unknownInserted !== undefined) throw this.positionedFailure(unknownInserted.position.offset, ORACLE_ERRORS.ORA_00904, this.assignmentTargetName(unknownInserted));
    this.rejectRepeatedTargets(inserted);
    if (stmt.whenNotMatched !== undefined) {
      const wanted = stmt.whenNotMatched.columns.length > 0 ? stmt.whenNotMatched.columns.length : targetMeta.columns.length;
      const supplied = stmt.whenNotMatched.values.length;
      if (supplied > wanted) throw oracleFailure(ORACLE_ERRORS.ORA_00913);
      if (supplied < wanted) throw oracleFailure(ORACLE_ERRORS.ORA_00947);
    }
    for (const assign of assignments) {
      if (!targetNames.has(assign.column.toUpperCase())) throw this.positionedFailure(assign.position.offset, ORACLE_ERRORS.ORA_00904, this.assignmentTargetName(assign));
    }
  }

  private mergedRows: Readonly<Record<Exclude<FgaAction, 'SELECT'>, number>> = { UPDATE: 0, INSERT: 0, DELETE: 0 };

  private applyMerge(stmt: MergeStatement, plan: { targetSchema: string; targetName: string; targetMeta: TableMeta; targetAlias: string; sourceRows: StorageRow[]; sourceCols: StorageColMeta[]; touchedTargets: Set<number>; references: PendingReferences | undefined; visible?: Expression; check?: Expression }): ResultSet {
    const { targetSchema, targetName, targetMeta, targetAlias, sourceRows, sourceCols, touchedTargets, references, visible, check } = plan;
    const updatedColumns = stmt.whenMatched?.assignments.map(assignment => assignment.column.toUpperCase());
    const requireVisible = (row: StorageRow): void => {
      if (check !== undefined && !this.evaluateCondition(check, row, targetMeta.columns)) throw this.positionedFailure(this.mergeSourceOffset(stmt), ORACLE_ERRORS.ORA_01402);
    };
    let updatedCount = 0;
    let insertedCount = 0;
    const sourceAlias = (stmt.source.type === 'TableRef'
      ? (stmt.source.alias || stmt.source.name)
      : (stmt.source as { alias?: string }).alias || 'SOURCE').toUpperCase();
    const combinedCols = [
      ...targetMeta.columns.map((c, i) => ({
        ...c, ordinalPosition: i,
        _qualifiedNames: [`${targetAlias}.${c.name}`],
      })),
      ...sourceCols.map((c, i) => ({
        ...c, ordinalPosition: targetMeta.columns.length + i,
        _qualifiedNames: [`${sourceAlias}.${c.name}`],
      })),
    ];

    const errorLog = stmt.errorLogging === undefined ? null : this.openErrorLog(stmt.errorLogging, targetSchema, targetName, targetMeta);
    const rejectedMerge = (assigned: readonly { column: string; value: Expression }[], newRow: StorageRow, before: StorageRow | null, combinedRow: StorageRow): StorageRow => {
      for (const { column, value } of assigned) {
        const at = this.findColumnIndex(targetMeta, column);
        if (at >= 0 && newRow[at] === (before === null ? null : before[at]) && !isDefaultKeyword(value)) newRow[at] = this.rejectedValue(value, combinedRow, combinedCols);
      }
      return newRow;
    };
    const snapshot = this.storage.getRows(targetSchema, targetName).slice();
    const current: (StorageRow | null)[] = snapshot.slice();
    for (const srcRow of sourceRows) {
      const targetRows = snapshot;
      let matched = false;

      for (let tIdx = 0; tIdx < targetRows.length; tIdx++) {
        const combinedRow = [...targetRows[tIdx], ...srcRow] as StorageRow;
        if (this.evaluateCondition(stmt.on, combinedRow, combinedCols) && (visible === undefined || this.evaluateCondition(visible, combinedRow, combinedCols))) {
          matched = true;
          if (stmt.whenMatched && (!stmt.whenMatched.where || this.evaluateCondition(stmt.whenMatched.where, combinedRow, combinedCols))) {
            if (current[tIdx] === null) throw oracleFailure(ORACLE_ERRORS.ORA_08006);
            if (touchedTargets.has(tIdx)) throw oracleFailure(ORACLE_ERRORS.ORA_30926);
            touchedTargets.add(tIdx);
            const previousRow = current[tIdx]!;
            const newRow = [...previousRow];
            const { assignments } = stmt.whenMatched;
            const update = (): void => {
              for (const assign of assignments) {
                const colIdx = targetMeta.columns.findIndex(c => c.name.toUpperCase() === assign.column.toUpperCase());
                if (colIdx >= 0) {
                  newRow[colIdx] = this.assignedValue(targetMeta.columns[colIdx], assign.value, combinedRow, combinedCols);
                }
              }
              this.fireRowTriggers(targetSchema, targetName, targetMeta, 'UPDATE', 'BEFORE', previousRow, newRow, updatedColumns);
              requireVisible(newRow);
              this.validateStoredRow(targetSchema, targetName, targetMeta, newRow);
              this.constraints.validateConstraints(targetSchema, targetName, targetMeta, newRow, previousRow, this.deferredConstraintPredicate, references);
              this.constraints.validateUniqueIndexes(targetSchema, targetName, targetMeta, newRow, previousRow);
              this.storage.updateRows(targetSchema, targetName,
                onlyFirstLike(previousRow),
                () => newRow
              );
              current[tIdx] = newRow;
              this.fireRowTriggers(targetSchema, targetName, targetMeta, 'UPDATE', 'AFTER', previousRow, newRow, updatedColumns);
            };
            if (errorLog === null) update();
            else if (!errorLog.attempt({ operation: 'U', rejected: () => rejectedMerge(assignments, newRow, previousRow, combinedRow), stored: previousRow }, update)) continue;
            updatedCount++;
            const updatedCombined = [...newRow, ...srcRow] as StorageRow;
            if (stmt.whenMatched.deleteWhere && this.evaluateCondition(stmt.whenMatched.deleteWhere, updatedCombined, combinedCols)) {
              this.fireRowTriggers(targetSchema, targetName, targetMeta, 'DELETE', 'BEFORE', newRow, null, updatedColumns);
              this.constraints.validateDeleteForeignKeys(targetSchema, targetName, newRow, references);
              this.storage.deleteRows(targetSchema, targetName, onlyFirstLike(newRow));
              this.fireRowTriggers(targetSchema, targetName, targetMeta, 'DELETE', 'AFTER', newRow, null, updatedColumns);
              current[tIdx] = null;
            }
          }
        }
      }

      const insertCombined = [...new Array(targetMeta.columns.length).fill(null), ...srcRow] as StorageRow;
      if (!matched && stmt.whenNotMatched && (!stmt.whenNotMatched.where || this.evaluateCondition(stmt.whenNotMatched.where, insertCombined, combinedCols))) {
        const newRow: StorageRow = new Array(targetMeta.columns.length).fill(null);
        const combinedRow = insertCombined;
        const insertColumns = stmt.whenNotMatched.columns.length > 0 ? stmt.whenNotMatched.columns : targetMeta.columns.map(c => c.name);
        const providedColumns = new Set<number>();
        const { values } = stmt.whenNotMatched;
        const insert = (): void => {
          for (let i = 0; i < insertColumns.length && i < values.length; i++) {
            const colIdx = targetMeta.columns.findIndex(c => c.name.toUpperCase() === insertColumns[i].toUpperCase());
            if (colIdx >= 0 && !isDefaultKeyword(values[i])) {
              newRow[colIdx] = this.assignedValue(targetMeta.columns[colIdx], values[i], combinedRow, combinedCols);
              providedColumns.add(colIdx);
            }
          }
          this.applyColumnDefaults(targetMeta, newRow, providedColumns);
          this.fireRowTriggers(targetSchema, targetName, targetMeta, 'INSERT', 'BEFORE', null, newRow, updatedColumns);
          requireVisible(newRow);
          this.validateStoredRow(targetSchema, targetName, targetMeta, newRow);
          this.constraints.validateConstraints(targetSchema, targetName, targetMeta, newRow, undefined, this.deferredConstraintPredicate, references);
          this.constraints.validateUniqueIndexes(targetSchema, targetName, targetMeta, newRow);
          this.insertRowChecked(targetSchema, targetName, targetMeta, newRow);
          this.fireRowTriggers(targetSchema, targetName, targetMeta, 'INSERT', 'AFTER', null, newRow, updatedColumns);
        };
        const assigned = insertColumns.slice(0, values.length).map((column, at) => ({ column, value: values[at] }));
        if (errorLog === null) insert();
        else if (!errorLog.attempt({ operation: 'I', rejected: () => rejectedMerge(assigned, newRow, null, combinedRow) }, insert)) continue;
        insertedCount++;
      }
    }

    // Real SQL*Plus reports a single total, not a per-clause breakdown.
    this.mergedRows = { UPDATE: updatedCount, INSERT: insertedCount, DELETE: 0 };
    const total = updatedCount + insertedCount;
    return emptyResult(`${total} row${total !== 1 ? 's' : ''} merged.`, total);
  }

  private applySelectClauses(result: ResultSet, stmt: SelectStatement): ResultSet {
    let rows = result.rows;

    // WHERE
    if (stmt.where) {
      rows = rows.filter(row => {
        const colMetas: StorageColMeta[] = result.columns.map((c, i) => ({
          name: c.name, dataType: c.dataType, ordinalPosition: i,
        }));
        return this.evaluateCondition(stmt.where!, row as StorageRow, colMetas);
      });
    }

    // ORDER BY (before projection so we can reference original column positions)
    const colMetas: StorageColMeta[] = result.columns.map((c, i) => ({
      name: c.name, dataType: c.dataType, ordinalPosition: i,
    }));
    const compare = (a: Row, b: Row): number => {
      for (const ob of stmt.orderBy ?? []) {
        const colIdx = this.resolveColumnIndex(ob.expr, colMetas);
        if (colIdx < 0) continue;
        const cmp = this.compareWithOrderSpec(a[colIdx], b[colIdx], ob);
        if (cmp !== 0) return cmp;
      }
      return 0;
    };
    if (stmt.orderBy && stmt.orderBy.length > 0) {
      rows = [...rows];
      this.noteSort(rows.length);
      rows.sort(compare);
    }
    const sourceOf = new Map<Row, Row>();

    // Column projection (SELECT col1, col2, ... or SELECT *)
    let resultCols = result.columns;
    const isSelectAll = stmt.columns.length === 1 && stmt.columns[0].expr.type === 'Star';
    if (!isSelectAll) {
      const projectedCols: ColumnMeta[] = [];
      const colIndices: number[] = [];
      for (const selCol of stmt.columns) {
        if (selCol.expr.type === 'Identifier') {
          const colName = (selCol.expr as import('../engine/parser/ASTNode').IdentifierExpr).name.toUpperCase();
          const idx = colMetas.findIndex(c => c.name === colName);
          if (idx >= 0) {
            colIndices.push(idx);
            projectedCols.push({ name: selCol.alias?.toUpperCase() || colName, dataType: result.columns[idx].dataType });
          } else {
            // ORA-00904: column not found in catalog view
            const knownPseudo = PSEUDO_COLUMN_NAMES.includes(colName);
            if (!knownPseudo) {
              throw new OracleError(904, `${quotedIdentifier(colName)}: invalid identifier`);
            }
            colIndices.push(-1);
            projectedCols.push({ name: selCol.alias?.toUpperCase() || colName, dataType: { type: 'VARCHAR2', length: 30 } as unknown as ColumnDataType });
          }
        } else {
          // Expression (function call, etc.) — evaluate at runtime
          colIndices.push(-2);
          const alias = selCol.alias?.toUpperCase() || ((selCol.expr.type as string) === 'Identifier' ? (selCol.expr as unknown as IdentifierExpr).name.toUpperCase() : selCol.sourceText || 'EXPR');
          projectedCols.push({ name: alias, dataType: { type: 'VARCHAR2', length: 4000 } as unknown as ColumnDataType });
        }
      }
      rows = rows.map(row => {
        const projected = colIndices.map((idx, i) => {
          if (idx >= 0) return row[idx];
          if (idx === -2) {
            return this.projectExpression(stmt.columns[i].expr, row as StorageRow, colMetas);
          }
          return null;
        });
        sourceOf.set(projected, row);
        return projected;
      });
      resultCols = projectedCols;
    }

    // DISTINCT
    if (stmt.distinct) {
      rows = this.withoutDuplicates(rows);
    }

    // FETCH / OFFSET
    const ordered = stmt.orderBy !== undefined && stmt.orderBy.length > 0;
    if (stmt.fetch) rows = this.applyFetchClause(rows, stmt.fetch, ordered ? (last, candidate) => compare(sourceOf.get(last) ?? last, sourceOf.get(candidate) ?? candidate) === 0 : undefined);

    return { ...result, columns: resultCols, rows };
  }

  // ── Shared object-resolution helpers ─────────────────────────────
  // Deduplicated from the statement handlers: every DML/DDL handler used
  // to inline the same schema fallback, ORA-00942 table check and
  // ORA-00904 column lookup.

  /** Resolve an optional schema qualifier against the session schema. */
  private resolveSchema(explicit?: string | null): string {
    return (explicit || this.context.currentSchema).toUpperCase();
  }

  /**
   * The object a table name designates: the table or view itself when the
   * session schema (or the qualifier) holds one, else the target of a
   * private synonym there, else — for an unqualified name — of a public one.
   */
  private resolveDmlTarget(qualifier: string | null | undefined, name: string): ObjectName {
    if (/^(?:G?V|X)\$/i.test(name) && !this.storage.getTableMeta(this.resolveSchema(qualifier), name.toUpperCase())) throw oracleFailure(ORACLE_ERRORS.ORA_02030);
    this.protectAuditStore(qualifier, name);
    const target = this.resolveTableTarget(qualifier, name);
    this.refuseNestedStorage(target.schema, target.name, name);
    if (this.catalog.getMaterializedView(target.schema, target.name)) this.refuse(ORACLE_ERRORS.ORA_01732);
    return target;
  }

  private refuseNestedStorage(schema: string, table: string, written: string): void {
    const meta = this.storage.getTableMeta(schema, table);
    if (meta?.nestedIn !== undefined || meta?.columns.some(column => String(column.dataType.name) === '')) this.nestedTables.refuseDirectAccess(meta, this.offsetOfWord(written, 0) ?? 0);
  }

  private protectAuditStore(qualifier: string | null | undefined, name: string, offset?: number): void {
    const object = name.toUpperCase();
    const at = (): number => offset ?? this.offsetOfWord(object, 0) ?? 0;
    const administrator = this.auditedUser() === 'SYS';
    if (qualifier?.toUpperCase() === UNIFIED_AUDIT_OWNER && object === UNIFIED_AUDIT_TABLE) {
      throw administrator ? this.positionedFailure(at(), ORACLE_ERRORS.ORA_46385, UNIFIED_AUDIT_OWNER, UNIFIED_AUDIT_TABLE) : missingRelation();
    }
    if (object !== UNIFIED_AUDIT_VIEW || (qualifier && qualifier.toUpperCase() !== UNIFIED_AUDIT_OWNER)) return;
    if (administrator) throw this.positionedFailure(at(), ORACLE_ERRORS.ORA_01732);
    const readable = (this.catalog as OracleCatalog).canReadUnifiedAuditTrail(this.auditedUser(), null);
    throw readable ? this.positionedFailure(at(), ORACLE_ERRORS.ORA_01031) : missingRelation();
  }

  private resolveTableTarget(qualifier: string | null | undefined, name: string): ObjectName {
    const start = { schema: this.resolveSchema(qualifier), name: name.toUpperCase() };
    const target = followSynonyms(this.storage, start, {
      exists: candidate => isRelation(this.storage, this.catalog, candidate),
      publicFallback: !qualifier,
    });
    const catalog = this.catalog as OracleCatalog;
    const followed = target.schema !== start.schema || target.name !== start.name;
    if (followed) {
      const synonym = this.storage.getSynonym(start.schema, start.name) ?? this.storage.getSynonym('PUBLIC', start.name);
      if (synonym !== undefined) catalog.markValid('SYNONYM', synonym.owner, synonym.name);
    }
    if (this.storage.viewExists(target.schema, target.name)) catalog.markValid('VIEW', target.schema, target.name);
    if (followed && !isRelation(this.storage, this.catalog, target)) {
      if (catalog.suppliesView(target.name)) return { schema: 'SYS', name: target.name };
      throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_00980), ORACLE_ERRORS.ORA_00980.replace(/^ORA-\d+: /, ''));
    }
    if (this.storage.sequenceExists(target.schema, target.name) && !isRelation(this.storage, this.catalog, target)
      && this.privileges.mayChangeObject(target.schema, target.name, 'SELECT ANY SEQUENCE', 'SELECT')) throw oracleFailure(ORACLE_ERRORS.ORA_02201);
    return target;
  }

  /** Look up a table's metadata or raise ORA-00942 like real Oracle. */
  private subpartitionMeta(spec: import('../engine/parser/ASTNode').SubpartitionSpec): PartitionMeta {
    return { name: spec.name.toUpperCase(), bounds: spec.boundExprs ? this.partitions.evaluateBounds(spec.boundExprs) : [], tablespace: spec.tablespace?.toUpperCase() };
  }

  private requireTableMeta(schema: string, tableName: string): TableMeta {
    const meta = this.storage.getTableMeta(schema, tableName);
    if (!meta) throw missingRelation();
    return meta;
  }

  private openSegment(tableMeta: TableMeta): void {
    if (tableMeta.segmentCreated === true || tableMeta.temporary || tableMeta.partitioning !== undefined) return;
    this.spaceQuota.observe(this.tableGrowth, tableMeta.schema, tableMeta);
    tableMeta.segmentCreated = true;
  }

  private openingSegment(tableMeta: TableMeta, buildRow: () => StorageRow): StorageRow {
    try {
      const row = buildRow();
      this.openSegment(tableMeta);
      return row;
    } catch (error) {
      const code = error instanceof OracleError ? oracleErrorCode(error.message) : COMPILATION_CODES.from;
      const refusedBeforeRunning = code >= COMPILATION_CODES.from && code <= COMPILATION_CODES.to;
      if (!refusedBeforeRunning) this.openSegment(tableMeta);
      throw error;
    }
  }

  private insertRowChecked(schema: string, tableName: string, tableMeta: TableMeta, row: StorageRow, targetPartition: ((row: StorageRow) => boolean) | null = null): void {
    this.partitions.routeInsert(tableMeta, row);
    this.requireUsableUniqueIndexes(schema, tableName);
    if (targetPartition !== null) this.partitions.requireInTarget(row, targetPartition);
    if (this.highWaterMoved(tableMeta)) this.requireTablespaceRoom(schema, tableName, tableMeta.tablespace ?? 'USERS');
    this.spaceQuota.observe(this.tableGrowth, schema, tableMeta);
    this.storage.insertRow(schema, tableName, row);
    if (tableMeta.organizationIndex) this.keepIndexOrganised(schema, tableName, tableMeta);
  }

  private highWaterMoved(meta: TableMeta): boolean {
    if (meta.partitioning !== undefined) return true;
    const { table, index } = highWaterBlocksOf(meta);
    const known = this.roomChecked;
    if (known !== null && known.meta === meta && known.growth === this.tableGrowth && known.table === table && known.index === index) return false;
    this.roomChecked = { meta, growth: this.tableGrowth, table, index };
    return true;
  }

  private requireTablespaceRoom(schema: string, tableName: string, tablespace: string): void {
    const capacity = this.storage.reserveTablespaceSpace(tablespace, ROW_FOOTPRINT_BYTES);
    if (capacity.ok) return;
    this.roomChecked = null;
    const full = this.positionedFailure(this.offsetOfWord(tableName, 0) ?? 0, ORACLE_ERRORS.ORA_01653, schema, tableName, String(this.nextExtentBlocks(schema, tableName)), tablespace.toUpperCase());
    this.instance.logAlertEvent(`${full.message.replace(/^ORA-0*/, 'ORA-')} `);
    throw full;
  }

  private nextExtentBlocks(schema: string, tableName: string): number {
    const allocated = allocateExtents(highWaterBlocksOf(this.requireTableMeta(schema, tableName)).table);
    const following = allocateExtents(allocated.reduce((sum, blocks) => sum + blocks, 0) + 1);
    return following[following.length - 1];
  }

  private keepIndexOrganised(schema: string, tableName: string, tableMeta: TableMeta): void {
    const key = tableMeta.constraints.find(c => c.type === 'PRIMARY_KEY')?.columns.map(name => tableMeta.columns.findIndex(c => c.name === name)) ?? [];
    if (key.length === 0) return;
    this.storage.rewriteRows(schema, tableName, rows => {
      rows.sort((a, b) => {
        for (const at of key) {
          const order = this.compareValues(a[at], b[at]);
          if (order !== 0) return order;
        }
        return 0;
      });
    });
  }

  private requireTableWritable(tableMeta: TableMeta): void {
    this.refuseOnExternal(tableMeta);
    if (tableMeta.readOnly === true) throw new OracleError(12081, oracleError(ORACLE_ERRORS.ORA_12081, tableMeta.schema, tableMeta.name).replace(/^ORA-\d+: /, ''));
    this.requireNoReadOnlyConstraint(tableMeta);
  }

  private requireNoReadOnlyConstraint(tableMeta: TableMeta): void {
    const blocking = tableMeta.constraints.find(forbidsChanges);
    if (blocking !== undefined) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_25128, tableMeta.schema, blocking.name);
  }

  /** Resolve a column name to its ordinal or raise ORA-00904. */
  private requireColumnIndex(tableMeta: TableMeta, colName: string): number {
    const idx = this.findColumnIndex(tableMeta, colName);
    if (idx < 0) throw new OracleError(904, `${quotedIdentifier(colName.toUpperCase())}: invalid identifier`);
    return idx;
  }

  /** Case-insensitive column lookup; -1 when absent. */
  private findColumnIndex(tableMeta: TableMeta, colName: string): number {
    const up = colName.toUpperCase();
    return tableMeta.columns.findIndex(c => c.name.toUpperCase() === up);
  }

  // ── INSERT ────────────────────────────────────────────────────────

  private insteadOfView(schema: string, name: string, event: 'INSERT' | 'UPDATE' | 'DELETE') {
    const view = this.storage.getViewMeta(schema, name);
    if (!view || this.triggersFor(schema, name, event, 'INSTEAD OF', true).length === 0) return null;
    this.targetPrivileges(() => this.privileges.requireObjectAccess(schema, name, event));
    return this.loadView(view, name);
  }

  private viewDmlOwner: string | null = null;

  private targetPrivileges(check: () => void): void {
    const owner = this.viewDmlOwner;
    this.viewDmlOwner = null;
    if (owner === null) check();
    else this.privileges.actingAs(owner, check);
  }

  private throughViewAsOwner(schema: string, view: string, operation: 'INSERT' | 'UPDATE' | 'DELETE', filtered: boolean, written: readonly string[], run: () => ResultSet): ResultSet {
    this.targetPrivileges(() => {
      this.privileges.requireObjectAccess(schema, view, operation);
      if (operation !== 'DELETE') this.privileges.requireColumnAccess(schema, view, operation, written);
      if (filtered) this.privileges.requireObjectAccess(schema, view, 'SELECT');
    });
    const previous = this.viewDmlOwner;
    this.viewDmlOwner = schema;
    try { return run(); } finally { this.viewDmlOwner = previous; }
  }

  private requireDecipherable(schema: string, tableName: string, offset?: number): void {
    const key = this.storage.tablespaceKeyOf(schema, tableName);
    if (key === undefined) return;
    this.instance.keystore.requireKeyOf(key.masterKeyId, offset ?? this.offsetOfWord(tableName, 0) ?? 0);
    this.storage.openPendingImages();
  }

  private requireDecipherableColumns(meta: TableMeta, touched: ReadonlySet<string> | null): void {
    if (meta.encryptionKey === undefined) return;
    if (!meta.columns.some(column => column.encryption !== undefined && (touched === null || touched.has(column.name.toUpperCase())))) return;
    this.instance.keystore.requireKeyOf(meta.encryptionKey.masterKeyId, this.offsetOfWord(meta.name, 0) ?? 0);
    this.storage.openPendingImages();
  }

  private columnEncryption(schema: string, table: { encryptionKey?: EncryptionKeyRecord }, clause: ColumnEncryptionClause, mismatchOffset = clause.algorithm?.offset): ColumnEncryption {
    const algorithm = this.columnAlgorithm(clause.algorithm) ?? table.encryptionKey?.algorithm ?? DEFAULT_COLUMN_ALGORITHM;
    if (schema === 'SYS') throw oracleFailure(ORACLE_ERRORS.ORA_28336);
    if (table.encryptionKey !== undefined && table.encryptionKey.algorithm !== algorithm) throw this.positionedFailure(mismatchOffset, ORACLE_ERRORS.ORA_28340);
    table.encryptionKey ??= this.storage.newDataKey(algorithm, this.instance.keystore.requireMasterKey(0));
    return { algorithm, salt: clause.salt, integrity: clause.integrity };
  }

  private columnAlgorithm(written: EncryptionAlgorithmName | undefined): string | null {
    if (written === undefined) return null;
    const algorithm = knownTdeAlgorithm(written.name.replace(/^'|'$/g, ''));
    if (algorithm === null) throw this.positionedFailure(written.offset, ORACLE_ERRORS.ORA_28339);
    return algorithm;
  }

  private requireTablespaceOnline(schema: string, tableName: string): void {
    const meta = this.storage.getTableMeta(schema, tableName);
    if (meta?.cluster !== undefined && !this.definingFromQuery) this.clusters.requireUsable(meta, this.offsetOfWord(tableName, 0) ?? 0);
    this.requireDecipherable(schema, tableName);
    const unavailable = this.storage.firstUnavailableDatafile(schema, tableName);
    if (unavailable !== null) throw datafileFailure(ORACLE_ERRORS.ORA_00376, unavailable, this.offsetOfWord(tableName, 0) ?? 0);
    this.requireDatafilePresent(schema, tableName, false);
  }

  private requireDatafilePresent(schema: string, tableName: string, changing: boolean): void {
    const segment = `${schema}.${tableName}`.toUpperCase();
    const cache = this.instance.bufferCache;
    if (!changing && cache.holds(segment)) return;
    const lost = this.storage.firstDatafileWhere(schema, tableName, path => this.instance.hostFileIsMissing(path));
    if (lost !== null) throw lostDatafileFailure(lost);
    cache.hold(segment);
  }

  private requireTablespaceWritable(schema: string, tableName: string): void {
    this.requireTablespaceOnline(schema, tableName);
    this.requireDatafilePresent(schema, tableName, true);
    if (this.storage.getRows(schema, tableName).length === 0) this.instance.bufferCache.keepWhole(`${schema}.${tableName}`.toUpperCase());
    const readOnly = this.storage.firstReadOnlyDatafile(schema, tableName);
    if (readOnly !== null) throw datafileFailure(ORACLE_ERRORS.ORA_00372, readOnly);
  }

  private viewDmlTarget(schema: string, name: string, written?: string[]): UpdatableView {
    const classification = classifyViewForDml(this.storage.getViewMeta(schema, name)!, query => this.selectHasAggregates(query.columns), written !== undefined);
    if (classification.kind === 'READ_ONLY') refuseIndex(ORACLE_ERRORS.ORA_42399);
    if (written !== undefined) {
      const view = this.storage.getViewMeta(schema, name)!;
      const sources = selectItemSources(view);
      const virtual = written.find(column => {
        const index = (view.columns ?? []).findIndex(c => c.toUpperCase() === column.toUpperCase());
        return index >= 0 && sources[index] !== null && sources[index]?.type !== 'Identifier';
      });
      if (virtual !== undefined && (classification.kind === 'NOT_UPDATABLE' || (classifyViewForDml(view, query => this.selectHasAggregates(query.columns)).kind === 'NOT_UPDATABLE'))) {
        throw this.positionedFailure(this.insertListOffset(virtual) ?? 0, ORACLE_ERRORS.ORA_01733);
      }
    }
    if (classification.kind === 'NOT_UPDATABLE') refuseIndex(ORACLE_ERRORS.ORA_01732);
    return classification.view;
  }

  private insertListOffset(column: string): number | null {
    const sqlText = this._lastSqlText;
    if (!/^\s*insert\b/i.test(sqlText)) return null;
    const listStart = sqlText.indexOf('(');
    if (listStart < 0) return null;
    const named = new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${column.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i').exec(sqlText.slice(listStart + 1));
    return named === null ? null : listStart + 1 + named.index;
  }

  private updateSetOffset(column: string): number | null {
    const set = /^\s*update\b[\s\S]*?\bset\b/i.exec(this._lastSqlText);
    return set === null ? null : this.offsetOfWord(column, set[0].length) ?? null;
  }

  private viewBaseColumn(target: UpdatableView, written: string): string {
    const index = target.viewColumns.findIndex(c => c.toUpperCase() === written.toUpperCase());
    if (index < 0) throw new OracleError(904, `${quotedIdentifier(written.toUpperCase())}: invalid identifier`);
    const base = target.baseColumns[index];
    if (base === null) {
      const offset = this.insertListOffset(written) ?? this.updateSetOffset(written);
      if (offset !== null) throw this.positionedFailure(offset, ORACLE_ERRORS.ORA_01733);
      refuseIndex(ORACLE_ERRORS.ORA_01733);
    }
    return base;
  }

  private viewBaseRef(stmtTable: import('../engine/parser/ASTNode').TableRef, target: UpdatableView, viewSchema: string): import('../engine/parser/ASTNode').TableRef {
    return { ...stmtTable, schema: target.baseSchema ?? viewSchema, name: target.baseTable, alias: undefined };
  }

  private joinViewFor(schema: string, name: string, grouped = false): JoinView | null {
    const view = this.storage.getViewMeta(schema, name);
    const join = view === undefined || view === null ? null : JoinView.of(view, this.storage, query => this.selectHasAggregates(query.columns), grouped);
    return join?.usesWindows === true ? null : join;
  }

  private joinViewTargets(join: JoinView, names: readonly string[], offsetOf: (name: string) => number): JoinedColumn[] {
    let written: string | undefined;
    return names.map((name) => {
      const found = join.columns.find(column => column.name === name.toUpperCase());
      if (found === undefined) throw this.positionedFailure(offsetOf(name), oracleError(ORACLE_ERRORS.ORA_00904, quotedIdentifier(name.toUpperCase())));
      if (found.base === null) throw this.positionedFailure(offsetOf(name), ORACLE_ERRORS.ORA_01733);
      if (written !== undefined && found.base.path !== written) throw this.positionedFailure(offsetOf(name), ORACLE_ERRORS.ORA_01776);
      if (!join.preserved.has(found.base.path)) throw this.positionedFailure(offsetOf(name), ORACLE_ERRORS.ORA_01779);
      if (join.joinsOn(found.base)) throw this.positionedFailure(offsetOf(name), ORACLE_ERRORS.ORA_01733);
      written = found.base.path;
      return found;
    });
  }

  private joinViewBase(join: JoinView, path: string, written: import('../engine/parser/ASTNode').TableRef): import('../engine/parser/ASTNode').TableRef {
    const { schema, table } = join.preserved.get(path)!;
    return { ...written, schema, name: table, alias: undefined };
  }

  private joinViewCondition(join: JoinView, where: Expression | undefined): Expression | undefined {
    return conjunction(join.query.where, where === undefined ? undefined : this.throughJoinView(join, where));
  }

  private throughJoinView(join: JoinView, written: Expression): Expression {
    return substituteViewColumns(written, {
      baseSchema: undefined, baseTable: '', where: undefined, readOnly: false, checkOption: false,
      viewColumns: join.columns.map(({ name }) => name), sources: join.columns.map(({ source }) => source), baseColumns: join.columns.map(() => null),
    });
  }

  private joinViewRowidFilter(join: JoinView, path: string, where: Expression | undefined, position: Expression['position']): Expression {
    const chosen = join.selecting(path, address => [{ type: 'SelectItem', position, expr: address }], this.joinViewCondition(join, where));
    return { type: 'InExpr', position, expr: { type: 'Identifier', name: 'ROWID', position }, values: chosen, negated: false };
  }

  private joinViewValue(join: JoinView, written: Expression, path: string, where: Expression | undefined): Expression {
    const { position } = written;
    const value = this.throughJoinView(join, written);
    const onlyTarget = !identifiersIn(value).some(identifier => { const base = join.baseOf(identifier); return base !== null && base.path !== path; });
    if (onlyTarget) return everyIdentifier(value, identifier => { const base = join.baseOf(identifier); return base === null ? identifier : { ...identifier, table: undefined, name: base.column }; });
    let own: Expression = { type: 'NullLiteral', position } as unknown as Expression;
    const query = join.selecting(path, (address) => { own = address; return [{ type: 'SelectItem', position, expr: value }]; }, undefined);
    const sameRow = { type: 'BinaryExpr', position, operator: '=', left: own, right: { type: 'Identifier', table: UPDATED_TABLE, name: 'ROWID', position } } as Expression;
    return { type: 'SubqueryExpr', position, query: { ...query, where: conjunction(this.joinViewCondition(join, where), sameRow) } } as Expression;
  }

  private keepingRowsInView(join: JoinView, path: string, written: import('../engine/parser/ASTNode').TableRef, change: () => ResultSet): ResultSet {
    const guards = join.guardsOf(path);
    if (guards.length === 0) return change();
    const shown = (guard: SelectStatement): Set<unknown> => new Set(this.executeSelect(guard).rows.map(([address]) => address));
    const before = guards.map(shown);
    const changed = change();
    if (guards.some((guard, at) => { const after = shown(guard); return [...before[at]].some(address => !after.has(address)); })) throw this.checkOptionViolation(written);
    return changed;
  }

  private executeJoinViewUpdate(stmt: UpdateStatement, join: JoinView): ResultSet {
    const targets = this.joinViewTargets(join, stmt.assignments.map(({ column }) => column), column => this.updateSetOffset(column) ?? 0);
    const { path } = targets[0].base!;
    const assignments = stmt.assignments.map((assignment, index) => ({ ...assignment, column: targets[index].base!.column, qualifier: undefined, value: this.joinViewValue(join, assignment.value, path, stmt.where) }));
    const table = { ...this.joinViewBase(join, path, stmt.table), alias: UPDATED_TABLE };
    this.rowidWanted = true;
    return this.keepingRowsInView(join, path, stmt.table, () => this.executeUpdate({ ...stmt, table, assignments, where: this.joinViewRowidFilter(join, path, stmt.where, stmt.position) }));
  }

  private executeJoinViewDelete(stmt: DeleteStatement, join: JoinView): ResultSet {
    const [path] = [...join.preserved.keys()];
    if (path === undefined) throw this.positionedFailure(this.offsetOfWord(stmt.table.name, 0) ?? 0, ORACLE_ERRORS.ORA_01752);
    this.rowidWanted = true;
    return this.executeDelete({ ...stmt, table: this.joinViewBase(join, path, stmt.table), where: this.joinViewRowidFilter(join, path, stmt.where, stmt.position) });
  }

  private executeJoinViewInsert(stmt: InsertStatement, join: JoinView): ResultSet {
    const written = stmt.columns ?? join.columns.map(({ name }) => name);
    const offsetOf = (column: string): number => (stmt.columns === undefined ? 0 : this.insertListOffset(column) ?? 0);
    if (stmt.columns === undefined && stmt.values?.some(values => values.length < written.length)) throw this.positionedFailure(this.offsetOfWord(stmt.table.name, 0) ?? 0, ORACLE_ERRORS.ORA_00947);
    if (join.refusesInsert) throw this.positionedFailure(offsetOf(written[0]), ORACLE_ERRORS.ORA_01733);
    const targets = this.joinViewTargets(join, written, offsetOf);
    return this.executeInsert({ ...stmt, table: this.joinViewBase(join, targets[0].base!.path, stmt.table), columns: targets.map(({ base }) => base!.column), columnTargets: undefined });
  }

  private checkOptionViolation(written: import('../engine/parser/ASTNode').TableRef): OracleError {
    return this.positionedFailure(written.position.offset, ORACLE_ERRORS.ORA_01402);
  }

  private executeViewInsert(stmt: InsertStatement, schema: string, viewName: string): ResultSet {
    const joined = this.joinViewFor(schema, viewName, true);
    if (joined !== null) return this.executeJoinViewInsert(stmt, joined);
    const target = this.viewDmlTarget(schema, viewName, stmt.columns ?? this.storage.getViewMeta(schema, viewName)!.columns);
    const mapped = (stmt.columns ?? target.viewColumns).map(c => this.viewBaseColumn(target, c));
    const table = this.viewBaseRef(stmt.table, target, schema);
    if (target.checkOption && target.where && stmt.values) {
      const baseMeta = this.requireTableMeta(table.schema!, table.name);
      for (const valueList of stmt.values) {
        const row = this.buildInsertRow(baseMeta, mapped, valueList);
        const missingMandatory = baseMeta.columns.some((column, index) => column.dataType.nullable === false && row[index] === null);
        if (!missingMandatory && !this.evaluateCondition(target.where, row, baseMeta.columns)) throw this.checkOptionViolation(stmt.table);
      }
    }
    return this.executeInsert({ ...stmt, table, columns: mapped, ...(target.checkOption && target.where !== undefined && stmt.query !== undefined ? { viewCheck: target.where } : {}) });
  }

  private executeViewUpdate(stmt: UpdateStatement, schema: string, viewName: string): ResultSet {
    const joined = this.joinViewFor(schema, viewName);
    if (joined !== null) return this.executeJoinViewUpdate(stmt, joined);
    const target = this.viewDmlTarget(schema, viewName);
    const assignments = stmt.assignments.map(a => ({ ...a, column: this.viewBaseColumn(target, a.column), value: substituteViewColumns(a.value, target) }));
    const where = conjunction(target.where, stmt.where ? substituteViewColumns(stmt.where, target) : undefined);
    const table = this.viewBaseRef(stmt.table, target, schema);
    if (target.checkOption && target.where) {
      const baseMeta = this.requireTableMeta(table.schema!, table.name);
      for (const row of this.storage.getRows(table.schema!, table.name)) {
        if (where && !this.evaluateCondition(where, row, baseMeta.columns)) continue;
        const next = [...row];
        for (const assignment of assignments) {
          const index = this.findColumnIndex(baseMeta, assignment.column);
          if (index >= 0) next[index] = this.evaluateExpression(assignment.value, row, baseMeta.columns);
        }
        if (!this.evaluateCondition(target.where, next, baseMeta.columns)) throw this.checkOptionViolation(stmt.table);
      }
    }
    return this.executeUpdate({ ...stmt, table, assignments, where });
  }

  private executeViewDelete(stmt: DeleteStatement, schema: string, viewName: string): ResultSet {
    const joined = this.joinViewFor(schema, viewName);
    if (joined !== null) return this.executeJoinViewDelete(stmt, joined);
    const target = this.viewDmlTarget(schema, viewName);
    const where = conjunction(target.where, stmt.where ? substituteViewColumns(stmt.where, target) : undefined);
    return this.executeDelete({ ...stmt, table: this.viewBaseRef(stmt.table, target, schema), where });
  }

  private executeMultiInsert(stmt: InsertStatement): ResultSet {
    this.multiInsertLogs = new Map();
    try {
      return this.insertIntoEachTarget(stmt);
    } finally {
      this.multiInsertLogs = null;
    }
  }

  private insertIntoEachTarget(stmt: InsertStatement): ResultSet {
    const multi = stmt.multi!;
    for (const target of [...multi.clauses.flatMap(clause => clause.targets), ...multi.otherwise]) {
      const named = this.resolveDmlTarget(target.table.schema, target.table.name);
      if (this.storage.viewExists(named.schema, named.name)) throw this.positionedFailure(this.offsetOfWord(target.table.name, 0) ?? 0, ORACLE_ERRORS.ORA_01702);
      this.requireAssignmentTargets(target.columnTargets ?? [], target.table);
      this.rejectRepeatedTargets(target.columnTargets);
    }
    const source = this.executeSelect(multi.query);
    const columns: StorageColMeta[] = source.columns.map((c, i) => ({ name: c.name, dataType: c.dataType, ordinalPosition: i } as StorageColMeta));
    let created = 0;
    const insertInto = (target: import('../engine/parser/ASTNode').MultiInsertTarget, row: StorageRow): void => {
      const values = target.values ?? source.columns.map((_, index) => ({ type: 'Identifier', name: columns[index].name, position: stmt.position } as Expression));
      this.repeatsBulkRow = true;
      const inserted = this.executeInsert({ type: 'InsertStatement', position: stmt.position, table: target.table, columns: target.columns, ...(target.columnTargets === undefined ? {} : { columnTargets: target.columnTargets }), values: [values.map(v => settledLiteral(this.evaluateExpression(v, row, columns), stmt.position))], errorLogging: target.errorLogging });
      created += inserted.affectedRows ?? 0;
    };
    for (const row of source.rows) {
      let matched = false;
      for (const clause of multi.clauses) {
        if (clause.when !== undefined && !this.evaluateCondition(clause.when, row, columns)) continue;
        matched = true;
        for (const target of clause.targets) insertInto(target, row);
        if (multi.mode === 'FIRST') break;
      }
      if (!matched) for (const target of multi.otherwise) insertInto(target, row);
    }
    return emptyResult(`${created} row${created === 1 ? '' : 's'} created.`, created);
  }

  private throughInlineView<S extends { table: import('../engine/parser/ASTNode').TableRef }>(stmt: S, run: (rewritten: S) => ResultSet): ResultSet {
    const query = stmt.table.inlineQuery!;
    const schema = this.resolveSchema(undefined);
    const name = `INLINE$VIEW$${this.storage.getAllViews().length}`;
    const described = this.executeSelect(query);
    this.storage.createView({ schema, name, columns: described.columns.map(c => c.name), columnTypes: described.columns.map(c => c.dataType), queryText: this.serializeSelect(query), queryAST: query, withCheckOption: stmt.table.restriction === 'CHECK OPTION', withReadOnly: stmt.table.restriction === 'READ ONLY' });
    try {
      const checked = stmt.table.restriction === 'CHECK OPTION' ? query.from?.[0]?.position : undefined;
      return run({ ...stmt, table: { ...stmt.table, schema, name, inlineQuery: undefined, position: checked ?? stmt.table.position } });
    } finally {
      this.storage.dropView(schema, name);
    }
  }

  private rejectColumnsInValues(stmt: InsertStatement): void {
    const row = stmt.values?.[0];
    const target = stmt.table.dbLink === undefined ? this.relationColumnNames(stmt.table) : null;
    if (row === undefined || target === null || row.length !== (stmt.columns?.length ?? target.size)) return;
    let last: { offset: number; template: string } | null = null;
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const candidate = node as Expression;
      if (candidate.type === 'SubqueryExpr') return;
      if (candidate.type === 'Identifier') {
        const name = candidate.name.toUpperCase();
        const written = [candidate.schema, candidate.table, name].filter(part => part !== undefined).join('.').toUpperCase();
        if (written === 'ROWNUM' || written === 'LEVEL') last = { offset: candidate.position.offset, template: ORACLE_ERRORS.ORA_00976 };
        else if (candidate.table !== undefined && (name === 'NEXTVAL' || name === 'CURRVAL')) return;
        else if (!(candidate.table === undefined && PSEUDO_NAMES.test(name) && name !== 'SYS_GUID') && !this.isStoredFunctionName(written)) last = { offset: this.lastPartOffset(candidate), template: ORACLE_ERRORS.ORA_00984 };
        return;
      }
      for (const [key, value] of Object.entries(node)) if (key !== 'position') visit(value);
    };
    visit(row);
    const found = last as { offset: number; template: string } | null;
    if (found !== null) throw this.positionedFailure(found.offset, found.template);
  }

  private lastPartOffset(identifier: IdentifierExpr): number {
    if (identifier.table === undefined) return identifier.position.offset;
    const written = /^[^\s,()]*\./.exec(this._lastSqlText.slice(identifier.position.offset))?.[0] ?? '';
    return identifier.position.offset + written.length;
  }

  private insertSelectedIntoView(stmt: InsertStatement, schema: string, view: string, columns: StorageColMeta[]): ResultSet {
    const selected = this.executeSelect(stmt.query!);
    const targets = (stmt.columns ?? columns.map(column => column.name)).map(name => columns.findIndex(column => column.name.toUpperCase() === name.toUpperCase()));
    if (selected.columns.length > targets.length) throw this.positionedFailure(this.offsetOfWord(stmt.table.name, 0) ?? 0, ORACLE_ERRORS.ORA_00913);
    if (selected.columns.length < targets.length) throw this.positionedFailure(this.offsetOfWord(stmt.table.name, 0) ?? 0, ORACLE_ERRORS.ORA_00947);
    const viewMeta = { columns } as unknown as TableMeta;
    for (const values of selected.rows) {
      const row: StorageRow = new Array(columns.length).fill(null);
      targets.forEach((target, index) => { row[target] = values[index] as CellValue; });
      this.fireRowTriggers(schema, view, viewMeta, 'INSERT', 'INSTEAD OF', null, row);
    }
    return rowsCreated(selected.rows.length);
  }

  private executeInsert(stmt: InsertStatement): ResultSet {
    if (stmt.table.collection !== undefined) return this.nestedTables.change(stmt, rewritten => this.executeInsert(rewritten));
    if (stmt.table.inlineQuery !== undefined) return this.throughInlineView(stmt, rewritten => this.executeInsert(rewritten));
    if (stmt.multi) return this.executeMultiInsert(stmt);
    if (stmt.values !== undefined && stmt.values.length > 1) {
      const separator = /\bvalues\s*\((?:[^()']|'(?:[^']|'')*'|\([^()]*\))*\)\s*(,)/i.exec(this._lastSqlText);
      throw separator === null ? oracleFailure(ORACLE_ERRORS.ORA_00933) : this.positionedFailure(separator.index + separator[0].length - 1, ORACLE_ERRORS.ORA_00933);
    }
    this.rejectColumnsInValues(stmt);
    this.requireDmlColumnNames(stmt);
    this.rejectWindowsIn(stmt.values);
    if (stmt.values !== undefined) this.rejectNonNumericOperands(stmt, stmt.values, []);
    this.requireWritableTransaction();
    this.txn.begin();
    const { schema, name: tableName } = this.resolveDmlTarget(stmt.table.schema, stmt.table.name);
    const viewSource = this.insteadOfView(schema, tableName, 'INSERT');
    if (viewSource !== null && stmt.query !== undefined) return this.insertSelectedIntoView(stmt, schema, tableName, viewSource.columns);
    if (viewSource !== null && stmt.values) {
      const viewMeta = { columns: viewSource.columns } as unknown as TableMeta;
      for (const valueList of stmt.values) {
        const row = this.buildInsertRow(viewMeta, stmt.columns, valueList);
        this.fireRowTriggers(schema, tableName, viewMeta, 'INSERT', 'INSTEAD OF', null, row);
      }
      return rowsCreated(stmt.values.length);
    }
    if (this.storage.viewExists(schema, tableName)) return this.throughViewAsOwner(schema, tableName, 'INSERT', false, stmt.columns ?? this.storage.getViewMeta(schema, tableName)?.columns ?? [], () => this.executeViewInsert(stmt, schema, tableName));
    const tableMeta = this.requireTableMeta(schema, tableName);
    this.changesRowsOf(schema, tableName, stmt.query !== undefined || this.repeatsBulkRow);
    this.repeatsBulkRow = false;
    this.requireTableWritable(tableMeta);
    this.requireTablespaceWritable(schema, tableName);
    this.requireDecipherableColumns(tableMeta, stmt.columns === undefined ? null : new Set(stmt.columns.map(name => name.toUpperCase())));
    this.rejectRepeatedTargets(stmt.columnTargets);
    this.targetPrivileges(() => {
      this.privileges.requireObjectAccess(schema, tableName, 'INSERT');
      this.privileges.requireColumnAccess(schema, tableName, 'INSERT', stmt.columns ?? tableMeta.columns.map(c => c.name));
    });
    const checkOption = this.rlsRowGuard(schema, tableName, 'INSERT', tableMeta.columns, true);
    const requireWritable = (row: StorageRow): void => {
      if (checkOption && !checkOption(row)) {
        throw new OracleError(28115, 'policy with check option violation');
      }
      if (stmt.viewCheck !== undefined && !this.evaluateCondition(stmt.viewCheck, row, tableMeta.columns)) throw this.checkOptionViolation(stmt.table);
    };
    let insertedCount = 0;
    const returned: StorageRow[] = [];
    const targetPartition = this.partitions.targetMatcher(tableMeta, stmt.table.partition, stmt.table.partitionFor, stmt.table.subpartition);
    const errorLog = stmt.errorLogging === undefined ? null : this.openErrorLog(stmt.errorLogging, schema, tableName, tableMeta);
    const references = this.referencesOf(stmt);
    this.fireStatementTriggers(schema, tableName, tableMeta, 'INSERT', 'BEFORE');

    if (stmt.values) {
      for (const valueList of stmt.values) {
        const redactedSource = valueList.map(value => (value.type === 'SubqueryExpr' ? value.query : null)).find(query => query !== null) ?? null;
        let row: StorageRow | null = null;
        const stored = errorLog === null ? (() => { row = this.openingSegment(tableMeta, () => this.refusingRedactedValues(redactedSource, () => this.buildInsertRow(tableMeta, stmt.columns, valueList))); this.storeInsertedRow(schema, tableName, tableMeta, row, targetPartition, requireWritable, references); return true; })() : errorLog.attempt({ operation: 'I', rejected: () => row ?? this.rejectedInsertRow(tableMeta, stmt.columns, valueList) }, () => { row = this.openingSegment(tableMeta, () => this.refusingRedactedValues(redactedSource, () => this.buildInsertRow(tableMeta, stmt.columns, valueList))); this.storeInsertedRow(schema, tableName, tableMeta, row, targetPartition, requireWritable); });
        if (!stored) continue;
        insertedCount++;
        returned.push(row!);
      }
      references?.settle();
      this.fireStatementTriggers(schema, tableName, tableMeta, 'INSERT', 'AFTER');
      this.applyReturning(stmt.returning, tableMeta, returned);
    } else if (stmt.query) {
      // INSERT INTO ... SELECT — execute subquery and validate column count
      const query = stmt.query;
      this.redactedValueRead = false;
      this.rejectableProjections = errorLog === null ? null : new Set(query.columns.map(column => column.expr));
      return andThen(this.driveSliced(this.selectSteps(query)), (subResult) => {
        this.rejectableProjections = null;
        this.requireNoRedactedValue(query);
        const expectedCols = stmt.columns ? stmt.columns.length : tableMeta.columns.filter(column => !column.invisible).length;
        if (subResult.columns.length > expectedCols) {
          throw new OracleError(913, 'too many values');
        }
        if (subResult.columns.length < expectedCols) {
          throw new OracleError(947, 'not enough values');
        }
        this.openSegment(tableMeta);
        const selected = (from: StorageRow, item: number, target: number): CellValue =>
          this.characterAsDateTime(from[item] as CellValue, subResult.columns[item].dataType, tableMeta.columns[target].dataType, query.columns[item]?.expr.position.offset);
        const job: InsertQueryJob = { subResult, next: 0, inserted: 0 };
        const insertSlice = (): ResultSet => {
          const { rows } = subResult;
          while (job.next < rows.length) {
            if ((job.next & 255) === 255 && this.sliceSpent()) return this.suspended(insertSlice);
            const subRow = rows[job.next++];
            this.tickCallBudget();
            const row: StorageRow = new Array(tableMeta.columns.length).fill(null);
            const provided = new Set<number>();
            if (stmt.columns) {
              for (let i = 0; i < stmt.columns.length; i++) {
                const colIdx = this.findColumnIndex(tableMeta, stmt.columns![i]);
                if (colIdx >= 0) { row[colIdx] = selected(subRow, i, colIdx); provided.add(colIdx); }
              }
            } else {
              const implicit = tableMeta.columns.map((_, at) => at).filter(at => !tableMeta.columns[at].invisible && !tableMeta.columns[at].virtual);
              for (let i = 0; i < subResult.columns.length && i < implicit.length; i++) {
                row[implicit[i]] = selected(subRow, i, implicit[i]);
                provided.add(implicit[i]);
              }
            }
            // Columns the SELECT did not supply fall back to their DEFAULT.
            this.applyColumnDefaults(tableMeta, row, provided);
            if (errorLog === null) this.storeInsertedRow(schema, tableName, tableMeta, row, targetPartition, requireWritable, references);
            else if (!errorLog.attempt({ operation: 'I', rejected: () => row.map(cell => (cell instanceof RejectedCell ? cell.value : cell)) }, () => this.storeEvaluatedRow(schema, tableName, tableMeta, row, targetPartition, requireWritable))) continue;
            job.inserted++;
          }
          references?.settle();
          this.fireStatementTriggers(schema, tableName, tableMeta, 'INSERT', 'AFTER');
          return rowsCreated(job.inserted);
        };
        return insertSlice();
      });
    }

    return rowsCreated(insertedCount);
  }

  private referencesOf(stmt: { errorLogging?: unknown }): PendingReferences | undefined {
    return stmt.errorLogging === undefined ? new PendingReferences() : undefined;
  }

  private storeEvaluatedRow(schema: string, tableName: string, tableMeta: TableMeta, row: StorageRow, targetPartition: ((row: StorageRow) => boolean) | null, requireWritable: (row: StorageRow) => void, references?: PendingReferences): void {
    const refused: unknown = row.find(cell => (cell as unknown) instanceof RejectedCell);
    if (refused instanceof RejectedCell) throw refused.error;
    this.storeInsertedRow(schema, tableName, tableMeta, row, targetPartition, requireWritable, references);
  }

  private storeInsertedRow(schema: string, tableName: string, tableMeta: TableMeta, row: StorageRow, targetPartition: ((row: StorageRow) => boolean) | null, requireWritable: (row: StorageRow) => void, references?: PendingReferences): void {
    this.fireRowTriggers(schema, tableName, tableMeta, 'INSERT', 'BEFORE', null, row);
    requireWritable(row);
    this.validateStoredRow(schema, tableName, tableMeta, row);
    const direct = this.loadsDirectly(schema, tableName);
    this.constraints.validateConstraints(schema, tableName, tableMeta, row, undefined, direct ? () => true : this.deferredConstraintPredicate, references);
    if (!direct) this.constraints.validateUniqueIndexes(schema, tableName, tableMeta, row);
    if (tableMeta.nestedColumns !== undefined) this.nestedTables.requireUniqueElements(tableMeta, row, undefined);
    this.insertRowChecked(schema, tableName, tableMeta, row, targetPartition);
    this.fireRowTriggers(schema, tableName, tableMeta, 'INSERT', 'AFTER', null, row);
  }

  private multiInsertLogs: Map<import('../engine/parser/ASTNode').ErrorLoggingClause, { logged: number }> | null = null;

  private rejectedValue(expression: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue {
    try {
      return this.evaluateExpression(expression, row, columns);
    } catch {
      const operand = expression.type === 'BinaryExpr' ? expression.left : expression.type === 'FunctionCall' ? expression.args[0] : undefined;
      return operand === undefined ? null : this.rejectedValue(operand, row, columns);
    }
  }

  private rejectedInsertRow(tableMeta: TableMeta, columns: readonly string[] | undefined, values: readonly Expression[]): StorageRow {
    const row: StorageRow = new Array(tableMeta.columns.length).fill(null);
    values.forEach((value, at) => {
      const column = columns === undefined ? at : this.findColumnIndex(tableMeta, columns[at]);
      if (column >= 0 && !isDefaultKeyword(value)) row[column] = this.rejectedValue(value, [], []);
    });
    return row;
  }

  private openErrorLog(clause: import('../engine/parser/ASTNode').ErrorLoggingClause, schema: string, tableName: string, tableMeta: TableMeta): ErrorLog {
    if (typeof clause.rejectLimit === 'number' && clause.rejectLimit < 0) throw this.positionedFailure(clause.rejectLimitOffset, ORACLE_ERRORS.ORA_30645);
    const logSchema = this.resolveSchema(clause.table?.schema);
    const logName = (clause.table?.name ?? defaultErrorLogTableName(tableName)).toUpperCase();
    const logMeta = this.storage.getTableMeta(logSchema, logName);
    if (logMeta === undefined) throw this.positionedFailure(clause.table?.offset ?? 0, ORACLE_ERRORS.ORA_00942);
    const tagValue = clause.tag === undefined ? null : this.evaluateExpression(clause.tag, [], []);
    const tag = tagValue === null || tagValue === undefined ? null : String(this.castValue(tagValue, 'VARCHAR2', { precision: 2000 }));
    const mirrored = tableMeta.columns.map((column, at) => ({ column, at })).filter(entry => !entry.column.virtual);
    const target = { schema: logSchema, name: logName, columns: logMeta.columns };
    const count = this.multiInsertLogs?.get(clause) ?? { logged: 0 };
    this.multiInsertLogs?.set(clause, count);
    return {
      attempt: (row, work) => {
        try {
          work();
          return true;
        } catch (error) {
          if (!(error instanceof OracleError)) throw error;
          const failedRow = row.rejected();
          const rowid = row.stored === undefined ? null : this.rowidsOf(schema, tableName, tableMeta, [row.stored])[0];
          const copy = mirrored.map(({ column, at }) => {
            const value = failedRow === null ? null : failedRow[at];
            if (value === null || value === undefined) return null;
            return column.dataType.name.toUpperCase() === 'RAW' ? String(value) : this.castValue(value, 'VARCHAR2', { precision: 4000 });
          });
          this.txn.enterAutonomous();
          try { this.storage.insertRow(logSchema, logName, errorLogRow(target, error, row.operation, tag, copy, rowid)); } finally { this.txn.exitAutonomous(); }
          count.logged++;
          if (clause.rejectLimit !== 'UNLIMITED' && count.logged > clause.rejectLimit) throw error;
          return false;
        }
      },
    };
  }

  private applyReturning(returning: import('../engine/parser/ASTNode').ReturningClause | undefined, tableMeta: TableMeta, rows: readonly StorageRow[]): void {
    if (returning !== undefined && this.returningCollector !== null) {
      this.returningTypes = returning.columns.map(expression => this.typeOfExpression(expression, tableMeta.columns));
      for (const row of rows) this.returningCollector.push(returning.columns.map(expression => this.evaluateExpression(expression, row, tableMeta.columns)));
      return;
    }
    if (returning === undefined || this.sqlplusBinds === null || rows.length === 0) return;
    if (rows.length > 1) throw new OracleError(1422, 'exact fetch returns more than requested number of rows');
    returning.columns.forEach((expression, index) => {
      const bind = this.sqlplusBinds!.get(returning.into[index]?.replace(/^:/, '').toUpperCase() ?? '');
      if (bind !== undefined) bind.value = this.evaluateExpression(expression, rows[0], tableMeta.columns) as never;
    });
  }

  private validateStoredRow(schema: string, tableName: string, tableMeta: TableMeta, row: StorageRow): void {
    tableMeta.columns.forEach((column, index) => {
      if (column.dataType.baseType === 'XMLTYPE' && row[index] !== null) row[index] = xmlDocument(String(row[index]), 'TEXT');
    });
    this.constraints.validateDataTypes(schema, tableName, tableMeta, row);
  }

  private xmlEntry: XmlEntry = 'CONSTRUCTOR';

  private assignedXml(expr: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue {
    this.xmlEntry = 'ASSIGNED_CONSTRUCTOR';
    try {
      const value = this.evaluateExpression(expr, row, columns);
      if (typeof value === 'number') throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, 'ANYDATA', 'NUMBER');
      return value === null ? null : xmlDocument(String(value), 'TEXT');
    } finally {
      this.xmlEntry = 'CONSTRUCTOR';
    }
  }

  private evaluateXmlCall(expr: FunctionCallExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    const args = expr.args.map(argument => this.evaluateExpression(argument, row, columns));
    const types = expr.args.map(argument => this.typeOfExpression(argument, columns));
    if (expr.name !== 'XMLCAST') return xmlCall(expr, args, types, this.xmlEntry);
    if (args[0] === null) return null;
    const text = types[0].baseType === 'XMLTYPE' ? stringValueOf(String(args[0])) : xmlScalarText(args[0], types[0]);
    return this.xmlScalar(text, expr.xml!.targetType!, columns);
  }

  private xmlScalar(text: string, type: import('../engine/parser/ASTNode').TypeSpec, columns: StorageColMeta[]): CellValue {
    if (text === '') return null;
    const name = type.name.toUpperCase();
    if (/CHAR/.test(name)) return type.precision === undefined ? text : text.slice(0, type.precision);
    if (name === 'DATE') return parseDateText(text.trim().slice(0, 10), tokenizeDateInputFormat('YYYY-MM-DD'));
    const position = { offset: 0, line: 1, column: 1 };
    try {
      return this.castOperand(text.trim(), { type: 'Literal', position, dataType: 'string', value: text.trim() }, type, columns);
    } catch (error) {
      if (!(error instanceof OracleError)) throw error;
      throw this.positionedFailure(0, error.message);
    }
  }

  private generatedXml(name: string, args: readonly CellValue[]): CellValue {
    if (name === 'CONVERT') return convertedXml(args[0], args[1]);
    try {
      const result = this.runRecursive(() => this.executeSelect(new OracleParser().parse(new OracleLexer().tokenize(String(args[0]))) as SelectStatement));
      const rows = result.rows.map(row => row.map((value, index) => {
        if (value === null) return null;
        const type = result.columns[index].dataType;
        return type.baseType === 'DATE' ? this.implicitDateText(value as Date | string) : xmlScalarText(value, type);
      }));
      return rowSetXml(result.columns.map(column => writtenName(column.name)), rows, name === 'GETXML' ? 'TEXT' : 'XMLTYPE');
    } catch (error) {
      if (!(error instanceof OracleError)) throw error;
      const frames = [backtraceLine('SYS.DBMS_XMLGEN', 176), backtraceLine('SYS.DBMS_XMLGEN', 7), backtraceLine('SYS.DBMS_XMLGEN', 164), backtraceLine(null, 1)];
      throw oracleFailure([ORACLE_ERRORS.ORA_19202, error.message, ...frames].join('\n'));
    }
  }

  private columnTypeOf(spec: TypeSpec): ColumnDataType {
    const parsed = parseOracleType(spec.name, spec.precision, spec.scale, spec.lengthUnit);
    const written = (spec.written ?? spec.name).toUpperCase();
    const type = NATIVE_COLUMN_TYPES.has(spec.name.toUpperCase()) ? undefined : findUserType(this.instance.types, written, this.context.currentSchema)?.type;
    return type === undefined ? parsed : { ...parsed, name: `${type.owner}.${type.typeName}` };
  }

  private userTypeOfColumn(column: StorageColMeta): UserType | undefined {
    const name = String(column.dataType.name).toUpperCase();
    return NATIVE_COLUMN_TYPES.has(name) ? undefined : findUserType(this.instance.types, name, this.context.currentSchema);
  }

  private assignedValue(column: StorageColMeta, expr: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue {
    if (column.dataType.baseType === 'XMLTYPE') return this.assignedXml(expr, row, columns);
    const value = this.evaluateExpression(expr, row, columns);
    const user = value === null ? undefined : this.userTypeOfColumn(column);
    if (user !== undefined) return this.castToUserType(value, expr, user, true, columns.length > 0 && user.form === 'collection' && user.type.collType === 'TABLE' ? '-' : undefined);
    if (value !== null && isInterval(column.dataType)) return intervalForColumn(column.dataType, value, expr.position.offset);
    if (typeof value === 'string' && dateTimeKindOf(column.dataType.name) !== null) return this.characterAsDateTime(value, this.typeOfExpression(expr, columns), column.dataType, expr.position.offset);
    if (isCharacterType(column.dataType) && (value instanceof Date || isFullCellText(value))) {
      return this.scalarFunctions.dateTimeAsText(value, this.typeOfExpression(expr, columns));
    }
    if (typeof value !== 'number') return value;
    if (isCharacterType(column.dataType)) return this.binaryFloatingAsText(expr, value, columns);
    if (column.dataType.name.toUpperCase() !== 'NUMBER') return value;
    try {
      return binaryFloatingAsNumber(value);
    } catch (error) {
      if (!(error instanceof OracleError) || error.position !== undefined) throw error;
      throw new OracleError(oracleErrorCode(error.message), error.message, expr.position.offset);
    }
  }

  private buildInsertRow(tableMeta: import('../engine/storage/BaseStorage').TableMeta, columns: string[] | undefined, values: Expression[]): StorageRow {
    const row: StorageRow = new Array(tableMeta.columns.length).fill(null);
    const provided = new Set<number>();

    if (columns) {
      for (const colName of columns) this.requireColumnIndex(tableMeta, colName);
      if (values.length > columns.length) throw new OracleError(913, 'too many values');
      if (values.length < columns.length) throw new OracleError(947, 'not enough values');
      for (let i = 0; i < columns.length && i < values.length; i++) {
        const idx = this.requireColumnIndex(tableMeta, columns[i]);
        if (isDefaultKeyword(values[i])) continue;
        row[idx] = this.assignedValue(tableMeta.columns[idx], values[i], [], []);
        provided.add(idx);
      }
    } else {
      const implicit = tableMeta.columns.map((c, i) => i).filter(i => !tableMeta.columns[i].invisible && !tableMeta.columns[i].virtual);
      if (values.length > implicit.length) throw new OracleError(913, 'too many values');
      if (values.length < implicit.length) throw new OracleError(947, 'not enough values');
      for (let i = 0; i < values.length; i++) {
        if (isDefaultKeyword(values[i])) continue;
        row[implicit[i]] = this.assignedValue(tableMeta.columns[implicit[i]], values[i], [], []);
        provided.add(implicit[i]);
      }
    }

    this.applyColumnDefaults(tableMeta, row, provided);
    this.coerceTemporalColumns(tableMeta, row);
    return row;
  }

  /**
   * Evaluate the DEFAULT expression of every column the INSERT did not
   * supply (an explicit NULL keeps NULL; only omitted columns default).
   * The DEFAULT is evaluated per row, so DEFAULT SYSDATE / sequences work.
   */
  private applyColumnDefaults(
    tableMeta: import('../engine/storage/BaseStorage').TableMeta,
    row: StorageRow,
    provided: Set<number>,
  ): void {
    tableMeta.columns.forEach((col, i) => {
      if (col.identity?.always && provided.has(i) && row[i] !== null && row[i] !== undefined) {
        throw this.positionedFailure(this.insertListOffset(col.name) ?? 0, ORACLE_ERRORS.ORA_32795);
      }
    });
    for (let i = 0; i < tableMeta.columns.length; i++) {
      const col = tableMeta.columns[i];
      if (col.virtual) {
        if (provided.has(i)) {
          throw this.positionedFailure(this.insertListOffset(col.name) ?? 0, ORACLE_ERRORS.ORA_54013);
        }
        continue;
      }
      if (col.identity) {
        const supplied = provided.has(i) && row[i] !== null && row[i] !== undefined;
        if (supplied) {
          if (col.identity.always) {
            throw new OracleError(32795, 'cannot insert into a generated always identity column');
          }
          continue;
        }
        if (provided.has(i) && !col.identity.always && !col.identity.onNull) continue;
        row[i] = this.sequenceNextVal(tableMeta.schema, col.identity.sequence, false, []);
        continue;
      }
      if (provided.has(i) && !(col.defaultOnNull && (row[i] === null || row[i] === undefined))) continue;
      if (col.defaultExpr) {
        row[i] = this.evaluateExpression(col.defaultExpr as Expression, [], []);
      } else if (col.defaultValue !== undefined) {
        row[i] = col.defaultValue;
      }
    }
    this.computeVirtualColumns(tableMeta, row);
  }

  private computeVirtualColumns(tableMeta: import('../engine/storage/BaseStorage').TableMeta, row: StorageRow): void {
    for (let i = 0; i < tableMeta.columns.length; i++) {
      const virtual = tableMeta.columns[i].virtual;
      if (virtual) row[i] = this.evaluateExpression(virtual.expr as Expression, row, tableMeta.columns) as CellValue;
    }
  }

  private columnDefault(
    tableMeta: import('../engine/storage/BaseStorage').TableMeta,
    index: number,
  ): CellValue {
    const col = tableMeta.columns[index];
    if (col.identity) return this.sequenceNextVal(tableMeta.schema, col.identity.sequence, false, []);
    if (col.defaultExpr) return this.evaluateExpression(col.defaultExpr as Expression, [], []);
    return col.defaultValue !== undefined ? col.defaultValue : null;
  }

  // ── UPDATE ────────────────────────────────────────────────────────

  private dmlTarget(
    ref: import('../engine/parser/ASTNode').TableRef, meta: TableMeta, where: Expression | undefined, visible: ((row: StorageRow) => boolean) | null,
  ): (row: StorageRow) => boolean {
    const columns = this.qualifiedForAlias(meta.columns, ref.alias ?? ref.name);
    let matched = 0;
    return row => {
      if (visible && !visible(row)) return false;
      if (where === undefined) return true;
      this._currentRowNum = matched + 1;
      const holds = this.evaluateCondition(where, row, columns);
      if (holds) matched++;
      return holds;
    };
  }

  private withAttributeAssignments(stmt: UpdateStatement): UpdateStatement {
    const alias = stmt.table.alias?.toUpperCase();
    if (alias === undefined || stmt.assignments.every(assignment => assignment.qualifier?.includes('.') !== true)) return stmt;
    const target = this.resolveTableTarget(stmt.table.schema, stmt.table.name);
    const columns = this.storage.getTableMeta(target.schema, target.name)?.columns ?? [];
    const assigned = new Map<string, import('../engine/parser/ASTNode').Assignment>();
    const assignments = stmt.assignments.flatMap(assignment => {
      const [head, column, ...path] = [...(assignment.qualifier ?? '').split('.'), assignment.column].map(part => part.toUpperCase());
      const held = path.length === 0 || head !== alias ? undefined : columns.find(candidate => candidate.name === column);
      if (held === undefined || this.userTypeOfColumn(held)?.form !== 'object') return [assignment];
      const earlier = assigned.get(column);
      const holder: Expression = earlier?.value ?? { type: 'Identifier', position: assignment.position, table: alias, name: column };
      const value: Expression = { type: 'AttributeAssignExpr', position: assignment.position, table: { ...target, alias }, holder, column, path, value: assignment.value };
      if (earlier !== undefined) { earlier.value = value; return []; }
      const whole = { ...assignment, qualifier: alias, column, value };
      assigned.set(column, whole);
      return [whole];
    });
    return { ...stmt, assignments };
  }

  private assignedAttribute(expr: import('../engine/parser/ASTNode').AttributeAssignExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    const target = this.requireTableMeta(expr.table.schema, expr.table.name);
    let holder = this.userTypeOfColumn(target.columns.find(column => column.name === expr.column)!);
    let held = asTypeInstance(this.evaluateExpression(expr.holder, row, columns));
    expr.path.forEach((name, depth) => {
      const attribute = holder?.form === 'object' ? holder.type.attributes.find(candidate => candidate.name === name) : undefined;
      if (attribute === undefined) throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_00904, [expr.table.alias, expr.column, ...expr.path].join('"."'));
      if (held === null) throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_02309);
      if (depth === expr.path.length - 1) return;
      held = asTypeInstance(held.values[held.attributeNames.indexOf(name)]);
      holder = findUserType(this.instance.types, attribute.typeName, holder!.type.owner);
    });
    const owner = holder!.type.owner;
    const attribute = (holder!.type as import('./metadata/TypeRegistry').ObjectType).attributes.find(candidate => candidate.name === expr.path[expr.path.length - 1])!;
    const value = this.evaluateExpression(expr.value, row, columns);
    if (attribute.length !== null && typeof value === 'string' && value.length > attribute.length) {
      const stored = this.columnLayout.of(target).find(column => column.item === writtenItem([expr.column, ...expr.path]))!;
      throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_12899, [target.schema, target.name, stored.name].map(part => `"${part}"`).join('.'), String(value.length), String(attribute.length));
    }
    return withAttribute(this.evaluateExpression(expr.holder, row, columns), expr.path, this.typeElements.attributeValue({ value, position: expr.value.position.offset }, attribute, owner));
  }

  private executeUpdate(written: UpdateStatement): ResultSet {
    const stmt = this.withAttributeAssignments(written);
    if (stmt.table.collection !== undefined) return this.nestedTables.change(stmt, rewritten => this.executeUpdate(rewritten));
    if (stmt.table.inlineQuery !== undefined) return this.throughInlineView(stmt, rewritten => this.executeUpdate(rewritten));
    this.requireDmlColumnNames(stmt);
    this.rejectNonNumericDmlOperands(stmt);
    this.rejectTextAgainstNumberColumn(stmt.table, stmt.where);
    this.rejectWindowsIn(stmt.assignments.map(assignment => assignment.value));
    this.rejectAggregateIn(stmt.where);
    for (const assignment of stmt.assignments) {
      if (assignment.value.type === 'SubqueryExpr' && assignment.value.selectColumn === undefined && assignment.value.query.columns.length > 1) this.refuse(ORACLE_ERRORS.ORA_00913);
    }
    this.requireMatchingSubqueryArity(stmt.where);
    this.rejectRepeated(stmt.assignments.map(assignment => assignment.column));
    const groups = new Map<object, number>();
    for (const assignment of stmt.assignments) if (assignment.value.type === 'SubqueryExpr' && assignment.value.selectColumn !== undefined) groups.set(assignment.value.query, (groups.get(assignment.value.query) ?? 0) + 1);
    for (const [query, size] of groups) {
      const supplied = (query as SelectStatement).columns.length;
      if (supplied < size) this.refuse(ORACLE_ERRORS.ORA_00947);
      if (supplied > size) this.refuse(ORACLE_ERRORS.ORA_00913);
    }
    this.requireWritableTransaction();
    this.txn.begin();
    const { schema, name: tableName } = this.resolveDmlTarget(stmt.table.schema, stmt.table.name);
    const viewSource = this.insteadOfView(schema, tableName, 'UPDATE');
    if (viewSource !== null) {
      const viewMeta = { columns: viewSource.columns } as unknown as TableMeta;
      const updatedColumns = stmt.assignments.map((a) => a.column.toUpperCase());
      let count = 0;
      for (const row of viewSource.rows) {
        if (stmt.where && !this.evaluateCondition(stmt.where, row, viewSource.columns)) continue;
        const newRow = [...row];
        for (const assign of stmt.assignments) {
          const colIdx = this.findColumnIndex(viewMeta, assign.column);
          if (colIdx >= 0) newRow[colIdx] = this.evaluateExpression(assign.value, row, viewSource.columns);
        }
        this.fireRowTriggers(schema, tableName, viewMeta, 'UPDATE', 'INSTEAD OF', row, newRow, updatedColumns);
        count++;
      }
      return emptyResult(`${count} row${count !== 1 ? 's' : ''} updated.`, count);
    }
    if (this.storage.viewExists(schema, tableName)) return this.throughViewAsOwner(schema, tableName, 'UPDATE', stmt.where !== undefined, stmt.assignments.map(a => a.column), () => this.executeViewUpdate(stmt, schema, tableName));
    const tableMeta = this.requireTableMeta(schema, tableName);
    this.changesRowsOf(schema, tableName, true);
    this.requireTableWritable(tableMeta);
    this.requireTablespaceWritable(schema, tableName);
    this.requireDecipherableColumns(tableMeta, new Set(stmt.assignments.map(assignment => assignment.column.toUpperCase())));
    this.targetPrivileges(() => {
      this.privileges.requireObjectAccess(schema, tableName, 'UPDATE');
      if (stmt.where !== undefined) this.privileges.requireObjectAccess(schema, tableName, 'SELECT');
      this.privileges.requireColumnAccess(schema, tableName, 'UPDATE', stmt.assignments.map(a => a.column));
    });

    for (const assign of stmt.assignments) {
      const at = this.requireColumnIndex(tableMeta, assign.column);
      if (tableMeta.columns[at].virtual) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_54017), oracleError(ORACLE_ERRORS.ORA_54017).replace(/^ORA-\d+: /, ''));
      if (tableMeta.columns[at].identity?.always) this.refuse(ORACLE_ERRORS.ORA_32796);
    }

    const visible = this.rlsRowGuard(schema, tableName, 'UPDATE', tableMeta.columns);
    const held = this.rowsHeldElsewhere(schema, tableName, tableMeta);
    const waited = this.waitedForRow(held, schema, tableName, stmt.assignments[0].position.offset, this.dmlTarget(stmt.table, tableMeta, stmt.where, visible), () => this.executeUpdate(stmt));
    if (waited !== null) return waited;
    this.refuseRowOfPausedStatement(schema, tableName, this.dmlTarget(stmt.table, tableMeta, stmt.where, visible));
    const checkOption = this.rlsRowGuard(schema, tableName, 'UPDATE', tableMeta.columns, true);

    const indexed = this.indexedRowSet(stmt.table, schema, tableName, stmt.where);
    const candidates = indexed === null ? this.storage.getRows(schema, tableName).length : indexed.rows.size;
    this.requireReadableBlocks(schema, tableName, indexed === null ? null : [...indexed.rows]);
    this.noteSegmentAccess(schema, tableName, candidates, indexed === null);
    const updatedColumns = stmt.assignments.map((a) => a.column.toUpperCase());
    this.requireUsableUniqueIndexes(schema, tableName, updatedColumns);
    const returned: StorageRow[] = [];
    const references = this.referencesOf(stmt);
    this.fireStatementTriggers(schema, tableName, tableMeta, 'UPDATE', 'BEFORE', updatedColumns);
    const scan = this.storage.beginUpdateScan(schema, tableName, indexed);
    const targetPartition = this.partitions.targetMatcher(tableMeta, stmt.table.partition, stmt.table.partitionFor, stmt.table.subpartition);
    const { columns: evaluated, cellsOf } = this.addressedRows(schema, tableName, tableMeta, stmt.table.alias ?? stmt.table.name);
    let rowNumber = 0;
    const whereHolds = (row: StorageRow): boolean => {
      this._currentRowNum = rowNumber + 1;
      const holds = this.evaluateCondition(stmt.where!, cellsOf(row), evaluated);
      if (holds) rowNumber++;
      return holds;
    };
    const predicate = (row: StorageRow): boolean =>
      !held?.changedElsewhere(row) && (indexed === null || indexed.rows.has(row)) && (!visible || visible(row))
      && (targetPartition === null || targetPartition(row))
      && (!stmt.where || whereHolds(row));
    const keyConflicts: StorageRow[] = [];
    const errorLog = stmt.errorLogging === undefined ? null : this.openErrorLog(stmt.errorLogging, schema, tableName, tableMeta);
    const noteKeyConflict = (failure: unknown, newRow: StorageRow): void => {
      if (!(failure instanceof OracleError) || failure.code !== 'ORA-00001' || (errorLog !== null && keyConflicts.length > 0)) throw failure;
      keyConflicts.push(newRow);
    };
    const updated = (row: StorageRow, newRow: StorageRow): StorageRow => {
      const cells = cellsOf(row);
      for (const assign of stmt.assignments) {
        const colIdx = this.findColumnIndex(tableMeta, assign.column);
        if (colIdx >= 0) {
          newRow[colIdx] = isDefaultKeyword(assign.value)
            ? this.columnDefault(tableMeta, colIdx)
            : this.assignedValue(tableMeta.columns[colIdx], assign.value, cells, evaluated);
        }
      }
      this.computeVirtualColumns(tableMeta, newRow);
      this.fireRowTriggers(schema, tableName, tableMeta, 'UPDATE', 'BEFORE', row, newRow, updatedColumns);
      if (checkOption && !checkOption(newRow)) {
        throw new OracleError(28115, 'policy with check option violation');
      }
      this.coerceTemporalColumns(tableMeta, newRow);
      // Validate constraints on updated row (UNIQUE, PK, NOT NULL, FK, CHECK).
      // Pass the pre-update row so uniqueness checks can exclude it
      // from the existing-row set (otherwise an UPDATE that leaves
      // the PK column unchanged would self-conflict).
      this.validateStoredRow(schema, tableName, tableMeta, newRow);
      try {
        this.constraints.validateConstraints(schema, tableName, tableMeta, newRow, row, this.deferredConstraintPredicate, references);
      } catch (failure) {
        noteKeyConflict(failure, newRow);
      }
      this.constraints.validateParentKeyUpdate(schema, tableName, row, newRow, references);
      if (tableMeta.nestedColumns !== undefined) this.nestedTables.requireUniqueElements(tableMeta, newRow, row);
      this.partitions.routeUpdate(tableMeta, row, newRow);
      try {
        this.constraints.validateUniqueIndexes(schema, tableName, tableMeta, newRow, row);
      } catch (failure) {
        noteKeyConflict(failure, newRow);
      }
      this.fireRowTriggers(schema, tableName, tableMeta, 'UPDATE', 'AFTER', row, newRow, updatedColumns);
      returned.push(newRow);
      return newRow;
    };
    const rejectedUpdate = (row: StorageRow, newRow: StorageRow): StorageRow => {
      for (const assign of stmt.assignments) {
        const colIdx = this.findColumnIndex(tableMeta, assign.column);
        if (colIdx >= 0 && newRow[colIdx] === row[colIdx] && !isDefaultKeyword(assign.value)) newRow[colIdx] = this.rejectedValue(assign.value, cellsOf(row), evaluated);
      }
      return newRow;
    };
    const updater = (row: StorageRow): StorageRow | null => {
      const newRow = [...row];
      if (errorLog === null) return updated(row, newRow);
      return errorLog.attempt({ operation: 'U', rejected: () => rejectedUpdate(row, newRow), stored: row }, () => { updated(row, newRow); }) ? newRow : null;
    };
    const updateSlice = (): ResultSet => {
      if (!this.storage.advanceUpdateScan(schema, tableName, scan, predicate, updater, () => this.sliceSpent())) {
        return this.suspended(updateSlice);
      }
      for (const settled of keyConflicts) {
        this.constraints.validateConstraints(schema, tableName, tableMeta, settled, settled, this.deferredConstraintPredicate);
        this.constraints.validateUniqueIndexes(schema, tableName, tableMeta, settled, settled);
      }
      references?.settle();
      this.fireStatementTriggers(schema, tableName, tableMeta, 'UPDATE', 'AFTER', updatedColumns);
      this.applyReturning(stmt.returning, tableMeta, returned);
      return emptyResult(`${scan.count} row${scan.count !== 1 ? 's' : ''} updated.`, scan.count);
    };
    return updateSlice();
  }

  // ── DELETE ────────────────────────────────────────────────────────

  private rejectRepeatedTargets(targets: readonly import('../engine/parser/ASTNode').ColumnTarget[] | undefined): void {
    const seen = new Map<string, import('../engine/parser/ASTNode').ColumnTarget>();
    for (const target of targets ?? []) {
      const written = this.assignmentTargetName(target);
      const earlier = seen.get(written);
      if (earlier !== undefined) throw this.positionedFailure(earlier.columnOffset, ORACLE_ERRORS.ORA_00957);
      seen.set(written, target);
    }
  }

  private rejectRepeated(columns: readonly string[] | undefined): void {
    if (columns !== undefined && new Set(columns.map(column => column.toUpperCase())).size !== columns.length) this.refuse(ORACLE_ERRORS.ORA_00957);
  }

  private qualifiedForAlias(columns: StorageColMeta[], alias: string): StorageColMeta[] {
    return columns.map(column => ({ ...column, _qualifiedNames: [column.name, `${alias}.${column.name}`] } as unknown as StorageColMeta));
  }

  private addressedRows(schema: string, tableName: string, meta: TableMeta, alias: string): { columns: StorageColMeta[]; cellsOf: (row: StorageRow) => StorageRow } {
    const columns = this.qualifiedForAlias(meta.columns, alias);
    if (!this.rowidWanted) return { columns, cellsOf: row => row };
    return {
      columns: [...columns, ...this.qualifiedForAlias([{ name: 'ROWID', dataType: parseOracleType('ROWID'), ordinalPosition: columns.length }], alias)],
      cellsOf: row => [...row, this.rowidsOf(schema, tableName, meta, [row])[0]],
    };
  }

  private storeCell(table: TableMeta, row: StorageRow, column: number, value: CellValue): void {
    this.requireWritableTransaction();
    this.requireTableWritable(table);
    this.requireTablespaceWritable(table.schema, table.name);
    this.changesRowsOf(table.schema, table.name, false);
    const changed = [...row];
    changed[column] = value;
    this.nestedTables.requireUniqueElements(table, changed, row);
    const scan = this.storage.beginUpdateScan(table.schema, table.name, null);
    this.storage.advanceUpdateScan(table.schema, table.name, scan, candidate => candidate === row, () => changed, () => false);
  }

  private executeDelete(stmt: DeleteStatement): ResultSet {
    if (stmt.table.collection !== undefined) return this.nestedTables.change(stmt, rewritten => this.executeDelete(rewritten));
    if (stmt.table.inlineQuery !== undefined) return this.throughInlineView(stmt, rewritten => this.executeDelete(rewritten));
    this.requireDmlColumnNames(stmt);
    this.rejectNonNumericDmlOperands(stmt);
    this.rejectTextAgainstNumberColumn(stmt.table, stmt.where);
    this.rejectAggregateIn(stmt.where);
    this.requireWritableTransaction();
    this.txn.begin();
    const { schema, name: tableName } = this.resolveDmlTarget(stmt.table.schema, stmt.table.name);
    const viewSource = this.insteadOfView(schema, tableName, 'DELETE');
    if (viewSource !== null) {
      const viewMeta = { columns: viewSource.columns } as unknown as TableMeta;
      let count = 0;
      for (const row of viewSource.rows) {
        if (stmt.where && !this.evaluateCondition(stmt.where, row, viewSource.columns)) continue;
        this.fireRowTriggers(schema, tableName, viewMeta, 'DELETE', 'INSTEAD OF', row, null);
        count++;
      }
      return emptyResult(`${count} row${count !== 1 ? 's' : ''} deleted.`, count);
    }
    if (this.storage.viewExists(schema, tableName)) return this.throughViewAsOwner(schema, tableName, 'DELETE', stmt.where !== undefined, [], () => this.executeViewDelete(stmt, schema, tableName));
    const tableMeta = this.requireTableMeta(schema, tableName);
    this.changesRowsOf(schema, tableName, true);
    this.requireTableWritable(tableMeta);
    this.requireTablespaceWritable(schema, tableName);
    this.refuseRowOfPausedStatement(schema, tableName, this.dmlTarget(stmt.table, tableMeta, stmt.where, null));
    this.requireUsableUniqueIndexes(schema, tableName);
    numberStoredRows(tableMeta, this.storage.getRows(schema, tableName));
    this.targetPrivileges(() => {
      this.privileges.requireObjectAccess(schema, tableName, 'DELETE');
      if (stmt.where !== undefined) this.privileges.requireObjectAccess(schema, tableName, 'SELECT');
    });

    const visible = this.rlsRowGuard(schema, tableName, 'DELETE', tableMeta.columns);
    const held = this.rowsHeldElsewhere(schema, tableName, tableMeta);
    const waited = this.waitedForRow(held, schema, tableName, this.offsetOfTableName(stmt.table), this.dmlTarget(stmt.table, tableMeta, stmt.where, visible), () => this.executeDelete(stmt));
    if (waited !== null) return waited;
    const indexed = this.indexedRowSet(stmt.table, schema, tableName, stmt.where);
    const candidates = indexed === null ? this.storage.getRows(schema, tableName).length : indexed.rows.size;
    this.requireReadableBlocks(schema, tableName, indexed === null ? null : [...indexed.rows]);
    this.noteSegmentAccess(schema, tableName, candidates, indexed === null);
    const targetPartition = this.partitions.targetMatcher(tableMeta, stmt.table.partition, stmt.table.partitionFor, stmt.table.subpartition);
    const { columns: evaluated, cellsOf } = this.addressedRows(schema, tableName, tableMeta, stmt.table.alias ?? stmt.table.name);
    let rowNumber = 0;
    const whereHolds = (row: StorageRow): boolean => {
      this._currentRowNum = rowNumber + 1;
      const holds = this.evaluateCondition(stmt.where!, cellsOf(row), evaluated);
      if (holds) rowNumber++;
      return holds;
    };
    const deletable = (row: StorageRow): boolean =>
      !held?.changedElsewhere(row) && (indexed === null || indexed.rows.has(row)) && (!visible || visible(row))
      && (targetPartition === null || targetPartition(row))
      && (!stmt.where || whereHolds(row));

    const errorLog = stmt.errorLogging === undefined ? null : this.openErrorLog(stmt.errorLogging, schema, tableName, tableMeta);
    const references = this.referencesOf(stmt);
    const cascaded = this.cascadeTargets(schema, tableName);
    this.fireStatementTriggers(schema, tableName, tableMeta, 'DELETE', 'BEFORE');
    this.fireCascadeTriggers(schema, cascaded, 'BEFORE');
    const scan = this.storage.beginDeleteScan(schema, tableName, indexed);
    let validated = 0;
    let scanned = false;
    const deleteSlice = (): ResultSet => {
      if (!scanned) {
        if (!this.storage.advanceDeleteScan(scan, deletable, () => this.sliceSpent())) {
          return this.suspended(deleteSlice);
        }
        scanned = true;
      }
      // Validate FK constraints on rows to be deleted
      while (validated < scan.removed.length) {
        if ((validated & 255) === 255 && this.sliceSpent()) return this.suspended(deleteSlice);
        const removedRow = scan.removed[validated];
        const remove = (): void => {
          this.fireRowTriggers(schema, tableName, tableMeta, 'DELETE', 'BEFORE', removedRow, null);
          this.constraints.validateDeleteForeignKeys(schema, tableName, removedRow, references);
          this.fireRowTriggers(schema, tableName, tableMeta, 'DELETE', 'AFTER', removedRow, null);
        };
        if (errorLog === null) remove();
        else if (!errorLog.attempt({ operation: 'D', rejected: () => removedRow, stored: removedRow }, remove)) {
          scan.removed.splice(validated, 1);
          scan.removedAt.splice(validated, 1);
          continue;
        }
        validated++;
      }
      const count = this.storage.finishDeleteScan(schema, tableName, scan);
      references?.settle();
      this.fireCascadeTriggers(schema, cascaded, 'AFTER');
      this.fireStatementTriggers(schema, tableName, tableMeta, 'DELETE', 'AFTER');
      this.applyReturning(stmt.returning, tableMeta, scan.removed);
      return emptyResult(`${count} row${count !== 1 ? 's' : ''} deleted.`, count);
    };
    return deleteSlice();
  }

  // ── DDL ───────────────────────────────────────────────────────────

  /**
   * CREATE [PUBLIC] DATABASE LINK — persists the link in the catalog so
   * DBA_DB_LINKS reflects it and DROP has something real to remove. The
   * simulator does not dispatch queries across links (documented limit);
   * the dictionary, at least, must not lie about what exists.
   */
  private executeCreateDbLink(
    stmt: import('../engine/parser/ASTNode').CreateDbLinkStatement,
  ): ResultSet {
    const owner = stmt.isPublic ? 'PUBLIC' : this.context.currentUser;
    const name = stmt.name.toUpperCase();
    this.privileges.requireSystemPrivilege(
      stmt.isPublic ? 'CREATE PUBLIC DATABASE LINK' : 'CREATE DATABASE LINK');
    if (this.catalog.getDbLink(owner, name)) {
      throw new OracleError(2011, 'duplicate database link name');
    }
    this.catalog.registerDbLink({
      owner, name,
      username: stmt.connectUser ? stmt.connectUser.toUpperCase() : null,
      password: stmt.connectPassword ?? null,
      host: stmt.usingAlias ?? null,
      created: hostNowDate(),
    });
    this.emitDdl('CREATE DATABASE LINK', `${owner}.${name}`);
    return emptyResult('Database link created.');
  }

  private executeDropDbLink(
    stmt: import('../engine/parser/ASTNode').DropDbLinkStatement,
  ): ResultSet {
    const owner = stmt.isPublic ? 'PUBLIC' : this.context.currentUser;
    const name = stmt.name.toUpperCase();
    if (stmt.isPublic) this.privileges.requireSystemPrivilege('DROP PUBLIC DATABASE LINK');
    if (!this.catalog.dropDbLink(owner, name)) {
      throw new OracleError(2024, 'database link not found');
    }
    this.emitDdl('DROP DATABASE LINK', `${owner}.${name}`);
    return emptyResult('Database link dropped.');
  }

  /**
   * CREATE [OR REPLACE] DIRECTORY name AS 'path' — registers a directory
   * object (always SYS-owned) binding a SQL name to a host filesystem
   * path. Requires CREATE ANY DIRECTORY, the only privilege that grants
   * it (there is no schema-local "CREATE DIRECTORY" — directories live in
   * a single global namespace). Without OR REPLACE an existing name is
   * ORA-00955; with it, the binding is silently replaced (Oracle does not
   * version directory objects).
   */
  private executeCreateDirectory(
    stmt: import('../engine/parser/ASTNode').CreateDirectoryStatement,
  ): ResultSet {
    this.privileges.requireSystemPrivilege('CREATE ANY DIRECTORY');
    const name = stmt.name.toUpperCase();
    if (!stmt.orReplace && this.catalog.getDirectory(name)) {
      throw new OracleError(955, 'name is already used by an existing object');
    }
    this.catalog.registerDirectory({ name, path: stmt.path, created: hostNowDate() });
    this.emitDdl('CREATE DIRECTORY', `SYS.${name}`);
    return emptyResult('Directory created.');
  }

  private executeDropDirectory(
    stmt: import('../engine/parser/ASTNode').DropDirectoryStatement,
  ): ResultSet {
    this.privileges.requireSystemPrivilege('DROP ANY DIRECTORY');
    const name = stmt.name.toUpperCase();
    if (!this.catalog.dropDirectory(name)) {
      // Oracle reports the generic object-does-not-exist error here.
      throw oracleFailure(ORACLE_ERRORS.ORA_04043, name);
    }
    this.emitDdl('DROP DIRECTORY', `SYS.${name}`);
    return emptyResult('Directory dropped.');
  }

  private executeCreateContext(stmt: import('../engine/parser/ASTNode').CreateContextStatement): ResultSet {
    this.privileges.requireSystemPrivilege('CREATE ANY CONTEXT');
    const contexts = this.catalog.applicationContexts;
    if (stmt.namespace.toUpperCase().startsWith('SYS_')) throw oracleFailure(ORACLE_ERRORS.ORA_28265);
    if (stmt.namespace.toUpperCase() === BUILT_IN_CONTEXT_NAMESPACE || (!stmt.orReplace && contexts.isTaken(stmt.namespace))) {
      throw oracleFailure(ORACLE_ERRORS.ORA_00955);
    }
    contexts.define({
      namespace: stmt.namespace, schema: stmt.schema ?? this.context.currentSchema.toUpperCase(), package: stmt.packageName,
      type: stmt.contextType, created: hostNowDate(), oracleMaintained: false,
    });
    this.emitDdl('CREATE CONTEXT', `SYS.${stmt.namespace}`);
    return emptyResult('Context created.');
  }

  private executeDropContext(stmt: import('../engine/parser/ASTNode').DropContextStatement): ResultSet {
    this.privileges.requireSystemPrivilege('DROP ANY CONTEXT');
    if (!this.catalog.applicationContexts.drop(stmt.namespace)) throw oracleFailure(ORACLE_ERRORS.ORA_04043, stmt.namespace);
    this.emitDdl('DROP CONTEXT', `SYS.${stmt.namespace}`);
    return emptyResult('Context dropped.');
  }

  /**
   * CREATE MATERIALIZED VIEW — a real object, not a success-message stub:
   * the defining query is executed (BUILD IMMEDIATE) into a genuine
   * storage table (which is what makes SELECT work afterwards) and the
   * dictionary side (query, refresh metadata, staleness, base tables)
   * is registered in the catalog for DBA_MVIEWS and DBMS_MVIEW.REFRESH.
   */
  private executeCreateMaterializedView(
    stmt: import('../engine/parser/ASTNode').CreateMaterializedViewStatement,
  ): ResultSet {
    const owner = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();

    this.refusePrivateTableIn(stmt.query);
    if (owner === this.context.currentUser) {
      this.privileges.requireSystemPrivilege('CREATE MATERIALIZED VIEW', 'CREATE ANY MATERIALIZED VIEW');
    } else {
      this.privileges.requireSystemPrivilege('CREATE ANY MATERIALIZED VIEW');
    }
    refusePrivatePrefix(this.instance, name, this.sourceTableOffset(stmt.query));
    if (this.catalog.getMaterializedView(owner, name)) this.refuse(ORACLE_ERRORS.ORA_12006, owner, name);
    if (this.storage.tableExists(owner, name)) this.refuse(ORACLE_ERRORS.ORA_00955);

    const refreshed: RefreshedView = { owner, name, query: stmt.query, keyedByRowid: stmt.keyedByRowid === true, baseTables: this.collectBaseTables(stmt.query) };
    const refusal = fastRefreshRefusal(refreshed, this.refreshDictionary);
    if (stmt.refreshMethod === 'FAST' && refusal !== null) throw this.positionedFailure(refusal.offset, refusal.template, ...refusal.values);

    if (owner !== this.context.currentUser && this.catalog.getSecurityEngine()?.privileges.hasSystemPrivilege(owner, 'CREATE TABLE', new Set()) === false) {
      const source = stmt.query.from?.[0];
      throw this.positionedFailure(source?.type === 'TableRef' ? this.offsetOfTableName(source) : 0, ORACLE_ERRORS.ORA_01031);
    }

    const result = this.executeSelect(stmt.query);
    const columns: StorageColMeta[] = result.columns.map((col, i) => ({
      name: col.name, dataType: col.dataType, ordinalPosition: i,
    }));
    this.storage.ensureSchema(owner);
    const deferred = stmt.buildMode === 'DEFERRED';
    this.createFilledTable({
      schema: owner, name, columns, constraints: this.containerKeyOf(refreshed),
      tablespace: this.defaultTablespaceOf(owner), rowCount: 0, segmentCreated: !deferred && result.rows.length > 0,
    }, deferred ? [] : result.rows as StorageRow[], stmt.query);
    const registered: MaterializedViewMeta = {
      owner, name,
      queryAst: stmt.query,
      queryText: (/\bAS\s+(\(?\s*(?:SELECT|WITH)\b[\s\S]*?)\s*;?\s*$/i.exec((stmt as unknown as { sourceText?: string }).sourceText ?? '')?.[1]) ?? stmt.queryText ?? '',
      buildMode: stmt.buildMode ?? 'IMMEDIATE',
      refreshMethod: stmt.refreshMethod ?? 'FORCE',
      refreshMode: stmt.refreshMode ?? 'DEMAND',
      baseTables: [...refreshed.baseTables],
      lastRefresh: deferred ? null : hostNowDate(),
      lastRefreshType: 'COMPLETE',
      staleness: deferred ? 'UNUSABLE' : 'FRESH',
      rewriteEnabled: false,
      keyedByRowid: refreshed.keyedByRowid,
      refreshedAt: this.catalog.nextMviewEvent(),
      snapshotId: this.catalog.nextSnapshotId(),
      needsCompile: false,
    };
    for (const constraint of this.requireTableMeta(owner, name).constraints) this.createConstraintIndex(owner, name, constraint, undefined, this.defaultTablespaceOf(owner));
    this.catalog.registerMaterializedView(registered);
    if (refusal === null) for (const base of refreshed.baseTables) this.mviewLogs.subscribe(registered, this.catalog.getMviewLog(base.schema, base.table)!);
    this.emitDdl('CREATE MATERIALIZED VIEW', `${owner}.${name}`);
    return emptyResult('Materialized view created.');
  }

  private containerKeyOf(view: RefreshedView): ConstraintMeta[] {
    const [base] = view.baseTables;
    const master = view.baseTables.length === 1 ? this.storage.getTableMeta(base.schema, base.table) : undefined;
    if (master === undefined || view.keyedByRowid || !isKeyedQuery(view.query)) return [];
    const positions = keyPositions(view.query, master);
    if (positions === null) return [];
    const projected = view.query.columns.flatMap(item => (item.expr.type === 'Star' ? master.columns.map(column => column.name) : [item.alias ?? (item.expr.type === 'Identifier' ? item.expr.name : '')]));
    return [{ name: this.generatedConstraintName(), type: 'PRIMARY_KEY', columns: positions.map(position => projected[position].toUpperCase()), generated: true }];
  }

  private executeAlterMaterializedView(
    stmt: import('../engine/parser/ASTNode').AlterMaterializedViewStatement,
  ): ResultSet {
    const owner = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    const meta = this.catalog.getMaterializedView(owner, name);
    if (!meta) this.refuse(ORACLE_ERRORS.ORA_12003, owner, name);
    if (!this.privileges.mayChangeObject(owner, name, 'ALTER ANY MATERIALIZED VIEW')) throw oracleFailureAt(this.offsetOfWord('materialized', 0) ?? 0, ORACLE_ERRORS.ORA_01031);
    if (stmt.action === 'RENAME') this.refuse(ORACLE_ERRORS.ORA_32318);
    if (stmt.action === 'CONSIDER_FRESH') {
      if (meta.staleness === 'FRESH') this.refuse(ORACLE_ERRORS.ORA_30374);
      meta.staleness = 'FRESH';
      meta.needsCompile = false;
    }
    if (stmt.action === 'REFRESH') {
      meta.refreshMethod = stmt.refreshMethod ?? meta.refreshMethod;
      meta.refreshMode = stmt.refreshMode ?? meta.refreshMode;
    }
    if (stmt.action === 'QUERY_REWRITE') meta.rewriteEnabled = stmt.rewriteEnabled === true;
    this.emitDdl('ALTER MATERIALIZED VIEW', `${owner}.${name}`);
    return emptyResult('Materialized view altered.');
  }

  private executeDropMaterializedView(
    stmt: import('../engine/parser/ASTNode').DropMaterializedViewStatement,
  ): ResultSet {
    const owner = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    this.requireObjectChange(owner, name, 'DROP ANY MATERIALIZED VIEW');
    const meta = this.catalog.getMaterializedView(owner, name);
    if (!meta) {
      this.refuse(ORACLE_ERRORS.ORA_12003, owner, name);
    }
    this.catalog.dropMaterializedView(owner, name);
    this.mviewLogs.unsubscribe(meta);
    if (this.storage.tableExists(owner, name)) this.storage.dropTable(owner, name);
    this.emitDdl('DROP MATERIALIZED VIEW', `${owner}.${name}`);
    return emptyResult('Materialized view dropped.');
  }

  refreshMaterializedView(owner: string, name: string, method: MaterializedViewMeta['refreshMethod'] | null = null): void {
    const o = owner.toUpperCase(); const n = name.toUpperCase();
    const meta = this.catalog.getMaterializedView(o, n);
    if (!meta) {
      this.refuse(ORACLE_ERRORS.ORA_12003, o, n);
    }
    const wanted = method ?? meta.refreshMethod;
    const refusal = wanted === 'COMPLETE' ? null : this.fastRefreshRefusalOf(meta);
    if (wanted === 'FAST' && refusal !== null) throw oracleFailure(refusal.template, ...refusal.values);
    const fast = wanted !== 'COMPLETE' && refusal === null;
    const logs = meta.baseTables.map(base => ({ base, log: this.catalog.getMviewLog(base.schema, base.table) }));
    if (!fast || !this.refreshChangedKeys(meta, logs)) this.replaceMaterializedRows(meta);
    meta.lastRefresh = hostNowDate();
    meta.lastRefreshType = fast ? 'FAST' : 'COMPLETE';
    meta.staleness = 'FRESH';
    meta.needsCompile = false;
    meta.refreshedAt = this.catalog.nextMviewEvent();
    const readsLogs = fastRefreshRefusal(this.refreshedView(meta), this.refreshDictionary) === null;
    for (const { log } of logs) if (readsLogs && log !== undefined) this.mviewLogs.refreshed(meta, log);
  }

  private replaceMaterializedRows(meta: MaterializedViewMeta): void {
    const result = this.withPseudoColumnsOf(meta.queryAst as SelectStatement, () => this.executeSelect(meta.queryAst as SelectStatement));
    this.storage.deleteRows(meta.owner, meta.name, () => true);
    for (const row of result.rows) this.storage.insertRow(meta.owner, meta.name, row as StorageRow);
  }

  private refreshChangedKeys(meta: MaterializedViewMeta, logs: readonly { base: { schema: string; table: string }; log: MviewLogMeta | undefined }[]): boolean {
    const [{ base, log }] = logs;
    const query = meta.queryAst as SelectStatement;
    if (logs.length !== 1 || log === undefined || meta.keyedByRowid || !log.withPrimaryKey) return false;
    const master = this.requireTableMeta(base.schema, base.table);
    const positions = isKeyedQuery(query) ? keyPositions(query, master) : null;
    if (positions === null) return false;
    const changed = this.mviewLogs.changedKeysFor(meta, log, master);
    if (changed.size === 0) return true;
    const fresh = new Map((this.executeSelect(query).rows as StorageRow[]).map(row => [keyOf(row, positions), row] as const).filter(([key]) => changed.has(key)));
    this.storage.deleteRows(meta.owner, meta.name, row => { const key = keyOf(row, positions); return changed.has(key) && !fresh.has(key); });
    this.storage.updateRows(meta.owner, meta.name, row => fresh.has(keyOf(row, positions)), row => {
      const key = keyOf(row, positions);
      const updated = fresh.get(key)!;
      fresh.delete(key);
      return updated;
    });
    for (const row of fresh.values()) this.storage.insertRow(meta.owner, meta.name, row);
    return true;
  }

  private readonly refreshDictionary: RefreshDictionary = {
    logOf: (schema, table) => this.catalog.getMviewLog(schema, table),
    tableOf: (schema, table) => this.storage.getTableMeta(schema, table),
  };

  private refreshedView(meta: MaterializedViewMeta): RefreshedView {
    return { owner: meta.owner, name: meta.name, query: meta.queryAst as SelectStatement, keyedByRowid: meta.keyedByRowid, baseTables: meta.baseTables };
  }

  private fastRefreshRefusalOf(meta: MaterializedViewMeta): Pick<FastRefreshRefusal, 'template' | 'values'> | null {
    const shape = fastRefreshRefusal(this.refreshedView(meta), this.refreshDictionary);
    if (shape !== null) return shape;
    if (meta.staleness === 'UNUSABLE') return { template: ORACLE_ERRORS.ORA_12057, values: [meta.owner, meta.name] };
    for (const { schema, table } of meta.baseTables) {
      const log = this.catalog.getMviewLog(schema, table)!;
      if (log.truncatedAt > meta.refreshedAt) return { template: ORACLE_ERRORS.ORA_32321, values: [meta.owner, meta.name] };
      if (!this.mviewLogs.isSubscribed(meta, log)) return { template: ORACLE_ERRORS.ORA_12034, values: [schema, table] };
    }
    return null;
  }

  private mviewLogKeeper: MviewLogKeeper | undefined;

  private get mviewLogs(): MviewLogKeeper {
    this.mviewLogKeeper ??= this.buildMviewLogKeeper();
    return this.mviewLogKeeper;
  }

  private buildMviewLogKeeper(): MviewLogKeeper {
    return new MviewLogKeeper({
      storage: this.storage as OracleStorage,
      catalog: this.catalog as OracleCatalog,
      now: () => this.oracleClock().sysdate,
      evaluateDate: expression => String(this.castValue(this.evaluateExpression(expression, [], []), 'DATE')),
      tablespaceOf: (owner, named) => {
        if (named === undefined) return this.defaultTablespaceOf(owner);
        if (!(this.storage as OracleStorage).tablespaceExists(named)) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_00959, named);
        return named;
      },
      rowidOf: (owner, master, change) => {
        const stored = change.kind === 'INSERT' ? change.after : change.before;
        return this.rowidsOf(owner, master.name, master, [stored])[0];
      },
      transactionNumber: () => transactionNumberOf(this.txn.activeTxId),
    });
  }


  purgeMviewLog(owner: string, master: string, views: number, evenUnread: boolean): void {
    this.mviewLogs.purgeOldest(owner, master, views, evenUnread);
  }

  private executeCreateMviewLog(stmt: CreateMviewLogStatement): ResultSet {
    const owner = this.resolveSchema(stmt.schema);
    const master = this.requireTableMeta(owner, stmt.table.toUpperCase());
    this.mviewLogs.create(stmt, master);
    this.emitDdl('CREATE MATERIALIZED VIEW LOG', `${owner}.${master.name}`);
    return emptyResult('Materialized view log created.');
  }

  private executeAlterMviewLog(stmt: AlterMviewLogStatement): ResultSet {
    const owner = this.resolveSchema(stmt.schema);
    const master = this.requireTableMeta(owner, stmt.table.toUpperCase());
    this.mviewLogs.alter(stmt, master);
    this.emitDdl('ALTER MATERIALIZED VIEW LOG', `${owner}.${master.name}`);
    return emptyResult('Materialized view log altered.');
  }

  private executeDropMviewLog(stmt: DropMviewLogStatement): ResultSet {
    const owner = this.resolveSchema(stmt.schema);
    const master = this.requireTableMeta(owner, stmt.table.toUpperCase());
    this.mviewLogs.drop(master);
    this.emitDdl('DROP MATERIALIZED VIEW LOG', `${owner}.${master.name}`);
    return emptyResult('Materialized view log dropped.');
  }

  /** Base tables a SELECT reads — FROM list, JOINs, CTEs, FROM-subqueries. */
  private collectBaseTables(query: SelectStatement): { schema: string; table: string }[] {
    const out = new Map<string, { schema: string; table: string }>();
    const visit = (q: SelectStatement): void => {
      const refs = [...(q.from ?? []), ...(q.joins ?? []).map(j => j.table)];
      for (const ref of refs) {
        if (ref.type === 'TableRef') {
          const schema = (ref.schema ?? this.context.currentSchema).toUpperCase();
          const table = ref.name.toUpperCase();
          out.set(`${schema}.${table}`, { schema, table });
        } else if (ref.type === 'SubqueryTableRef') {
          visit(ref.query);
        }
      }
      for (const cte of q.withClause?.ctes ?? []) visit(cte.query);
    };
    visit(query);
    return [...out.values()];
  }

  private constructorText(call: FunctionCallExpr, written: string | undefined): string | undefined {
    const type = findUserType(this.instance.types, call.schema === undefined ? call.name : `${call.schema}.${call.name}`, this.context.currentSchema)?.type;
    if (type === undefined || written === undefined) return written;
    const bare = written.replace(/'(?:[^']|'')*'|\s+/g, token => (token.startsWith("'") ? token : ''));
    return bare.replace(/^[^(]*/, `"${type.owner}"."${type.typeName}"`);
  }

  private defaultTextOf(col: import('../engine/parser/ASTNode').ColumnDefinition): string | undefined {
    const value = col.defaultValue;
    if (value?.type === 'FunctionCall') return this.constructorText(value, col.defaultText);
    if (value?.type !== 'SequenceExpr') return col.defaultText;
    return `"${(value.schema ?? this.context.currentSchema).toUpperCase()}"."${value.sequenceName.toUpperCase()}"."${value.operation}"`;
  }

  private firstColumnReference(expr: Expression): { name: string; position: { offset: number } } | undefined {
    switch (expr.type) {
      case 'Identifier': return expr.table === undefined && CONSTANT_PSEUDO_COLUMNS.has(expr.name.toUpperCase()) ? undefined : expr;
      case 'ParenExpr': return this.firstColumnReference(expr.expr);
      case 'BinaryExpr': return this.firstColumnReference(expr.left) ?? this.firstColumnReference(expr.right);
      case 'FunctionCall': return expr.args.map(arg => this.firstColumnReference(arg)).find(found => found !== undefined);
      default: return undefined;
    }
  }

  private defaultFault(expression: Expression): { template: string; offset: number; words: string[] } | undefined {
    const fault = (template: string, ...words: string[]) => ({ template, offset: expression.position.offset, words });
    switch (expression.type) {
      case 'ParenExpr': return this.defaultFault(expression.expr);
      case 'BinaryExpr': return this.defaultFault(expression.left) ?? this.defaultFault(expression.right);
      case 'SubqueryExpr': return fault(ORACLE_ERRORS.ORA_22818);
      case 'FunctionCall':
        if (expression.schema !== undefined || this.isStoredFunctionName(expression.name) || this.isUnknownSqlFunction(expression.name)) return fault(ORACLE_ERRORS.ORA_04044);
        return expression.args.map(argument => this.defaultFault(argument)).find(found => found !== undefined);
      case 'Identifier': {
        const name = expression.name.toUpperCase();
        if (expression.table === undefined && (name === 'ROWNUM' || name === 'LEVEL')) return fault(ORACLE_ERRORS.ORA_00976);
        return this.firstColumnReference(expression) === undefined ? undefined : fault(ORACLE_ERRORS.ORA_00904, [expression.table?.toUpperCase(), name].filter(part => part !== undefined).join('"."'));
      }
      default: return undefined;
    }
  }

  private requireUsableDefault(expression: Expression | undefined, written: { name: string; precision?: number; scale?: number }): void {
    if (expression === undefined) return;
    const type = parseOracleType(written.name, written.precision, written.scale);
    const typeName = written.name.toUpperCase();
    const fault = this.defaultFault(expression);
    if (fault !== undefined) throw this.positionedFailure(fault.offset, fault.template, ...fault.words);
    if (expression.type === 'Literal' && expression.dataType === 'string' && NUMERIC_COLUMN_TYPE.test(typeName) && !Number.isFinite(Number(String(expression.value).trim() || NaN))) {
      throw this.positionedFailure(expression.position.offset, ORACLE_ERRORS.ORA_01722);
    }
    if (expression.type === 'Literal' && expression.dataType === 'string') {
      this.characterAsDateTime(expression.value as string, this.typeOfExpression(expression, []), type, expression.position.offset);
      if (isCharacterType(type) && (type.precision ?? Infinity) < String(expression.value).length) throw this.positionedFailure(expression.position.offset, ORACLE_ERRORS.ORA_01401);
    }
    const expected = typeName === 'DATE' ? 'DATE' : NUMERIC_COLUMN_TYPE.test(typeName) ? 'NUMBER' : null;
    const base = this.typeOfExpression(expression, [])?.baseType;
    const found = base === 'NUMERIC' ? 'NUMBER' : base;
    if (expected !== null && found !== expected && (found === 'DATE' || found === 'NUMBER')) throw this.positionedFailure(expression.position.offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, expected, found);
  }

  private requireUsableModifiedDefault(column: import('../engine/parser/ASTNode').ColumnDefinition, type: { name: string; precision?: number; scale?: number }): void {
    try {
      this.requireUsableDefault(column.defaultValue, type);
    } catch (failure) {
      const code = failure instanceof OracleError ? oracleErrorCode(failure.message) : null;
      if (code === null || !REPORTED_AS_COLUMN_FAULT.has(code)) throw failure;
      const reported = code === oracleErrorCode(ORACLE_ERRORS.ORA_04044) ? oracleErrorCode(ORACLE_ERRORS.ORA_00904) : code;
      throw this.positionedFailure(column.position.offset, ORACLE_ERRORS.ORA_02262, String(reported));
    }
  }

  private validateColumnDefinition(col: import('../engine/parser/ASTNode').ColumnDefinition, typeName: string): void {
    if (/^(VARCHAR2|NVARCHAR2|RAW)$/.test(typeName) && col.dataType.precision === undefined) this.refuse(ORACLE_ERRORS.ORA_00906);
    if (col.constraints.filter(constraint => constraint.constraintType === 'NOT_NULL' || constraint.constraintType === 'NULL').length > 1) this.refuse(ORACLE_ERRORS.ORA_02258);
    this.requireUsableDefault(col.defaultValue, col.dataType);
  }

  private columnsMandatoryByKeyOnly(select: SelectStatement): ReadonlySet<string> {
    const relations = [...(select.from ?? []), ...(select.joins ?? []).map((join) => join.table)];
    const names = relations.flatMap((relation) => {
      if (relation.type !== 'TableRef') return [];
      const { schema, name } = this.resolveTableTarget(relation.schema, relation.name);
      const constraints = this.storage.getTableMeta(schema, name)?.constraints ?? [];
      const columnsOf = (type: string): string[] => constraints.filter((constraint) => constraint.type === type).flatMap((constraint) => constraint.columns.map((column) => column.toUpperCase()));
      const declared = new Set(columnsOf('NOT_NULL'));
      return columnsOf('PRIMARY_KEY').filter((column) => !declared.has(column));
    });
    return new Set(names);
  }

  private executeCreateTable(stmt: CreateTableStatement): ResultSet {
    this.requireTablespace(stmt.tablespace);
    const schema = this.resolveSchema(stmt.schema);
    const tableName = stmt.name.toUpperCase();

    if (stmt.privateDefinition !== undefined) {
      requirePrivateTableAllowed(this.instance, { schema, name: tableName }, this.context.currentUser, this.storage.getTablespace(stmt.tablespace?.toUpperCase() ?? '')?.type);
    }
    // Creating in own schema needs CREATE TABLE; creating in another schema needs CREATE ANY TABLE.
    if (schema === this.context.currentUser) {
      this.privileges.requireSystemPrivilege('CREATE TABLE', 'CREATE ANY TABLE');
    } else {
      this.privileges.requireSystemPrivilege('CREATE ANY TABLE');
    }

    if (stmt.cluster !== undefined) this.clusters.requirePlacementPrivilege(stmt.cluster);
    if (stmt.privateDefinition === undefined) refusePrivatePrefix(this.instance, tableName, stmt.asSelect === undefined ? 0 : this.sourceTableOffset(stmt.asSelect));
    const typed = stmt.asSelect === undefined ? undefined : stmt.columns.find(column => column.dataType.name !== '');
    if (typed !== undefined) throw this.positionedFailure(typed.position.offset, ORACLE_ERRORS.ORA_01773);
    if (this.schemaObjectNameUsed(schema, tableName)) {
      throw new OracleError(955, `name is already used by an existing object`);
    }

    // CREATE TABLE AS SELECT (CTAS)
    if (stmt.asSelect) return this.createTableFromQuery(stmt, stmt.asSelect, schema, tableName);

    // Une colonne d'identité est servie par une séquence qu'Oracle crée
    // à côté de la table, nommée `ISEQ$$_<objet>`. On fait pareil plutôt
    // que d'ajouter un second compteur : `NEXTVAL`, le cache, le cycle
    // et la vue `USER_SEQUENCES` marchent alors sans rien de nouveau.
    const seenColumns = new Set<string>();
    let longColumns = 0;
    if (stmt.hybridColumnar) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_64307);
    const secondIdentity = stmt.columns.filter(col => col.identity !== undefined)[1]?.identity;
    if (secondIdentity !== undefined) throw this.positionedFailure(secondIdentity.endsAt, ORACLE_ERRORS.ORA_30669);
    for (const col of stmt.columns) {
      const key = col.name.toUpperCase();
      if (seenColumns.has(key)) throw new OracleError(957, 'duplicate column name');
      seenColumns.add(key);
      if (col.dataType.name.toUpperCase() === 'LONG' && ++longColumns > 1) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_01754);
      const typeName = col.dataType.name.toUpperCase();
      this.assertTypeSpecInRange(col.dataType);
      this.validateColumnDefinition(col, typeName);
      this.refuseMandatoryNestedTable(col, typeName);
      if (/^(?:CLOB|NCLOB|BLOB|XMLTYPE)$/.test(typeName) && col.constraints.some(constraint => constraint.constraintType === 'PRIMARY_KEY' || constraint.constraintType === 'UNIQUE')) {
        throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_02329, typeName === 'XMLTYPE' ? 'Opaque Type' : 'LOB');
      }
    }
    for (const col of stmt.columns) {
      const keyed = col.constraints.filter(constraint => constraint.constraintType === 'PRIMARY_KEY' || constraint.constraintType === 'UNIQUE');
      if (keyed.length > 1) throw this.positionedFailure(nthKeyKeywordOffset(this._lastSqlText, col.position.offset, 2), ORACLE_ERRORS.ORA_02259);
    }
    for (const constraint of stmt.constraints) {
      if (constraint.constraintType === 'PRIMARY_KEY' || constraint.constraintType === 'UNIQUE' || constraint.constraintType === 'FOREIGN_KEY') {
        const unknown = constraint.columns.find(name => !seenColumns.has(name.toUpperCase()));
        if (unknown !== undefined) {
          const from = Math.max(0, constraint.position.offset);
          const listed = new RegExp(`\\b${unknown.replace(/[$#]/g, '\\$&')}\\b`, 'i').exec(this._lastSqlText.slice(from));
          throw this.positionedFailure(listed === null ? from : from + listed.index, ORACLE_ERRORS.ORA_00904, unknown.toUpperCase());
        }
      }
      if (constraint.constraintType === 'PRIMARY_KEY' || constraint.constraintType === 'UNIQUE') {
        this.rejectLobKey(stmt.columns.map(col => ({ name: col.name, dataType: { name: col.dataType.name } })), constraint.columns, Math.max(0, this._lastSqlText.search(/\b(?:primary\s+key|unique)\b/i)));
      }
    }
    const primaryKeys = stmt.columns.filter(col => col.constraints.some(constraint => constraint.constraintType === 'PRIMARY_KEY')).length
      + stmt.constraints.filter(constraint => constraint.constraintType === 'PRIMARY_KEY').length;
    if (primaryKeys > 1) this.refuse(ORACLE_ERRORS.ORA_02260);
    if (stmt.columns.filter(col => col.identity !== undefined).length > 1) {
      const sqlText = this._lastSqlText;
      const identityClauses = [...sqlText.matchAll(/\bas\s+identity\b/gi)];
      const second = identityClauses[1];
      let close = sqlText.length - 1;
      if (second !== undefined) {
        close = second.index + second[0].length;
        const options = /^\s*\(/.exec(sqlText.slice(close));
        if (options !== null) {
          let depth = 0;
          for (let at = close + options[0].length - 1; at < sqlText.length; at++) {
            if (sqlText[at] === '(') depth++;
            if (sqlText[at] === ')' && --depth === 0) { close = at + 1; break; }
          }
        }
      }
      throw this.positionedFailure(close, ORACLE_ERRORS.ORA_30669);
    }
    const columns: StorageColMeta[] = [];
    const tableKey: { encryptionKey?: EncryptionKeyRecord } = {};
    stmt.columns.forEach((col, i) => {
      this.requireNoVirtualReference(col.virtual, columns);
      const meta: StorageColMeta = {
        name: col.name.toUpperCase(),
        dataType: col.dataType.name === '' && col.virtual ? this.typeOfExpression(col.virtual.expr, columns) : this.columnTypeOf(col.dataType),
        ordinalPosition: i,
        defaultExpr: col.defaultValue,
        defaultText: this.defaultTextOf(col),
      };
      if (col.defaultOnNull) meta.defaultOnNull = true;
      if (col.invisible) meta.invisible = true;
      if (col.encryption) {
        const keyed = col.constraints.some(constraint => constraint.constraintType === 'PRIMARY_KEY' || constraint.constraintType === 'UNIQUE');
        if (keyed && col.encryption.salt) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_28341);
        meta.encryption = this.columnEncryption(schema, tableKey, col.encryption);
      }
      if (col.virtual) meta.virtual = { expr: col.virtual.expr, text: col.virtual.text };
      if (col.identity) {
        const seq = `ISEQ$$_${tableName}_${col.name.toUpperCase()}`;
        this.storage.createSequence(schema, createSequenceMeta(seq, col.identity.options));
        meta.identity = { always: col.identity.always, onNull: col.identity.onNull, sequence: seq };
      }
      columns.push(meta);
    });
    for (const column of columns) if (column.virtual !== undefined) column.virtual = this.virtualColumn(column.virtual as VirtualColumn, columns, column);

    const constraints: ConstraintMeta[] = [];
    const nextSysC = () => this.generatedConstraintName();
    const pendingIndexes = new Map<ConstraintMeta, import('../engine/parser/ASTNode').ConstraintIndexClause>();
    const generatedNames = new Map<object, string>();
    for (const kind of ['NOT_NULL', 'CHECK', 'PRIMARY_KEY', 'UNIQUE', 'REFERENCES']) {
      for (const col of stmt.columns) {
        for (const cc of col.constraints) {
          if (cc.constraintType === kind && !cc.constraintName) generatedNames.set(cc, nextSysC());
        }
      }
    }
    // Column-level constraints
    for (const col of stmt.columns) {
      for (const cc of col.constraints) {
        // Unquoted identifiers are uppercase in the dictionary.
        const name = (cc.constraintName || generatedNames.get(cc) || nextSysC()).toUpperCase();
        if (cc.constraintType === 'CHECK' && cc.checkExpr) {
          this.requireOwnColumnOnly(columns, col.name.toUpperCase(), cc.checkExpr, cc.position.offset);
          constraints.push({
            name, type: 'CHECK', columns: [col.name.toUpperCase()],
            checkExpression: this.writtenCheck(cc.position.offset) ?? this.serializeExpr(cc.checkExpr), ...this.constraintStateOf(cc),
          });
        } else if (cc.constraintType === 'NOT_NULL') {
          constraints.push({ name, type: 'NOT_NULL', columns: [col.name.toUpperCase()], ...this.constraintStateOf(cc) });
          const colMeta = columns.find(c => c.name === col.name.toUpperCase());
          if (colMeta) colMeta.dataType = { ...colMeta.dataType, nullable: cc.enabled === false };
        } else if (cc.constraintType === 'PRIMARY_KEY') {
          const built: ConstraintMeta = { name, type: 'PRIMARY_KEY', columns: [col.name.toUpperCase()], ...this.constraintStateOf(cc) };
          constraints.push(built);
          if (cc.usingIndex) pendingIndexes.set(built, cc.usingIndex);
          const colMeta = columns.find(c => c.name === col.name.toUpperCase());
          if (colMeta) colMeta.dataType = { ...colMeta.dataType, nullable: cc.enabled === false };
        } else if (cc.constraintType === 'UNIQUE') {
          const built: ConstraintMeta = { name, type: 'UNIQUE', columns: [col.name.toUpperCase()], ...this.constraintStateOf(cc) };
          constraints.push(built);
          if (cc.usingIndex) pendingIndexes.set(built, cc.usingIndex);
        } else if (cc.constraintType === 'REFERENCES') {
          constraints.push({ name, type: 'FOREIGN_KEY', columns: [col.name.toUpperCase()], refTable: cc.refTable?.toUpperCase().split('.').pop(), refColumns: cc.refColumn ? [cc.refColumn.toUpperCase()] : undefined, onDelete: cc.onDelete, ...this.constraintStateOf(cc) });
        }
      }
    }

    for (const col of stmt.columns) {
      const mandatory = col.identity !== undefined || col.defaultOnNull === true;
      const already = constraints.some(c => c.type === 'NOT_NULL' && c.columns.includes(col.name.toUpperCase()));
      if (mandatory && !already) {
        constraints.push({ name: nextSysC(), type: 'NOT_NULL', columns: [col.name.toUpperCase()], generated: true });
        const at = columns.findIndex(c => c.name === col.name.toUpperCase());
        if (at >= 0) columns[at].dataType = { ...columns[at].dataType, nullable: false };
      }
    }

    for (const tc of stmt.constraints) {
      if (tc.constraintType === 'CHECK' && tc.checkExpr) this.requireCheckColumns(columns, tc.checkExpr);
      const built = this.constraintFromDefinition(tc, (tc.constraintName || nextSysC()).toUpperCase());
      constraints.push(built);
      if (tc.usingIndex) pendingIndexes.set(built, tc.usingIndex);
    }

    for (const constraint of constraints) {
      if (constraint.type === 'FOREIGN_KEY' && stmt.temporary) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_14455);
      if (constraint.type === 'FOREIGN_KEY') this.resolveForeignKey(schema, tableName, columns, constraints, constraint);
    }
    this.rejectRepeatedConstraints(tableName, constraints);

    if (ORACLE_MAINTAINED_USERS.has(schema) && stmt.segmentCreation === 'DEFERRED') throw oracleFailure(ORACLE_ERRORS.ORA_14224);
    const target = stmt.tablespace?.toUpperCase() || this.defaultTablespaceOf(schema);
    if (target !== undefined && this.storage.getAllTablespaces().some(ts => ts.name === target && ts.status === 'READ ONLY')) {
      const message = oracleError(ORACLE_ERRORS.ORA_01647, target);
      throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
    }
    for (const { columns: lobColumns, options } of stmt.lobStorage ?? []) {
      for (const column of columns) if (lobColumns.some(name => name.toUpperCase() === column.name)) column.lobStorage = options;
    }
    if (stmt.temporary) this.nestedTables.refuseInTemporary(stmt.columns.map(placedColumn), schema);
    const nested = this.nestedTables.placements(schema, stmt.columns.map(placedColumn), stmt.nestedTables ?? [], [tableName]);
    this.storage.ensureSchema(schema);
    this.enlistPrivateDefinition(stmt, schema, tableName);
    const newTable: TableMeta = {
      schema, name: tableName, columns, constraints, ...this.tablePropertiesOf(stmt, schema), ...this.clusterOf(stmt, columns), ...tableKey,
      segmentCreated: ORACLE_MAINTAINED_USERS.has(schema) || (stmt.segmentCreation !== undefined ? stmt.segmentCreation === 'IMMEDIATE' : this.instance.getAllParameters().get('deferred_segment_creation')?.toUpperCase() === 'FALSE'),
    };
    this.partitions.initialise(newTable);
    for (const [constraint, clause] of pendingIndexes) if (clause.local) this.requireLocalKey(newTable, constraint.columns, constraint.deferrable !== true);
    if (newTable.external !== undefined) newTable.segmentCreated = false;
    this.storage.createTable(newTable);

    // Real Oracle auto-creates a UNIQUE index for every PRIMARY KEY
    // and UNIQUE constraint. The index name defaults to the constraint
    // name (a SYS_C…-prefixed identifier when the DBA didn't name it).
    // The index sits in the same tablespace as the table.
    for (const c of constraints) {
      if (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE') this.createConstraintIndex(schema, tableName, c, pendingIndexes.get(c), stmt.tablespace?.toUpperCase() || this.defaultTablespaceOf(schema));
    }
    this.nestedTables.createStorage(schema, tableName, nested);
    const refusal = this.spaceQuota.refusalOfNew(newTable);
    if (refusal !== null) {
      this.storage.dropTable(schema, tableName);
      throw this.quotaFailure(refusal);
    }

    (this.catalog as OracleCatalog).invalidateDependentsOf(schema, tableName);
    return emptyResult('Table created.');
  }

  private externalDefinitionOf(stmt: CreateTableStatement, clause: ExternalTableClause): ExternalDefinition {
    const nameOffset = this.offsetOfWord(stmt.name, 0) ?? 0;
    const definition = this.externalTables.define(clause, this._lastSqlText, nameOffset);
    if (clause.unsupportedOption === true || (stmt.asSelect !== undefined && definition.driver === 'ORACLE_LOADER')) throw this.positionedFailure(nameOffset, ORACLE_ERRORS.ORA_30657);
    const keyed = [...stmt.columns.flatMap(column => column.constraints), ...stmt.constraints].find(constraint => constraint.constraintType !== 'NOT_NULL');
    if (keyed !== undefined) throw this.positionedFailure(keyed.position.offset, ORACLE_ERRORS.ORA_30657);
    const long = stmt.columns.find(column => /^LONG\b/i.test(column.dataType.name));
    if (long !== undefined) throw this.positionedFailure(this.offsetOfWord('long', long.position.offset + long.name.length) ?? 0, ORACLE_ERRORS.ORA_30656);
    return definition;
  }

  private enlistPrivateDefinition(stmt: CreateTableStatement, schema: string, name: string): void {
    if (stmt.privateDefinition !== 'DROP' || !this.txn.isActive) return;
    this.txn.enlist({ undo: () => this.sessionTables.undefine(schema, name) });
  }

  private clusterOf(stmt: CreateTableStatement, columns: StorageColMeta[]): Pick<TableMeta, 'cluster' | 'tablespace' | 'segmentCreated'> {
    return stmt.cluster === undefined ? {} : this.clusters.placementOf(stmt.cluster, { columns, temporary: stmt.temporary });
  }

  private temporaryTablespaceOf(schema: string): string | undefined {
    return this.catalog.getUser(schema)?.temporaryTablespace;
  }

  private tablePropertiesOf(stmt: CreateTableStatement, schema: string): Omit<TableMeta, 'schema' | 'name' | 'columns' | 'constraints'> {
    return {
      tablespace: stmt.tablespace?.toUpperCase() || (stmt.privateDefinition === undefined ? this.defaultTablespaceOf(schema) : this.temporaryTablespaceOf(schema)),
      temporary: stmt.temporary,
      onCommit: stmt.temporary ? stmt.onCommit ?? 'DELETE_ROWS' : undefined,
      ...(stmt.privateDefinition === undefined ? {} : { privateDefinition: stmt.privateDefinition }),
      organizationIndex: stmt.organizationIndex,
      indexOrganization: stmt.indexOrganization,
      ...(stmt.external === undefined ? {} : { external: this.externalDefinitionOf(stmt, stmt.external), tablespace: undefined }),
      rowCount: 0,
      ...(stmt.physical ? { physical: stmt.physical } : {}),
      ...(stmt.rowMovement !== undefined ? { rowMovement: stmt.rowMovement } : {}),
      ...(stmt.compress !== undefined ? { compression: stmt.compress === 'NONE' ? { enabled: false } : { enabled: true, for: stmt.compress } } : {}),
      partitioning: stmt.partitioning ? {
        type: stmt.partitioning.strategy === 'REFERENCE' ? 'REFERENCE'
            : stmt.partitioning.strategy === 'SYSTEM' ? 'SYSTEM'
            : stmt.partitioning.strategy,
        columns: stmt.partitioning.columns.map(c => c.toUpperCase()),
        interval: stmt.partitioning.interval,
        hashPartitionCount: stmt.partitioning.partitionCount,
        partitions: stmt.partitioning.partitions.map(p => ({
          name: p.name.toUpperCase(),
          highValue: p.highValue,
          bounds: p.boundExprs ? this.partitions.evaluateBounds(p.boundExprs) : undefined,
          tablespace: p.tablespace?.toUpperCase(),
          subpartitions: p.subpartitions?.map(sp => this.subpartitionMeta(sp)),
          requestedSubpartitions: p.subpartitionCount,
        })),
        subpartitioning: stmt.partitioning.subpartitioning ? {
          type: stmt.partitioning.subpartitioning.strategy,
          columns: stmt.partitioning.subpartitioning.columns.map(c => c.toUpperCase()),
          count: stmt.partitioning.subpartitioning.count ?? stmt.partitioning.subpartitioning.template?.length ?? 1,
          template: stmt.partitioning.subpartitioning.template?.map(sp => this.subpartitionMeta(sp)),
        } : undefined,
      } : undefined,
    };
  }

  private refuseZeroLengthColumns(columns: ResultSet['columns'], query: SelectStatement): void {
    const combined = query.setOp !== undefined || query.columns.some(item => item.expr.type === 'Star');
    const empty = columns.findIndex((column, index) => (/CHAR/.test(column.dataType.baseType) && column.dataType.precision === 0) || (!combined && isArithmeticOnNull(query.columns[index].expr)));
    if (empty < 0) return;
    const written = combined ? 0 : query.columns[empty].expr.position.offset;
    const parentheses = combined ? 0 : /^[\s(]*/.exec(this._lastSqlText.slice(written))?.[0].length ?? 0;
    throw this.positionedFailure(written + parentheses, ORACLE_ERRORS.ORA_01723);
  }

  private createTableFromQuery(stmt: CreateTableStatement, query: SelectStatement, schema: string, tableName: string): ResultSet {
    const written = stmt.columns;
    if (written.some(column => column.constraints.some(constraint => constraint.constraintType === 'REFERENCES')) || stmt.constraints.some(constraint => constraint.constraintType === 'FOREIGN_KEY')) {
      throw this.positionedFailure(this._lastSqlText.indexOf('('), ORACLE_ERRORS.ORA_02440);
    }
    if (written.length === 0 && stmt.constraints.length > 0) throw this.positionedFailure(this._lastSqlText.indexOf('('), ORACLE_ERRORS.ORA_00904_UNNAMED);
    const result = this.refusingRedactedValues(query, () => this.definingObject(() => this.executeSelect(query)));
    if (written.length > 0 && written.length !== result.columns.length) throw this.positionedFailure(written[0].position.offset, ORACLE_ERRORS.ORA_01730);
    if (written.length === 0 && query.columns.some(item => item.expr.type !== 'Star' && item.alias === undefined && item.expr.type !== 'Identifier')) this.refuse(ORACLE_ERRORS.ORA_00998);
    this.refuseZeroLengthColumns(result.columns, query);
    if (stmt.privateDefinition !== undefined && result.columns.some(column => /LOB$/.test(column.dataType.baseType))) throw this.positionedFailure(this._lastSqlText.trimEnd().length, ORACLE_ERRORS.ORA_14451);
    const mandatoryByKeyOnly = this.columnsMandatoryByKeyOnly(query);
    const columns: StorageColMeta[] = result.columns.map((col, i) => ({
      name: written[i]?.name.toUpperCase() ?? col.name,
      dataType: mandatoryByKeyOnly.has(copiedColumn(query, i) ?? col.name.toUpperCase()) ? { ...col.dataType, nullable: true } : col.dataType,
      ordinalPosition: i,
    }));
    const repeated = columns.findIndex((column, i) => columns.findIndex(other => other.name === column.name) < i);
    if (repeated >= 0 && written.length > 0) throw this.positionedFailure(written[repeated].position.offset, ORACLE_ERRORS.ORA_00957);
    if (repeated >= 0) this.refuse(ORACLE_ERRORS.ORA_00957);
    const mandatory = written.findIndex(column => column.constraints.some(constraint => constraint.constraintType === 'NOT_NULL'));
    if (mandatory >= 0 && result.rows.some(row => row[mandatory] === null)) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_01400, schema, tableName, columns[mandatory].name);
    this.storage.ensureSchema(schema);
    this.enlistPrivateDefinition(stmt, schema, tableName);
    const table: TableMeta = { schema, name: tableName, columns, constraints: [], ...this.tablePropertiesOf(stmt, schema), ...this.clusterOf(stmt, columns) };
    const nested = this.nestedTables.placements(schema, columns.map((column, i) => ({ name: column.name, typeName: String(column.dataType.name), offset: query.columns[i]?.expr.position.offset ?? 0 })), stmt.nestedTables ?? [], [tableName]);
    this.partitions.initialise(table);
    if (table.external === undefined) this.createFilledTable(table, result.rows as StorageRow[], query);
    else {
      this.externalTables.unload(table, table.external, result.rows as StorageRow[]);
      this.storage.createTable(table);
    }
    this.nestedTables.createStorage(schema, tableName, nested);
    const actions: AlterTableAction[] = [
      ...written.filter(column => column.constraints.length > 0 || column.defaultValue !== undefined).map((column): AlterTableAction => ({ action: 'MODIFY_COLUMN', column })),
      ...stmt.constraints.map((constraint): AlterTableAction => ({ action: 'ADD_CONSTRAINT', constraint })),
    ];
    if (actions.length > 0) {
      try {
        this.executeAlterTable({ type: 'AlterTableStatement', position: stmt.position, schema, name: tableName, actions });
      } catch (failure) {
        this.storage.dropTable(schema, tableName);
        if (!(failure instanceof OracleError)) throw failure;
        const code = oracleErrorCode(failure.message);
        if (code === oracleErrorCode(ORACLE_ERRORS.ORA_02293)) throw this.positionedFailure(this.sourceTableOffset(query), ORACLE_ERRORS.ORA_02446);
        throw new OracleError(code, failure.message, 0);
      }
    }
    const loaded = this.storage.getTableMeta(schema, tableName);
    if (loaded !== undefined) loaded.directlyLoadedRows = loaded.rowCount;
    (this.catalog as OracleCatalog).invalidateDependentsOf(schema, tableName);
    return emptyResult('Table created.');
  }

  private executeDropTable(stmt: DropTableStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const tableName = stmt.name.toUpperCase();

    // Cross-schema drop requires DROP ANY TABLE; own-schema needs no extra priv.
    this.privileges.requireTableOperation(schema, tableName, 'DROP ANY TABLE', []);
    this.protectAuditStore(schema, tableName);

    if (!this.storage.tableExists(schema, tableName)) {
      throw missingRelation();
    }
    if (this.catalog.getMaterializedView(schema, tableName)) this.refuse(ORACLE_ERRORS.ORA_12083, schema, tableName);
    if (this.catalog.mviewLogKeptIn(schema, tableName)) throw this.positionedFailure(this.offsetOfWord(stmt.name, 0) ?? 0, ORACLE_ERRORS.ORA_32417, schema, tableName);
    const dropped = this.requireTableMeta(schema, tableName);
    if (dropped.privateDefinition !== undefined) {
      this.storage.dropTable(schema, tableName);
      return emptyResult('Table dropped.');
    }
    if (dropped.temporary === true && this.storage.usedByAnySession(dropped)) this.refuse(ORACLE_ERRORS.ORA_14452);
    this.nestedTables.requireStorageDroppable(dropped, this.offsetOfWord(stmt.name, 0) ?? 0);
    this.requireDecipherable(schema, tableName);

    // A parent referenced by enabled foreign keys needs CASCADE
    // CONSTRAINTS (ORA-02449); with it, the referencing FKs are dropped.
    this.releaseForeignKeysOn(schema, tableName, stmt.cascade === true);
    this.mviewLogs.masterDropped(schema, tableName);
    this.catalog.markMaterializedViewsStale(schema, tableName);
    this.catalog.commitMaterializedViewStaleness();

    // Unless PURGE is specified, soft-drop into the recyclebin so
    // FLASHBACK TABLE … TO BEFORE DROP can restore it.
    if (!stmt.purge && dropped.temporary !== true && dropped.external === undefined && dropped.cluster === undefined && this.recyclesDroppedTables(this.storage.getTableMeta(schema, tableName)?.tablespace)) {
      const meta = this.storage.getTableMeta(schema, tableName)!;
      const rows = this.storage.getRows(schema, tableName);
      const catalog = this.catalog as OracleCatalog;
      const blocksOf = new Map(describeSegments(this.storage).map(s => [`${s.type}.${s.owner}.${s.name}`, s.usedBlocks]));
      const indexes = this.storage.getIndexes(schema, tableName).map(i => ({ ...i }));
      const nested = nestedStorageOf(this.storage, meta);
      const triggers = this.storage.getAllTriggers().filter(trigger => trigger.tableSchema.toUpperCase() === schema && trigger.tableName.toUpperCase() === tableName).map(trigger => ({ ...trigger }));
      const tableObjectId = catalog.objectIdOf(schema, tableName);
      const tableEntry = catalog.recyclebinAdd({
        owner: schema,
        baseObjectId: tableObjectId,
        purgeObjectId: tableObjectId,
        originalName: tableName,
        type: 'TABLE',
        createtime: catalog.objectTimesOf('TABLE', schema, tableName).created,
        tsName: meta.tablespace ?? 'USERS',
        space: Math.ceil((rows.length * 200) / 512),
        segmentBlocks: blocksOf.get(`TABLE.${schema}.${tableName}`),
        payload: { meta, rows, indexes, triggers, ...(nested.length === 0 ? {} : { nested }) } satisfies RecycledTablePayload,
      });
      this.instance.statistics?.renameTable(schema, tableName, tableEntry.objectName);
      for (const { meta: storage } of nested) {
        catalog.recyclebinAdd({
          owner: schema,
          baseObjectId: tableObjectId,
          purgeObjectId: null,
          originalName: storage.name,
          type: 'NESTED TABLE',
          createtime: catalog.objectTimesOf('TABLE', schema, storage.name).created,
          tsName: storage.tablespace ?? meta.tablespace ?? 'USERS',
          space: 0,
          parent: tableEntry.objectName,
          segmentBlocks: blocksOf.get(`NESTED TABLE.${schema}.${storage.name}`),
          payload: null,
        });
      }
      for (const index of [...indexes, ...nested.flatMap(storage => storage.indexes)]) {
        const indexOwner = indexOwnerOf(index, schema);
        catalog.recyclebinAdd({
          owner: indexOwner,
          baseObjectId: tableObjectId,
          purgeObjectId: null,
          originalName: index.name,
          type: 'INDEX',
          createtime: catalog.objectTimesOf('INDEX', indexOwner, index.name).created,
          tsName: index.tablespace ?? meta.tablespace ?? 'USERS',
          space: 0,
          parent: tableEntry.objectName,
          segmentBlocks: blocksOf.get(`INDEX.${indexOwner}.${index.name}`),
          payload: null,
        });
      }
      for (const trigger of triggers) {
        catalog.recyclebinAdd({
          owner: trigger.schema,
          baseObjectId: tableObjectId,
          purgeObjectId: null,
          originalName: trigger.name,
          type: 'TRIGGER',
          createtime: catalog.objectTimesOf('TRIGGER', trigger.schema, trigger.name).created,
          tsName: null,
          space: 0,
          parent: tableEntry.objectName,
          payload: null,
        });
      }
    }
    (this.catalog as OracleCatalog).invalidateDependentsOf(schema, tableName);
    this.instance.statistics?.forgetTable(schema, tableName);
    this.storage.dropTable(schema, tableName);
    (this.catalog as OracleCatalog).forgetObjectPrivileges(schema, tableName);
    (this.catalog as OracleCatalog).forgetRlsPolicies(schema, tableName);
    (this.catalog as OracleCatalog).forgetFgaPolicies(schema, tableName);
    this.instance.redaction.dropPolicy(schema, tableName);
    return emptyResult('Table dropped.');
  }

  private executeTruncate(stmt: TruncateTableStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const tableName = stmt.name.toUpperCase();
    this.privileges.requireTableOperation(schema, tableName, 'DROP ANY TABLE', []);
    this.protectAuditStore(schema, tableName);
    this.refuseOnExternal(this.requireTableMeta(schema, tableName), stmt.nameOffset);
    this.refuseNestedStorage(schema, tableName, stmt.name);
    if (this.requireTableMeta(schema, tableName).cluster !== undefined) throw this.positionedFailure(stmt.nameOffset ?? 0, ORACLE_ERRORS.ORA_03292);
    const truncated = this.truncationOrder(schema, tableName, stmt.cascade === true, stmt.nameOffset);
    for (const table of truncated) this.requireNoReadOnlyConstraint(this.requireTableMeta(schema, table));
    for (const table of truncated) this.requireDecipherable(schema, table);
    for (const table of truncated) {
      this.emptyTable(schema, table, stmt.storage ?? 'DROP');
      this.mviewLogs.masterTruncated(schema, table);
      this.catalog.markMaterializedViewsStale(schema, table);
    }
    this.catalog.commitMaterializedViewStaleness();
    return emptyResult('Table truncated.');
  }

  private emptyTable(schema: string, name: string, extents: TruncatedStorage): void {
    const table = this.requireTableMeta(schema, name);
    const holders = [table, ...this.storage.getIndexes(schema, name).filter(index => !index.local), ...(table.partitioning?.partitions ?? [])];
    const segments = extents === 'REUSE' ? tableSegments(this.storage, table) : [];
    this.storage.truncateTable(schema, name);
    for (const holder of holders) {
      const kept = segments.find(segment => (segment.partition ?? segment.name) === holder.name && segment.type !== 'INDEX PARTITION');
      if (kept === undefined) delete holder.heldExtents; else holder.heldExtents = currentExtents(kept);
    }
    if (extents === 'DROP ALL') for (const holder of [table, ...(table.partitioning?.partitions ?? [])]) holder.segmentCreated = false;
  }

  private requireNoVirtualReference(virtual: { text: string } | undefined, existing: StorageColMeta[]): void {
    if (virtual === undefined) return;
    const referencesVirtual = existing.some(other => other.virtual !== undefined && new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${other.name.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i').test(virtual.text));
    if (referencesVirtual) this.refuse(ORACLE_ERRORS.ORA_54012);
  }

  private analyzeIndex(schema: string, name: string, action: import('../engine/parser/ASTNode').AnalyzeStatement['action']): void {
    const index = this.storage.getIndexes(schema).find(candidate => candidate.name.toUpperCase() === name);
    if (index?.onCluster) { this.privileges.requireTableOperation(schema, index.name, 'ANALYZE ANY', []); return; }
    const tableSchema = index === undefined ? schema : indexedTableSchemaOf(index, schema);
    const meta = index === undefined ? undefined : this.storage.getTableMeta(tableSchema, index.tableName.toUpperCase());
    if (index === undefined || meta === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_01418);
    this.privileges.requireTableOperation(schema, meta.name, 'ANALYZE ANY', []);
    if (index.unusable === true && action !== 'DELETE_STATISTICS') throw oracleFailure(ORACLE_ERRORS.ORA_01502, schema, index.name);
    if (action === 'VALIDATE_STRUCTURE') {
      const session = this.context.session as { sid?: number } | undefined;
      this.instance.indexValidations.set(session?.sid ?? 0, validateIndex(index, meta, this.storage.getRows(tableSchema, meta.name)));
    } else if (action === 'DELETE_STATISTICS') {
      this.instance.statistics?.deleteIndexStats(schema, name);
    } else {
      this.instance.attachStatistics(this.storage).gatherIndexStats(schema, name);
    }
  }

  private truncationOrder(schema: string, tableName: string, cascade: boolean, offset: number | undefined, seen: Set<string> = new Set()): string[] {
    if (seen.has(tableName)) return [];
    seen.add(tableName);
    const order: string[] = [];
    for (const child of this.storage.getTableNames(schema)) {
      if (child === tableName) continue;
      const referencing = this.storage.getTableMeta(schema, child)?.constraints.filter(
        c => c.type === 'FOREIGN_KEY' && c.refTable?.toUpperCase().split('.').pop() === tableName) ?? [];
      if (referencing.length === 0) continue;
      if (!cascade) throw this.positionedFailure(offset ?? 0, ORACLE_ERRORS.ORA_02266);
      if (referencing.some(c => c.onDelete !== 'CASCADE') && this.storage.getRows(schema, child).length > 0) throw this.positionedFailure(offset ?? 0, ORACLE_ERRORS.ORA_14705, schema, child);
      order.push(...this.truncationOrder(schema, child, cascade, offset, seen));
    }
    order.push(tableName);
    return order;
  }

  private refuse(template: string, ...values: string[]): never {
    const message = oracleError(template, ...values);
    throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
  }

  private releaseForeignKeysOn(schema: string, parent: string, cascade: boolean): void {
    const children = foreignKeysOn(this.storage, schema, parent).filter(({ meta }) => meta.name !== parent);
    if (children.length > 0 && !cascade) this.refuse(ORACLE_ERRORS.ORA_02449);
    for (const { meta, constraint } of children) meta.constraints = meta.constraints.filter(held => held !== constraint);
  }

  private foreignKeysReferencing(schema: string, tableName: string, target: ConstraintMeta): Array<{ meta: ConstraintHolder; constraint: ConstraintMeta }> {
    const meta = constraintHolder(this.storage, schema, tableName);
    if (meta === undefined) throw missingRelation();
    return foreignKeysOn(this.storage, schema, tableName).filter(({ constraint }) => {
      const referenced = constraint.refColumns && constraint.refColumns.length > 0 ? constraint.refColumns : meta.constraints.find(k => k.type === 'PRIMARY_KEY')?.columns;
      return referenced?.join(',') === target.columns.join(',');
    });
  }

  private dropConstraintChecked(schema: string, tableName: string, target: ConstraintMeta, cascade: boolean, indexAction?: 'KEEP' | 'DROP'): void {
    const meta = this.requireTableMeta(schema, tableName);
    if (target.type === 'PRIMARY_KEY' || target.type === 'UNIQUE') {
      const dependants = this.foreignKeysReferencing(schema, tableName, target);
      if (dependants.length > 0 && !cascade) this.refuse(ORACLE_ERRORS.ORA_02273);
      (this.catalog as OracleCatalog).invalidateDependentViewsOf(schema, tableName);
      for (const { meta: childMeta, constraint } of dependants) childMeta.constraints = childMeta.constraints.filter(c => c !== constraint);
      const dropsIndex = indexAction === 'DROP' || (indexAction === undefined && target.indexReused !== true);
      if (dropsIndex) this.storage.dropIndex(target.indexOwner ?? schema, target.indexName ?? target.name);
    }
    meta.constraints = meta.constraints.filter(c => c !== target);
  }

  userDefinedTypeNamed(name: string): boolean {
    const bare = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
    const types = this.instance.types;
    return types.getObjectTypes().some(type => !type.incomplete && type.typeName.toUpperCase() === bare) || types.getCollectionTypes().some(type => type.typeName.toUpperCase() === bare);
  }

  private assertTypeSpecInRange(spec: TypeSpec, modifying = false): void {
    const name = spec.name.toUpperCase();
    if (name !== '' && !NATIVE_COLUMN_TYPES.has(name) && !this.userDefinedTypeNamed(name)) {
      const state = this.requireCommandHost().typeState(spec.written ?? name, this.context.currentSchema);
      if (state === 'known') return;
      if (state === 'forward') throw this.positionedFailure(spec.position.offset, ORACLE_ERRORS.ORA_02349);
      if (spec.precision === undefined) throw this.positionedFailure(spec.position.offset, ORACLE_ERRORS.ORA_00902);
      throw this.positionedFailure(this._lastSqlText.indexOf('(', spec.position.offset), ORACLE_ERRORS.ORA_00907);
    }
    const precision = spec.precision;
    if (precision === undefined) return;
    if (/^(?:NUMBER|NUMERIC|DECIMAL|DEC)$/.test(name)) {
      if (precision < 1 || precision > 38) throw oracleFailure(ORACLE_ERRORS.ORA_01727);
      if (spec.scale !== undefined && (spec.scale < -84 || spec.scale > 127)) throw oracleFailure(ORACLE_ERRORS.ORA_01728);
    } else if (name === 'FLOAT') {
      if (precision < 1 || precision > 126) throw oracleFailure(ORACLE_ERRORS.ORA_01724);
    } else if (/^(?:VARCHAR2|VARCHAR|NVARCHAR2|CHAR|NCHAR|RAW)$/.test(name)) {
      if (precision === 0) throw oracleFailure(ORACLE_ERRORS.ORA_01723);
      const limit = name === 'RAW' || name === 'CHAR' || name === 'NVARCHAR2' ? 2000 : name === 'NCHAR' ? 1000 : 4000;
      if (modifying && /^(?:VARCHAR2|VARCHAR|NVARCHAR2|RAW)$/.test(name) && precision > limit) throw oracleFailure(ORACLE_ERRORS.ORA_14691);
      if (precision > limit && spec.lengthUnit === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_00910);
    }
  }

  private assertAlterColumnListsValid(actions: AlterTableStatement['actions'], meta: TableMeta): void {
    const present = new Set(meta.columns.map(column => column.name.toUpperCase()));
    const added = new Set<string>();
    let longColumns = meta.columns.filter(column => column.dataType.name.toUpperCase() === 'LONG').length;
    for (const action of actions) {
      if (action.action !== 'ADD_COLUMN') continue;
      const name = action.column.name.toUpperCase();
      if (action.column.dataType.name.toUpperCase() === 'LONG' && ++longColumns > 1) throw this.positionedFailure(action.column.position.offset, ORACLE_ERRORS.ORA_01754);
      if (present.has(name)) throw this.positionedFailure(action.column.position.offset, ORACLE_ERRORS.ORA_01430);
      if (added.has(name)) throw this.positionedFailure(action.column.position.offset, ORACLE_ERRORS.ORA_00957);
      added.add(name);
    }
    const adds = actions.flatMap(action => (action.action === 'ADD_COLUMN' ? [action.column] : []));
    if (adds.some(column => column.virtual !== undefined)) this.assertAddedVirtualColumns(adds, meta);
    const dropped = new Set<string>();
    let missing: string | null = null;
    for (const action of actions) {
      const names = action.action === 'DROP_COLUMN' ? [action.columnName] : action.action === 'SET_UNUSED' ? action.columnNames : [];
      for (const raw of names) {
        const name = raw.toUpperCase();
        if (dropped.has(name)) throw oracleFailure(ORACLE_ERRORS.ORA_00957);
        dropped.add(name);
        if (!present.has(name)) missing = name;
      }
    }
    if (missing !== null) throw new OracleError(904, `"${missing}": invalid identifier`);
    const computing = [...dropped].find(name => computesVirtualColumn(meta, name));
    if (computing !== undefined) throw this.positionedFailure(this.offsetOfWord(computing, this._lastSqlText.search(/\b(?:drop|unused)\b/i)) ?? 0, ORACLE_ERRORS.ORA_54031);
    if (dropped.size > 0 && meta.columns.every(column => dropped.has(column.name.toUpperCase()))) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_12983);
    for (const action of actions) {
      if (action.action === 'RENAME_COLUMN' && present.has(action.newName.toUpperCase()) && present.has(action.oldName.toUpperCase())) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_00957);
    }
  }

  private requireAlterableExternal(table: TableMeta, actions: readonly AlterTableAction[]): void {
    if (table.external === undefined) {
      if (actions.some(action => action.action === 'EXTERNAL')) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_01735);
      return;
    }
    const refused = actions.find(action => !ACTIONS_ON_EXTERNAL_TABLES.has(action.action));
    if (refused === undefined) return;
    if (refused.action === 'ADD_CONSTRAINT') this.refuseOnExternal(table, this.offsetOfWord(refused.constraint.constraintName ?? 'add', 0) ?? 0);
    this.refuseOnExternal(table, /^(?:RENAME_COLUMN|READ_ONLY)$/.test(refused.action) ? 0 : undefined);
  }

  private executeAlterTable(stmt: AlterTableStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const tableName = stmt.name.toUpperCase();
    this.privileges.requireTableOperation(schema, tableName, 'ALTER ANY TABLE', ['ALTER']);
    this.protectAuditStore(schema, tableName, 0);
    if (!this.storage.tableExists(schema, tableName) || isPrivateTable(this.storage.getTableMeta(schema, tableName))) {
      throw missingRelation();
    }

    this.requireAlterableExternal(this.requireTableMeta(schema, tableName), stmt.actions);
    const structural = stmt.actions.find(action => action.action === 'ADD_COLUMN' || action.action === 'MODIFY_COLUMN');
    if (structural !== undefined) this.nestedTables.requireStorageAlterable(this.requireTableMeta(schema, tableName), structural.action === 'ADD_COLUMN' ? 0 : structural.column.position.offset);
    if (stmt.actions.length === 0) throw new OracleError(2210, ORACLE_ERRORS.ORA_02210.replace(/^ORA-\d+: /, ''));
    this.requireDecipherable(schema, tableName, 0);
    const altered = this.requireTableMeta(schema, tableName);
    if (altered.temporary === true && !stmt.actions.every(action => action.action === 'RENAME_TABLE') && this.storage.usedByAnySession(altered)) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_14450);
    this.assertAlterColumnListsValid(stmt.actions, altered);
    if (altered.cluster !== undefined) requireAlterableInCluster(stmt.actions, altered.cluster, this._lastSqlText, this.offsetOfWord(stmt.name, 0) ?? 0);
    for (const action of stmt.actions) {
      if (['ADD_COLUMN', 'MODIFY_COLUMN', 'DROP_COLUMN', 'SET_UNUSED', 'RENAME_COLUMN', 'RENAME_TABLE'].includes(action.action)) {
        this.catalog.markMaterializedViewsStale(schema, tableName);
        this.catalog.commitMaterializedViewStaleness();
      }
      if (action.action === 'RENAME_TABLE') this.invalidateTriggersOf(schema, tableName);
      else if (action.action === 'MODIFY_COLUMN' && action.column.dataType.name) { this.invalidateTriggersOf(schema, tableName, [action.column.name]); (this.catalog as OracleCatalog).invalidateTableLevelUsersOf(schema, tableName); }
      else if (action.action === 'DROP_COLUMN') this.invalidateTriggersOf(schema, tableName, [action.columnName]);
      else if (action.action === 'SET_UNUSED') this.invalidateTriggersOf(schema, tableName, action.columnNames);
      else if (action.action === 'RENAME_COLUMN') this.invalidateTriggersOf(schema, tableName, [action.oldName]);
      else if (action.action === 'ADD_COLUMN') { this.invalidateTriggersOf(schema, tableName, []); (this.catalog as OracleCatalog).invalidateTableLevelUsersOf(schema, tableName); }
      if (action.action === 'ADD_COLUMN') {
        const col = action.column;
        const colNameU = col.name.toUpperCase();
        const meta = this.requireTableMeta(schema, tableName);
        this.assertTypeSpecInRange(col.dataType);
        if (meta.columns.some(existing => existing.name.toUpperCase() === colNameU)) throw new OracleError(1430, ORACLE_ERRORS.ORA_01430.replace(/^ORA-\d+: /, ''));
        if (col.identity !== undefined && meta.columns.some(existing => existing.identity !== undefined)) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_30669);
        const notNull = col.constraints.some(c => c.constraintType === 'NOT_NULL');
        const hasDefault = col.defaultValue !== undefined;
        this.requireUsableDefault(col.defaultValue, col.dataType);
        // NOT NULL without a default needs an empty table (ORA-01758) —
        // existing rows would otherwise violate the new constraint.
        if ((notNull || col.constraints.some(c => c.constraintType === 'PRIMARY_KEY')) && !hasDefault && this.storage.getRows(schema, tableName).length > 0) {
          throw this.positionedFailure(this.offsetOfWord(stmt.name, 0) ?? 0, ORACLE_ERRORS.ORA_01758);
        }
        // The DEFAULT fills existing rows once (evaluated now) and is kept
        // as an expression for future per-row inserts.
        this.requireNoVirtualReference(col.virtual, meta.columns);
        const nested = this.nestedTables.placements(schema, [placedColumn(col)], action.nestedTables ?? [], []);
        const defaultVal = hasDefault
          ? this.evaluateExpression(col.defaultValue as Expression, [], []) as CellValue
          : undefined;
        this.storage.addColumn(schema, tableName, {
          name: colNameU,
          dataType: col.dataType.name === '' && col.virtual ? this.typeOfExpression(col.virtual.expr, meta.columns) : this.columnTypeOf(col.dataType),
          ordinalPosition: meta.columns.length,
          defaultValue: defaultVal,
          defaultExpr: col.defaultValue,
          defaultText: this.defaultTextOf(col),
          ...(col.defaultOnNull ? { defaultOnNull: true } : {}),
          ...(col.invisible ? { invisible: true } : {}),
          ...(col.encryption ? { encryption: this.columnEncryption(schema, meta, col.encryption) } : {}),
          ...(col.virtual ? { virtual: this.virtualColumn(col.virtual, meta.columns) } : {}),
        });
        this.tableHistory.widen(schema, tableName, defaultVal ?? null);
        this.nestedTables.createStorage(schema, tableName, nested);
        if (col.virtual) {
          const added = this.requireTableMeta(schema, tableName);
          const at = added.columns.length - 1;
          this.storage.replaceEachRow(schema, tableName, row => row.map((cell, position) => (position === at ? this.evaluateExpression(col.virtual!.expr, row, added.columns) as CellValue : cell)));
        }
        if (notNull) {
          const given = col.constraints.find(c => c.constraintType === 'NOT_NULL')?.constraintName?.toUpperCase();
          const added = this.requireTableMeta(schema, tableName).columns.find(c => c.name === colNameU)!;
          added.dataType = { ...added.dataType, nullable: false };
          meta.constraints.push({
            name: given ?? this.generatedConstraintName(),
            type: 'NOT_NULL', columns: [colNameU], ...(given === undefined ? { generated: true } : {}),
          });
        }
        this.addColumnConstraints(schema, tableName, col);
      } else if (action.action === 'MODIFY_COLUMN') {
        const col = action.column;
        const meta = this.requireTableMeta(schema, tableName);
        const existing = meta.columns.find(c => c.name === col.name.toUpperCase());
        if (col.dataType.name && !NATIVE_COLUMN_TYPES.has(col.dataType.name.toUpperCase()) && !this.userDefinedTypeNamed(col.dataType.name.toUpperCase())) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_22858);
        if (col.dataType.name) this.assertTypeSpecInRange(col.dataType, true);
        if (!existing) throw new OracleError(904, `"${col.name.toUpperCase()}": invalid identifier`);
        this.refuseMandatoryNestedTable(col, String(existing.dataType.name));
        // Update data type (a typeless MODIFY — `(col NOT NULL)` — leaves it).
        if (col.dataType.name && this.functionalIndexReads(schema, tableName, existing.name)) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_30556);
        if (col.dataType.name && computesVirtualColumn(meta, existing.name)) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_54031);
        if (col.identity !== undefined && existing.identity !== undefined) existing.identity = { ...existing.identity, always: col.identity.always, onNull: col.identity.onNull };
        if (col.dropIdentity === true && existing.identity !== undefined) {
          this.storage.dropSequence(schema, existing.identity.sequence);
          delete existing.identity;
        }
        if (col.dataType.name) {
          if (this.lobTypeName(existing) !== null) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_22859);
          if (this.lobTypeName({ dataType: { name: col.dataType.name } }) !== null && !(existing.dataType.name.toUpperCase() === 'LONG' && col.dataType.name.toUpperCase() === 'CLOB')) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_22858);
        }
        if (col.dataType.name) {
          const changed = this.columnTypeOf(col.dataType);
          this.assertColumnTypeChange(schema, tableName, meta, existing, changed, col.position.offset);
          (this.catalog as OracleCatalog).invalidateDependentsOf(schema, tableName, existing.name);
          existing.dataType = { ...changed, nullable: existing.dataType.nullable };
        }
        const colNameU = col.name.toUpperCase();
        const colIdx = meta.columns.findIndex(c => c.name === colNameU);
        if (col.defaultValue !== undefined) {
          this.requireUsableModifiedDefault(col, existing.dataType);
          existing.defaultExpr = col.defaultValue;
          existing.defaultText = col.defaultText;
          existing.defaultValue = this.evaluateExpression(col.defaultValue as Expression, [], []) as CellValue;
        }
        if (col.invisible !== undefined) {
          if (col.invisible) existing.invisible = true; else delete existing.invisible;
        }
        // NOT NULL / NULL used to only flip the nullable flag (never
        // enforced). Add/remove a real NOT_NULL constraint so INSERT
        // actually checks it.
        for (const cc of col.constraints) {
          if (cc.constraintType === 'NOT_NULL' && existing.dataType.nullable === false) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_01442);
          if (cc.constraintType === 'NULL' && existing.dataType.nullable !== false && !meta.constraints.some(c => c.type === 'NOT_NULL' && c.columns.includes(colNameU))) throw this.positionedFailure(col.position.offset, ORACLE_ERRORS.ORA_01451);
          if (cc.constraintType === 'NOT_NULL') {
            const novalidate = cc.validated === false;
            if (!novalidate && this.storage.getRows(schema, tableName).some(r => r[colIdx] === null)) {
              throw oracleFailure(ORACLE_ERRORS.ORA_02296, `${schema}.`);
            }
            if (!novalidate) existing.dataType = { ...existing.dataType, nullable: false };
            if (!meta.constraints.some(c => c.type === 'NOT_NULL' && c.columns.includes(colNameU))) {
              meta.constraints.push({
                name: cc.constraintName?.toUpperCase() ?? this.generatedConstraintName(),
                type: 'NOT_NULL', columns: [colNameU], ...(cc.constraintName === undefined ? { generated: true } : {}), validated: !novalidate,
              });
            }
          } else if (cc.constraintType === 'NULL') {
            existing.dataType = { ...existing.dataType, nullable: true };
            meta.constraints = meta.constraints.filter(
              c => !(c.type === 'NOT_NULL' && c.columns.includes(colNameU)));
          }
        }
        this.addColumnConstraints(schema, tableName, col, true);
      } else if (action.action === 'ENCRYPT_COLUMN') {
        const meta = this.requireTableMeta(schema, tableName);
        const col = meta.columns.find(c => c.name === action.columnName.toUpperCase());
        if (!col) throw new OracleError(904, `"${action.columnName.toUpperCase()}": invalid identifier`);
        if (col.encryption !== undefined) throw this.positionedFailure(action.offset, ORACLE_ERRORS.ORA_28334);
        if (action.encryption.salt && this.storage.getIndexes(schema, tableName).some(index => index.columns.includes(col.name))) throw this.positionedFailure(action.offset, ORACLE_ERRORS.ORA_28338);
        const integrity = meta.columns.find(column => column.encryption !== undefined)?.encryption?.integrity;
        col.encryption = { ...this.columnEncryption(schema, meta, action.encryption, action.offset), ...(integrity === undefined ? {} : { integrity }) };
      } else if (action.action === 'DECRYPT_COLUMN') {
        const meta = this.requireTableMeta(schema, tableName);
        const col = meta.columns.find(c => c.name === action.columnName.toUpperCase());
        if (col?.encryption === undefined) throw this.positionedFailure(action.offset, ORACLE_ERRORS.ORA_28333);
        this.instance.keystore.requireKeyOf(meta.encryptionKey!.masterKeyId, 0);
        delete col.encryption;
        if (!meta.columns.some(column => column.encryption !== undefined)) delete meta.encryptionKey;
      } else if (action.action === 'REKEY') {
        const meta = this.requireTableMeta(schema, tableName);
        if (meta.encryptionKey === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_28333);
        const algorithm = this.columnAlgorithm(action.algorithm) ?? meta.encryptionKey.algorithm;
        meta.encryptionKey = this.storage.newDataKey(algorithm, this.instance.keystore.requireMasterKey(0));
        for (const column of meta.columns) if (column.encryption !== undefined) column.encryption = { ...column.encryption, algorithm };
      } else if (action.action === 'DROP_COLUMN') {
        if (schema === 'SYS' && this.requireTableMeta(schema, tableName).columns.some(column => column.name.toUpperCase() === action.columnName.toUpperCase())) this.refuse(ORACLE_ERRORS.ORA_12988);
        (this.catalog as OracleCatalog).invalidateDependentsOf(schema, tableName, action.columnName);
        this.dropColumnChecked(schema, tableName, action.columnName.toUpperCase(), action.cascadeConstraints === true);
      } else if (action.action === 'SET_UNUSED') {
        if (schema === 'SYS') this.refuse(ORACLE_ERRORS.ORA_12988);
        const meta = this.requireTableMeta(schema, tableName);
        for (const columnName of action.columnNames) {
          (this.catalog as OracleCatalog).invalidateDependentsOf(schema, tableName, columnName);
          const unusedDefinitions = meta.unusedColumnDefinitions ?? [];
          const liveIndex = meta.columns.findIndex(column => column.name.toUpperCase() === columnName.toUpperCase());
          const leaving = liveIndex < 0 ? undefined : meta.columns[liveIndex];
          const internalId = this.columnLayout.of(meta).find(column => column.source === liveIndex)?.internalId ?? 0;
          this.dropColumnChecked(schema, tableName, columnName);
          if (leaving !== undefined) meta.unusedColumnDefinitions = [...unusedDefinitions, { internalId, name: unusedColumnName(internalId, new Date()), dataType: leaving.dataType, nullable: leaving.dataType.nullable !== false }];
        }
        meta.unusedColumns = (meta.unusedColumns ?? 0) + action.columnNames.length;
      } else if (action.action === 'DROP_UNUSED_COLUMNS') {
        if (schema === 'SYS') this.refuse(ORACLE_ERRORS.ORA_12988);
        const unusedMeta = this.requireTableMeta(schema, tableName);
        unusedMeta.unusedColumns = 0;
        unusedMeta.unusedColumnDefinitions = [];
      } else if (action.action === 'RENAME_COLUMN') {
        const meta = this.requireTableMeta(schema, tableName);
        const oldUpper = action.oldName.toUpperCase();
        const newUpper = action.newName.toUpperCase();
        const target = meta.columns.find(c => c.name === oldUpper);
        if (!target) throw new OracleError(904, `"${oldUpper}": invalid identifier`);
        if (meta.columns.some(c => c.name === newUpper)) {
          throw new OracleError(957, 'duplicate column name');
        }
        target.name = newUpper;
        this.nestedTables.renameColumn(meta, oldUpper, newUpper);
        this.catalog.renameColumnComment(schema, tableName, oldUpper, newUpper);
        const renamed = (columns: readonly string[]): string[] => columns.map(name => (name === oldUpper ? newUpper : name));
        if (meta.cluster !== undefined) meta.cluster.columns = renamed(meta.cluster.columns);
        const renamedInText = (text: string): string => text.split(/('(?:[^']|'')*')/).map((part, index) => (index % 2 === 1 ? part : part.replace(new RegExp(`(?<![\\w$#"])"?${oldUpper}"?(?![\\w$#"])`, 'gi'), `"${newUpper}"`))).join('');
        for (const constraint of meta.constraints) {
          constraint.columns = renamed(constraint.columns);
          if (constraint.checkExpression !== undefined && constraint.columns.includes(newUpper)) constraint.checkExpression = this.cataloguedCondition(renamedInText(constraint.checkExpression), meta.columns);
        }
        for (const index of this.storage.getIndexes(schema, tableName)) {
          index.columns = index.columns.map((column, position) => (index.expressions?.[position] == null ? renamed([column])[0] : renamedInText(column)));
          if (index.expressions !== undefined) index.expressions = index.expressions.map(expression => (expression === null ? null : renamedInText(expression)));
        }
        for (const { virtual } of meta.columns) {
          if (virtual === undefined) continue;
          virtual.text = renamedInText(virtual.text);
          everyNode(virtual.expr, node => { if (node.type === 'Identifier' && node.name.toUpperCase() === oldUpper) node.name = newUpper; });
        }
        for (const other of this.storage.getAllTables()) {
          for (const constraint of other.constraints ?? []) {
            if (constraint.type === 'FOREIGN_KEY' && constraint.refTable !== undefined && constraint.refTable.toUpperCase().split('.').pop() === tableName && constraint.refColumns) constraint.refColumns = renamed(constraint.refColumns);
          }
        }
        // Migrate stored row keys when rows are dict-keyed.
        const rows = this.storage.getRows?.(schema, tableName) ?? [];
        for (const row of rows) {
          if (row && Object.prototype.hasOwnProperty.call(row as unknown as Record<string, unknown>, oldUpper)) {
            (row as unknown as Record<string, unknown>)[newUpper] = (row as unknown as Record<string, unknown>)[oldUpper];
            delete (row as unknown as Record<string, unknown>)[oldUpper];
          }
        }
        this.invalidateBrokenViews();
      } else if (action.action === 'RENAME_TABLE') {
        if (action.qualified) this.refuse(ORACLE_ERRORS.ORA_14047);
        this.requireTableMeta(schema, tableName);
        if (this.catalog.getMviewLog(schema, tableName)) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_26563);
        const newUpper = action.newName.toUpperCase();
        if (this.schemaObjectNameUsed(schema, newUpper)) {
          throw new OracleError(955, 'name is already used by an existing object');
        }
        (this.catalog as OracleCatalog).invalidateDependentsOf(schema, tableName);
        this.storage.renameTable(schema, tableName, newUpper);
        this.nestedTables.renameTable(schema, tableName, newUpper);
        this.instance.statistics?.renameTable(schema, tableName, newUpper);
        (this.catalog as OracleCatalog).renameComments(schema, tableName, newUpper);
        for (const trigger of this.storage.getAllTriggers()) {
          if (trigger.tableSchema.toUpperCase() === schema && trigger.tableName.toUpperCase() === tableName) trigger.tableName = newUpper;
        }
      } else if (action.action === 'MOVE_TABLESPACE') {
        const meta = this.requireTableMeta(schema, tableName);
        if (meta.partitioning !== undefined) throw this.positionedFailure(this.offsetOfWord(tableName, 0) ?? 0, ORACLE_ERRORS.ORA_14511);
        const target = action.tablespace.toUpperCase();
        if (target && !(this.storage as OracleStorage).tablespaceExists(target)) {
          throw new OracleError(959, `tablespace '${target}' does not exist`);
        }
        this.requireRoom(schema, target || this.storage.tablespaceOf(meta), this.spaceQuota.tableBlocks(meta), stmt.name);
        const targetKey = this.storage.getTablespace(target)?.encryption?.key;
        if (targetKey !== undefined) this.instance.keystore.requireKeyOf(targetKey.masterKeyId, 0);
        if (target) meta.tablespace = target;
        this.storage.lowerHighWaterMark(schema, tableName);
        if (!action.online) this.invalidateGlobalIndexes(schema, tableName);
      } else if (action.action === 'STORAGE') {
        if (action.initialAt !== undefined) throw this.positionedFailure(action.initialAt, ORACLE_ERRORS.ORA_02203);
        this.requireTableMeta(schema, tableName);
      } else if (action.action === 'MOVE_COMPRESS') {
        const meta = this.requireTableMeta(schema, tableName);
        const level = action.compressionLevel?.trim().toUpperCase();
        // `NOCOMPRESS` / empty / OFF → disabled. Anything else → enabled.
        const off = !level || level === 'OFF' || level.startsWith('NOCOMPRESS');
        meta.compression = off
          ? { enabled: false }
          : { enabled: true, for: level.replace(/^FOR\s+/i, '').trim() || 'BASIC' };
      } else if (action.action === 'ALL_TRIGGERS') {
        for (const trigger of this.storage.getAllTriggers()) {
          if (trigger.tableSchema.toUpperCase() === schema && trigger.tableName.toUpperCase() === tableName) trigger.enabled = action.enabled;
        }
      } else if (action.action === 'EXTERNAL') {
        const external = this.requireTableMeta(schema, tableName);
        external.external = this.externalTables.redefine(external.external!, action.clause, this._lastSqlText);
      } else if (action.action === 'READ_ONLY') {
        const target = this.requireTableMeta(schema, tableName);
        if (action.readOnly) target.readOnly = true; else delete target.readOnly;
      } else if (action.action === 'ALLOCATE_EXTENT' || action.action === 'DEALLOCATE_UNUSED') {
        this.changeTableSpace(this.requireTableMeta(schema, tableName), action);
      } else if (action.action === 'PHYSICAL') {
        const target = this.requireTableMeta(schema, tableName);
        target.physical = { ...target.physical, ...action.attributes };
      } else if (action.action === 'ROW_MOVEMENT') {
        this.requireTableMeta(schema, tableName).rowMovement = action.enabled;
      } else if (action.action === 'ADD_PARTITION') {
        this.partitions.addPartition(this.requireTableMeta(schema, tableName), action.name, action.boundExprs, action.tablespace);
      } else if (action.action === 'TRUNCATE_SUBPARTITION') {
        this.partitions.truncateSubpartitions(this.requireTableMeta(schema, tableName), schema, tableName, action.names);
      } else if (action.action === 'DROP_SUBPARTITION') {
        this.partitions.dropSubpartitions(this.requireTableMeta(schema, tableName), schema, tableName, action.names);
      } else if (action.action === 'RENAME_SUBPARTITION') {
        this.partitions.renameSubpartition(this.requireTableMeta(schema, tableName), action.oldName, action.newName);
      } else if (action.action === 'COALESCE_PARTITION') {
        this.partitions.coalescePartition(this.requireTableMeta(schema, tableName));
      } else if (action.action === 'DROP_PARTITION') {
        const meta = this.requireTableMeta(schema, tableName);
        const before = (meta.partitioning?.partitions ?? []).map(partition => partition.name);
        const states = this.localIndexStates(meta);
        const heldRows = this.partitions.dropPartitions(meta, schema, tableName, action.names, action.forExprs);
        const left = new Set(meta.partitioning!.partitions.map(partition => partition.name));
        for (const { index } of states) forgetIndexPartitions(index, meta, before.filter(name => !left.has(name)));
        if (heldRows && action.updateIndexes === undefined) this.invalidateGlobalIndexes(schema, tableName);
      } else if (action.action === 'TRUNCATE_PARTITION') {
        const meta = this.requireTableMeta(schema, tableName);
        const { names, heldRows } = this.partitions.truncatePartitions(meta, schema, tableName, action.names, action.forExprs);
        for (const name of names) this.changeLocalIndexes(meta, name, false);
        if (heldRows && action.updateIndexes === undefined) this.invalidateGlobalIndexes(schema, tableName);
      } else if (action.action === 'EXCHANGE_PARTITION') {
        this.exchangePartition(schema, tableName, action);
      } else if (action.action === 'RENAME_PARTITION') {
        const { before, after } = this.partitions.renamePartition(this.requireTableMeta(schema, tableName), action.oldName, action.forExprs, action.newName);
        for (const index of this.storage.getIndexes(schema, tableName)) followRenamedPartition(index, before, after);
      } else if (action.action === 'MODIFY_PARTITION') {
        const meta = this.requireTableMeta(schema, tableName);
        const partition = this.partitions.partitionAt(meta, action.name, action.forExprs);
        if (action.space !== undefined) this.changeSpaceOf(() => tableSegments(this.storage, meta), partition, partition, { owner: schema, name: tableName, type: 'TABLE PARTITION', partition: partition.name }, action.space);
        if (action.localIndexes !== undefined) this.changeLocalIndexes(meta, partition.name, action.localIndexes === 'UNUSABLE');
      } else if (action.action === 'MOVE_PARTITION') {
        const meta = this.requireTableMeta(schema, tableName);
        const moved = this.partitions.movePartition(meta, action.name, action.forExprs, action.tablespace);
        if (!this.partitions.holdsRows(meta, schema, tableName, moved)) continue;
        this.changeLocalIndexes(meta, moved.name, action.updateIndexes !== 'all');
        if (action.updateIndexes === undefined) this.invalidateGlobalIndexes(schema, tableName);
      } else if (action.action === 'SPLIT_PARTITION') {
        this.splitPartition(this.requireTableMeta(schema, tableName), action);
      } else if (action.action === 'MERGE_PARTITIONS') {
        this.mergePartitions(this.requireTableMeta(schema, tableName), action);
      } else if (action.action === 'SHRINK_SPACE') {
        const shrunk = this.requireTableMeta(schema, tableName);
        if (action.table === true && shrunk.rowMovement !== true && (shrunk.segmentCreated === true || shrunk.rowCount > 0)) this.refuse(ORACLE_ERRORS.ORA_10636);
        if (action.table === true && action.compact !== true) this.storage.lowerHighWaterMark(schema, tableName);
      } else if (action.action === 'ADD_SUPPLEMENTAL_LOG_GROUP') {
        (this.catalog as OracleCatalog).addSupplementalLogGroup({
          owner: schema,
          logGroupName: action.logGroupName.toUpperCase(),
          tableName,
          always: action.always,
          columns: action.columns.map(c => c.toUpperCase()),
        });
      } else if (action.action === 'DROP_SUPPLEMENTAL_LOG_GROUP') {
        (this.catalog as OracleCatalog).dropSupplementalLogGroup(schema, action.logGroupName);
      } else if (action.action === 'ADD_SUPPLEMENTAL_LOG_DATA') {
        // Toggle on the instance-level supplemental log flags so
        // V\$DATABASE reflects it.
        const inst = this.instance;
        const supp = inst.supplementalLog;
        switch (action.mode) {
          case 'PRIMARY_KEY': inst.setSupplementalLog({ min: 'IMPLICIT', pk: true }); break;
          case 'UNIQUE':      inst.setSupplementalLog({ min: 'IMPLICIT', ui: true }); break;
          case 'FOREIGN_KEY': inst.setSupplementalLog({ min: 'IMPLICIT', fk: true }); break;
          case 'ALL':         inst.setSupplementalLog({ min: 'IMPLICIT', all: true, pk: supp.pk, ui: supp.ui, fk: supp.fk }); break;
        }
      } else if (action.action === 'ADD_CONSTRAINT') {
        this.addTableConstraint(schema, tableName, action.constraint);
        if (action.constraint.constraintType === 'PRIMARY_KEY') (this.catalog as OracleCatalog).invalidateDependentViewsOf(schema, tableName);
      } else if (action.action === 'DROP_CONSTRAINT') {
        const meta = this.requireTableMeta(schema, tableName);
        const target = meta.constraints.find(c => c.name === action.constraintName.toUpperCase());
        if (!target) this.refuse(ORACLE_ERRORS.ORA_02443);
        this.dropConstraintChecked(schema, tableName, target, action.cascade === true, action.indexAction);
      } else if (action.action === 'DROP_KEY') {
        const meta = this.requireTableMeta(schema, tableName);
        const wanted = action.columns?.map(c => c.toUpperCase()).join(',');
        const target = meta.constraints.find(c => action.key === 'PRIMARY' ? c.type === 'PRIMARY_KEY' : c.type === 'UNIQUE' && c.columns.join(',') === wanted);
        if (!target) this.refuse(action.key === 'PRIMARY' ? ORACLE_ERRORS.ORA_02441 : ORACLE_ERRORS.ORA_02442);
        this.dropConstraintChecked(schema, tableName, target, action.cascade === true, action.indexAction);
      } else if (action.action === 'RENAME_CONSTRAINT') {
        const meta = this.requireTableMeta(schema, tableName);
        const target = meta.constraints.find(c => c.name === action.oldName.toUpperCase());
        if (!target) this.refuse(ORACLE_ERRORS.ORA_23292);
        const renamed = action.newName.toUpperCase();
        if (constraintNameTaken(this.storage, schema, renamed)) this.refuse(ORACLE_ERRORS.ORA_02264);
        target.indexName ??= target.name;
        target.name = renamed;
        target.lastChange = hostNowDate();
      } else if (action.action === 'SET_CONSTRAINT_STATE') {
        const meta = this.requireTableMeta(schema, tableName);
        const target = action.key === undefined
          ? meta.constraints.find(c => c.name === (action.constraintName ?? '').toUpperCase())
          : meta.constraints.find(c => action.key?.kind === 'PRIMARY_KEY' ? c.type === 'PRIMARY_KEY' : c.type === 'UNIQUE' && c.columns.join(',') === (action.key as { columns: string[] }).columns.join(','));
        if (!target) {
          if (action.key?.kind === 'PRIMARY_KEY') this.refuse(action.enabled === false ? ORACLE_ERRORS.ORA_02433 : ORACLE_ERRORS.ORA_02432);
          if (action.key?.kind === 'UNIQUE') this.refuse(action.enabled === false ? ORACLE_ERRORS.ORA_02435 : ORACLE_ERRORS.ORA_02434, action.key.columns.join(','));
          if (action.enabled === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_25129, (action.constraintName ?? '').toUpperCase());
          throw oracleFailure(action.enabled === false ? ORACLE_ERRORS.ORA_02431 : ORACLE_ERRORS.ORA_02430, (action.constraintName ?? '').toUpperCase());
        }
        if (target.type === 'PRIMARY_KEY') (this.catalog as OracleCatalog).invalidateDependentViewsOf(schema, tableName);
        const enabled = action.enabled ?? target.enabled !== false;
        const validate = action.validate ?? (action.enabled === undefined ? target.validated !== false : action.enabled);
        const needsUniqueIndex = (target.type === 'PRIMARY_KEY' || target.type === 'UNIQUE') && target.deferrable !== true && target.enabled === false;
        if (enabled && needsUniqueIndex && this.storage.getIndexes(schema, tableName).some(index => index.unusable === true && index.name === (target.indexName ?? target.name))) this.refuse(ORACLE_ERRORS.ORA_14063);
        if (enabled ? (validate || needsUniqueIndex) && (target.enabled === false || target.validated === false) : action.validate === true && !isValidated(target)) {
          const probeMeta: TableMeta = { ...meta, constraints: [{ ...target, enabled: true }] };
          const label = `${schema}.${target.name}`;
          for (const row of this.storage.getRows(schema, tableName)) {
            try {
              this.constraints.validateConstraints(schema, tableName, probeMeta, row, row);
            } catch (e) {
              if (!(e instanceof OracleError)) throw e;
              throw this.validationFailure(target, label, e, target.type === 'PRIMARY_KEY' || target.type === 'UNIQUE' ? undefined : action.constraintName);
            }
          }
        }
        const wasEnabled = target.enabled !== false;
        if (!enabled && wasEnabled && (target.type === 'PRIMARY_KEY' || target.type === 'UNIQUE')) {
          const dependants = this.foreignKeysReferencing(schema, tableName, target).filter(({ constraint }) => constraint.enabled !== false);
          if (dependants.length > 0 && action.cascade !== true) throw oracleFailure(ORACLE_ERRORS.ORA_02297, schema, target.name);
          for (const { constraint } of dependants) { constraint.enabled = false; constraint.validated = false; }
        }
        if (enabled && !wasEnabled && target.type === 'FOREIGN_KEY') {
          const parent = this.storage.getTableMeta(schema, (target.refTable ?? '').toUpperCase().split('.').pop() ?? '');
          const key = parent?.constraints.find(c => (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE') && c.columns.join(',') === (target.refColumns && target.refColumns.length > 0 ? target.refColumns : parent.constraints.find(k => k.type === 'PRIMARY_KEY')?.columns ?? []).join(','));
          if (key !== undefined && key.enabled === false) this.refuse(ORACLE_ERRORS.ORA_02270);
        }
        if (enabled && !wasEnabled && (target.type === 'PRIMARY_KEY' || target.type === 'UNIQUE') && !this.storage.getIndexes(schema, tableName).some(i => i.name === (target.indexName ?? target.name))) this.requireRoom(schema, this.defaultTablespaceOf(schema), this.spaceQuota.indexBlocks(meta, target.columns));
        if (action.rely !== undefined) target.rely = action.rely;
        target.enabled = enabled;
        target.validated = enabled ? validate : action.validate === true;
        if (target.type === 'PRIMARY_KEY' || target.type === 'UNIQUE') {
          const backing = target.indexName ?? target.name;
          if (wasEnabled && !enabled) { if (target.indexReused !== true && target.deferrable !== true) this.storage.dropIndex(schema, backing); }
          else if (!wasEnabled && enabled && !this.storage.getIndexes(schema, tableName).some(i => i.name === backing)) {
            this.storage.createIndex(schema, { name: backing, tableName, columns: target.columns, unique: target.deferrable !== true, tablespace: this.defaultTablespaceOf(schema) });
            this.instance.statistics?.gatherIndexStats(schema, backing);
          }
        }
        if (action.initiallyDeferred !== undefined && target.deferrable === true) target.initiallyDeferred = action.initiallyDeferred;
        target.lastChange = hostNowDate();
      } else if (
        action.action === 'FLASHBACK_ARCHIVE' || action.action === 'NO_FLASHBACK_ARCHIVE'
        || action.action === 'INMEMORY' || action.action === 'NO_INMEMORY'
      ) {
        this.requireCommandHost().execAlterTableStorage(schema, tableName, action);
      }
    }

    return emptyResult(stmt.actions.length > 0 && stmt.actions.every(a => a.action === 'TRUNCATE_PARTITION' || a.action === 'TRUNCATE_SUBPARTITION') ? 'Table truncated.' : 'Table altered.');
  }

  /**
   * Add a table constraint via ALTER TABLE … ADD CONSTRAINT — used to be a
   * silent no-op (the constraint was parsed and dropped on the floor, so
   * it never enforced anything). Validates the existing rows before
   * enabling it and creates the PK/UNIQUE backing index.
   */
  private dropColumnChecked(schema: string, tableName: string, columnName: string, cascadeConstraints = false): void {
    const meta = this.requireTableMeta(schema, tableName);
    if (!meta.columns.some(c => c.name.toUpperCase() === columnName)) {
      throw new OracleError(904, `"${columnName}": invalid identifier`);
    }
    if (meta.columns.length === 1) throw new OracleError(12983, 'cannot drop all columns in a table');
    const affected = meta.constraints.filter(c => c.columns.some(column => column.toUpperCase() === columnName));
    if (!cascadeConstraints) {
      const referenced = affected.some(c => (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE') && this.foreignKeysReferencing(schema, tableName, c).length > 0);
      if (referenced) this.refuse(ORACLE_ERRORS.ORA_12992);
      if (affected.some(c => c.columns.length > 1)) this.refuse(ORACLE_ERRORS.ORA_12991);
    }
    for (const constraint of affected) this.dropConstraintChecked(schema, tableName, constraint, true);
    this.nestedTables.dropStorage(meta, columnName);
    this.catalog.dropColumnComment(schema, tableName, columnName);
    for (const index of this.storage.getIndexes(schema, tableName)) {
      const named = new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${columnName.replace(/[$]/g, '\\$')}(?![\\w$#\\uE000-\\uEFFF])`, 'i');
      const inExpression = (index.expressions ?? []).some(expression => expression !== null && named.test(expression.replace(/'(?:[^']|'')*'/g, "''")));
      if (inExpression || index.columns.some(column => column.toUpperCase() === columnName)) this.storage.dropIndex(indexOwnerOf(index, schema), index.name);
    }
    this.storage.dropColumn(schema, tableName, columnName);
  }

  private resolveForeignKey(
    schema: string, tableName: string, ownColumns: readonly HeldColumn[], ownConstraints: readonly ConstraintMeta[], fk: ConstraintMeta,
  ): void {
    const fail = (message: string): never => { throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, '')); };
    const parentName = fk.refTable ?? '';
    const parent = parentName === tableName
      ? { columns: ownColumns, constraints: ownConstraints }
      : constraintHolder(this.storage, schema, parentName);
    if (!parent) throw missingRelation();
    if (this.storage.getTableMeta(schema, parentName)?.temporary === true) throw this.positionedFailure(this.offsetOfWord(parentName, Math.max(0, this._lastSqlText.search(/\breferences\b/i))) ?? 0, ORACLE_ERRORS.ORA_14454);
    for (const column of fk.columns) {
      if (!ownColumns.some(own => own.name.toUpperCase() === column)) throw new OracleError(904, `"${column}": invalid identifier`);
    }
    const primary = parent.constraints.find(c => c.type === 'PRIMARY_KEY');
    const referenced = fk.refColumns ?? primary?.columns;
    if (referenced === undefined) fail(ORACLE_ERRORS.ORA_02268);
    const refColumns = referenced as string[];
    for (const column of refColumns) {
      if (!parent.columns.some(candidate => candidate.name.toUpperCase() === column)) throw new OracleError(904, `"${column}": invalid identifier`);
    }
    if (refColumns.length !== fk.columns.length) fail(ORACLE_ERRORS.ORA_02256);
    if (fk.enabled !== false && 'kind' in parent && parent.kind === 'VIEW') throw this.positionedFailure(0, ORACLE_ERRORS.ORA_02270);
    const family = (column: HeldColumn | undefined): string => {
      const base = column?.dataType.baseType ?? 'NULL';
      if (['INTEGER', 'SMALLINT', 'BIGINT', 'NUMERIC', 'DECIMAL', 'FLOAT', 'DOUBLE', 'REAL'].includes(base)) return 'NUMBER';
      if (base === 'CHAR' || base === 'VARCHAR') return 'CHARACTER';
      if (base === 'TIMESTAMP' || base === 'TIMESTAMP_TZ') return 'TIMESTAMP';
      return base;
    };
    fk.columns.forEach((column, index) => {
      const own = ownColumns.find(candidate => candidate.name.toUpperCase() === column);
      const target = parent.columns.find(candidate => candidate.name.toUpperCase() === refColumns[index]);
      if (family(own) !== family(target)) fail(ORACLE_ERRORS.ORA_02267);
    });
    const sameSet = (left: readonly string[], right: readonly string[]): boolean => left.length === right.length && left.every(column => right.includes(column));
    const parentKey = parent.constraints.find(c => (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE') && sameSet(c.columns, refColumns));
    if (parentKey === undefined) fail(ORACLE_ERRORS.ORA_02270);
    else if (fk.rely === true && parentKey.rely !== true && !('kind' in parent && parent.kind === 'VIEW')) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_25158);
    fk.refColumns = refColumns;
  }

  private columnTypeFamily(type: { name: string; baseType: string }): string {
    if (/^(?:NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE)$/.test(type.name)) return 'NUMBER';
    if (/^(?:VARCHAR2|CHAR|NVARCHAR2|NCHAR)$/.test(type.name)) return 'CHARACTER';
    if (/^(?:DATE|TIMESTAMP.*)$/.test(type.name)) return 'DATETIME';
    return type.name;
  }

  private assertColumnTypeChange(schema: string, tableName: string, meta: TableMeta, existing: StorageColMeta, changed: ColumnDataType, offset: number): void {
    const fail = (template: string): never => { throw this.positionedFailure(offset, template); };
    const before = existing.dataType;
    const familyChanged = this.columnTypeFamily(before) !== this.columnTypeFamily(changed);
    const columnName = existing.name.toUpperCase();
    if (this.functionalIndexReads(schema, tableName, columnName)) fail(ORACLE_ERRORS.ORA_30556);
    if (familyChanged && meta.constraints.some(c => c.type === 'CHECK' && c.columns.includes(existing.name))) fail(ORACLE_ERRORS.ORA_01463);
    const index = meta.columns.indexOf(existing);
    const values = this.storage.getRows(schema, tableName).map(row => row[index]).filter(value => value !== null && value !== undefined);
    if (values.length === 0) return;
    if (familyChanged) fail(ORACLE_ERRORS.ORA_01439);
    if (this.columnTypeFamily(changed) === 'CHARACTER') {
      const longest = largestOf(values.map(value => String(value).length), 0);
      if (changed.precision !== undefined && changed.precision < longest) fail(ORACLE_ERRORS.ORA_01441);
      return;
    }
    if (this.columnTypeFamily(changed) === 'NUMBER' && before.name === 'NUMBER') {
      const integerDigits = (type: ColumnDataType): number => type.name === 'FLOAT' ? 126 : type.precision === undefined ? Number.POSITIVE_INFINITY : type.precision - (type.scale ?? 0);
      const scale = (type: ColumnDataType): number => type.name === 'FLOAT' || type.precision === undefined ? Number.POSITIVE_INFINITY : type.scale ?? 0;
      if (integerDigits(changed) < integerDigits(before) || scale(changed) < scale(before)) fail(ORACLE_ERRORS.ORA_01440);
    }
  }

  private addColumnConstraints(schema: string, tableName: string, column: import('../engine/parser/ASTNode').ColumnDefinition, columnExisted = false): void {
    const added = column.name.toUpperCase();
    const before = [...this.requireTableMeta(schema, tableName).constraints];
    try {
      for (const { constraintType, refColumn, ...written } of column.constraints) {
        if (constraintType === 'NOT_NULL' || constraintType === 'NULL') continue;
        if (constraintType === 'CHECK' && written.checkExpr) this.requireOwnColumnOnly(this.requireTableMeta(schema, tableName).columns, added, written.checkExpr, written.position.offset);
        this.addTableConstraint(schema, tableName, {
          ...written, type: 'TableConstraint', constraintType: constraintType === 'REFERENCES' ? 'FOREIGN_KEY' : constraintType, columns: [added],
          ...(refColumn === undefined ? {} : { refColumns: [refColumn] }),
        });
      }
    } catch (error) {
      const meta = this.requireTableMeta(schema, tableName);
      for (const constraint of meta.constraints) {
        if (!before.includes(constraint) && constraint.indexName !== undefined && this.storage.getIndexes(schema, tableName).some(index => index.name === constraint.indexName)) this.storage.dropIndex(schema, constraint.indexName);
      }
      meta.constraints = columnExisted ? before : before.filter(constraint => !constraint.columns.includes(added));
      if (!columnExisted) this.storage.dropColumn(schema, tableName, added);
      throw error;
    }
  }

  private addTableConstraint(schema: string, tableName: string, tc: import('../engine/parser/ASTNode').TableConstraint): void {
    const meta = this.requireTableMeta(schema, tableName);
    const cname = (tc.constraintName
      || this.generatedConstraintName()).toUpperCase();
    if (tc.constraintType === 'PRIMARY_KEY' && meta.constraints.some(c => c.type === 'PRIMARY_KEY')) this.refuse(ORACLE_ERRORS.ORA_02260);
    const duplicateForeignKey = (candidate: ConstraintMeta): boolean => meta.constraints.some(c => c.type === 'FOREIGN_KEY' && candidate.type === 'FOREIGN_KEY' && c.refTable === candidate.refTable
      && c.columns.join(',') === candidate.columns.join(',') && (c.refColumns ?? []).join(',') === (candidate.refColumns ?? []).join(','));
    const refuseDuplicateForeignKey = (): never => {
      throw this.positionedFailure(Math.max(0, this._lastSqlText.search(/\bforeign\s+key\b/i)), ORACLE_ERRORS.ORA_02275);
    };
    if (tc.constraintType === 'FOREIGN_KEY' && duplicateForeignKey(this.constraintFromDefinition(tc, cname))) refuseDuplicateForeignKey();
    if (constraintNameTaken(this.storage, schema, cname)) this.refuse(ORACLE_ERRORS.ORA_02264);
    if (tc.constraintType === 'PRIMARY_KEY' || tc.constraintType === 'UNIQUE') this.rejectLobKey(meta.columns, tc.columns, Math.max(0, this._lastSqlText.search(/\b(?:primary\s+key|unique)\b/i)));
    const unknownKeyColumns = tc.constraintType === 'CHECK' ? [] : tc.columns.filter(column => this.findColumnIndex(meta, column) < 0);
    if (unknownKeyColumns.length > 0) {
      const named = unknownKeyColumns[unknownKeyColumns.length - 1].toUpperCase();
      const offset = this.offsetOfWord(named, Math.max(0, this._lastSqlText.search(/\b(?:primary\s+key|unique|foreign\s+key)\b/i)));
      throw offset === null ? oracleFailure(ORACLE_ERRORS.ORA_00904, named) : this.positionedFailure(offset, ORACLE_ERRORS.ORA_00904, named);
    }
    if ((tc.constraintType === 'PRIMARY_KEY' || tc.constraintType === 'UNIQUE') && meta.constraints.some(c => (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE')
      && c.columns.length === tc.columns.length && tc.columns.every(column => c.columns.includes(column.toUpperCase())))) this.refuse(ORACLE_ERRORS.ORA_02261);
    const newC = this.constraintFromDefinition(tc, cname);
    if (newC.type === 'CHECK' && tc.checkExpr) this.requireCheckColumns(meta.columns, tc.checkExpr);
    if (newC.type === 'FOREIGN_KEY' && meta.temporary === true) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_14455);
    if (newC.type === 'FOREIGN_KEY') {
      this.resolveForeignKey(schema, tableName, meta.columns, meta.constraints, newC);
      if (duplicateForeignKey(newC)) refuseDuplicateForeignKey();
    }
    // Real Oracle validates current data before enabling the constraint
    // (ORA-02437 / ORA-00001 / ORA-02298 / ORA-02293).
    const probeMeta: TableMeta = { ...meta, constraints: [forbidsChanges(newC) ? { ...newC, enabled: true } : newC] };
    const mustValidate = newC.type === 'PRIMARY_KEY' || newC.type === 'UNIQUE' || isValidated(newC);
    for (const row of mustValidate ? this.storage.getRows(schema, tableName) : []) {
      try {
        this.constraints.validateConstraints(schema, tableName, probeMeta, row, row);
      } catch (error) {
        if (error instanceof OracleError && (CONSTRAINT_VIOLATION_CODES.has(error.code) || error.code === 'ORA-01407')) throw this.validationFailure(newC, `${schema}.${tc.constraintName === undefined && (newC.type === 'CHECK' || newC.type === 'FOREIGN_KEY') ? '' : newC.name}`, error, tc.constraintName);
        if (error instanceof OracleError && !CONSTRAINT_VIOLATION_CODES.has(error.code)) {
          throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_00604), `${oracleError(ORACLE_ERRORS.ORA_00604, '1').replace(/^ORA-\d+: /, '')}\n${error.message.startsWith('ORA-') ? error.message : `${error.code}: ${error.message}`}`);
        }
        throw error;
      }
    }
    if (newC.type === 'PRIMARY_KEY' || newC.type === 'UNIQUE') {
      if (tc.usingIndex?.local) this.requireLocalKey(meta, newC.columns, newC.deferrable !== true);
      const reusable = tc.usingIndex === undefined
        ? this.storage.getIndexes(schema, tableName).find(index => !index.expressions?.some(Boolean) && index.columns.join(',') === newC.columns.join(','))
        : undefined;
      if (reusable === undefined && newC.enabled !== false && tc.usingIndex?.name === undefined) this.requireRoom(schema, tc.usingIndex?.tablespace ?? this.defaultTablespaceOf(schema), this.spaceQuota.indexBlocks(meta, newC.columns));
      meta.constraints.push(newC);
      if (reusable !== undefined) {
        newC.indexName = reusable.name;
        newC.indexOwner = reusable.owner;
        newC.indexReused = true;
      } else {
        this.createConstraintIndex(schema, tableName, newC, tc.usingIndex, this.defaultTablespaceOf(schema), true);
      }
    } else meta.constraints.push(newC);
  }

  private validationFailure(constraint: ConstraintMeta, label: string, error: OracleError, writtenName?: string): OracleError {
    const clause = Math.max(0, this._lastSqlText.search(/\bconstraint\b/i));
    const offset = writtenName === undefined ? 0 : this.offsetOfWord(writtenName, clause + 'constraint'.length) ?? 0;
    if (error.code === 'ORA-02290') return this.positionedFailure(offset, ORACLE_ERRORS.ORA_02293, label);
    if (error.code === 'ORA-00001' && constraint.type === 'PRIMARY_KEY') return this.positionedFailure(offset, ORACLE_ERRORS.ORA_02437, label);
    if (error.code === 'ORA-00001') return this.positionedFailure(offset, ORACLE_ERRORS.ORA_02299, label);
    if (error.code === 'ORA-02291') return this.positionedFailure(offset, ORACLE_ERRORS.ORA_02298, label);
    if ((error.code === 'ORA-01400' || error.code === 'ORA-01407') && constraint.type === 'PRIMARY_KEY') return this.positionedFailure(offset, ORACLE_ERRORS.ORA_01449);
    if (error.code === 'ORA-01400' || error.code === 'ORA-01407') return this.positionedFailure(offset, ORACLE_ERRORS.ORA_02296, label);
    return error;
  }

  private requireCheckColumns(columns: StorageColMeta[], condition: Expression): void {
    if (/"type":"(?:SubqueryExpr|SelectStatement)"/.test(JSON.stringify(condition))) this.refuse(ORACLE_ERRORS.ORA_02251);
    everyNode(condition, node => {
      if (node.type === 'FunctionCall' && MULTISET_FUNCTIONS.has(node.name.toUpperCase())) throw this.positionedFailure(node.position.offset, ORACLE_ERRORS.ORA_22958);
      if (node.type === 'Identifier' && node.table === undefined && node.name.toUpperCase() === 'ROWID') throw this.positionedFailure(node.position.offset, ORACLE_ERRORS.ORA_02436);
    });
    try {
      this.evaluateCondition3VL(condition, new Array(columns.length).fill(null), columns);
    } catch (error) {
      if (error instanceof OracleError && error.code === 'ORA-00904') throw error;
    }
    this.assertCheckCondition(columns, condition);
  }

  private assertCheckCondition(columns: StorageColMeta[], condition: Expression): void {
    new CheckConditionRules({
      isAggregate: call => this.exprHasAggregate({ ...call, args: [] }),
      typeOf: expr => this.typeOfExpression(expr, columns),
      assertImplicitDate: text => {
        try {
          this.implicitDate(text);
        } catch (error) {
          throw error instanceof OracleError ? this.positionedFailure(0, error.message) : error;
        }
      },
    }).assert(condition);
  }

  private requireOwnColumnOnly(columns: StorageColMeta[], own: string, condition: Expression, writtenAt: number): void {
    const alone = columns.filter(column => column.name.toUpperCase() === own);
    try {
      this.evaluateCondition3VL(condition, new Array(alone.length).fill(null), alone);
    } catch (error) {
      if (error instanceof OracleError && error.code === 'ORA-00904') {
        const after = (this.writtenCheckSpan(writtenAt)?.close ?? -1) + 1;
        throw this.positionedFailure(after + /^\s*/.exec(this._lastSqlText.slice(after))![0].length, ORACLE_ERRORS.ORA_02438);
      }
    }
    this.assertCheckCondition(columns, condition);
  }

  private constraintStateOf(c: { enabled?: boolean; validated?: boolean; rely?: boolean; deferrable?: boolean; initiallyDeferred?: boolean; constraintName?: string }): Partial<ConstraintMeta> {
    const enabled = c.enabled ?? true;
    return { enabled, validated: c.validated ?? enabled, deferrable: c.deferrable || c.initiallyDeferred || undefined, initiallyDeferred: c.initiallyDeferred, generated: c.constraintName === undefined, ...(c.rely ? { rely: true } : {}) };
  }

  private constraintFromDefinition(tc: import('../engine/parser/ASTNode').TableConstraint, name: string): ConstraintMeta {
    return {
      name,
      type: tc.constraintType,
      columns: tc.constraintType === 'CHECK' && tc.checkExpr ? columnsReferencedBy(tc.checkExpr) : tc.columns.map(c => c.toUpperCase()),
      refTable: tc.refTable?.toUpperCase().split('.').pop(),
      refColumns: tc.refColumns?.map(c => c.toUpperCase()),
      onDelete: tc.onDelete,
      checkExpression: tc.checkExpr ? this.writtenCheck(tc.position.offset) ?? this.serializeExpr(tc.checkExpr) : undefined,
      ...this.constraintStateOf(tc),
    };
  }

  private rejectRepeatedConstraints(tableName: string, constraints: readonly ConstraintMeta[]): void {
    const keyOf = (c: ConstraintMeta): string => (c.type === 'FOREIGN_KEY'
      ? `${c.refTable}(${(c.refColumns ?? []).join(',')}):${c.columns.join(',')}`
      : [...c.columns].sort().join(','));
    const repeatedAt = (group: readonly ConstraintMeta[]): number => {
      const last = group.findIndex((c, position) => group.findIndex(other => keyOf(other) === keyOf(c)) < position);
      return last;
    };
    const offsetOfOccurrence = (pattern: RegExp, occurrence: number): number => [...this._lastSqlText.matchAll(pattern)][occurrence]?.index ?? 0;
    const keys = constraints.filter(c => c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE');
    const repeatedKey = repeatedAt(keys);
    if (repeatedKey >= 0) {
      const uniques = keys.filter(c => c.type === 'UNIQUE');
      const blamed = uniques.filter(c => keyOf(c) === keyOf(keys[repeatedKey])).pop()!;
      throw this.positionedFailure(offsetOfOccurrence(/\bunique\b/gi, uniques.indexOf(blamed)), ORACLE_ERRORS.ORA_02261);
    }
    const references = constraints.filter(c => c.type === 'FOREIGN_KEY' && c.refTable !== tableName);
    const repeatedReference = repeatedAt(references);
    if (repeatedReference >= 0) throw this.positionedFailure(offsetOfOccurrence(/\bforeign\s+key\b/gi, repeatedReference), ORACLE_ERRORS.ORA_02274);
  }

  private requireLocalKey(table: TableMeta, columns: readonly string[], unique: boolean): void {
    if (!table.partitioning) throw oracleFailure(ORACLE_ERRORS.ORA_14016);
    const key = columns.map(column => column.toUpperCase());
    if (unique && !table.partitioning.columns.every(column => key.includes(column.toUpperCase()))) throw oracleFailure(ORACLE_ERRORS.ORA_14039);
  }

  private createConstraintIndex(
    schema: string, tableName: string, constraint: ConstraintMeta,
    clause: import('../engine/parser/ASTNode').ConstraintIndexClause | undefined, defaultTablespace: string | undefined, gatherStatistics = false,
  ): void {
    if (clause?.create) {
      this.executeCreateIndex({ ...clause.create, schema: clause.create.schema ?? schema, tableSchema: clause.create.tableSchema ?? schema, table: clause.create.table || tableName });
      constraint.indexName = clause.create.name.toUpperCase();
      return;
    }
    if (clause?.name) {
      constraint.indexName = clause.name.toUpperCase();
      return;
    }
    if (constraint.enabled === false || this.storage.getIndexes(schema).some(i => i.name === constraint.name)) return;
    const organised = constraint.type === 'PRIMARY_KEY' && this.storage.getTableMeta(schema, tableName)?.organizationIndex === true;
    const indexName = organised && constraint.generated !== false ? `SYS_IOT_TOP_${10000 + this.instance.nextSysConstraintId()}` : constraint.name;
    this.storage.createIndex(schema, {
      name: indexName, tableName, columns: constraint.columns, unique: constraint.deferrable !== true,
      tablespace: clause?.tablespace?.toUpperCase() ?? defaultTablespace,
      ...(organised ? { iotTop: true } : {}),
      ...(clause?.local ? { local: true } : {}),
    });
    if (gatherStatistics) this.instance.statistics?.gatherIndexStats(schema, indexName);
    if (organised && /^SYS_C\d+$/.test(constraint.name)) constraint.name = indexName;
    constraint.indexName = indexName;
  }

  private sampleRows(rows: StorageRow[], sample: NonNullable<import('../engine/parser/ASTNode').TableRef['sample']>): StorageRow[] {
    if (!(sample.percent >= 0.000001 && sample.percent < 100)) {
      throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_30562), oracleError(ORACLE_ERRORS.ORA_30562).replace(/^ORA-\d+: /, ''));
    }
    let state = (sample.seed ?? Math.floor(Math.random() * 4294967296)) >>> 0;
    const next = (): number => {
      state = (state + 0x6D2B79F5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return rows.filter(() => next() * 100 < sample.percent);
  }

  private requireUsableUniqueIndexes(schema: string, tableName: string, changedColumns: readonly string[] | null = null): void {
    const unusable = this.storage.getIndexes(schema, tableName).find(index => index.unique && index.unusable === true
      && (changedColumns === null || index.columns.some(column => changedColumns.includes(column.toUpperCase()))));
    if (unusable) throw oracleFailure(ORACLE_ERRORS.ORA_01502, indexOwnerOf(unusable, schema), unusable.name);
  }

  private invalidateGlobalIndexes(schema: string, tableName: string): void {
    for (const index of this.storage.getIndexes(schema, tableName)) if (!index.local) index.unusable = true;
  }

  private defaultTablespaceOf(schema: string): string {
    return this.catalog.getUser(schema)?.defaultTablespace ?? 'USERS';
  }

  private sessionParameterValue(name: string): string | undefined {
    return (this.context.session as { nls?: NlsSettings } | undefined)?.nls?.typedOverrides().get(name);
  }

  private requireLiteralZone(literal: LiteralExpr): void {
    const zone = /\s([+-]\d{1,2}:\d{2})$/.exec(String(literal.value))?.[1];
    if (zone === undefined) return;
    try {
      parseNamedTimeZone(zone);
    } catch (error) {
      if (error instanceof OracleError) throw this.positionedFailure(this._lastSqlText.indexOf("'", literal.position.offset), error.message);
      throw error;
    }
  }

  private recyclesDroppedTables(tablespace: string | undefined): boolean {
    if (String(this.sessionParameterValue('recyclebin') ?? this.instance.getParameter('recyclebin') ?? 'ON').toUpperCase() === 'OFF') return false;
    return !['SYSTEM', 'SYSAUX'].includes((tablespace ?? 'USERS').toUpperCase());
  }

  private requireTablespace(name: string | undefined, at?: number): void {
    const target = name?.toUpperCase();
    if (target && !this.storage.tablespaceExists(target)) throw oracleFailureAt(at, ORACLE_ERRORS.ORA_00959, target);
  }

  private dictionaryText(columns: StorageColMeta[]): DictionaryText {
    return new DictionaryText({
      ownerOf: call => this.storedFunctionNamed(call)?.owner,
      dateFormat: (this.context.session as { nlsDateFormat?: string } | undefined)?.nlsDateFormat ?? 'DD-MON-RR',
      isNumber: expr => /^(?:NUMBER|FLOAT|INTEGER)$/i.test(this.typeOfExpression(expr, columns).name),
    });
  }

  private functionalIndexReads(schema: string, tableName: string, columnName: string): boolean {
    const named = new RegExp(`(?<![A-Z0-9_$#])${columnName.replace(/[$#]/g, '\\$&')}(?![A-Z0-9_$#])`);
    return this.storage.getIndexes(schema, tableName).some(index => index.columns.some((column, position) => {
      const expression = index.expressions?.[position];
      return expression != null ? named.test(expression) : column.toUpperCase() === columnName && index.descending?.[position] === true;
    }));
  }

  private assertAddedVirtualColumns(added: readonly import('../engine/parser/ASTNode').ColumnDefinition[], meta: TableMeta): void {
    const columns = [...meta.columns];
    for (const { name, dataType, virtual } of added) {
      const checked = virtual === undefined ? undefined : this.virtualColumn(virtual, columns);
      columns.push({
        name: name.toUpperCase(), ordinalPosition: columns.length, virtual: checked,
        dataType: dataType.name === '' ? parseOracleType('NUMBER') : parseOracleType(dataType.name, dataType.precision, dataType.scale, dataType.lengthUnit),
      });
    }
  }

  private virtualColumn(virtual: VirtualColumn, columns: StorageColMeta[], itself?: StorageColMeta): VirtualColumn {
    this.requirePlainRowExpression(virtual.expr, columns, ORACLE_ERRORS.ORA_54002);
    const text = this.dictionaryText(columns).of(virtual.expr) ?? virtual.text;
    const compared = sameWhateverTheOrder(text);
    const repeated = columns.slice(0, itself === undefined ? columns.length : columns.indexOf(itself)).some(other => other.virtual !== undefined && sameWhateverTheOrder(other.virtual.text) === compared);
    if (repeated) throw this.positionedFailure(comparedOffset(virtual.expr), ORACLE_ERRORS.ORA_54015);
    return { expr: virtual.expr, text };
  }

  private storedFunctionNamed(call: FunctionCallExpr): { owner: string; deterministic: boolean } | undefined {
    const owner = (call.schema ?? this.context.currentSchema).toUpperCase();
    const unit = (this.catalog as OracleCatalog).getStoredUnits().find(({ type, schema, name }) => type === 'FUNCTION' && schema === owner && name.toUpperCase() === call.name.toUpperCase());
    return unit === undefined ? undefined : { owner, deterministic: unit.deterministic === true };
  }

  private cataloguedCondition(text: string, columns: StorageColMeta[]): string {
    const condition = conditionWrittenAs(text);
    return (condition === null ? null : this.dictionaryText(columns).ofCondition(condition)) ?? text;
  }

  private requirePlainRowExpression(expr: Expression, columns: StorageColMeta[], impure: string): void {
    const refuse = (offset: number, template: string, ...values: string[]): never => { throw oracleFailureAt(offset, template, ...values); };
    everyNode(expr, node => {
      if (node.type === 'SubqueryExpr') refuse(expr.position.offset, ORACLE_ERRORS.ORA_54016);
      if (node.type === 'Identifier' && node.table !== undefined) throw oracleFailureAt(node.position.offset, ORACLE_ERRORS.ORA_00904, `${node.table}"."${node.name}`.toUpperCase());
      if (node.type === 'Identifier' && /^(?:ROWNUM|LEVEL)$/i.test(node.name)) refuse(node.position.offset, ORACLE_ERRORS.ORA_00976);
      if (node.type === 'Identifier' && /^ROWID$/i.test(node.name)) refuse(node.position.offset, ORACLE_ERRORS.ORA_00904_UNNAMED);
      if (node.type === 'FunctionCall' && this.exprHasAggregate(node)) refuse(node.position.offset, ORACLE_ERRORS.ORA_00934);
      if (node.type === 'FunctionCall' && node.name.toUpperCase() === 'LNNVL') refuse(node.position.offset, ORACLE_ERRORS.ORA_02070, '', 'LNNVL');
      if (node.type === 'FunctionCall' && this.storedFunctionNamed(node)?.deterministic === false) refuse(node.position.offset, ORACLE_ERRORS.ORA_30553);
    });
    everyNode(expr, node => {
      if (node.type !== 'FunctionCall' || node.schema !== undefined || node.name.toUpperCase() === 'TRIM') return;
      try {
        checkFunctionArity(node.name.toUpperCase(), node.args.length);
      } catch (failure) {
        throw failure instanceof OracleError ? this.positionedFailure(node.position.offset, failure.message) : failure;
      }
    });
    this.rejectBindIn(expr);
    const offset = impureOffset(expr);
    if (offset !== null) refuse(offset, impure);
    this.assertIdentifiersResolve([expr], columns);
  }

  private indexedExpressions(stmt: CreateIndexStatement, table: TableMeta): (string | null)[] {
    const text = this.dictionaryText(table.columns);
    const seen = new Set<string>();
    const known = this.storage.getIndexes(table.schema, table.name).flatMap(index => index.expressions ?? []).filter(expression => expression !== null) as string[];
    return stmt.columns.map(({ expr, expression }) => {
      if (expr === undefined || expression === undefined) return null;
      this.requirePlainRowExpression(expr, table.columns, ORACLE_ERRORS.ORA_01743);
      const written = text.of(expr) ?? (expression as string);
      const compared = sameWhateverTheOrder(written);
      const catalogued = known.find(other => sameWhateverTheOrder(other) === compared) ?? written;
      if (table.columns.some(column => column.virtual !== undefined && sameWhateverTheOrder(column.virtual.text) === compared)) throw this.positionedFailure(lastOperandOffset(expr), ORACLE_ERRORS.ORA_54018);
      if (seen.has(compared)) throw this.positionedFailure(lastOperandOffset(expr), ORACLE_ERRORS.ORA_54015);
      seen.add(compared);
      return catalogued;
    });
  }

  private refuseIndexedTwice(created: IndexMeta, siblings: IndexMeta[], table: TableMeta, stmt: CreateIndexStatement): void {
    try {
      assertColumnListAvailable(created, siblings);
    } catch (failure) {
      const first = stmt.columns[0].expr;
      throw failure instanceof OracleError && first !== undefined ? this.positionedFailure(comparedOffset(first), ORACLE_ERRORS.ORA_01408) : failure;
    }
  }

  private requireComputableKeys(stmt: CreateIndexStatement, table: TableMeta, unique: boolean): void {
    const seen = new Set<string>();
    const computed = stmt.columns.filter(column => column.expression !== undefined);
    for (const row of this.storage.getRows(table.schema, table.name)) {
      const key = stmt.columns.map(({ expr, expression, name }) => (expr === undefined || expression === undefined ? row[table.columns.findIndex(column => column.name.toUpperCase() === name.toUpperCase())] : this.computedKey(expr, row, table.columns)) ?? null);
      if (!unique || key.every(value => value === null)) continue;
      const text = JSON.stringify(key);
      if (seen.has(text)) throw this.positionedFailure(lastOperandOffset(computed[computed.length - 1].expr as Expression), ORACLE_ERRORS.ORA_01452);
      seen.add(text);
    }
  }

  private computedKey(expr: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue {
    try {
      return this.evaluateExpression(expr, row, columns) as CellValue;
    } catch (failure) {
      if (!(failure instanceof OracleError) || failure.position !== undefined) throw failure;
      if (failure.code === 'ORA-01722') throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_01722);
      throw failure;
    }
  }

  private rootedAt(columns: readonly StorageColMeta[], node: unknown): unknown {
    if (node === null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(item => this.rootedAt(columns, item));
    const { type, schema, table, name, position } = node as IdentifierExpr;
    const [head, ...path] = type === 'Identifier' ? [schema, table, name].filter((part): part is string => part !== undefined).map(part => part.toUpperCase()) : [];
    const holder = path.length === 0 ? undefined : columns.find(column => column.name === head);
    if (holder !== undefined && this.userTypeOfColumn(holder)?.form === 'object') {
      return path.reduce<Expression>((expr, attribute) => ({ type: 'AttributeExpr', position, expr, attribute }), { type: 'Identifier', position, name: head! });
    }
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, key === 'position' ? value : this.rootedAt(columns, value)]));
  }

  private executeCreateIndex(written: CreateIndexStatement): ResultSet {
    if (written.cluster !== undefined) return this.clusters.createIndex(written, written.cluster);
    const indexed = this.instance.types.getObjectTypes().some(type => !type.predefined) ? this.resolveTableTarget(written.tableSchema, written.table) : undefined;
    const objectColumns = indexed === undefined ? [] : this.storage.getTableMeta(indexed.schema, indexed.name)?.columns.filter(column => this.userTypeOfColumn(column)?.form === 'object') ?? [];
    const stmt = objectColumns.length === 0 ? written : { ...written, columns: this.rootedAt(objectColumns, written.columns) as CreateIndexStatement['columns'] };
    this.requireTablespace(stmt.tablespace);
    const indexSchema = this.resolveSchema(stmt.schema);
    const { schema, name: tableName } = this.resolveNamedTable(stmt.tableSchema, stmt.table);
    const indexName = stmt.name.toUpperCase();
    if (this.storage.viewExists(schema, tableName)) throw this.positionedFailure(this.offsetOfWord(stmt.table, this._lastSqlText.search(/\bon\b/i)) ?? 0, ORACLE_ERRORS.ORA_01702);
    if (!this.storage.tableExists(schema, tableName)) {
      throw missingRelation();
    }
    this.privileges.requireIndexCreation(indexSchema, schema, tableName);
    const meta = this.storage.getTableMeta(schema, tableName)!;
    this.refuseOnExternal(meta, this.offsetOfWord(tableName, this._lastSqlText.search(/\bon\b/i)) ?? 0);
    if (isPrivateTable(meta)) this.refuse(ORACLE_ERRORS.ORA_14451);
    if (meta.temporary === true && this.sessionTables.isUsing(meta)) this.refuse(ORACLE_ERRORS.ORA_14452);
    const tableCols = new Set(meta.columns.map(c => c.name.toUpperCase()));
    for (const c of stmt.columns) {
      if (!c.expression && !tableCols.has(c.name.toUpperCase())) {
        if (c.expr !== undefined) this.requirePlainRowExpression(c.expr, meta.columns, ORACLE_ERRORS.ORA_01743);
        throw new OracleError(904, `"${c.name.toUpperCase()}": invalid identifier`);
      }
    }
    const listStart = Math.max(0, this._lastSqlText.search(/\bon\s+[\w$#".]+\s*\(/i));
    for (const c of stmt.columns) {
      const keyColumn = meta.columns.find(column => column.name.toUpperCase() === c.name.toUpperCase());
      const isXmlKey = keyColumn?.dataType.baseType === 'XMLTYPE';
      const user = keyColumn === undefined ? undefined : findUserType(this.instance.types, String(keyColumn.dataType.name), schema);
      if (!c.expression && user !== undefined) {
        const kind = user.form === 'object' ? 'ADT' : user.type.collType === 'TABLE' ? 'NAMED TABLE TYPE' : 'NAMED ARRAY TYPE';
        throw this.positionedFailure(this.offsetOfWord(c.name, this._lastSqlText.indexOf('(', listStart)) ?? 0, ORACLE_ERRORS.ORA_02327, kind);
      }
      if (!c.expression && (isXmlKey || this.lobTypeName(keyColumn) !== null)) {
        throw this.positionedFailure(this.offsetOfWord(c.name, this._lastSqlText.indexOf('(', listStart)) ?? 0, ORACLE_ERRORS.ORA_02327, isXmlKey ? 'ADT' : 'LOB');
      }
    }
    for (const c of stmt.columns) {
      if (!c.expression && meta.columns.find(column => column.name.toUpperCase() === c.name.toUpperCase())?.encryption?.salt === true) {
        throw this.positionedFailure(this.offsetOfWord(c.name, this._lastSqlText.indexOf('(', listStart)) ?? 0, ORACLE_ERRORS.ORA_28338);
      }
    }
    const plainColumns = stmt.columns.filter(c => !c.expression).map(c => c.name.toUpperCase());
    if (new Set(plainColumns).size !== plainColumns.length) this.refuse(ORACLE_ERRORS.ORA_00957);
    const expressions = this.indexedExpressions(stmt, meta);
    const hasExpressions = expressions.some(e => e !== null);
    const home = stmt.tablespace?.toUpperCase() ?? (meta.temporary === true || stmt.local ? undefined : this.defaultTablespaceOf(indexSchema));
    const created: IndexMeta = {
      tableSchema: schema,
      name: indexName,
      tableName,
      columns: stmt.columns.map((c, position) => expressions[position] ?? c.name.toUpperCase()),
      unique: !!stmt.unique,
      bitmap: stmt.bitmap,
      local: stmt.local,
      ...(hasExpressions ? { expressions } : {}),
      ...(stmt.columns.some(c => c.direction === 'DESC') ? { descending: stmt.columns.map(c => c.direction === 'DESC') } : {}),
      ...(stmt.visible === false ? { visible: false } : {}),
      ...(stmt.reverse ? { reverse: true } : {}),
      ...(home !== undefined ? { tablespace: home } : {}),
      ...(stmt.physical ? this.indexPhysical(stmt.physical) : {}),
    };
    const prefix = resolveCompressPrefix(stmt.compress, created.columns.length, created.unique);
    if (prefix !== undefined) created.compressPrefix = prefix;
    const siblings = this.storage.getIndexes(schema, tableName);
    this.refuseIndexedTwice(created, siblings, meta, stmt);
    if (this.storage.getIndexes(indexSchema).some(i => i.name === indexName)) throw new OracleError(955, 'name is already used by an existing object');
    if (hasExpressions) this.requireComputableKeys(stmt, meta, stmt.unique === true);
    if (stmt.unique && !hasExpressions) {
      // ORA-01452: a unique index cannot be built over duplicate keys.
      // Entirely-NULL keys are not indexed by Oracle, so they never collide.
      const colIdx = stmt.columns.map(c =>
        meta.columns.findIndex(mc => mc.name.toUpperCase() === c.name.toUpperCase()));
      const seen = new Set<string>();
      for (const row of this.storage.getRows(schema, tableName)) {
        const values = colIdx.map(i => row[i] ?? null);
        if (values.every(v => v === null)) continue;
        const key = JSON.stringify(values);
        if (seen.has(key)) {
          throw oracleFailure(ORACLE_ERRORS.ORA_01452);
        }
        seen.add(key);
      }
    }
    if (stmt.local) this.requireLocalKey(meta, stmt.columns.map(column => column.name), stmt.unique === true);
    this.requireRoom(indexSchema, created.tablespace ?? this.storage.tablespaceOf(meta), this.spaceQuota.indexBlocks(meta, created.columns), stmt.table);
    this.storage.createIndex(indexSchema, created);
    this.instance.statistics?.gatherIndexStats(indexSchema, indexName);
    this.invalidateCursorsOn(meta.schema, meta.name);
    return emptyResult('Index created.');
  }

  private executeDropIndex(stmt: DropIndexStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const indexName = stmt.name.toUpperCase();
    if (!this.storage.getIndexes(schema).some(i => i.name === indexName)) {
      throw oracleFailure(ORACLE_ERRORS.ORA_01418);
    }
    this.privileges.requireIndexOperation(schema, 'DROP ANY INDEX');
    const enforcing = this.storage.getAllTables().some(table => table.constraints.some(constraint => (constraint.type === 'PRIMARY_KEY' || constraint.type === 'UNIQUE') && (constraint.indexOwner ?? table.schema) === schema && (constraint.indexName ?? constraint.name) === indexName));
    if (enforcing) throw oracleFailure(ORACLE_ERRORS.ORA_02429);
    const dropped = this.storage.getIndexes(schema).find(index => index.name === indexName);
    if (dropped) {
      const indexed = this.storage.getTableMeta(indexedTableSchemaOf(dropped, schema), dropped.tableName);
      if (indexed?.temporary === true && this.sessionTables.isUsing(indexed)) this.refuse(ORACLE_ERRORS.ORA_14452);
      this.invalidateCursorsOn(indexedTableSchemaOf(dropped, schema), dropped.tableName);
    }
    this.storage.dropIndex(schema, indexName);
    return emptyResult('Index dropped.');
  }

  requireObjectChange(schema: string, name: string, anyPrivilege: string): void {
    if (!this.privileges.mayChangeObject(schema, name, anyPrivilege)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_01031);
  }

  private requireVisibleObjectChange(object: { schema: string; name: string; seen?: boolean }, anyPrivilege: string, hidden: string, offset: number, objectPrivilege?: string): void {
    const { schema, name } = object;
    if (this.privileges.mayChangeObject(schema, name, anyPrivilege, objectPrivilege)) return;
    throw oracleFailureAt(offset, object.seen ?? this.privileges.seesObject(schema, name) ? ORACLE_ERRORS.ORA_01031 : hidden);
  }

  requireCreatePrivilege(schema: string, ownPrivilege: string, anyPrivilege: string): void {
    this.privileges.requireCreatePrivilege(schema, ownPrivilege, anyPrivilege);
  }

  schemaObjectNameUsed(schema: string, name: string): boolean {
    return this.storage.tableExists(schema, name)
      || this.storage.viewExists(schema, name)
      || this.storage.sequenceExists(schema, name)
      || this.storage.getSynonym(schema, name) !== undefined
      || this.commandHost?.namesStoredUnit(schema, name) === true;
  }

  private executeCreateSequence(stmt: CreateSequenceStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    this.privileges.requireCreatePrivilege(schema, 'CREATE SEQUENCE', 'CREATE ANY SEQUENCE');
    refusePrivatePrefix(this.instance, stmt.name);
    if (this.schemaObjectNameUsed(schema, stmt.name.toUpperCase())) throw new OracleError(955, 'name is already used by an existing object');
    if (stmt.conflictingOrderAt !== undefined) throw this.positionedFailure(stmt.conflictingOrderAt, ORACLE_ERRORS.ORA_02282);
    this.storage.createSequence(schema, createSequenceMeta(stmt.name, stmt));
    return emptyResult('Sequence created.');
  }

  private executeDropSequence(stmt: DropSequenceStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    if (!this.storage.sequenceExists(schema, name)) {
      throw new OracleError(2289, 'sequence does not exist');
    }
    this.requireVisibleObjectChange({ schema, name }, 'DROP ANY SEQUENCE', ORACLE_ERRORS.ORA_02289, this.offsetOfWord(stmt.name, 0) ?? 0);
    (this.catalog as OracleCatalog).invalidateDependentsOf(schema, name);
    this.storage.dropSequence(schema, name);
    (this.catalog as OracleCatalog).forgetObjectPrivileges(schema, name);
    return emptyResult('Sequence dropped.');
  }

  // ── View DDL ─────────────────────────────────────────────────────

  private freezeViewStar(stmt: CreateViewStatement, described: ResultSet | undefined): { query: SelectStatement; text: string } | null {
    const items = stmt.query.columns;
    const starAt = items.findIndex(item => item.expr.type === 'Star');
    if (described === undefined || starAt < 0 || items.filter(item => item.expr.type === 'Star').length !== 1 || (stmt.query.from?.length ?? 0) !== 1 || (stmt.query.joins?.length ?? 0) > 0 || stmt.query.setOp !== undefined) return null;
    const star = items[starAt].expr as { table?: string; position: SelectItem['position'] };
    const width = described.columns.length - (items.length - 1);
    if (width < 1) return null;
    const names = described.columns.slice(starAt, starAt + width).map(column => column.name);
    const qualifier = star.table;
    const expanded = names.map(name => ({ type: 'SelectItem', position: star.position, expr: { type: 'Identifier', position: star.position, name, ...(qualifier === undefined ? {} : { table: qualifier }) } } as SelectItem));
    const text = names.map(name => `${qualifier === undefined ? '' : `"${qualifier.toUpperCase()}".`}"${name}"`).join(',');
    return { query: { ...stmt.query, columns: [...items.slice(0, starAt), ...expanded, ...items.slice(starAt + 1)] }, text };
  }

  private requireNamedViewColumns(stmt: CreateViewStatement, described: ResultSet | undefined): void {
    if (described === undefined) return;
    if (stmt.columns !== undefined) {
      if (stmt.columns.length === 0) throw this.positionedFailure(this._lastSqlText.indexOf('('), ORACLE_ERRORS.ORA_00904_UNNAMED);
      if (stmt.columns.length !== described.columns.length) this.refuse(ORACLE_ERRORS.ORA_01730);
      if (new Set(stmt.columns.map(column => column.toUpperCase())).size !== stmt.columns.length) this.refuse(ORACLE_ERRORS.ORA_00957);
      return;
    }
    const items = stmt.query.columns.filter(item => item.expr.type !== 'Star');
    const unnamed = items.find(item => item.alias === undefined && (item.expr.type !== 'Identifier' || (item.expr.table === undefined && PSEUDO_COLUMN_NAMES.includes(item.expr.name.toUpperCase()))) && item.expr.type !== 'SequenceExpr');
    if (unnamed !== undefined && items.length === described.columns.length) throw this.positionedFailure(unnamed.expr.position.offset, ORACLE_ERRORS.ORA_00998);
    const seen = new Set<string>();
    for (const [index, column] of described.columns.entries()) {
      if (seen.has(column.name)) throw this.positionedFailure(items.length === described.columns.length ? items[index].expr.position.offset : 0, ORACLE_ERRORS.ORA_00957);
      seen.add(column.name);
    }
  }

  private writtenViewColumns(query: SelectStatement): string[] | undefined {
    const names = query.columns.map(item => item.alias?.toUpperCase() ?? (item.expr.type === 'Identifier' ? (item.expr as { name: string }).name.toUpperCase() : undefined));
    return names.every((name): name is string => name !== undefined) ? names : undefined;
  }

  private requireViewSourcesWithoutRoles(query: SelectStatement): void {
    try {
      this.privileges.withoutRoles(() => this.executeSelect(withoutRows(query)));
    } catch (failure) {
      if (!(failure instanceof OracleError) || failure.code !== 'ORA-00942') throw failure;
      throw Object.assign(oracleFailure(ORACLE_ERRORS.ORA_01031), { position: failure.position });
    }
  }

  private executeCreateView(stmt: CreateViewStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    this.privileges.requireCreatePrivilege(schema, 'CREATE VIEW', 'CREATE ANY VIEW');
    refusePrivatePrefix(this.instance, name, this.sourceTableOffset(stmt.query));
    this.refusePrivateTableIn(stmt.query);
    const replacing = stmt.orReplace === true && this.storage.viewExists(schema, name);
    if (!replacing && this.schemaObjectNameUsed(schema, name)) throw new OracleError(955, 'name is already used by an existing object');
    this.rejectSequenceIn(stmt.query);
    this.rejectBindIn(stmt.query);
    let queryText = this.serializeSelect(stmt.query);
    let compilationFailed = false;
    let compilationMessage = '';
    let described: ResultSet | undefined;
    const printed = this.serverOutput;
    this.serverOutput = new DbmsOutputBuffer();
    try {
      described = this.definingObject(() => (schema === this.context.currentUser ? this.executeSelect(stmt.query) : this.withRightsOf(schema, () => this.privileges.withoutRoles(() => this.executeSelect(stmt.query)))));
    } catch (failure) {
      const unresolved = failure instanceof OracleError && (failure.code === 'ORA-00942' || failure.code === 'ORA-00904');
      if (!unresolved) described = this.executeSelect(withoutRows(stmt.query));
      else if (!stmt.force) throw failure;
      else { compilationFailed = true; compilationMessage = `${failure.code}: ${failure.message.replace(/^ORA-\d+: /, '')}`; }
    } finally {
      this.serverOutput = printed;
    }
    if (described !== undefined && schema === this.context.currentUser) this.requireViewSourcesWithoutRoles(stmt.query);
    this.requireNamedViewColumns(stmt, described);
    const columns = stmt.columns?.map(c => c.toUpperCase()) ?? described?.columns.map(c => c.name) ?? this.writtenViewColumns(stmt.query);
    const frozen = this.freezeViewStar(stmt, described);
    if (frozen !== null) { stmt.query = frozen.query; queryText = this.serializeSelect(stmt.query); }
    const written = frozen === null ? (stmt as unknown as { sourceText?: string }).sourceText : (stmt as unknown as { sourceText?: string }).sourceText?.replace(/\*/, frozen.text);
    const sourceText = written === undefined ? undefined : /\bAS\s+([\s\S]*?)\s*;?\s*$/i.exec(written.replace(/^[\s\S]*?\bVIEW\b[^()]*?(?:\([^)]*\))?\s*(?=\bAS\b)/i, ''))?.[1]?.replace(/(\bWITH\s+CHECK\s+OPTION)\s+CONSTRAINT\s+\w+\s*$/i, '$1 ');
    const draft: import('../engine/storage/BaseStorage').ViewMeta = { schema, name, columns, queryText, queryAST: stmt.query, withCheckOption: stmt.withCheckOption, withReadOnly: stmt.withReadOnly };
    const columnNullable = (columns ?? []).map((_, index) => {
      const plain = plainBaseColumn(draft, index);
      const baseMeta = plain === null ? undefined : this.storage.getTableMeta(plain.schema ?? schema, plain.table);
      return !(plain !== null && (baseMeta?.constraints.some(c => (c.type === 'NOT_NULL' || c.type === 'PRIMARY_KEY') && c.columns.includes(plain.column) && c.enabled !== false) ?? false));
    });
    if (replacing) this.storage.dropView(schema, name);
    this.storage.createView({
      ...draft,
      columnTypes: described?.columns.map(c => c.dataType),
      sourceText,
      noneditionable: /^\s*create\s+(?:or\s+replace\s+)?(?:(?:no\s+)?force\s+)?noneditionable\b/i.test((stmt as unknown as { sourceText?: string }).sourceText ?? '') || undefined,
      columnNullable,
      constraintName: stmt.withCheckOption || stmt.withReadOnly
        ? (stmt.constraintName ?? this.generatedConstraintName()).toUpperCase()
        : undefined,
    });
    this.constrainNewView(schema, name, stmt.constraints ?? []);
    (this.catalog as OracleCatalog).setCompilationErrors(schema, name, 'VIEW', compilationFailed ? [...(stmt.query.columns.some(item => item.expr.type === 'Star') ? [{ line: 0, position: 0, text: ORACLE_ERRORS.ORA_54039 }] : []), { line: 0, position: 0, text: compilationMessage }] : []);
    (this.catalog as OracleCatalog).noteCompiled(schema, name, 'VIEW');
    return emptyResult(compilationFailed ? 'Warning: View created with compilation errors.' : 'View created.');
  }

  private constrainNewView(schema: string, name: string, constraints: readonly import('../engine/parser/ASTNode').TableConstraint[]): void {
    const view = viewAsHolder(this.storage.getViewMeta(schema, name)!);
    try {
      constraints.forEach(constraint => this.addViewConstraint(view, constraint));
    } catch (refused) {
      this.storage.dropView(schema, name);
      throw refused;
    }
  }

  private executeDropView(stmt: DropViewStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    if (!this.storage.viewExists(schema, name)) {
      throw missingRelation();
    }
    this.requireVisibleObjectChange({ schema, name }, 'DROP ANY VIEW', ORACLE_ERRORS.ORA_00942, 0);
    this.releaseForeignKeysOn(schema, name, stmt.cascade === true);
    (this.catalog as OracleCatalog).invalidateDependentsOf(schema, name);
    this.storage.dropView(schema, name);
    (this.catalog as OracleCatalog).forgetObjectPrivileges(schema, name);
    (this.catalog as OracleCatalog).clearCompilationErrors(schema, name, 'VIEW');
    return emptyResult('View dropped.');
  }

  private serializeSelect(stmt: SelectStatement): string {
    // Minimal serialization for view storage — enough to re-parse later
    const parts: string[] = ['SELECT'];
    if (stmt.distinct) parts.push('DISTINCT');
    parts.push(stmt.columns.map(c => {
      const exprStr = this.serializeExpr(c.expr);
      return c.alias ? `${exprStr} AS ${c.alias}` : exprStr;
    }).join(', '));
    if (stmt.from && stmt.from.length > 0) {
      parts.push('FROM');
      parts.push(stmt.from.map(f => {
        if (f.type === 'TableRef') {
          const ref = f.schema ? `${f.schema}.${f.name}` : f.name;
          return f.alias ? `${ref} ${f.alias}` : ref;
        }
        return '(subquery)';
      }).join(', '));
    }
    if (stmt.where) parts.push('WHERE', this.serializeExpr(stmt.where));
    return parts.join(' ');
  }

  private serializeExpr(expr: Expression): string {
    switch (expr.type) {
      case 'Identifier': {
        const ident = expr as IdentifierExpr & { qualifier?: string };
        return ident.qualifier ? `${ident.qualifier}.${ident.name}` : ident.name;
      }
      case 'Literal': {
        const lit = expr as LiteralExpr;
        return typeof lit.value === 'string' ? `'${lit.value}'` : String(lit.value ?? 'NULL');
      }
      case 'Star': return '*';
      case 'BinaryExpr': {
        const bin = expr as BinaryExpr;
        return `${this.serializeExpr(bin.left)} ${bin.operator} ${this.serializeExpr(bin.right)}`;
      }
      case 'FunctionCall': {
        const fn = expr as FunctionCallExpr;
        return `${fn.name}(${fn.args.map(a => this.serializeExpr(a)).join(', ')})`;
      }
      case 'ParenExpr':
        return `(${this.serializeExpr(expr.expr)})`;
      case 'UnaryExpr':
        return expr.operator === 'NOT'
          ? `NOT (${this.serializeExpr(expr.operand)})`
          : `${expr.operator}${this.serializeExpr(expr.operand)}`;
      case 'IsNullExpr':
        return `${this.serializeExpr(expr.expr)} IS${expr.negated ? ' NOT' : ''} NULL`;
      case 'IsFloatingClassExpr':
        return `${this.serializeExpr(expr.expr)} IS${expr.negated ? ' NOT' : ''} ${expr.floatingClass}`;
      case 'InExpr': {
        if (!Array.isArray(expr.values)) return '?';
        const list = expr.values.map(v => this.serializeExpr(v)).join(', ');
        return `${this.serializeExpr(expr.expr)}${expr.negated ? ' NOT' : ''} IN (${list})`;
      }
      case 'BetweenExpr':
        return `${this.serializeExpr(expr.expr)}${expr.negated ? ' NOT' : ''} BETWEEN `
          + `${this.serializeExpr(expr.low)} AND ${this.serializeExpr(expr.high)}`;
      case 'LikeExpr':
        return `${this.serializeExpr(expr.expr)}${expr.negated ? ' NOT' : ''} LIKE `
          + this.serializeExpr(expr.pattern);
      default: return '?';
    }
  }

  // ── EXPLAIN PLAN ─────────────────────────────────────────────────

  private relationReferences(statement: unknown): import('../engine/parser/ASTNode').TableRef[] {
    const found: import('../engine/parser/ASTNode').TableRef[] = [];
    const named = new Set<string>();
    const visit = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(visit); return; }
      const candidate = node as { type?: string; name?: unknown };
      if (candidate.type === 'CTEDefinition' && typeof candidate.name === 'string') named.add(candidate.name.toUpperCase());
      if (candidate.type === 'TableRef') {
        const ref = node as import('../engine/parser/ASTNode').TableRef;
        if (ref.inlineQuery !== undefined) { visit(ref.inlineQuery); return; }
        if (ref.dbLink === undefined) found.push(ref);
      }
      Object.entries(node).forEach(([key, value]) => { if (key !== 'position') visit(value); });
    };
    visit(statement);
    return found
      .filter(ref => ref.schema !== undefined || !named.has(ref.name.toUpperCase()))
      .sort((left, right) => (left.position?.offset ?? 0) - (right.position?.offset ?? 0));
  }

  private requireUnderlyingAccess(view: import('../engine/storage/BaseStorage').ViewMeta, operation: DmlOperation, visiting: Set<string>): void {
    const key = `${view.schema}.${view.name}`;
    const query = view.queryAST as SelectStatement | undefined;
    if (query === undefined || visiting.has(key)) return;
    visiting.add(key);
    const direct = new Set<unknown>([...(query.from ?? []), ...(query.joins ?? []).map(join => join.table)]);
    for (const ref of this.relationReferences(query)) {
      const invokerSchema = this.context.currentSchema;
      this.context.currentSchema = view.schema;
      let target: ObjectName;
      try { target = this.resolveTableTarget(ref.schema, ref.name); } catch { continue; } finally { this.context.currentSchema = invokerSchema; }
      const needed: DmlOperation = direct.has(ref) ? operation : 'SELECT';
      const nested = this.storage.getViewMeta(target.schema, target.name);
      if (nested) this.requireUnderlyingAccess(nested, needed, visiting);
      else if (!this.storage.getTableMeta(target.schema, target.name)) continue;
      try {
        this.privileges.requireObjectAccess(target.schema, target.name, needed);
      } catch (error) {
        if (error instanceof OracleError && error.code === 'ORA-00942') throw oracleFailure(ORACLE_ERRORS.ORA_01039);
        throw error;
      }
    }
  }

  private requireDictionaryUnderlyingAccess(catalogName: string): void {
    const catalog = this.catalog as OracleCatalog;
    if (!catalog.isDictionaryView(catalogName) || this.privileges.holdsSystemPrivilege('SELECT ANY DICTIONARY')) return;
    if (catalog.catalogViewExists(catalogName, 'SYS')) throw oracleFailure(ORACLE_ERRORS.ORA_01039);
  }

  private resolveExplainedRelation(ref: import('../engine/parser/ASTNode').TableRef, operation: DmlOperation, underViews: boolean): void {
    const offset = ref.position === undefined ? undefined : this.offsetOfWord(ref.name, ref.position.offset) ?? ref.position.offset;
    try {
      const { schema, name } = operation === 'SELECT' ? this.resolveTableTarget(ref.schema, ref.name) : this.resolveDmlTarget(ref.schema, ref.name);
      const view = this.storage.getViewMeta(schema, name);
      if (view && underViews) this.requireUnderlyingAccess(view, operation, new Set());
      else if (underViews && !view && !this.storage.getTableMeta(schema, name)) this.requireDictionaryUnderlyingAccess(this.catalogNameOf(ref, name));
      if (operation === 'SELECT' && this.explainsSysBaseTable(schema, name)) return;
      this.requireRelationAccess(ref, schema, name, operation);
    } catch (error) {
      if (error instanceof OracleError && error.position === undefined && offset !== undefined) throw new OracleError(oracleErrorCode(error.message), error.message, offset);
      throw error;
    }
  }

  private explainsSysBaseTable(schema: string, name: string): boolean {
    const catalog = this.catalog as OracleCatalog;
    if (this.storage.getTableMeta(schema, name) || !catalog.isSysBaseTable(schema, name)) return false;
    const session = this.context.session as { getEnabledRoles?: () => ReadonlySet<string> | null } | undefined;
    if (catalog.sysBaseTableReach(this.context.currentUser, name, session?.getEnabledRoles?.() ?? null) === 'denied') throw missingRelation();
    return true;
  }

  private resolveExplainedStatement(statement: import('../engine/parser/ASTNode').Statement, underViews = true): void {
    const target = statement.type === 'InsertStatement' || statement.type === 'UpdateStatement' || statement.type === 'DeleteStatement' ? statement : null;
    if (target === null && statement.type !== 'SelectStatement') return;
    const operation: DmlOperation = target === null ? 'SELECT' : target.type === 'InsertStatement' ? 'INSERT' : target.type === 'UpdateStatement' ? 'UPDATE' : 'DELETE';
    for (const ref of this.relationReferences(statement)) this.resolveExplainedRelation(ref, ref === target?.table ? operation : 'SELECT', underViews);
    if (target === null) this.validateSelectNames(statement as SelectStatement);
    else this.requireDmlColumnNames(target);
  }

  tunedStatement(sqlText: string, schema: string): import('../engine/parser/ASTNode').Statement {
    const { currentSchema } = this.context;
    this.context.currentSchema = schema;
    try {
      const statement = new OracleParser().parse(new OracleLexer().tokenize(sqlText));
      this.resolveExplainedStatement(statement, false);
      return statement;
    } finally {
      this.context.currentSchema = currentSchema;
    }
  }

  costOfIndex(ddl: string): import('./packages/DbmsSpacePackage').IndexCost | null {
    const statement = new OracleParser().parse(new OracleLexer().tokenize(ddl));
    const db = (this as { _db?: { planGenerator: import('./plan/PlanGenerator').PlanGenerator } })._db;
    if (statement.type !== 'CreateIndexStatement' || db === undefined) return null;
    const schema = (statement.tableSchema ?? this.context.currentSchema).toUpperCase();
    const table = statement.table.toUpperCase();
    if (this.storage.getTableMeta(schema, table) === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_00942);
    const { statistics } = db.planGenerator;
    const lengths = statement.columns.map(({ name }) => {
      const column = statistics.column(schema, table, name.toUpperCase());
      if (column === null) throw oracleFailure(ORACLE_ERRORS.ORA_00904, name.toUpperCase());
      return column.length;
    });
    const { rows } = statistics.table(schema, table);
    const keyLength = lengths.reduce((sum, length) => sum + length, 0);
    return { usedBytes: rows * keyLength, blocks: costedIndexBlocks(rows, keyLength) };
  }

  private executeExplainPlan(stmt: ExplainPlanStatement): ResultSet {
    const innerStmt = stmt.statement;
    this.resolveExplainedStatement(innerStmt);
    const planTable = this.planTableFor(stmt);
    const columns = [
      { name: 'ID', dataType: 'NUMBER' },
      { name: 'OPERATION', dataType: 'VARCHAR2' },
      { name: 'NAME', dataType: 'VARCHAR2' },
      { name: 'ROWS', dataType: 'NUMBER' },
      { name: 'BYTES', dataType: 'NUMBER' },
      { name: 'COST', dataType: 'NUMBER' },
    ] as unknown as ColumnMeta[];

    const db = (this as { _db?: { planGenerator: import('./plan/PlanGenerator').PlanGenerator } })._db;
    if (db) {
      const plan = db.planGenerator.generate(innerStmt, '0', '', this.context.currentSchema);
      this.recordExplainedPlan(stmt, planTable, plan);
      const rows: Row[] = plan.nodes.map(n => [
        n.id,
        n.options ? `${n.operation} ${n.options}` : n.operation,
        n.objectName ?? '',
        n.cardinality,
        n.bytes,
        n.cost,
      ]);
      return { columns, rows, rowCount: rows.length, message: 'Explained.' } as ResultSet;
    }

    const plan: Array<{ id: number; operation: string; name: string; rows: number; bytes: number; cost: number }> = [];
    let nextId = 0;
    const addStep = (operation: string, name: string, rows: number, cost: number) => {
      plan.push({ id: nextId++, operation, name, rows, bytes: rows * 100, cost });
    };

    if (innerStmt.type === 'SelectStatement') {
      const select = innerStmt as SelectStatement;
      if (select.from && select.from.length > 0) {
        const tableName = select.from[0].type === 'TableRef' ? select.from[0].name : 'SUBQUERY';
        const schema = (select.from[0].type === 'TableRef' ? select.from[0].schema : null) || this.context.currentSchema;
        let estimatedRows = 1000;
        const meta = this.storage.getTableMeta(schema.toUpperCase(), tableName.toUpperCase());
        if (meta) estimatedRows = meta.rowCount || 1;
        addStep('SELECT STATEMENT', '', estimatedRows, estimatedRows);
        if (select.orderBy && select.orderBy.length > 0) addStep('SORT ORDER BY', '', estimatedRows, estimatedRows + 1);
        if (select.groupBy && select.groupBy.length > 0) addStep('HASH GROUP BY', '', Math.ceil(estimatedRows / 10), Math.ceil(estimatedRows / 10));
        addStep('TABLE ACCESS FULL', tableName.toUpperCase(), estimatedRows, estimatedRows);
        if (select.joins) {
          for (const join of select.joins) {
            const rightTable = join.table.type === 'TableRef' ? join.table.name.toUpperCase() : 'SUBQUERY';
            addStep('HASH JOIN', '', estimatedRows * 2, estimatedRows * 2);
            addStep('TABLE ACCESS FULL', rightTable, estimatedRows, estimatedRows);
          }
        }
      }
    } else if (innerStmt.type === 'InsertStatement') {
      const ins = innerStmt as InsertStatement;
      addStep('INSERT STATEMENT', '', 1, 1);
      addStep('LOAD TABLE CONVENTIONAL', ins.table.name.toUpperCase(), 1, 1);
    } else if (innerStmt.type === 'UpdateStatement') {
      const upd = innerStmt as UpdateStatement;
      addStep('UPDATE STATEMENT', '', 1, 1);
      addStep('UPDATE', upd.table.name.toUpperCase(), 1, 1);
      addStep('TABLE ACCESS FULL', upd.table.name.toUpperCase(), 1, 1);
    } else if (innerStmt.type === 'DeleteStatement') {
      const del = innerStmt as DeleteStatement;
      addStep('DELETE STATEMENT', '', 1, 1);
      addStep('DELETE', del.table.name.toUpperCase(), 1, 1);
      addStep('TABLE ACCESS FULL', del.table.name.toUpperCase(), 1, 1);
    }

    const rows: Row[] = plan.map(p => [p.id, p.operation, p.name, p.rows, p.bytes, p.cost]);
    return { columns, rows, rowCount: rows.length, message: 'Explained.' } as ResultSet;
  }

  // ── Triggers ─────────────────────────────────────────────────────

  private executeCreateTrigger(stmt: CreateTriggerStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    const { schema: tableSchema, name: tableName } = this.resolveNamedTable(stmt.tableSchema, stmt.tableName);
    this.privileges.requireCreatePrivilege(schema, 'CREATE TRIGGER', 'CREATE ANY TRIGGER');

    this.replaceOrRefuseTrigger(schema, name, stmt.orReplace === true, undefined, { schema: tableSchema, name: tableName });

    return this.defineTrigger({
      schema, name,
      timing: stmt.timing,
      events: stmt.events,
      tableName,
      tableSchema,
      forEachRow: stmt.forEachRow || false,
      whenCondition: stmt.whenCondition,
      body: stmt.body,
      sourceText: (stmt as { sourceText?: string }).sourceText,
      enabled: stmt.disabled !== true,
    }, stmt.follows);
  }

  private validateTriggerWhen(draft: TriggerMeta, tableColumns: string[]): void {
    const text = draft.sourceText ?? this._lastSqlText;
    const when = /\bwhen\s*\(/i.exec(text);
    if (when === null) return;
    if (!draft.forEachRow) throw this.positionedFailure(when.index, ORACLE_ERRORS.ORA_04077);
    const names = new CorrelationNames(draft.referencing?.newName, draft.referencing?.oldName);
    const reserved = new Set(['AND', 'OR', 'NOT', 'IS', 'NULL', 'IN', 'BETWEEN', 'LIKE', 'DATE', 'TIMESTAMP', 'INTERVAL', 'SYSDATE', 'SYSTIMESTAMP', 'USER', 'UID', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'NEW', 'OLD', 'PARENT', 'TRUE', 'FALSE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'DAY', 'MONTH', 'YEAR', 'HOUR', 'MINUTE', 'SECOND', 'TO', 'ESCAPE']);
    const start = when.index + when[0].length;
    let depth = 1;
    let end = start;
    for (; end < text.length && depth > 0; end++) { if (text[end] === '(') depth++; else if (text[end] === ')') depth--; }
    const condition = text.slice(start, end - 1).replace(/'(?:[^']|'')*'/g, match => ' '.repeat(match.length));
    for (const token of condition.matchAll(/(?<![\w$#.:])([A-Za-z][\w$#\uE000-\uEFFF]*)(?:\s*\.\s*([A-Za-z][\w$#\uE000-\uEFFF]*))?(?!\s*\()/g)) {
      const first = token[1].toUpperCase();
      const offset = start + token.index!;
      if (names.imageOf(first) !== null && token[2] !== undefined) {
        if (tableColumns.length > 0 && !tableColumns.includes(token[2].toUpperCase())) throw this.positionedFailure(offset, ORACLE_ERRORS.ORA_00904, token[2].toUpperCase());
        continue;
      }
      if (reserved.has(first) || /^\d/.test(first)) continue;
      throw this.positionedFailure(offset, ORACLE_ERRORS.ORA_04076);
    }
  }

  failureAt(offset: number, template: string): Error {
    return this.positionedFailure(offset, template);
  }

  private offsetOfTriggerName(name: string, sourceText?: string): number {
    const at = new RegExp(`\\btrigger\\s+(?:"?[\\w$#\\uE000-\\uEFFF]+"?\\.)?"?(${name})"?`, 'i').exec(sourceText ?? this._lastSqlText);
    return at === null ? 0 : at.index + at[0].length - at[1].length - (at[0].endsWith('"') ? 1 : 0);
  }

  replaceOrRefuseTrigger(schema: string, name: string, orReplace: boolean, sourceText?: string, table?: { schema: string; name: string }): void {
    if (!orReplace) {
      const taken = this.storage.getAllTriggers().some(existing => existing.schema === schema && existing.name === name)
        || this.instance.systemTriggers.byName(schema, name) !== undefined;
      if (!taken) return;
      throw this.positionedFailure(this.offsetOfTriggerName(name, sourceText), ORACLE_ERRORS.ORA_04081, name);
    }
    const replaced = table === undefined ? undefined : this.storage.getAllTriggers().find(existing => existing.schema === schema && existing.name === name);
    if (replaced !== undefined && (replaced.tableSchema !== table!.schema || replaced.tableName !== table!.name)) throw this.positionedFailure(this.offsetOfTriggerName(name, sourceText), ORACLE_ERRORS.ORA_04095, name);
    try { this.storage.dropTrigger(schema, name); } catch { /* ignore if not exists */ }
    this.instance.systemTriggers.drop(schema, name);
  }

  defineTrigger(draft: TriggerMeta, follows?: Array<{ schema?: string; name: string }>): ResultSet {
    const { schema, name } = draft;
    if (draft.tableSchema === 'SYS') this.refuse(ORACLE_ERRORS.ORA_04089);
    this.refuseOnExternal(this.storage.getTableMeta(draft.tableSchema, draft.tableName));
    if (isPrivateTable(this.storage.getTableMeta(draft.tableSchema, draft.tableName))) this.refuse(ORACLE_ERRORS.ORA_14451);
    if (!this.storage.tableExists(draft.tableSchema, draft.tableName) && !this.storage.viewExists(draft.tableSchema, draft.tableName)) this.refuse(ORACLE_ERRORS.ORA_00942);
    const onView = this.storage.viewExists(draft.tableSchema, draft.tableName);
    if (draft.timing === 'INSTEAD OF' && !onView) this.refuse(ORACLE_ERRORS.ORA_25002);
    if (draft.timing !== 'INSTEAD OF' && onView) this.refuse(ORACLE_ERRORS.ORA_25001);
    const names = new CorrelationNames(draft.referencing?.newName, draft.referencing?.oldName);
    const bodyWithoutStrings = draft.timingPoints === undefined ? names.inStandardNames(draft.body.replace(/'(?:[^']|'')*'/g, "''")) : '';
    if (!draft.forEachRow && draft.timing !== 'INSTEAD OF' && /:\s*(?:new|old)\s*\./i.test(bodyWithoutStrings)) this.refuse(ORACLE_ERRORS.ORA_04082);
    if (draft.forEachRow && /:\s*old\s*\.\s*\w+\s*:=/i.test(bodyWithoutStrings)) this.refuse(ORACLE_ERRORS.ORA_04085);
    const tableColumns = (this.storage.getTableMeta(draft.tableSchema, draft.tableName)?.columns ?? []).map(column => column.name.toUpperCase());
    const assignedNew = [...bodyWithoutStrings.matchAll(/:\s*new\s*\.\s*(\w+)\s*:=|(?<!\b(?:insert|merge)\s+into\s+)(?<=\binto\s+):\s*new\s*\.\s*(\w+)/gi)].map(assignment => (assignment[1] ?? assignment[2]).toUpperCase());
    const newIsReadOnly = (draft.forEachRow && draft.timing === 'AFTER') || (draft.events.length === 1 && draft.events[0] === 'DELETE');
    if (draft.forEachRow && newIsReadOnly && assignedNew.length > 0 && assignedNew.every(column => tableColumns.length === 0 || tableColumns.includes(column))) this.refuse(ORACLE_ERRORS.ORA_04084);
    if (draft.whenCondition !== undefined && draft.whenCondition.trim() !== '') this.validateTriggerWhen(draft, tableColumns);
    const written = draft.sourceText;
    const header = written === undefined ? undefined
      : /\bTRIGGER\s+([\s\S]*?)(?=\s+(?:FOLLOWS|ENABLE|DISABLE|WHEN|COMPOUND|DECLARE|BEGIN|CALL)\b|$)/i.exec(written)?.[1].trim();
    const trigger: TriggerMeta = { ...draft, forEachRow: draft.forEachRow || draft.timing === 'INSTEAD OF', description: header };
    const missingLeaders: string[] = [];
    const invalidLeaders: string[] = [];
    if (follows) {
      trigger.follows = follows.flatMap(followed => {
        const followedSchema = this.resolveSchema(followed.schema);
        const target = this.storage.getAllTriggers().find(t => t.schema === followedSchema && t.name === followed.name.toUpperCase());
        if (!target) { missingLeaders.push(`"${followedSchema}"."${followed.name.toUpperCase()}"`); return []; }
        if (target.valid === false) invalidLeaders.push(`"${followedSchema}"."${target.name}"`);
        if (target.timing !== trigger.timing || target.forEachRow !== trigger.forEachRow) refuseIndex(ORACLE_ERRORS.ORA_25022);
        return [`${followedSchema}.${target.name}`];
      });
    }
    const errors = [
      ...missingLeaders.map(leader => ({ line: 0, position: 0, text: `Trigger ${leader} referenced in FOLLOWS or PRECEDES clause may not exist` })),
      ...invalidLeaders.map(leader => ({ line: 0, position: 0, text: `Trigger ${leader} referenced in FOLLOWS or PRECEDES clause is invalid` })),
      ...(this.commandHost?.compileTrigger(trigger) ?? []),
    ];
    trigger.valid = errors.length === 0;
    this.recordColumnUsage(trigger);
    this.storage.createTrigger(trigger);
    const catalog = this.catalog as OracleCatalog;
    if (errors.length > 0) {
      catalog.setCompilationErrors(schema, name, 'TRIGGER', errors);
      return emptyResult('Warning: Trigger created with compilation errors.');
    }
    catalog.clearCompilationErrors(schema, name, 'TRIGGER');
    return emptyResult('Trigger created.');
  }

  private recordColumnUsage(trigger: TriggerMeta): void {
    trigger.columnUsage = triggerColumnUsage(trigger, columnNamesOf(this.storage, trigger.tableSchema, trigger.tableName), parametersOfRoutines(this.catalog as OracleCatalog, trigger.schema));
  }

  private executeAlterTrigger(stmt: import('../engine/parser/ASTNode').AlterTriggerStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    const trigger = this.storage.getAllTriggers().find((t) => t.schema === schema && t.name === name);
    if (trigger || this.instance.systemTriggers.has(schema, name)) this.requireObjectChange(schema, name, 'ALTER ANY TRIGGER');
    if (!trigger) return this.alterSystemTrigger(schema, name, stmt.action);
    const catalog = this.catalog as OracleCatalog;
    if (stmt.action === 'COMPILE') {
      const errors = this.commandHost?.compileTrigger(trigger) ?? [];
      trigger.valid = errors.length === 0;
      if (trigger.valid) this.recordColumnUsage(trigger);
      if (errors.length > 0) {
        catalog.setCompilationErrors(schema, name, 'TRIGGER', errors);
        return emptyResult('Warning: Trigger altered with compilation errors.');
      }
      catalog.clearCompilationErrors(schema, name, 'TRIGGER');
      return emptyResult('Trigger altered.');
    }
    if (stmt.action === 'RENAME') {
      const renamed = stmt.newName!.toUpperCase();
      if (this.storage.getAllTriggers().some(t => t.schema === schema && t.name === renamed)) throw new OracleError(955, 'name is already used by an existing object');
      this.storage.renameTrigger(schema, name, renamed);
      catalog.clearCompilationErrors(schema, name, 'TRIGGER');
      return emptyResult('Trigger altered.');
    }
    trigger.enabled = stmt.action === 'ENABLE';
    return emptyResult('Trigger altered.');
  }

  private alterSystemTrigger(schema: string, name: string, action: string): ResultSet {
    const trigger = this.instance.systemTriggers.byName(schema, name);
    if (trigger === undefined) this.refuse(ORACLE_ERRORS.ORA_04080, name);
    if (action === 'RENAME') this.refuse(ORACLE_ERRORS.ORA_25020);
    if (action === 'COMPILE') {
      return emptyResult(this.requireCommandHost().compileSystemTrigger(trigger!) ? 'Trigger altered.' : 'Warning: Trigger altered with compilation errors.');
    }
    trigger!.enabled = action === 'ENABLE';
    return emptyResult('Trigger altered.');
  }

  private executeDropTrigger(stmt: DropTriggerStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    const exists = this.storage.getAllTriggers()
      .some(t => t.schema === schema && t.name === name);
    if (exists || this.instance.systemTriggers.has(schema, name)) this.requireObjectChange(schema, name, 'DROP ANY TRIGGER');
    if (exists) this.storage.dropTrigger(schema, name);
    else if (!this.instance.systemTriggers.drop(schema, name)) this.refuse(ORACLE_ERRORS.ORA_04080, name);
    (this.catalog as OracleCatalog).clearCompilationErrors(schema, name, 'TRIGGER');
    return emptyResult('Trigger dropped.');
  }

  private triggersFor(
    schema: string, tableName: string, event: 'INSERT' | 'UPDATE' | 'DELETE', timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF',
    rowLevel: boolean, updatedColumns?: readonly string[],
  ) {
    if (!this.commandHost) return [];
    const firing = this.storage.getTriggersForTable(schema, tableName).filter((trigger) =>
      trigger.enabled && trigger.events.includes(event)
      && (trigger.timingPoints === undefined ? trigger.timing === timing && trigger.forEachRow === rowLevel : !rowLevel || trigger.timingPoints.includes(timingPointOf(timing, true)))
      && (event !== 'UPDATE' || trigger.updateColumns === undefined || updatedColumns === undefined
        || trigger.updateColumns.some((column) => updatedColumns.includes(column))));
    const ordered: typeof firing = [];
    const placed = new Set<string>();
    const place = (trigger: (typeof firing)[number], visiting: Set<string>): void => {
      const key = `${trigger.schema}.${trigger.name}`;
      if (placed.has(key) || visiting.has(key)) return;
      visiting.add(key);
      for (const followed of trigger.follows ?? []) {
        const leader = firing.find(t => `${t.schema}.${t.name}` === followed);
        if (leader) place(leader, visiting);
      }
      placed.add(key);
      ordered.push(trigger);
    };
    for (const trigger of firing) place(trigger, new Set());
    return ordered;
  }

  private compoundRuns = new Map<string, readonly CompoundTriggerRun[]>();

  private openCompound(trigger: TriggerMeta, event: string): void {
    const run = this.requireCommandHost().openCompoundTrigger(this, trigger);
    const key = compoundRunKey(trigger, event);
    if (run !== undefined) this.compoundRuns.set(key, [...(this.compoundRuns.get(key) ?? []), run]);
  }

  private openedCompound(trigger: TriggerMeta, event: string): CompoundTriggerRun | undefined {
    return this.compoundRuns.get(compoundRunKey(trigger, event))?.at(-1) ?? this.requireCommandHost().openCompoundTrigger(this, trigger);
  }

  private closeCompound(trigger: TriggerMeta, event: string): void {
    const key = compoundRunKey(trigger, event);
    const opened = this.compoundRuns.get(key)?.slice(0, -1) ?? [];
    if (opened.length === 0) this.compoundRuns.delete(key);
    else this.compoundRuns.set(key, opened);
  }

  private closingCompoundsOnFailure<T>(run: () => T): T {
    const opened = new Map(this.compoundRuns);
    try {
      return run();
    } catch (failure) {
      this.compoundRuns = opened;
      throw failure;
    }
  }

  private fireStatementTriggers(
    schema: string, tableName: string, tableMeta: TableMeta, event: 'INSERT' | 'UPDATE' | 'DELETE', timing: 'BEFORE' | 'AFTER',
    updatedColumns?: readonly string[],
  ): void {
    if (this.loadsDirectly(schema, tableName)) return;
    const point = timingPointOf(timing, false);
    for (const trigger of this.triggersFor(schema, tableName, event, timing, false, updatedColumns)) {
      if (timing === 'BEFORE') this.openCompound(trigger, event);
      if (trigger.timingPoints?.includes(point) !== false) {
        this.requireCommandHost().runTrigger(this, { trigger, event, columns: tableMeta.columns, oldRow: null, newRow: null, updatedColumns, point, compound: this.openedCompound(trigger, event) });
      }
      if (timing === 'AFTER') this.closeCompound(trigger, event);
    }
  }

  private fireRowTriggers(
    schema: string, tableName: string, tableMeta: TableMeta, event: 'INSERT' | 'UPDATE' | 'DELETE',
    timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF', oldRow: StorageRow | null, newRow: StorageRow | null, updatedColumns?: readonly string[],
  ): void {
    if (this.loadsDirectly(schema, tableName)) return;
    if (timing === 'AFTER') this.mviewLogs.rowChanged(tableMeta, loggedChangeOf(oldRow, newRow, updatedColumns ?? []));
    const triggers = this.triggersFor(schema, tableName, event, timing, true, updatedColumns);
    if (timing === 'BEFORE' && newRow !== null && triggers.length > 0) {
      this.coerceTemporalColumns(tableMeta, newRow);
      this.validateStoredRow(schema, tableName, tableMeta, newRow);
    }
    const settled = timing === 'INSTEAD OF' || (event === 'INSERT' && timing === 'BEFORE' && this.mutatingTables.changesOneRow);
    for (const trigger of triggers) {
      const fire = (): StorageRow | null => this.requireCommandHost().runTrigger(this, { trigger, event, columns: tableMeta.columns, oldRow, newRow, updatedColumns, point: timingPointOf(timing, true), compound: this.openedCompound(trigger, event) }) as StorageRow | null;
      const changed = settled ? fire() : this.mutatingTables.duringCall(fire, { schema, table: tableName, row: oldRow });
      if (timing === 'BEFORE' && changed !== null && newRow !== null) {
        for (let index = 0; index < newRow.length; index++) newRow[index] = changed[index];
      }
    }
  }

  // ── SYNONYM ────────────────────────────────────────────────────────

  private executeCreateSynonym(stmt: CreateSynonymStatement): ResultSet {
    const owner = stmt.isPublic ? 'PUBLIC' : this.resolveSchema(stmt.schema);
    const targetSchema = this.resolveSchema(stmt.targetSchema);
    if (stmt.isPublic) this.privileges.requireSystemPrivilege('CREATE PUBLIC SYNONYM');
    else this.privileges.requireCreatePrivilege(owner, 'CREATE SYNONYM', 'CREATE ANY SYNONYM');
    const synonymName = stmt.name.toUpperCase();
    refusePrivatePrefix(this.instance, synonymName);
    const replacingSynonym = stmt.orReplace === true && this.storage.getSynonym(owner, synonymName) !== undefined;
    if (!stmt.isPublic && owner === targetSchema && synonymName === stmt.targetName.toUpperCase()) this.refuse(ORACLE_ERRORS.ORA_01471);
    const taken = stmt.isPublic ? this.storage.getSynonym('PUBLIC', synonymName) !== undefined : this.schemaObjectNameUsed(owner, synonymName);
    if (taken && !replacingSynonym) throw new OracleError(955, 'name is already used by an existing object');
    this.storage.createSynonym({
      owner,
      name: stmt.name.toUpperCase(),
      tableOwner: stmt.dbLink !== undefined && stmt.targetSchema === undefined ? null : targetSchema,
      tableName: stmt.targetName.toUpperCase(),
      isPublic: !!stmt.isPublic,
      ...(stmt.dbLink !== undefined ? { dbLink: stmt.dbLink.toUpperCase() } : {}),
      ...(stmt.dbLink === undefined && this.targetIsDroppable(targetSchema, stmt.targetName.toUpperCase()) ? { invalidWhenTargetGone: true } : {}),
    });
    return emptyResult('Synonym created.');
  }

  private targetIsDroppable(schema: string, name: string): boolean {
    return this.storage.tableExists(schema, name) || this.storage.viewExists(schema, name) || this.storage.sequenceExists(schema, name);
  }

  private executeDropSynonym(stmt: DropSynonymStatement): ResultSet {
    const owner = stmt.isPublic ? 'PUBLIC' : this.resolveSchema(stmt.schema);
    const name = stmt.name.toUpperCase();
    if (stmt.isPublic) this.privileges.requireSystemPrivilege('DROP PUBLIC SYNONYM');
    const synonym = this.storage.getSynonym(owner, name);
    if (!synonym) {
      throw oracleFailure(stmt.isPublic ? ORACLE_ERRORS.ORA_01432 : ORACLE_ERRORS.ORA_01434);
    }
    if (!stmt.isPublic) {
      const seen = synonym.tableOwner !== null && this.privileges.seesObject(synonym.tableOwner, synonym.tableName);
      this.requireVisibleObjectChange({ schema: owner, name, seen }, 'DROP ANY SYNONYM', ORACLE_ERRORS.ORA_01434, this.offsetOfWord(stmt.name, 0) ?? 0);
    }
    (this.catalog as OracleCatalog).invalidateDependentsOf(owner, name);
    this.storage.dropSynonym(owner, name);
    return emptyResult('Synonym dropped.');
  }

  // ── ALTER SEQUENCE ────────────────────────────────────────────────

  private invalidateBrokenViews(): void {
    const catalog = this.catalog as OracleCatalog;
    for (const view of this.storage.getAllViews()) {
      if (!view.queryAST) continue;
      try {
        this.withRightsOf(view.schema, () => this.executeSelect(view.queryAST as SelectStatement));
      } catch (failure) {
        if (failure instanceof OracleError && failure.code === 'ORA-00904') {
          catalog.setCompilationErrors(view.schema, view.name, 'VIEW', [{ line: 0, position: 0, text: `${failure.code}: ${failure.message.replace(/^ORA-\d+: /, '')}` }]);
        }
      }
    }
  }

  utlNetwork: UtlNetworkEngine | undefined;

  mayExecutePackage(packageName: string): boolean {
    return this.privileges.canExecuteSysPackage(packageName);
  }

  mayExecutePackageWithoutRoles(packageName: string): boolean {
    return this.privileges.withoutRoles(() => this.mayExecutePackage(packageName));
  }

  mayReach(host: string, port: number | null, privileges: readonly NetworkPrivilege[]): boolean {
    const { currentUser } = this.context;
    const session = this.context.session as OracleSession | undefined;
    const ownRights = session === undefined || session.sessionUser === currentUser;
    const roles = ownRights ? rolesEnabledFor(this.catalog, currentUser, session?.getEnabledRoles()) : [];
    return currentUser === 'SYS' || this.instance.networkAcls.isAllowed(currentUser, [...roles], host, port, privileges);
  }

  withDefinerRights<T>(owner: string, run: () => T): T {
    const session = this.context.session as OracleSession | undefined;
    const rights = (): T => this.withRightsOf(owner, run);
    return session === undefined ? rights() : session.actingAs(owner, rights);
  }

  withRightsOf<T>(owner: string, run: () => T): T {
    const invoker = { schema: this.context.currentSchema, user: this.context.currentUser };
    this.context.currentSchema = owner;
    this.context.currentUser = owner;
    try {
      return run();
    } finally {
      this.context.currentSchema = invoker.schema;
      this.context.currentUser = invoker.user;
    }
  }

  private generatedConstraintName(): string {
    return generatedConstraintName(this.storage, () => this.instance.nextSysConstraintId());
  }

  private changeViewConstraint(view: ConstraintHolder, change: import('../engine/parser/ASTNode').ViewConstraintChange): void {
    if (change.kind === 'ADD') { this.addViewConstraint(view, change.constraint); return; }
    const { target } = change;
    const last = this._lastSqlText.trimEnd().replace(/;$/, '').trimEnd().length - 1;
    if (change.kind === 'MODIFY' && 'key' in target && target.key === 'UNIQUE') throw this.positionedFailure(this.offsetOfWord(target.columns[0], this._lastSqlText.search(/\bunique\b/i)) ?? 0, ORACLE_ERRORS.ORA_00904, target.columns[0]);
    const held = view.constraints.find(constraint => ('name' in target ? constraint.name === target.name
      : target.key === 'PRIMARY' ? constraint.type === 'PRIMARY_KEY' : constraint.type === 'UNIQUE' && constraint.columns.join(',') === target.columns.join(',')));
    if (held === undefined) {
      if (change.kind === 'MODIFY') throw 'name' in target ? oracleFailure(ORACLE_ERRORS.ORA_25129, target.name) : this.positionedFailure(last, ORACLE_ERRORS.ORA_25130);
      if ('name' in target) this.refuse(ORACLE_ERRORS.ORA_02443);
      throw this.positionedFailure(last, target.key === 'PRIMARY' ? ORACLE_ERRORS.ORA_02441 : ORACLE_ERRORS.ORA_02442);
    }
    if (change.kind === 'MODIFY') { held.rely = change.rely; held.lastChange = hostNowDate(); return; }
    if (held.type !== 'FOREIGN_KEY' && this.foreignKeysReferencing(view.schema, view.name, held).length > 0) {
      throw 'name' in target ? oracleFailure(ORACLE_ERRORS.ORA_02273) : this.positionedFailure(last, ORACLE_ERRORS.ORA_02273);
    }
    view.constraints = view.constraints.filter(constraint => constraint !== held);
  }

  private addViewConstraint(view: ConstraintHolder, written: import('../engine/parser/ASTNode').TableConstraint): void {
    const name = written.constraintName?.toUpperCase() ?? this.generatedConstraintName();
    if (written.constraintName !== undefined && constraintNameTaken(this.storage, view.schema, name)) {
      throw this.positionedFailure(this.offsetOfWord(written.constraintName, written.position.offset + 'constraint'.length) ?? 0, ORACLE_ERRORS.ORA_02264);
    }
    const constraint = this.constraintFromDefinition(written, name);
    const at = (column: string, from = written.position.offset): number => this.offsetOfWord(column, this._lastSqlText.indexOf('(', from)) ?? 0;
    const unknown = constraint.columns.find(column => !view.columns.some(held => held.name === column));
    if (unknown !== undefined) throw this.positionedFailure(at(unknown), ORACLE_ERRORS.ORA_00904, unknown);
    const repeated = constraint.columns.find((column, index) => constraint.columns.indexOf(column) < index);
    if (repeated !== undefined) throw this.positionedFailure(at(repeated, at(repeated)), ORACLE_ERRORS.ORA_00957);
    if (constraint.type === 'FOREIGN_KEY') this.resolveForeignKey(view.schema, view.name, view.columns, view.constraints, constraint);
    else {
      const kindAt = this._lastSqlText.slice(written.position.offset).search(/\b(?:primary|unique)\b/i) + written.position.offset;
      if (constraint.type === 'PRIMARY_KEY' && view.constraints.some(held => held.type === 'PRIMARY_KEY')) throw this.positionedFailure(kindAt, ORACLE_ERRORS.ORA_02260);
      if (view.constraints.some(held => held.type !== 'FOREIGN_KEY' && held.columns.join(',') === constraint.columns.join(','))) throw this.positionedFailure(kindAt, ORACLE_ERRORS.ORA_02261);
    }
    view.constraints = [...view.constraints, constraint];
  }

  private executeAlterView(stmt: import('../engine/parser/ASTNode').AlterViewStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    if (!this.privileges.mayChangeObject(schema, stmt.name, 'ALTER ANY TABLE')) throw oracleFailureAt(this.offsetOfWord(stmt.schema ?? stmt.name, 0) ?? 0, ORACLE_ERRORS.ORA_01031);
    const view = this.storage.getViewMeta(schema, stmt.name.toUpperCase());
    if (!view) throw missingRelation();
    if (stmt.editioningOnly) this.refuse(ORACLE_ERRORS.ORA_42310);
    try {
      this.withRightsOf(schema, () => this.executeSelect(view.queryAST as SelectStatement));
    } catch (failure) {
      if (failure instanceof OracleError && (failure.code === 'ORA-00942' || failure.code === 'ORA-00904')) {
        (this.catalog as OracleCatalog).setCompilationErrors(schema, view.name, 'VIEW', [{ line: 0, position: 0, text: `${failure.code}: ${failure.message.replace(/^ORA-\d+: /, '')}` }]);
        return emptyResult('Warning: View altered with compilation errors.');
      }
      throw failure;
    }
    (this.catalog as OracleCatalog).setCompilationErrors(schema, view.name, 'VIEW', []);
    (this.catalog as OracleCatalog).markValid('VIEW', schema, view.name);
    if (stmt.constraintChange !== undefined) this.changeViewConstraint(viewAsHolder(view), stmt.constraintChange);
    return emptyResult('View altered.');
  }

  private executeAlterSequence(stmt: AlterSequenceStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const seq = this.storage.getSequence(schema, stmt.name.toUpperCase());
    if (!seq) throw new OracleError(2289, 'sequence does not exist');
    this.requireVisibleObjectChange({ schema, name: stmt.name }, 'ALTER ANY SEQUENCE', ORACLE_ERRORS.ORA_02289, 0, 'ALTER');
    if (stmt.conflictingOrderAt !== undefined) throw this.positionedFailure(stmt.conflictingOrderAt, ORACLE_ERRORS.ORA_02282);
    if (stmt.restart !== undefined) restartSequence(seq, stmt.restart.startWith);
    else alterSequenceMeta(seq, stmt);
    return emptyResult('Sequence altered.');
  }

  // ── ALTER INDEX ───────────────────────────────────────────────────

  private indexPhysical(physical: import('../engine/parser/ASTNode').PhysicalAttributes): Partial<IndexMeta> {
    return {
      ...(physical.pctFree !== undefined ? { pctFree: physical.pctFree } : {}),
      ...(physical.initTrans !== undefined ? { initTrans: physical.initTrans } : {}),
      ...(physical.maxTrans !== undefined ? { maxTrans: physical.maxTrans } : {}),
      ...(physical.logging !== undefined ? { logging: physical.logging } : {}),
      ...(physical.parallel !== undefined ? { parallel: physical.parallel } : {}),
    };
  }

  private changeTableSpace(meta: TableMeta, change: SegmentSpaceChange): void {
    if (meta.temporary === true) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_14451);
    const segment = { owner: meta.schema, name: meta.name };
    if (meta.partitioning === undefined) return this.changeSpaceOf(() => tableSegments(this.storage, meta), meta, meta, { ...segment, type: 'TABLE' }, change);
    if (change.space === 'ALLOCATE') throw this.positionedFailure(this.offsetOfWord(meta.name, 0) ?? 0, ORACLE_ERRORS.ORA_14254);
    for (const partition of meta.partitioning.partitions) this.changeSpaceOf(() => tableSegments(this.storage, meta), partition, partition, { ...segment, type: 'TABLE PARTITION', partition: partition.name }, change);
  }

  private changeIndexSpace(stmt: AlterIndexStatement, target: IndexMeta, table: TableMeta, owner: string, change: SegmentSpaceChange): ResultSet {
    const name = target.name;
    if (!target.local) this.changeSpaceOf(() => tableSegments(this.storage, table), target, null, { owner, name, type: 'INDEX' }, change);
    else {
      if (stmt.partition === undefined && change.space === 'ALLOCATE') throw this.positionedFailure(this.offsetOfWord(name, 0) ?? 0, ORACLE_ERRORS.ORA_14195);
      const written = stmt.partition?.toUpperCase();
      const concerned = indexPartitions(target, table).filter(partition => written === undefined || partition.name === written);
      if (concerned.length === 0) throw this.positionedFailure(stmt.partitionAt ?? 0, ORACLE_ERRORS.ORA_02149);
      for (const partition of concerned) {
        const state: { heldExtents?: readonly HeldExtent[] } = { heldExtents: target.partitionStates?.[partition.tablePartition.name]?.heldExtents };
        this.changeSpaceOf(() => tableSegments(this.storage, table), state, null, { owner, name, type: 'INDEX PARTITION', partition: partition.name }, change);
        changeIndexPartitions(target, table, { heldExtents: state.heldExtents }, candidate => candidate.name === partition.name);
      }
    }
    return emptyResult('Index altered.');
  }

  private changeSpaceOf(
    segments: () => readonly SegmentDescription[], holder: { heldExtents?: readonly HeldExtent[] }, created: { segmentCreated?: boolean } | null,
    identity: Pick<SegmentDescription, 'owner' | 'name' | 'type' | 'partition'>, change: SegmentSpaceChange,
  ): void {
    const segmentOf = (): SegmentDescription | undefined => segments()
      .find(({ owner, name, type, partition }) => owner === identity.owner && name === identity.name && type === identity.type && partition === identity.partition);
    if (change.space === 'DEALLOCATE') {
      const segment = segmentOf();
      if (segment === undefined) return;
      const kept = segment.usedBlocks + Math.ceil((change.bytes ?? 0) / DEFAULT_BLOCK_SIZE);
      holder.heldExtents = trimmedExtents(currentExtents(segment), kept, uniformBlocksOf(this.storage, segment.tablespace));
      return;
    }
    if (created === null && segmentOf() === undefined) throw this.positionedFailure(0, ORACLE_ERRORS.ORA_14220);
    const before = created?.segmentCreated;
    const existed = segmentOf() !== undefined;
    if (created !== null) created.segmentCreated = true;
    try {
      if (!existed) this.requireInitialExtent(segmentOf()!, created!);
      this.allocateExtentsTo(holder, segmentOf()!, change);
    } catch (error) {
      if (created !== null) created.segmentCreated = before;
      throw error;
    }
  }

  private requireInitialExtent({ tablespace, extentBlocks }: SegmentDescription, created: { segmentCreated?: boolean }): void {
    created.segmentCreated = undefined;
    const bytes = extentBlocks[0] * DEFAULT_BLOCK_SIZE;
    const home = this.storage.getTablespace(tablespace);
    const fitsInOneFile = home === undefined || home.datafiles.some(file => this.storage.datafileMaxBytes(file, home.bigfile) >= bytes + TABLESPACE_FILE_HEADER_BYTES);
    const room = fitsInOneFile && this.storage.reserveTablespaceSpace(tablespace, bytes).ok;
    created.segmentCreated = true;
    if (room) return;
    throw this.positionedFailure(0, ORACLE_ERRORS.ORA_01658, tablespace);
  }

  private allocateExtentsTo(holder: { heldExtents?: readonly HeldExtent[] }, segment: SegmentDescription, change: SegmentSpaceChange): void {
    const { owner, name, partition, tablespace } = segment;
    if (change.file !== undefined && !this.storage.getTablespace(tablespace)?.datafiles.some(({ path }) => path === change.file)) {
      throw this.positionedFailure(0, ORACLE_ERRORS.ORA_03283, change.file);
    }
    const uniform = uniformBlocksOf(this.storage, tablespace);
    const current = currentExtents(segment);
    const wanted = Math.ceil((change.bytes ?? 0) / DEFAULT_BLOCK_SIZE);
    const added = requestedExtents(blocksOf(current), wanted, uniform).map((blocks): HeldExtent => (change.file === undefined ? { blocks } : { blocks, file: change.file }));
    this.requireRoom(owner, tablespace, blocksOf(added));
    if (!this.storage.reserveTablespaceSpace(tablespace, blocksOf(added) * DEFAULT_BLOCK_SIZE).ok) {
      const unit = String(extentUnit(blocksOf(current), wanted, uniform));
      if (partition !== undefined) throw this.positionedFailure(0, segment.type.startsWith('INDEX') ? ORACLE_ERRORS.ORA_01683 : ORACLE_ERRORS.ORA_01688, owner, name, partition, unit, tablespace);
      throw this.positionedFailure(0, segment.type === 'INDEX' ? ORACLE_ERRORS.ORA_01654 : ORACLE_ERRORS.ORA_01653, owner, name, unit, tablespace);
    }
    holder.heldExtents = [...current, ...added];
  }

  private alterIndexPartition(stmt: AlterIndexStatement, target: IndexMeta, tableSchema: string): ResultSet {
    if (!target.local) throw this.positionedFailure(this.offsetOfWord(target.name, 0) ?? 0, ORACLE_ERRORS.ORA_14075);
    const table = this.requireTableMeta(tableSchema, target.tableName);
    const written = stmt.partition?.toUpperCase();
    if (stmt.subpartition === true) return this.alterIndexSubpartition(stmt, target, table, written!);
    if (stmt.action === 'REBUILD' && table.partitioning?.subpartitioning !== undefined) throw this.positionedFailure(this.offsetOfWord(target.name, 0) ?? 0, ORACLE_ERRORS.ORA_14287);
    if (written !== undefined && !indexPartitions(target, table).some(({ name }) => name === written)) throw this.positionedFailure(stmt.partitionAt ?? 0, ORACLE_ERRORS.ORA_02149);
    this.requireTablespace(stmt.tablespace, stmt.tablespaceAt);
    const change = stmt.action === 'RENAME_PARTITION' ? { name: stmt.newName!.toUpperCase() }
      : stmt.action === 'REBUILD' ? { unusable: false, heldExtents: undefined, ...(stmt.tablespace === undefined ? {} : { tablespace: stmt.tablespace.toUpperCase() }) } : { unusable: true };
    changeIndexPartitions(target, table, change, ({ name }) => written === undefined || name === written);
    return emptyResult('Index altered.');
  }

  private alterIndexSubpartition(stmt: AlterIndexStatement, target: IndexMeta, table: TableMeta, written: string): ResultSet {
    const known = (table.partitioning?.partitions ?? []).some(partition => (partition.subpartitions ?? []).some(subpartition => subpartition.name === written));
    if (!known) throw this.positionedFailure(stmt.partitionAt ?? 0, ORACLE_ERRORS.ORA_14251);
    this.requireTablespace(stmt.tablespace, stmt.tablespaceAt);
    changeIndexSubpartitions(target, table, subpartition => (subpartition.name === written ? stmt.action !== 'REBUILD' : undefined));
    return emptyResult('Index altered.');
  }

  private localIndexStates(table: TableMeta): { readonly index: IndexMeta; readonly unusable: ReadonlySet<string> }[] {
    return this.storage.getIndexes(table.schema, table.name).filter(index => index.local)
      .map(index => ({ index, unusable: new Set(indexPartitions(index, table).filter(partition => partition.unusable).map(partition => partition.tablePartition.name)) }));
  }

  private splitPartition(table: TableMeta, action: Extract<AlterTableAction, { action: 'SPLIT_PARTITION' }>): void {
    const states = this.localIndexStates(table);
    const { original, parts } = this.partitions.splitPartition(table, action.name, action.forExprs, action.boundExprs, action.into);
    const filled = parts.filter(part => this.partitions.holdsRows(table, table.schema, table.name, part));
    const redistributed = filled.length > 1;
    for (const { index, unusable } of states) {
      const inherited = unusable.has(original);
      replaceIndexPartitions(index, table, [original], new Map(parts.map(part => [part.name, redistributed ? action.updateIndexes !== 'all' : inherited && filled.includes(part)])));
    }
    if (redistributed && action.updateIndexes === undefined) this.invalidateGlobalIndexes(table.schema, table.name);
  }

  private mergePartitions(table: TableMeta, action: Extract<AlterTableAction, { action: 'MERGE_PARTITIONS' }>): void {
    const states = this.localIndexStates(table);
    const { originals, merged } = this.partitions.mergePartitions(table, action.names, action.into);
    const moved = this.partitions.holdsRows(table, table.schema, table.name, merged);
    for (const { index } of states) replaceIndexPartitions(index, table, originals, new Map([[merged.name, moved && action.updateIndexes !== 'all']]));
    if (moved && action.updateIndexes === undefined) this.invalidateGlobalIndexes(table.schema, table.name);
  }

  private exchangePartition(schema: string, tableName: string, action: Extract<AlterTableAction, { action: 'EXCHANGE_PARTITION' }>): void {
    const table = this.requireTableMeta(schema, tableName);
    const target = this.resolveTableTarget(action.schema, action.table);
    const peer = this.requireTableMeta(target.schema, target.name);
    const peerIndexes = this.storage.getIndexes(peer.schema, peer.name);
    const local = this.storage.getIndexes(schema, tableName).filter(index => index.local);
    const twinOf = (index: IndexMeta): IndexMeta | undefined => peerIndexes.find(candidate => sameIndexShape(candidate, index));
    const mismatched = action.includingIndexes && (local.length !== peerIndexes.length || local.some(index => twinOf(index) === undefined));
    const exchanged = action.subpartition
      ? this.partitions.exchangeSubpartition(table, action.name, action.forExprs, peer, action.validation, mismatched)
      : this.partitions.exchangePartition(table, action.name, action.forExprs, peer, action.validation, mismatched);
    for (const index of local) this.exchangeIndexStates(index, table, action.includingIndexes ? twinOf(index) : undefined, peer, exchanged);
    if (!action.includingIndexes) {
      for (const index of peerIndexes) {
        if (index.local) changeIndexPartitions(index, peer, { unusable: true });
        else index.unusable = true;
      }
    }
    if (action.updateIndexes === undefined) this.invalidateGlobalIndexes(schema, tableName);
  }

  private exchangeIndexStates(index: IndexMeta, table: TableMeta, twin: IndexMeta | undefined, peer: TableMeta, exchanged: PartitionMeta): void {
    const outgoing: boolean[] = [];
    if (table.partitioning!.subpartitioning === undefined) {
      outgoing.push(indexPartitionOf(index, exchanged).unusable);
      changeIndexPartitions(index, table, { unusable: twin === undefined || twin.unusable === true }, ({ tablePartition }) => tablePartition === exchanged);
    } else {
      const arriving = twin === undefined ? [] : peer.partitioning === undefined ? [twin.unusable === true] : indexPartitions(twin, peer).map(partition => partition.unusable);
      changeIndexSubpartitions(index, table, (subpartition, position, partition) => {
        if (subpartition !== exchanged && partition !== exchanged) return undefined;
        outgoing.push(subpartitionUnusable(index, partition, subpartition));
        return arriving[subpartition === exchanged ? 0 : position] ?? true;
      });
    }
    if (twin === undefined) return;
    if (peer.partitioning === undefined) twin.unusable = outgoing[0];
    else peer.partitioning.partitions.forEach((partition, position) => changeIndexPartitions(twin, peer, { unusable: outgoing[position] }, ({ tablePartition }) => tablePartition === partition));
  }

  private changeLocalIndexes(table: TableMeta, partition: string | undefined, unusable: boolean): void {
    for (const index of this.storage.getIndexes(table.schema, table.name)) {
      if (index.local) changeIndexPartitions(index, table, { unusable }, ({ tablePartition }) => tablePartition.name === partition);
    }
  }

  private executeAlterIndex(stmt: AlterIndexStatement): ResultSet {
    const schema = this.resolveSchema(stmt.schema);
    const target = this.storage.getIndexes(schema).find(i => i.name === stmt.name.toUpperCase());
    if (!target) throw oracleFailure(ORACLE_ERRORS.ORA_01418);
    this.privileges.requireIndexOperation(schema, 'ALTER ANY INDEX');
    const tableSchema = indexedTableSchemaOf(target, schema);
    if (this.storage.getTableMeta(tableSchema, target.tableName)?.temporary === true) {
      if (stmt.action === 'REBUILD') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_14456);
      if (stmt.action === 'UNUSABLE') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_14451);
    }
    this.invalidateCursorsOn(tableSchema, target.tableName);
    if (stmt.action === 'INVALID_OPTION' || (target.onCluster && stmt.action === 'PHYSICAL' && stmt.physical?.logging === undefined)) refuseIndex(ORACLE_ERRORS.ORA_02243);
    if (target.onCluster && this.clusters.alterIndex(stmt, target, tableSchema)) return emptyResult('Index altered.');
    if (stmt.space !== undefined && stmt.subpartition !== true) return this.changeIndexSpace(stmt, target, this.requireTableMeta(tableSchema, target.tableName), schema, stmt.space);
    if (stmt.partition !== undefined || (stmt.action === 'UNUSABLE' && target.local)) return this.alterIndexPartition(stmt, target, tableSchema);
    if (stmt.action === 'REBUILD') {
      if (target.local) throw this.positionedFailure(this.offsetOfWord(target.name, 0) ?? 0, ORACLE_ERRORS.ORA_14086);
      this.requireTablespace(stmt.tablespace, stmt.tablespaceAt);
      if (stmt.tablespace !== undefined) target.tablespace = stmt.tablespace.toUpperCase();
      const base = this.requireTableMeta(tableSchema, target.tableName);
      this.requireRoom(schema, target.tablespace ?? this.storage.tablespaceOf(base), this.spaceQuota.indexBlocks(base, target.columns));
      if (stmt.compress !== undefined) {
        const prefix = stmt.compress === 'NONE' ? undefined : resolveCompressPrefix(stmt.compress, target.columns.length, target.unique);
        if (prefix === undefined) delete target.compressPrefix; else target.compressPrefix = prefix;
      }
      if (stmt.reverse !== undefined) target.reverse = stmt.reverse;
      if (stmt.physical) Object.assign(target, this.indexPhysical(stmt.physical));
      target.unusable = false;
      delete target.heldExtents;
      if (!this.instance.statistics?.lockedStattype(indexedTableSchemaOf(target, schema), target.tableName)) this.instance.statistics?.gatherIndexStats(schema, target.name);
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'VISIBLE') {
      assertCanBecomeVisible(target, this.storage.getIndexes(tableSchema, target.tableName));
      delete target.visible;
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'INVISIBLE') {
      target.visible = false;
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'COALESCE') return emptyResult('Index altered.');
    if (stmt.action === 'PHYSICAL' && stmt.physical) {
      Object.assign(target, this.indexPhysical(stmt.physical));
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'LOGGING' || stmt.action === 'NOLOGGING') {
      if (stmt.action === 'NOLOGGING') target.logging = false; else delete target.logging;
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'UNUSABLE') {
      target.unusable = true;
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'RENAME' && stmt.newName) {
      const newName = stmt.newName.toUpperCase();
      if (this.storage.getIndexes(schema).some(i => i.name === newName) || this.storage.getTableNames(schema).includes(newName)) {
        throw new OracleError(955, 'name is already used by an existing object');
      }
      this.storage.renameIndex(schema, target.name, newName);
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'MONITORING_USAGE') {
      this.instance.getIndexUsageMonitor()?.beginMonitoring(schema, stmt.name);
      return emptyResult('Index altered.');
    }
    if (stmt.action === 'NOMONITORING_USAGE') {
      this.instance.getIndexUsageMonitor()?.endMonitoringFor(schema, stmt.name);
      return emptyResult('Index altered.');
    }
    throw new OracleError(900, `Unsupported ALTER INDEX action: ${stmt.action}`);
  }

  // ── DCL ───────────────────────────────────────────────────────────

  /** Resolve the grantee list shared by GRANT and REVOKE statements. */
  // ── User/Role management ──────────────────────────────────────────

  // ── Instance commands ─────────────────────────────────────────────

  // ── Expression evaluation ─────────────────────────────────────────

  private callBudget: CallResourceBudget | null = null;
  private callBudgetTicks = 0;
  private readonly sessionMeter = new SessionResourceMeter();

  withCallBudget<T>(run: () => T): T {
    const scope = this.beginCallScope();
    try {
      return scope.run(run);
    } finally {
      scope.end();
    }
  }

  private callCounter = 0;

  /** SQL*Plus bind variables exposed to the anonymous block being run (VARIABLE / :name). */
  returningTypes: ColumnDataType[] = [];
  returningCollector: import('../engine/storage/BaseStorage').CellValue[][] | null = null;
  sqlplusBinds: Map<string, { type: string; value: import('./plsql').Scalar }> | null = null;

  serverOutput = new DbmsOutputBuffer();
  private serverOutputFetched = false;

  openServerOutput(): void {
    if (this.serverOutputFetched || this.context.dbmsOutputDisabled !== false) this.serverOutput = new DbmsOutputBuffer();
    this.serverOutputFetched = this.context.serverOutput === true;
  }

  beginTopLevelCall(): boolean {
    if (this.recursiveDepth > 0 || this.blockText !== null) return false;
    this.callCounter += 1;
    this.staticPlans.clear();
    this.objectActionsSeen.clear();
    return true;
  }

  beginCallScope(): CallScope {
    if (this.callBudget !== null) return PASS_THROUGH_SCOPE;
    const budget = this.openCallBudget();
    if (budget === null) return PASS_THROUGH_SCOPE;
    return {
      run: <T>(run: () => T): T => {
        budget.resume();
        this.callBudget = budget;
        try {
          return run();
        } finally {
          this.callBudget = null;
          budget.suspend();
        }
      },
      end: () => budget.close(),
    };
  }

  private sessionPseudoColumn(name: 'USER' | 'UID'): CellValue {
    const user = this.sessionUser();
    if (name === 'USER') return user;
    return (this.catalog as OracleCatalog).getUser(user.toUpperCase())?.userId ?? null;
  }

  messageLanguage(): string {
    return (this.context.session as { nlsLanguage?: string } | undefined)?.nlsLanguage ?? DEFAULT_MESSAGE_LANGUAGE;
  }

  sessionUser(): string {
    return (this.context.session as OracleSession | undefined)?.sessionUser ?? this.context.currentUser;
  }

  private openCallBudget(): CallResourceBudget | null {
    const catalog = this.catalog as OracleCatalog;
    const engine = catalog.getSecurityEngine();
    if (!engine || this.instance.getParameter('resource_limit')?.toUpperCase() !== 'TRUE') return null;
    const user = catalog.getUser(this.context.currentUser.toUpperCase());
    if (!user) return null;
    const { profiles } = engine;
    const costs = profiles.getResourceCosts();
    const limits: ResourceLimits = {
      cpuPerCallMs: profiles.resolveCpuPerCallCentiseconds(user.profile) * 10,
      cpuPerSessionMs: profiles.resolveCpuPerSessionCentiseconds(user.profile) * 10,
      logicalReadsPerCall: profiles.resolveLogicalReadsPerCall(user.profile),
      logicalReadsPerSession: profiles.resolveLogicalReadsPerSession(user.profile),
      compositeLimit: profiles.resolveCompositeLimit(user.profile),
      costs: {
        cpuPerSession: costs.get('CPU_PER_SESSION') ?? 0,
        logicalReadsPerSession: costs.get('LOGICAL_READS_PER_SESSION') ?? 0,
        connectTime: costs.get('CONNECT_TIME') ?? 0,
        privateSga: costs.get('PRIVATE_SGA') ?? 0,
      },
    };
    const limited = [
      limits.cpuPerCallMs, limits.cpuPerSessionMs, limits.logicalReadsPerCall,
      limits.logicalReadsPerSession, limits.compositeLimit,
    ].some(Number.isFinite);
    if (!limited) return null;
    return new CallResourceBudget(limits, this.sessionMeter, () => performance.now(), () => {
      const session = engine.sessions.getSessionBySid(this.boundSid);
      return session ? engine.sessions.connectedSeconds(session) / 60 : 0;
    });
  }

  private tickCallBudget(): void {
    if (this.callBudget === null || (++this.callBudgetTicks & 255) !== 0) return;
    this.enforceCallBudget();
  }

  private noteLogicalReads(blocks: number): void {
    this.noteStatistic('consistent gets', blocks);
    this.noteStatistic('session logical reads', blocks);
    if (this.callBudget === null) return;
    this.callBudget.noteLogicalReads(blocks);
    this.enforceCallBudget();
  }

  private enforceCallBudget(): void {
    const exceeded = this.callBudget?.evaluate() ?? null;
    if (exceeded === null) return;
    if (exceeded.logoff) {
      const sessions = (this.catalog as OracleCatalog).getSecurityEngine()?.sessions;
      const session = sessions?.getSessionBySid(this.boundSid);
      if (sessions && session) sessions.terminate(session.sid, session.serial, 'KILLED', exceeded);
    }
    throw new OracleError(exceeded.code, exceeded.message);
  }

  evaluateExpression(expr: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue {
    this.tickCallBudget();
    switch (expr.type) {
      case 'Literal':
        if (expr.dataType === 'null') return null;
        if (asTypeInstance(expr.value) !== null) return expr.value as unknown as CellValue;
        if (expr.value instanceof Date) return expr.value;
        if (expr.binaryFloating !== undefined && !Number.isFinite(Number(expr.value))) throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_01426);
        if (expr.dataType === 'number') {
          const literal = Number(expr.value);
          if (expr.binaryFloating === undefined && Math.abs(literal) >= NUMBER_UPPER_BOUND) throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_01426);
          return literal;
        }
        if (expr.dataType === 'timestamp') this.requireLiteralZone(expr);
        if (expr.dataType === 'timestamp' && /\.\d|\s[+-]\d\d:\d\d$/.test(String(expr.value))) return wallLiteralText(String(expr.value));
        if (expr.dataType === 'date' || expr.dataType === 'timestamp') return coerceDateValue(wallLiteralText(String(expr.value))) ?? new Date(String(expr.value));
        return String(expr.value ?? '');

      case 'Identifier': {
        if (this.namesElementObject(expr, columns)) return this.objectBehindAlias(expr.table!, row, columns);
        const attribute = this.attributeOfColumn(expr, columns);
        if (attribute !== null) return this.evaluateExpression(attribute, row, columns);
        const colIdx = this.resolveColumnIndex(expr, columns);
        if (colIdx >= 0 && colIdx < row.length) return this.projecting ? this.presented(row[colIdx], columns[colIdx]) : row[colIdx];
        // Handle schema.sequence.NEXTVAL / CURRVAL (three-part identifier)
        const idName = expr.name.toUpperCase();
        const idTable = (expr as IdentifierExpr).table?.toUpperCase();
        const idSchema = (expr as IdentifierExpr).schema?.toUpperCase();
        if ((idName === 'NEXTVAL' || idName === 'CURRVAL') && idTable) {
          const seqSchema = idSchema || this.context.currentSchema;
          return idName === 'NEXTVAL' || this.statementNextvals.has(idTable)
            ? this.sequenceNextVal(seqSchema, idTable, idSchema !== undefined, row)
            : this.sequenceCurrVal(seqSchema, idTable, idSchema !== undefined);
        }
        // DBMS_RANDOM.VALUE / DBMS_RANDOM.NORMAL (no-parens access)
        const pkgName = idTable;
        if (pkgName === 'DBMS_RANDOM') {
          const fn = expr.name.toUpperCase();
          if (fn === 'VALUE') return Math.random();
          if (fn === 'NORMAL') {
            const u1 = Math.random(), u2 = Math.random();
            return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
          }
        }
        // DBMS_UTILITY (no-parens access)
        if (pkgName === 'DBMS_UTILITY') {
          const fn = expr.name.toUpperCase();
          if (fn === 'GET_TIME') return hostNowMs() % 2147483647;
          if (fn === 'FORMAT_ERROR_BACKTRACE' || fn === 'FORMAT_ERROR_STACK') return '';
        }
        if (pkgName === 'DBMS_FLASHBACK' && idName === 'GET_SYSTEM_CHANGE_NUMBER' && this.privileges.canExecuteSysPackage(pkgName)) return this.instance.getCurrentScn();
        if (pkgName === 'DBMS_TRANSACTION' && idName === 'LOCAL_TRANSACTION_ID') return this.localTransactionId();
        // DBMS_LOB (no-parens access)
        if (pkgName === 'DBMS_LOB') {
          const fn = expr.name.toUpperCase();
          if (fn === 'GETLENGTH') return null;
        }
        // Oracle pseudo-columns
        const clockValue = this.clockPseudoColumn(idName);
        if (clockValue !== undefined) return clockValue;
        if (idName === 'USER' || idName === 'UID') return this.sessionPseudoColumn(idName);
        const floatingConstant = idTable === undefined ? BINARY_FLOATING_CONSTANTS.get(idName) : undefined;
        if (floatingConstant !== undefined) return floatingConstant.value;
        if (idName === 'ROWNUM') return this._currentRowNum || 1;
        const storedName = [idSchema, idTable, idName].filter(part => part !== undefined).join('.');
        if (this.isStoredFunctionName(storedName)) {
          let called: ReturnType<NonNullable<typeof this.commandHost>['execScalarFunctionCall']>;
          try {
            called = this.callFromSql(storedName);
          } catch (failure) {
            if (failure instanceof OracleError && failure.position === undefined && oracleErrorCode(failure.message) === 6553) throw new OracleError(6553, failure.message.replace(/^ORA-\d+: /, ''), expr.position.offset);
            throw failure;
          }
          if (called.handled) return called.value as CellValue;
        }
        // ORA-00904: invalid identifier — mirrors real Oracle behavior
        if (columns.length > 0) {
          const displayName = pkgName ? `${pkgName}.${idName}` : idName;
          throw this.unresolvedColumn(displayName);
        }
        return null;
      }

      case 'Star': return null;

      case 'AttributeAssignExpr': return this.assignedAttribute(expr, row, columns);

      case 'AttributeExpr': {
        const instance = asTypeInstance(this.evaluateExpression(expr.expr, row, columns));
        if (instance === null) return null;
        const at = instance.kind === 'OBJECT' ? instance.attributeNames.indexOf(expr.attribute) : -1;
        if (at < 0) throw this.unknownAttribute(expr);
        return instance.values[at] as CellValue;
      }

      case 'BinaryExpr': {
        const left = this.evaluateExpression(expr.left, row, columns);
        const right = this.evaluateExpression(expr.right, row, columns);
        const multiset = /^MULTISET (UNION|INTERSECT|EXCEPT) (ALL|DISTINCT)$/.exec(expr.operator);
        if (multiset !== null) return this.combinedCollections(multiset[1] as MultisetOperation, multiset[2] === 'DISTINCT', expr, left, right);
        for (const [operand, value] of [[expr.left, left], [expr.right, right]] as const) {
          if (asTypeInstance(value) !== null) throw oracleFailureAt(operand.position.offset, ORACLE_ERRORS.ORA_00932, expr.operator === '||' ? 'CHAR' : 'NUMBER', typeOfCell(value));
        }
        if (expr.operator === '||') {
          for (const operand of [expr.left, expr.right]) {
            if (operand.type === 'Identifier' && this.typeOfExpression(operand, columns)?.name === 'LONG') {
              throw this.positionedFailure(operand.position.offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, 'CHAR', 'LONG');
            }
          }
        }
        if (expr.operator === '||' && (typeof left === 'string' || typeof right === 'string')) {
          const dateAsText = (operand: Expression, value: CellValue): CellValue => (typeof value === 'string' ? this.scalarFunctions.dateTimeAsText(value, this.typeOfExpression(operand, columns)) as string : value);
          const leftText = dateAsText(expr.left, left);
          const rightText = dateAsText(expr.right, right);
          if (leftText !== left || rightText !== right) return this.applyBinaryOp('||', leftText, rightText);
        }
        if (expr.operator === '||' && (typeof left === 'number' || typeof right === 'number')) {
          return this.applyBinaryOp('||', this.binaryFloatingAsText(expr.left, left, columns), this.binaryFloatingAsText(expr.right, right, columns));
        }
        if (typeof left === 'number' && typeof right === 'number' && ['+', '-', '*', '/'].includes(expr.operator) && (right === 0 || !Number.isFinite(left) || !Number.isFinite(right))) {
          const floating = binaryFloatingTypeOf(this.typeOfExpression(expr, columns));
          if (floating !== null) return toBinaryFloating(this.ieeeArithmetic(expr.operator, left, right), floating);
        }
        if (expr.operator === '-' && left !== null && right !== null && typeof left !== 'number' && typeof right !== 'number') {
          const leftType = this.typeOfExpression(expr.left, columns);
          const rightType = this.typeOfExpression(expr.right, columns);
          const difference = intervalPrecisionOf(this.typeOfExpression(expr, columns).name);
          if (isTemporal(leftType) && isTemporal(rightType) && difference !== null) return this.timestampDifference(left, right, difference);
        }
        try {
          const result = this.applyBinaryOp(expr.operator, left, right);
          if (typeof result === 'number' && ['+', '-', '*', '/'].includes(expr.operator) && numberOutsideRange(result) && binaryFloatingTypeOf(this.typeOfExpression(expr, columns)) === null) {
            throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_01426);
          }
          return result;
        } catch (error) {
          if (error instanceof OracleError && error.position === undefined && REFUSED_AT_OPERATOR.has(error.message)) throw new OracleError(oracleErrorCode(error.message), error.message, expr.position.offset);
          if (!(error instanceof OracleError) || error.position !== undefined || error.message !== oracleError(ORACLE_ERRORS.ORA_01722)) throw error;
          const offending = [expr.right, expr.left].find(operand => operand.type === 'Literal' && operand.dataType === 'string');
          if (offending === undefined) throw error;
          throw new OracleError(oracleErrorCode(error.message), error.message, offending.position.offset);
        }
      }

      case 'UnaryExpr': {
        if (expr.operator === 'EXISTS' || expr.operator === 'NOT EXISTS') {
          // EXISTS handled in evaluateCondition, return boolean-ish value here
          const subExpr = expr.operand;
          if (subExpr.type === 'SubqueryExpr') {
            const subResult = this.executeSubquery(subExpr.query, row, columns);
            const exists = subResult.rows.length > 0;
            return expr.operator === 'NOT EXISTS' ? !exists : exists;
          }
          return null;
        }
        if (expr.operator === 'PRIOR') {
          const pathIdx = columns.findIndex(c => c.name === '__CONNECT_BY_PATH__');
          if (pathIdx < 0 || row[pathIdx] === null || row[pathIdx] === undefined) throw new OracleError(1788, 'CONNECT BY clause required in this query block');
          const parent = (row[pathIdx] as unknown as { parent: { row: StorageRow } | null }).parent;
          return parent === null ? null : this.evaluateExpression(expr.operand, parent.row, columns);
        }
        const operand = this.evaluateExpression(expr.operand, row, columns);
        if (expr.operator === '-') return operand === null ? null : -this.toNumber(operand);
        if (expr.operator === '+') return operand;
        if (expr.operator === 'NOT') return operand ? false : true;
        return null;
      }

      case 'SubqueryExpr': {
        // Scalar subquery — execute and return single value
        const subResult = this.executeSubquery(expr.query, row, columns);
        if (subResult.rows.length === 0) return null;
        if (subResult.rows.length > 1) throw new OracleError(1427, 'single-row subquery returns more than one row');
        return subResult.rows[0][expr.selectColumn ?? 0];
      }

      case 'FunctionCall': {
        const hierarchical = expr.name.toUpperCase();
        if (hierarchical === 'CONNECT_BY_ROOT' || hierarchical === 'SYS_CONNECT_BY_PATH') {
          const rootIdx = columns.findIndex(c => c.name === '__CONNECT_BY_ROOT__');
          const pathIdx = columns.findIndex(c => c.name === '__CONNECT_BY_PATH__');
          if (rootIdx < 0 || row[rootIdx] === null || row[rootIdx] === undefined) throw new OracleError(1788, 'CONNECT BY clause required in this query block');
          if (hierarchical === 'CONNECT_BY_ROOT') return this.evaluateExpression(expr.args[0], row[rootIdx] as unknown as StorageRow, columns);
          const separator = String(this.evaluateExpression(expr.args[1], row, columns) ?? '');
          interface PathLink { row: StorageRow; parent: PathLink | null }
          const steps: StorageRow[] = [];
          for (let link = row[pathIdx] as unknown as PathLink | null; link !== null; link = link.parent) steps.push(link.row);
          return steps.reverse().map(step => `${separator}${this.evaluateExpression(expr.args[0], step, columns) ?? ''}`).join('');
        }
        this.requireBuiltinCall(expr);
        return this.evaluateFunction(expr, row, columns);
      }

      case 'CaseExpr':
        return this.evaluateCase(expr, row, columns);

      case 'ParenExpr':
        return this.evaluateExpression(expr.expr, row, columns);

      case 'CastExpr': {
        if (expr.multiset === true) return this.castMultiset(expr, row, columns);
        const operand = this.evaluateExpression(expr.expr, row, columns);
        if (expr.validate !== undefined) return this.validateConversion(expr, operand, row, columns);
        try {
          const casted = this.castOperand(operand, expr.expr, expr.targetType, columns);
          if (typeof casted === 'number' && numberOutsideRange(casted) && binaryFloatingTypeOf(this.typeOfExpression(expr, columns)) === null) throw this.positionedFailure(expr.expr.position.offset, ORACLE_ERRORS.ORA_01426);
          return casted;
        } catch (error) {
          if (!(error instanceof OracleError) || error.position !== undefined) throw error;
          if (error.message === ORACLE_ERRORS.ORA_00902) throw error;
          if (expr.conversionDefault !== undefined && CONVERSION_ERROR_CODES.has(oracleErrorCode(error.message))) {
            try {
              return this.castOperand(this.evaluateExpression(expr.conversionDefault, row, columns), expr.conversionDefault, expr.targetType, columns);
            } catch (failure) {
              if (failure instanceof OracleError && failure.position === undefined) throw new OracleError(oracleErrorCode(failure.message), failure.message, expr.conversionDefault.position.offset);
              throw failure;
            }
          }
          throw new OracleError(oracleErrorCode(error.message), error.message, expr.expr.position.offset);
        }
      }

      case 'SequenceExpr': {
        const seqSchema = expr.schema || this.context.currentSchema;
        const target = this.resolveSequenceTarget(seqSchema, expr.sequenceName, expr.schema !== undefined);
        if (!this.storage.sequenceExists(target.schema, target.name)) throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_02289);
        this.auditObjectAction('SELECT SEQUENCE', target.schema, target.name);
        return expr.operation === 'NEXTVAL' || this.statementNextvals.has(expr.sequenceName.toUpperCase())
          ? this.sequenceNextVal(seqSchema, expr.sequenceName, expr.schema !== undefined, row)
          : this.sequenceCurrVal(seqSchema, expr.sequenceName, expr.schema !== undefined);
      }

      default:
        return null;
    }
  }

  resolveNamedTable(qualifier: string | undefined, name: string): ObjectName {
    try {
      return this.resolveTableTarget(qualifier, name);
    } catch (failure) {
      if (failure instanceof OracleError && failure.position === undefined) throw this.positionedFailure(this.offsetOfWord(name, this._lastSqlText.search(/\bon\b/i)) ?? 0, `${failure.code}: ${failure.message.replace(/^ORA-\d+: /, '')}`);
      throw failure;
    }
  }

  private nextvalSequencesOf(node: unknown, found = new Set<string>()): Set<string> {
    if (Array.isArray(node)) { node.forEach(item => this.nextvalSequencesOf(item, found)); return found; }
    if (node === null || typeof node !== 'object') return found;
    const candidate = node as Expression;
    if (candidate.type === 'SequenceExpr' && candidate.operation === 'NEXTVAL') found.add(candidate.sequenceName.toUpperCase());
    else if (candidate.type === 'Identifier' && candidate.table !== undefined && candidate.name.toUpperCase() === 'NEXTVAL') found.add(candidate.table.toUpperCase());
    else if (candidate.type !== 'SubqueryExpr') for (const [key, value] of Object.entries(node)) if (key !== 'position') this.nextvalSequencesOf(value, found);
    return found;
  }

  private resolveSequenceTarget(schema: string, name: string, qualified: boolean): ObjectName {
    return followSynonyms(this.storage, { schema: schema.toUpperCase(), name: name.toUpperCase() }, {
      exists: ({ schema: owner, name: objectName }) => this.storage.sequenceExists(owner, objectName),
      publicFallback: !qualified,
    });
  }

  /** NEXTVAL: advance the global counter, remember the value per session. */
  private requireReadableSequence(schema: string, name: string, written: string): void {
    if (!this.storage.sequenceExists(schema, name)) throw oracleFailure(ORACLE_ERRORS.ORA_02289);
    if (this.privileges.mayChangeObject(schema, name, 'SELECT ANY SEQUENCE', 'SELECT')) return;
    throw this.privileges.seesObject(schema, name)
      ? oracleFailure(ORACLE_ERRORS.ORA_01031)
      : oracleFailureAt(this.offsetOfWord(written, 0) ?? 0, ORACLE_ERRORS.ORA_00942);
  }

  private sequenceNextVal(schema: string, name: string, qualified: boolean, row: StorageRow): number {
    const { schema: s, name: n } = this.resolveSequenceTarget(schema, name, qualified);
    this.requireReadableSequence(s, n, name);
    let rowMemo = this.rowSequenceValues.get(row);
    if (!rowMemo) { rowMemo = new Map(); this.rowSequenceValues.set(row, rowMemo); }
    const key = `${s}.${n}`;
    const memoized = rowMemo.get(key);
    if (memoized !== undefined) return memoized;
    let val: number;
    try {
      val = this.storage.nextVal(s, n);
    } catch (failure) {
      if (!(failure instanceof SequenceExhausted)) throw failure;
      const message = oracleError(failure.descending ? ORACLE_ERRORS.ORA_08004_BELOW_MINVALUE : ORACLE_ERRORS.ORA_08004, n);
      throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
    }
    this._sessionCurrval.set(key, val);
    rowMemo.set(key, val);
    return val;
  }

  /** CURRVAL: the last NEXTVAL of THIS session — never the global counter
   *  (ORA-08002 before the first NEXTVAL, ORA-02289 if dropped). */
  private sequenceCurrVal(schema: string, name: string, qualified = false): number {
    const { schema: s, name: n } = this.resolveSequenceTarget(schema, name, qualified);
    this.requireReadableSequence(s, n, name);
    const val = this._sessionCurrval.get(`${s}.${n}`);
    if (val === undefined) {
      throw oracleFailure(ORACLE_ERRORS.ORA_08002, n);
    }
    return val;
  }

  /** WHERE / JOIN-ON boundary: only a TRUE predicate passes — UNKNOWN
   *  filters the row out exactly like FALSE (SQL three-valued logic). */
  private listedValues(compared: Expression, value: CellValue, listed: readonly Expression[], row: StorageRow, columns: StorageColMeta[]): CellValue[] {
    const evaluated = listed.map(item => this.evaluateExpression(item, row, columns));
    if (typeof value !== 'string') return evaluated;
    const type = this.typeOfExpression(compared, columns);
    if (dateTimeKindOf(type.name) === null) return evaluated;
    return evaluated.map((item, index) => this.comparedWithDateTime(item, this.typeOfExpression(listed[index], columns), type, listed[index].position.offset));
  }

  private readsTextAsDateTime(compared: Expression, value: CellValue, queried: ResultSet, columns: StorageColMeta[]): boolean {
    return typeof value === 'string' && queried.columns.length > 0 && isCharacterType(queried.columns[0].dataType) && dateTimeKindOf(this.typeOfExpression(compared, columns).name) !== null;
  }

  private queriedValues(compared: Expression, value: CellValue, queried: ResultSet, columns: StorageColMeta[]): CellValue[] {
    const values = queried.rows.map(row => row[0] as CellValue);
    if (!this.readsTextAsDateTime(compared, value, queried, columns)) return values;
    const type = this.typeOfExpression(compared, columns);
    return values.map(item => this.characterAsDateTime(item, queried.columns[0].dataType, type, undefined));
  }

  private isPredicateExpression(expr: Expression): boolean {
    switch (expr.type) {
      case 'BinaryExpr': return ['=', '!=', '<>', '<', '>', '<=', '>=', 'AND', 'OR'].includes(expr.operator.toUpperCase()) || MULTISET_CONDITIONS.has(expr.operator);
      case 'UnaryExpr': return ['NOT', 'EXISTS', 'NOT EXISTS'].includes(expr.operator.toUpperCase()) || COLLECTION_TESTS.has(expr.operator);
      case 'BetweenExpr': case 'InExpr': case 'LikeExpr': case 'IsNullExpr': case 'IsFloatingClassExpr': case 'QuantifiedExpr': return true;
      case 'ParenExpr': return this.isPredicateExpression(expr.expr);
      default: return false;
    }
  }

  private projectExpression(expr: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue {
    if (expr.type === 'FunctionCall' && KEPT_AS_WRITTEN.has(expr.name)) {
      const text = this.evaluateExpression(expr, row, columns);
      return text === null ? null : displayedXml(String(text));
    }
    if (this.rejectableProjections?.has(expr) !== true) return this.isPredicateExpression(expr) ? this.evaluateCondition3VL(expr, row, columns) : this.evaluateExpression(expr, row, columns);
    try {
      return this.evaluateExpression(expr, row, columns);
    } catch (error) {
      if (!(error instanceof OracleError)) throw error;
      return new RejectedCell(this.rejectedValue(expr, row, columns), error) as unknown as CellValue;
    }
  }

  private rejectableProjections: ReadonlySet<Expression> | null = null;

  private dateTimeOperands(leftOperand: Expression, rightOperand: Expression, left: CellValue, right: CellValue, columns: StorageColMeta[]): [CellValue, CellValue] {
    if (typeof left === 'number' && typeof right === 'number') return [left, right];
    const leftType = this.typeOfExpression(leftOperand, columns);
    const rightType = this.typeOfExpression(rightOperand, columns);
    if ((dateTimeKindOf(leftType.name) === null) === (dateTimeKindOf(rightType.name) === null)) return [left, right];
    return dateTimeKindOf(leftType.name) !== null
      ? [left, this.comparedWithDateTime(right, rightType, leftType, rightOperand.position.offset)]
      : [this.comparedWithDateTime(left, leftType, rightType, leftOperand.position.offset), right];
  }

  private comparedWithDateTime(value: CellValue, source: ColumnDataType, target: ColumnDataType, offset: number | undefined): CellValue {
    if (typeof value === 'number') throw oracleFailureAt(offset ?? 0, ORACLE_ERRORS.ORA_00932_EXPRESSION, dateTimeKindOf(target.name)!, 'NUMBER');
    return this.characterAsDateTime(value, source, target, offset);
  }

  private coerceTemporalColumns(tableMeta: TableMeta, row: StorageRow): void {
    tableMeta.columns.forEach((column, i) => {
      const value = row[i];
      if (value !== null && isInterval(column.dataType)) {
        row[i] = intervalForColumn(column.dataType, value);
        return;
      }
      const kind = dateTimeKindOf(column.dataType.name);
      if (kind === null || typeof value !== 'string' || coerceDateValue(value) !== null) return;
      try {
        row[i] = this.implicitDateTime(value, kind);
      } catch (error) {
        const offset = this._lastSqlText.indexOf(`'${value.replace(/'/g, "''")}'`);
        if (!(error instanceof OracleError) || error.position !== undefined || offset < 0) throw error;
        throw new OracleError(oracleErrorCode(error.message), error.message, offset);
      }
    });
  }

  private evaluateCondition(expr: Expression, row: StorageRow, columns: StorageColMeta[]): boolean {
    return this.evaluateCondition3VL(expr, row, columns) === true;
  }

  /**
   * SQL three-valued logic (Kleene): a condition is TRUE, FALSE or
   * UNKNOWN (represented as null). NULL operands make comparisons,
   * LIKE, BETWEEN and IN evaluate to UNKNOWN; AND/OR combine per the
   * standard truth tables and NOT UNKNOWN stays UNKNOWN. CHECK
   * constraints accept TRUE *and* UNKNOWN (see ConstraintValidator
   * wiring), while WHERE keeps only TRUE.
   */
  private evaluateTupleIn(expr: InExpr & { expr: TupleExpr }, row: StorageRow, columns: StorageColMeta[]): boolean | null {
    const needle = expr.expr.items.map(item => this.evaluateExpression(item, row, columns));
    const candidates: CellValue[][] = Array.isArray(expr.values)
      ? expr.values.map(value => (value.type === 'TupleExpr' ? value.items : [value]).map(item => this.evaluateExpression(item, row, columns)))
      : this.executeSubquery(expr.values as unknown as SelectStatement, row, columns).rows.map(r => [...r]);
    let sawUnknown = false;
    for (const candidate of candidates) {
      if (candidate.length !== needle.length) throw new OracleError(oracleErrorCode(candidate.length < needle.length ? ORACLE_ERRORS.ORA_00947 : ORACLE_ERRORS.ORA_00913), (candidate.length < needle.length ? ORACLE_ERRORS.ORA_00947 : ORACLE_ERRORS.ORA_00913).replace(/^ORA-\d+: /, ''));
      let state: boolean | null = true;
      for (let i = 0; i < needle.length; i++) {
        if (needle[i] === null || candidate[i] === null) { state = null; continue; }
        if (!this.applyComparison('=', needle[i], candidate[i])) { state = false; break; }
      }
      if (state === true) return expr.negated ? false : true;
      if (state === null) sawUnknown = true;
    }
    const outcome: boolean | null = sawUnknown ? null : false;
    return expr.negated ? (outcome === null ? null : !outcome) : outcome;
  }

  private factoredDepth = 0;
  private readonly multisets = new MultisetOperators((left, right) => this.compareValues(left, right));

  private combinedCollections(operation: MultisetOperation, distinct: boolean, expr: BinaryExpr, left: CellValue, right: CellValue): CellValue {
    const first = nestedTableAt(left, expr.left.position.offset);
    const second = nestedTableAt(right, expr.right.position.offset);
    if (first === null || second === null) return null;
    this.requireSameCollectionType(first, second, expr.right);
    return this.multisets.combined(operation, distinct, first, second);
  }

  private requireSameCollectionType(first: TypeInstance, second: TypeInstance, written: Expression): void {
    if (qualifiedTypeName(first) !== qualifiedTypeName(second)) {
      throw oracleFailureAt(written.position.offset, ORACLE_ERRORS.ORA_00932, qualifiedTypeName(first), qualifiedTypeName(second));
    }
  }

  private multisetCondition(expr: BinaryExpr, left: CellValue, right: CellValue): boolean | null {
    const outer = nestedTableAt(right, expr.right.position.offset);
    if (expr.operator === 'MEMBER OF') return outer === null || left === null ? null : this.multisets.contains(outer, left);
    const inner = nestedTableAt(left, expr.left.position.offset);
    if (outer === null || inner === null) return null;
    this.requireSameCollectionType(inner, outer, expr.right);
    return this.multisets.includes(outer, inner);
  }

  private comparedInstances(expr: BinaryExpr, left: CellValue, right: CellValue): boolean | null {
    const [first, second] = [asTypeInstance(left), asTypeInstance(right)];
    const array = [first, second].findIndex(instance => instance?.kind === 'VARRAY');
    if (array >= 0) throw oracleFailureAt((array === 0 ? expr.left : expr.right).position.offset, ORACLE_ERRORS.ORA_00932, '-', typeOfCell(array === 0 ? left : right));
    if (first === null || second === null) throw oracleFailureAt((first === null ? expr.left : expr.right).position.offset, ORACLE_ERRORS.ORA_00932, 'UDT', typeOfCell(first === null ? left : right));
    this.requireSameCollectionType(first, second, expr.right);
    if (!INSTANCE_EQUALITIES.has(expr.operator)) throw oracleFailureAt(expr.left.position.offset, ORACLE_ERRORS.ORA_22950);
    const same = this.multisets.equal(left, right);
    return same === null || expr.operator === '=' ? same : !same;
  }

  private multisetFunction(name: string, expr: FunctionCallExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    if (expr.args.length !== (name === 'POWERMULTISET_BY_CARDINALITY' ? 2 : 1)) throw oracleFailureAt(expr.position.offset, ORACLE_ERRORS.ORA_00909);
    const collection = nestedTableAt(this.evaluateExpression(expr.args[0], row, columns), expr.args[0].position.offset);
    if (collection === null) return null;
    if (name === 'CARDINALITY') return collection.values.length;
    if (name === 'SET') return this.multisets.distinctElements(collection);
    return this.multisets.submultisets(collection, name === 'POWERMULTISET' ? null : Number(this.evaluateExpression(expr.args[1], row, columns)));
  }

  private collectedRows(expr: FunctionCallExpr, groupRows: StorageRow[], columns: StorageColMeta[]): CellValue {
    const type = this.typeOfExpression(expr.args[0], columns);
    const values = this.orderedByWithinGroup(expr, groupRows, columns).map(row => this.evaluateExpression(expr.args[0], row, columns)).filter(value => value !== null);
    const collected = new TypeInstance('SYS', COLLECTED_TYPE_NAME, 'NESTED TABLE', [], values, values, isCharacterType(type) ? type.precision : undefined);
    if (expr.distinct !== true) return typeInstanceCell(collected);
    const distinct = asTypeInstance(this.multisets.distinctElements(collected))!.values as CellValue[];
    return typeInstanceCell(collected.holding(expr.withinGroup === undefined ? [...distinct].sort((left, right) => this.compareValues(left, right)) : distinct));
  }

  private evaluateCondition3VL(expr: Expression, row: StorageRow, columns: StorageColMeta[]): boolean | null {
    const not3 = (v: boolean | null): boolean | null => (v === null ? null : !v);
    switch (expr.type) {
      case 'BinaryExpr': {
        if (expr.operator === 'AND') {
          const l = this.evaluateCondition3VL(expr.left, row, columns);
          if (l === false) return false;
          const r = this.evaluateCondition3VL(expr.right, row, columns);
          if (r === false) return false;
          return l === null || r === null ? null : true;
        }
        if (expr.operator === 'OR') {
          const l = this.evaluateCondition3VL(expr.left, row, columns);
          if (l === true) return true;
          const r = this.evaluateCondition3VL(expr.right, row, columns);
          if (r === true) return true;
          return l === null || r === null ? null : false;
        }
        const left = this.evaluateExpression(expr.left, row, columns);
        const right = this.evaluateExpression(expr.right, row, columns);
        if (MULTISET_CONDITIONS.has(expr.operator)) return this.multisetCondition(expr, left, right);
        if (left === null || right === null) return null;
        if (asTypeInstance(left) !== null || asTypeInstance(right) !== null) return this.comparedInstances(expr, left, right);
        if (typeof left === 'number' && typeof right === 'number' && left !== right && Math.fround(left) === Math.fround(right) && this.comparedAsBinaryFloat(expr, columns)) {
          return this.applyComparison(expr.operator, Math.fround(left), Math.fround(right));
        }
        const [leftDate, rightDate] = this.dateTimeOperands(expr.left, expr.right, left, right, columns);
        const [leftPadded, rightPadded] = this.blankPaddedOperands(expr.left, expr.right, leftDate, rightDate, columns);
        return this.applyComparison(expr.operator, leftPadded, rightPadded);
      }
      case 'UnaryExpr':
        if (COLLECTION_TESTS.has(expr.operator)) {
          const collection = nestedTableAt(this.evaluateExpression(expr.operand, row, columns), expr.operand.position.offset);
          if (collection === null) return null;
          return expr.operator === 'IS EMPTY' ? collection.values.length === 0 : this.multisets.isSet(collection);
        }
        if (expr.operator === 'NOT') {
          return not3(this.evaluateCondition3VL(expr.operand, row, columns));
        }
        if (expr.operator === 'EXISTS') {
          if (expr.operand.type === 'SubqueryExpr') {
            const subResult = this.executeSubquery((expr.operand as SubqueryExpr).query, row, columns);
            return subResult.rows.length > 0;
          }
          return false;
        }
        if (expr.operator === 'NOT EXISTS') {
          if (expr.operand.type === 'SubqueryExpr') {
            const subResult = this.executeSubquery((expr.operand as SubqueryExpr).query, row, columns);
            return subResult.rows.length === 0;
          }
          return true;
        }
        return !!this.evaluateExpression(expr, row, columns);
      case 'IsNullExpr': {
        const val = this.evaluateExpression(expr.expr, row, columns);
        return expr.negated ? val !== null : val === null;
      }
      case 'IsFloatingClassExpr': {
        const val = this.evaluateExpression(expr.expr, row, columns);
        if (val === null) return null;
        const number = typeof val === 'number' ? val : this.toNumber(val);
        const matches = expr.floatingClass === 'NAN' ? Number.isNaN(number) : number === Infinity || number === -Infinity;
        return expr.negated ? !matches : matches;
      }
      case 'BetweenExpr': {
        // val BETWEEN low AND high == val >= low AND val <= high, in 3VL.
        const val = this.evaluateExpression(expr.expr, row, columns);
        const low = this.evaluateExpression(expr.low, row, columns);
        const high = this.evaluateExpression(expr.high, row, columns);
        const geLow: boolean | null =
          val === null || low === null ? null : this.compareValues(...this.dateTimeOperands(expr.expr, expr.low, val, low, columns)) >= 0;
        const leHigh: boolean | null =
          val === null || high === null ? null : this.compareValues(...this.dateTimeOperands(expr.expr, expr.high, val, high, columns)) <= 0;
        const inRange: boolean | null =
          geLow === false || leHigh === false ? false
            : geLow === null || leHigh === null ? null : true;
        return expr.negated ? not3(inRange) : inRange;
      }
      case 'QuantifiedExpr': {
        const val = this.evaluateExpression(expr.expr, row, columns);
        if (!Array.isArray(expr.values) && expr.values.columns.length > 1) this.refuse(ORACLE_ERRORS.ORA_00913);
        const candidates = Array.isArray(expr.values)
          ? this.listedValues(expr.expr, val, expr.values, row, columns)
          : this.queriedValues(expr.expr, val, this.executeSubquery(expr.values, row, columns), columns);
        let sawUnknown = false;
        for (const candidate of candidates) {
          const outcome = val === null || candidate === null ? null : this.applyComparison(expr.operator, val, candidate);
          if (outcome === null) { sawUnknown = true; continue; }
          if (expr.quantifier === 'ANY' && outcome) return true;
          if (expr.quantifier === 'ALL' && !outcome) return false;
        }
        if (candidates.length === 0) return expr.quantifier === 'ALL';
        return sawUnknown ? null : expr.quantifier === 'ALL';
      }
      case 'InExpr': {
        // IN is a chain of OR'd equalities: a NULL on either side makes
        // that comparison UNKNOWN, so `x NOT IN (1, NULL)` never passes.
        if (expr.expr.type === 'TupleExpr') return this.evaluateTupleIn(expr as InExpr & { expr: TupleExpr }, row, columns);
        const val = this.evaluateExpression(expr.expr, row, columns);
        const inList = (values: CellValue[]): boolean | null => {
          let sawUnknown = false;
          for (const ev of values) {
            if (val === null || ev === null) { sawUnknown = true; continue; }
            if (asTypeInstance(val) !== null || asTypeInstance(ev) !== null) {
              const same = this.multisets.equal(val, ev);
              if (same === true) return true;
              if (same === null) sawUnknown = true;
              continue;
            }
            if (this.applyComparison('=', val, ev)) return true;
            if (Array.isArray(expr.values) && typeof val === 'string' && typeof ev === 'string' && val !== ev) {
              const peer = expr.values.find(candidate => this.evaluateExpression(candidate, row, columns) === ev);
              if (peer !== undefined) {
                const [paddedVal, paddedEv] = this.blankPaddedOperands(expr.expr, peer, val, ev, columns);
                if (paddedVal === paddedEv) return true;
              }
            }
          }
          return sawUnknown ? null : false;
        };
        let res: boolean | null;
        if (Array.isArray(expr.values)) {
          res = inList(this.listedValues(expr.expr, val, expr.values, row, columns));
        } else {
          // Subquery IN — values is a SelectStatement
          const subStmt = expr.values as unknown as SelectStatement;
          const subResult = this.executeSubquery(subStmt, row, columns);
          const index = this.readsTextAsDateTime(expr.expr, val, subResult, columns) ? null : this.inIndexOf(subResult);
          const probe = index !== null && val !== null && !(typeof val === 'number' && Number.isNaN(val))
            ? (typeof val === 'number' && index.numbers !== null ? index.numbers.has(val)
              : typeof val === 'string' && index.strings !== null && !isInstantText(val) ? index.strings.has(val)
                : undefined)
            : undefined;
          res = probe === undefined
            ? inList(this.queriedValues(expr.expr, val, subResult, columns))
            : probe ? true : index!.hasNull ? null : false;
        }
        return expr.negated ? not3(res) : res;
      }
      case 'LikeExpr': {
        const escapeRaw = expr.escape ? this.evaluateExpression(expr.escape, row, columns) : undefined;
        if (expr.escape !== undefined && (escapeRaw === null || Array.from(String(escapeRaw)).length !== 1)) throw this.positionedFailure(this.operandOffset(expr.escape), ORACLE_ERRORS.ORA_01425);
        const shownText = (operand: Expression): CellValue => {
          const value = this.evaluateExpression(operand, row, columns);
          return typeof value === 'string' || (value as unknown) instanceof Date ? this.scalarFunctions.dateTimeAsText(value as string | Date, this.typeOfExpression(operand, columns)) : value;
        };
        const valRaw = shownText(expr.expr);
        const patternRaw = shownText(expr.pattern);
        if (valRaw === null || patternRaw === null) return null;
        const collation = this.activeCollation(false);
        const val = collation === null ? String(valRaw) : collation.key(String(valRaw));
        const pattern = collation === null ? String(patternRaw) : collation.key(String(patternRaw));
        const regex = likeRegExp(pattern, escapeRaw === undefined ? null : String(escapeRaw));
        if (regex === null) throw this.positionedFailure(this.operandOffset(expr.pattern), ORACLE_ERRORS.ORA_01424);
        const match = regex.test(val);
        return expr.negated ? !match : match;
      }
      case 'ParenExpr':
        return this.evaluateCondition3VL(expr.expr, row, columns);
      default: {
        const v = this.evaluateExpression(expr, row, columns);
        return v === null ? null : !!v;
      }
    }
  }

  /**
   * Execute a subquery in the context of an outer row (for correlated subqueries).
   * Replaces references to outer table aliases with values from the current row.
   */
  private readonly uncorrelatedSubqueries = new Map<SelectStatement, ResultSet>();
  private readonly inIndexes = new WeakMap<ResultSet, InIndex | null>();

  private inIndexOf(result: ResultSet): InIndex | null {
    const standing = this.inIndexes.get(result);
    if (standing !== undefined) return standing;
    const numbers = new Set<number>();
    const strings = new Set<string>();
    let hasNull = false;
    let index: InIndex | null | undefined;
    for (const row of result.rows) {
      const value = row[0];
      if (value === null) { hasNull = true; continue; }
      if (typeof value === 'number' && !Number.isNaN(value)) numbers.add(value);
      else if (typeof value === 'string' && !isInstantText(value)) strings.add(value);
      else { index = null; break; }
    }
    if (index === undefined) {
      if (numbers.size > 0 && strings.size > 0) index = null;
      else index = { numbers: strings.size === 0 ? numbers : null, strings: numbers.size === 0 ? strings : null, hasNull };
    }
    this.inIndexes.set(result, index);
    return index;
  }

  private readonly outerColumnScopes: StorageColMeta[][] = [];

  private executeSubquery(subStmt: SelectStatement, outerRow: StorageRow, outerColumns: StorageColMeta[]): ResultSet {
    const standing = this.uncorrelatedSubqueries.get(subStmt);
    if (standing !== undefined) return standing;
    let readOuterRow = false;
    this.outerColumnScopes.push(outerColumns);
    // Create a patched version that falls back to outer row for unresolved identifiers
    const origMethod = this.evaluateExpression;
    this.evaluateExpression = (expr: Expression, row: StorageRow, columns: StorageColMeta[]): CellValue => {
      if (expr.type === 'Identifier') {
        // First try resolving in inner columns
        const innerIdx = this.resolveColumnIndex(expr, columns);
        if (innerIdx >= 0 && innerIdx < row.length) {
          return this.projecting ? this.presented(row[innerIdx], columns[innerIdx]) : row[innerIdx];
        }
        // Then try outer columns (correlated reference)
        const outerIdx = this.resolveColumnIndex(expr, outerColumns);
        if (outerIdx >= 0 && outerIdx < outerRow.length) {
          readOuterRow = true;
          return this.projecting ? this.presented(outerRow[outerIdx], outerColumns[outerIdx]) : outerRow[outerIdx];
        }
        if (outerIdx >= 0) { readOuterRow = true; return null; }
        for (const [heldRow, scope] of [[row, columns], [outerRow, outerColumns]] as const) {
          const attribute = this.attributeOfColumn(expr, scope);
          if (attribute === null) continue;
          if (scope === outerColumns) readOuterRow = true;
          return heldRow.length === 0 ? null : origMethod.call(this, attribute, heldRow, scope);
        }
        // DBMS_RANDOM without parens
        if ((expr as IdentifierExpr).table?.toUpperCase() === 'DBMS_RANDOM') {
          const fn = (expr as IdentifierExpr).name.toUpperCase();
          if (fn === 'VALUE') return Math.random();
          if (fn === 'NORMAL') {
            const u1 = Math.random(), u2 = Math.random();
            return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
          }
        }
        // Pseudo-columns
        const name = (expr as IdentifierExpr).name.toUpperCase();
        const clockValue = this.clockPseudoColumn(name);
        if (clockValue !== undefined) return clockValue;
        if (name === 'USER' || name === 'UID') return this.sessionPseudoColumn(name);
        if (name === 'ROWNUM') return this._currentRowNum || 1;
        const qualifier = (expr as IdentifierExpr).table?.toUpperCase();
        const callable = [(expr as IdentifierExpr).schema?.toUpperCase(), qualifier, name].filter(part => part !== undefined).join('.');
        if (this.isStoredFunctionName(callable)) {
          const called = this.callFromSql(callable);
          if (called.handled) return called.value as CellValue;
        }
        // ORA-00904: invalid identifier — mirrors real Oracle behavior
        if (columns.length > 0 || outerColumns.length > 0) {
          const tbl = (expr as IdentifierExpr).table?.toUpperCase();
          const displayName = tbl ? `${tbl}.${name}` : name;
          throw this.unresolvedColumn(displayName);
        }
        return null;
      }
      return origMethod.call(this, expr, row, columns);
    };

    try {
      const result = this.executeSelect(subStmt);
      if (!readOuterRow) this.uncorrelatedSubqueries.set(subStmt, result);
      return result;
    } finally {
      this.outerColumnScopes.pop();
      this.evaluateExpression = origMethod;
    }
  }

  /** Scalar SQL functions are evaluated by the dedicated module (SRP). */
  private readonly checkedBranchSets = new WeakSet<object>();

  private assertCompatibleBranches(owner: object, branches: Expression[], columns: StorageColMeta[]): void {
    if (this.checkedBranchSets.has(owner)) return;
    let expected: { family: TypeFamily; name: string } | null = null;
    for (const branch of branches) {
      if (branch.type === 'Literal' && branch.dataType === 'null') continue;
      const type = this.typeOfExpression(branch, columns);
      const family = typeFamily(type);
      if (family === null) continue;
      const name = family === 'DATE' ? dateTimeKindOf(type.name)! : family;
      if (expected === null) expected = { family, name };
      else if (family !== expected.family) throw this.positionedFailure(branch.position.offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, expected.name, name);
    }
    this.checkedBranchSets.add(owner);
  }

  private evaluateFunction(expr: FunctionCallExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    const name = expr.name.toUpperCase();
    if (XML_CALLS.has(name) && (expr.schema === undefined || expr.schema.toUpperCase() === 'SYS')) return this.evaluateXmlCall(expr, row, columns);
    if (expr.schema?.toUpperCase() === 'DBMS_XMLGEN' && XML_GENERATORS.has(name)) return this.generatedXml(name, expr.args.map(argument => this.evaluateExpression(argument, row, columns)));
    if (name === 'COALESCE') this.assertCompatibleBranches(expr, expr.args, columns);
    if (name === 'TO_CHAR' && expr.args.length === 1 && this.typeOfExpression(expr.args[0], columns).baseType === 'RAW') {
      throw this.positionedFailure(expr.args[0].position.offset, ORACLE_ERRORS.ORA_00932_EXPRESSION, 'NUMBER', 'BINARY');
    }
    if (expr.schema === undefined && name in INSTANCE_REFUSING_FUNCTIONS) this.rejectInstanceArgument(name, expr, row, columns);
    if (MULTISET_FUNCTIONS.has(name)) return this.multisetFunction(name, expr, row, columns);
    if (name === 'NVL' && expr.args.length === 2 && this.checkedBranchSets.has(expr) === false) {
      this.checkedBranchSets.add(expr);
      const [first, second] = expr.args;
      if (typeFamily(this.typeOfExpression(first, columns)) === 'NUMBER' && second.type === 'Literal' && second.dataType === 'string' && !Number.isFinite(Number(String(second.value).trim() === '' ? NaN : second.value))) throw this.positionedFailure(second.position.offset, ORACLE_ERRORS.ORA_01722);
    }
    if (name.startsWith('REGEXP_') && expr.args.length > 1 && expr.args[1].type === 'Literal') {
      try {
        return this.scalarFunctions.evaluate(expr, row, columns);
      } catch (error) {
        if (error instanceof OracleError && error.position === undefined && REGEXP_SYNTAX_CODES.has(oracleErrorCode(error.message))) {
          throw new OracleError(oracleErrorCode(error.message), error.message, expr.args[1].position.offset);
        }
        throw error;
      }
    }
    const evaluated = this.scalarFunctions.evaluate(expr, row, columns);
    if (typeof evaluated === 'number' && numberOutsideRange(evaluated) && binaryFloatingTypeOf(this.typeOfExpression(expr, columns)) === null) {
      throw this.positionedFailure(expr.position.offset, ORACLE_ERRORS.ORA_01426);
    }
    return evaluated;
  }

  private validateConversion(expr: CastExpr, operand: CellValue, row: StorageRow, columns: StorageColMeta[]): CellValue {
    const targetName = expr.targetType.name.toUpperCase();
    if (expr.targetType.precision !== undefined && (targetName === 'NUMBER' || targetName === 'FLOAT')) throw oracleFailure(ORACLE_ERRORS.ORA_43910);
    if (targetName === 'FLOAT') throw oracleFailure(ORACLE_ERRORS.ORA_43910);
    if (!VALIDATE_CONVERSION_TARGETS.has(targetName)) throw this.positionedFailure(expr.expr.position.offset, ORACLE_ERRORS.ORA_43908);
    if (operand === null) return 1;
    try {
      const format = expr.validate?.format;
      const target = expr.targetType.name.toUpperCase();
      if (format !== undefined && (target === 'NUMBER' || target === 'DATE')) {
        const arguments_: Expression[] = [expr.expr, format, ...(expr.validate?.nlsParams !== undefined ? [expr.validate.nlsParams] : [])];
        this.evaluateExpression({ type: 'FunctionCall', position: expr.position, name: target === 'NUMBER' ? 'TO_NUMBER' : 'TO_DATE', args: arguments_ } as FunctionCallExpr, row, columns);
      } else {
        this.castOperand(operand, expr.expr, expr.targetType, columns);
      }
      return 1;
    } catch (error) {
      if (error instanceof OracleError) return 0;
      throw error;
    }
  }

  private constructUserType(qualifiedName: string, args: CellValue[], call?: FunctionCallExpr): CellValue | undefined {
    const user = findUserType(this.instance.types, qualifiedName, this.context.currentSchema);
    return user === undefined ? undefined : this.typeElements.instanceOf(user, args.map((value, index) => ({ value, position: call?.args[index]?.position.offset })), call?.position.offset);
  }

  private readonly typeElements: TypeElements;

  objectAttributeCount(qualifiedName: string): number | undefined {
    const user = findUserType(this.instance.types, qualifiedName, this.context.currentSchema);
    return user?.form === 'object' ? user.type.attributes.length : undefined;
  }

  instanceOfUserType(qualifiedName: string, values: readonly CellValue[]): CellValue {
    const user = findUserType(this.instance.types, qualifiedName, this.context.currentSchema);
    return user === undefined ? null : this.typeElements.instanceOf(user, values.map(value => ({ value })));
  }

  private castMultiset(expr: CastExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    const user = findUserType(this.instance.types, expr.targetType.written ?? expr.targetType.name, this.context.currentSchema);
    if (user === undefined || user.form !== 'collection') throw oracleFailure(ORACLE_ERRORS.ORA_00902);
    const query = (expr.expr as import('../engine/parser/ASTNode').SubqueryExpr).query;
    const element = findUserType(this.instance.types, user.type.elemTypeName, user.type.owner);
    const position = query.columns[0]?.expr.position.offset;
    const result = this.executeSubquery(query, row, columns);
    const given = result.rows.map(cells => ({
      value: element === undefined || asTypeInstance(cells[0]) !== null ? cells[0] : this.typeElements.instanceOf(element, cells.map((value, index) => ({ value, position: query.columns[index]?.expr.position.offset })), position),
      position,
    }));
    return this.typeElements.instanceOf(user, given, position);
  }

  objectVisibleToAssert(qualifier: string | null, name: string): boolean {
    const schema = (qualifier ?? this.context.currentSchema).toUpperCase();
    const upper = name.toUpperCase();
    if (relationVisible(this.storage, this.catalog as OracleCatalog, this.context.currentSchema, qualifier, name)) return true;
    if (this.storage.getSequence(schema, upper)) return true;
    return this.catalog.getStoredUnits().some(unit => unit.schema.toUpperCase() === schema && unit.name.toUpperCase() === upper);
  }

  metadataText(name: MetadataFunction, args: CellValue[], calledFrom: readonly string[] = []): CellValue {
    const session = this.context.session as import('./security/OracleSession').OracleSession | undefined;
    const catalog = this.catalog as OracleCatalog;
    const api = new MetadataApi(
      new DictionaryDdl(this.storage, catalog, this.instance.types, session?.ddlTransform),
      this.context.currentSchema,
      catalog.canAccessDictionaryViews(this.context.currentUser),
      calledFrom,
    );
    return api.call(name, args);
  }

  assertRowAllowed(schema: string, table: string, meta: TableMeta, row: StorageRow): void {
    this.constraints.validateConstraints(schema, table, meta, row);
    this.constraints.validateUniqueIndexes(schema, table, meta, row);
  }

  private evaluateCase(expr: CaseExpr, row: StorageRow, columns: StorageColMeta[]): CellValue {
    this.assertCompatibleBranches(expr, [...expr.whenClauses.map(wc => wc.then), ...(expr.elseClause ? [expr.elseClause] : [])], columns);
    if (expr.operand) {
      const val = this.evaluateExpression(expr.operand, row, columns);
      for (const wc of expr.whenClauses) {
        const whenVal = this.evaluateExpression(wc.when, row, columns);
        if (val !== null && whenVal !== null && this.compareValues(val, whenVal) === 0) return this.evaluateExpression(wc.then, row, columns);
      }
    } else {
      for (const wc of expr.whenClauses) {
        if (this.evaluateCondition(wc.when, row, columns)) return this.evaluateExpression(wc.then, row, columns);
      }
    }
    return expr.elseClause ? this.evaluateExpression(expr.elseClause, row, columns) : null;
  }

  // ── Helpers ───────────────────────────────────────────────────────

  private readonly checkedBuiltinCalls = new WeakSet<FunctionCallExpr>();

  private requireBuiltinCall(call: FunctionCallExpr): void {
    if (call.schema === undefined || this.checkedBuiltinCalls.has(call)) return;
    this.checkedBuiltinCalls.add(call);
    const packageName = call.schema.toUpperCase().split('.').pop()!;
    if (!this.isStoredFunctionName(`${packageName}.${call.name.toUpperCase()}`)) requireBuiltinSqlFunction(packageName, call.name.toUpperCase(), call.args.map((value, index) => ({ name: call.argNames?.[index] ?? null, text: value.type === 'Literal' && value.dataType === 'string' })));
  }

  private unresolvedColumn(displayName: string): OracleError {
    const [packageName, member, ...deeper] = displayName.split('.');
    if (member !== undefined && deeper.length === 0) {
      const fault = builtinPackageCallFault(packageName, member, [], 'expression');
      if (fault === 'not-a-function') return oracleFailure(ORACLE_ERRORS.ORA_06553_NOT_A_ROUTINE, member);
      if (fault === 'wrong-arguments') return oracleFailure(ORACLE_ERRORS.ORA_06553, member);
    }
    return displayName === 'LEVEL' ? oracleFailure(ORACLE_ERRORS.ORA_01788) : new OracleError(904, `${quotedIdentifier(displayName)}: invalid identifier`);
  }

  private ambiguousColumn(name: string): OracleError {
    const offset = this.offsetOfWord(name, 0);
    return offset === null ? oracleFailure(ORACLE_ERRORS.ORA_00918) : this.positionedFailure(offset, ORACLE_ERRORS.ORA_00918);
  }

  private resolveColumnIndex(expr: Expression, columns: StorageColMeta[]): number {
    if (expr.type === 'Identifier') {
      const name = expr.name.toUpperCase();
      const table = expr.table?.toUpperCase();
      const qualified = table ? `${table}.${name}` : null;

      // Try qualified match first (e.g., E.DEPT_ID)
      if (qualified) {
        const idx = columns.findIndex(c => {
          const qNames = (c as StorageColMeta & { _qualifiedNames?: string[] })._qualifiedNames;
          if (qNames) return qNames.some(qn => qn.toUpperCase() === qualified);
          return false;
        });
        // If a table qualifier was given, only return qualified match (don't fall through to plain name)
        return idx;
      }

      // Try plain name match (no table qualifier) — check for ambiguity
      const matchingIndices: number[] = [];
      for (let i = 0; i < columns.length; i++) {
        if (columns[i].name === name) matchingIndices.push(i);
      }
      if (matchingIndices.length > 1) throw this.ambiguousColumn(name);
      if (matchingIndices.length === 1) return matchingIndices[0];

      // Try qualified names for unqualified reference — also check ambiguity
      const qMatchIndices: number[] = [];
      for (let i = 0; i < columns.length; i++) {
        const qNames = (columns[i] as StorageColMeta & { _qualifiedNames?: string[] })._qualifiedNames;
        if (qNames && qNames.some(qn => qn.toUpperCase() === name)) qMatchIndices.push(i);
      }
      if (qMatchIndices.length > 1) throw this.ambiguousColumn(name);
      return qMatchIndices.length === 1 ? qMatchIndices[0] : -1;
    }
    if (expr.type === 'Literal' && expr.dataType === 'number') {
      return Number(expr.value) - 1; // 1-based in ORDER BY
    }
    return -1;
  }

  private toNumber(value: CellValue): number {
    if (typeof value === 'number') return value;
    const n = Number(value);
    if (isNaN(n)) throw invalidNumber();
    return n;
  }

  private intervalToDays(value: unknown): number | null {
    if (typeof value !== 'string') return null;
    const interval = parseIntervalText(value);
    return interval === null ? null : intervalDays(interval);
  }

  private timestampDifference(left: CellValue, right: CellValue, precision: IntervalPrecision): CellValue {
    const zoned = zoneTextOf(left) !== undefined || zoneTextOf(right) !== undefined;
    const nanos = (value: CellValue): bigint => {
      const wall = coerceDateValue(value, this.serverZone());
      const fraction = fractionTextOf(value) ?? (value instanceof Date ? String(value.getUTCMilliseconds()).padStart(3, '0') : '');
      const milliseconds = wall !== null && zoned ? instantMsOf(zoneTextOf(value) === undefined ? attachTimeZone(formatDateValue(wall), this.oracleClock().sessionTimeZone) : value, null) : wall?.getTime();
      return BigInt(Math.floor((milliseconds ?? 0) / 1000)) * 1_000_000_000n + BigInt(fraction.padEnd(9, '0').slice(0, 9));
    };
    return formatDayToSecond(nanos(left) - nanos(right), precision.leading, precision.fraction);
  }

  private applyBinaryOp(op: string, left: CellValue, right: CellValue): CellValue {
    if (op === '||') {
      const session = this.context.session as { nlsDateFormat?: string; nls?: NlsSettings } | undefined;
      const locale = session?.nls?.numberLocale();
      const text = (value: CellValue): string => (value instanceof Date
        ? renderDateFormat(coerceDateValue(value, this.serverZone()) ?? value, session?.nlsDateFormat ?? 'DD-MON-RR', 'date', { language: session?.nls?.get('NLS_DATE_LANGUAGE') })
        : implicitCharacterText(value, locale));
      return (left != null ? text(left) : '') + (right != null ? text(right) : '');
    }
    if (left == null || right == null) return null;
    if (typeof left !== 'object' && typeof right !== 'object') {
      const interval = intervalArithmetic(op, left as string | number, right as string | number);
      if (interval !== null) return interval;
    }
    // Date arithmetic: DATE ± NUMBER → DATE, DATE − DATE → NUMBER (days),
    // DATE ± INTERVAL → DATE.
    if (op === '+' || op === '-') {
      const lDate = this.coerceToDateMs(left);
      const rDate = this.coerceToDateMs(right);
      const DAY = 86_400_000;
      const monthsOf = (value: CellValue): number | null => {
        const interval = typeof value === 'string' ? parseIntervalText(value) : null;
        return interval?.kind === 'YEAR TO MONTH' ? interval.months : null;
      };
      const shiftMonths = (stamp: CellValue, months: number): CellValue => {
        const wall = coerceDateValue(stamp, this.serverZone());
        if (wall === null) return null;
        const shifted = addMonths(wall, op === '+' ? months : -months);
        if (shifted.getUTCDate() !== wall.getUTCDate()) throw new OracleError(1839, 'date not valid for month specified');
        return formatDateValue(shifted);
      };
      const rightMonths = lDate !== null ? monthsOf(right) : null;
      if (rightMonths !== null) return shiftMonths(left, rightMonths);
      const leftMonths = rDate !== null && op === '+' ? monthsOf(left) : null;
      if (leftMonths !== null) return shiftMonths(right, leftMonths);
      // INTERVAL handling — convert to fractional days, fall into number path.
      const lInt = lDate === null ? this.intervalToDays(left) : null;
      const rInt = rDate === null ? this.intervalToDays(right) : null;
      const lNum = lInt ?? (typeof left === 'number' ? left : null);
      const rNum = rInt ?? (typeof right === 'number' ? right : null);

      if (lDate !== null && rDate !== null) {
        if (op === '-') return (lDate - rDate) / DAY;
        throw oracleFailure(ORACLE_ERRORS.ORA_00975);
      } else if (lDate !== null) {
        const days = rNum ?? this.toNumber(right);
        if (!Number.isNaN(days)) {
          return shiftedDateText(op === '+' ? lDate + days * DAY : lDate - days * DAY) + (rInt === null ? '' : this.keptFraction(left, days * DAY));
        }
      } else if (rDate !== null && op === '+') {
        const days = lNum ?? this.toNumber(left);
        if (!Number.isNaN(days)) {
          return shiftedDateText(rDate + days * DAY) + (lInt === null ? '' : this.keptFraction(right, days * DAY));
        }
      }
    }
    const l = this.toNumber(left);
    const r = this.toNumber(right);
    switch (op) {
      case '+': return l + r;
      case '-': return l - r;
      case '*': return l * r;
      case '/': if (r === 0) throw oracleFailure(ORACLE_ERRORS.ORA_01476); return l / r;
      default: return this.applyComparison(op, left, right) ? 1 : 0;
    }
  }

  /**
   * Detects an Oracle-shaped date scalar — either a JS `Date` or an
   * ISO-ish string `YYYY-MM-DD[ T]HH:MM:SS[.fff[Z]]`. Returns its epoch
   * milliseconds, or `null` if the value is not a date.
   */
  private coerceToDateMs(value: CellValue): number | null {
    if (value instanceof Date) return coerceDateValue(value, this.serverZone())?.getTime() ?? null;
    // Comparison demands a full timestamp: a bare YYYY-MM-DD or a pure
    // numeric string ("1", "100") must NOT be treated as a date here.
    if (typeof value !== 'string') return null;
    if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(value)) return null;
    return coerceDateValue(value, this.serverZone())?.getTime() ?? null;
  }


  private withBinaryFloatPrecision(result: ResultSet): ResultSet {
    const floats = result.columns.flatMap((column, index) => (binaryFloatingTypeOf(column.dataType) === 'BINARY_FLOAT' ? [index] : []));
    if (floats.length === 0) return result;
    const inexact = (row: Row): boolean => floats.some(index => typeof row[index] === 'number' && toBinaryFloating(row[index] as number, 'BINARY_FLOAT') !== row[index]);
    if (!result.rows.some(inexact)) return result;
    const rows = result.rows.map(row => (inexact(row) ? row.map((value, index) => (floats.includes(index) && typeof value === 'number' ? toBinaryFloating(value, 'BINARY_FLOAT') : value)) : row));
    return { ...result, rows };
  }

  private keptFraction(stamp: CellValue, shiftMilliseconds: number): string {
    const digits = typeof stamp === 'string' ? /\.(\d+)$/.exec(stamp)?.[1] : undefined;
    return digits !== undefined && Number.isInteger(shiftMilliseconds / 1000) ? `.${digits}` : '';
  }

  private implicitDateText(value: string | Date): string {
    return String(this.scalarFunctions.dateTimeAsText(value, DATE_COLUMN_TYPE));
  }

  private binaryFloatingAsText(expr: Expression, value: CellValue, columns: StorageColMeta[]): CellValue {
    if (typeof value !== 'number') return value;
    const floating = binaryFloatingTypeOf(this.typeOfExpression(expr, columns));
    return floating === null ? value : binaryFloatingText(toBinaryFloating(value, floating), floating);
  }

  private ieeeArithmetic(op: string, left: number, right: number): number {
    switch (op) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      default: return left / right;
    }
  }

  private blankPaddedOperands(leftExpr: Expression, rightExpr: Expression, left: CellValue, right: CellValue, columns: StorageColMeta[]): [CellValue, CellValue] {
    if (typeof left !== 'string' || typeof right !== 'string' || left === right || left.trimEnd() !== right.trimEnd()) return [left, right];
    const padded = (expr: Expression): boolean => (expr.type === 'Literal' && typeof expr.value === 'string')
      || ['CHAR', 'NCHAR'].includes(this.typeOfExpression(expr, columns).name.toUpperCase());
    return padded(leftExpr) && padded(rightExpr) ? [left.trimEnd(), right.trimEnd()] : [left, right];
  }

  private comparedAsBinaryFloat(expr: BinaryExpr, columns: StorageColMeta[]): boolean {
    const operands = [binaryFloatingTypeOf(this.typeOfExpression(expr.left, columns)), binaryFloatingTypeOf(this.typeOfExpression(expr.right, columns))];
    return strongerBinaryFloatingType(operands) === 'BINARY_FLOAT';
  }

  private applyComparison(op: string, left: CellValue, right: CellValue): boolean {
    if (left === null || right === null) return false;
    if ((typeof left === 'number' && typeof right === 'string') || (typeof left === 'string' && typeof right === 'number')) {
      const text = typeof left === 'string' ? left : (right as string);
      if (text.trim() === '' || Number.isNaN(Number(text.trim()))) throw invalidNumber();
    }
    const cmp = this.compareValues(left, right);
    switch (op) {
      case '=': return cmp === 0;
      case '<>': case '!=': return cmp !== 0;
      case '<': return cmp < 0;
      case '>': return cmp > 0;
      case '<=': return cmp <= 0;
      case '>=': return cmp >= 0;
      default: return false;
    }
  }

  /**
   * Comparator for one ORDER BY item. Oracle treats NULL as the largest
   * value: last in ASC, first in DESC — unless an explicit NULLS
   * FIRST/LAST overrides the default. The override applies regardless of
   * direction, so NULL placement is decided here, before the DESC flip.
   */
  private compareWithOrderSpec(
    a: CellValue, b: CellValue,
    spec: Pick<OrderByItem, 'direction' | 'nullsPosition'>,
  ): number {
    const aNull = a === null || a === undefined;
    const bNull = b === null || b === undefined;
    if (aNull || bNull) {
      if (aNull && bNull) return 0;
      const nullsFirst = spec.nullsPosition
        ? spec.nullsPosition === 'FIRST'
        : spec.direction === 'DESC';
      return aNull === nullsFirst ? -1 : 1;
    }
    const cmp = this.compareValues(a, b, true);
    return spec.direction === 'DESC' ? -cmp : cmp;
  }

  /** Oracle 3-way comparison — shared with the SQL function registry. */
  private collatedKey(values: readonly CellValue[]): string {
    const collation = this.activeCollation(false);
    return JSON.stringify(collation === null ? values : values.map(value => (typeof value === 'string' ? collation.key(value) : value)));
  }

  private activeCollation(forOrder: boolean): Collation | null {
    const nls = (this.context.session as { nls?: NlsSettings } | undefined)?.nls;
    if (nls === undefined) return null;
    if (!forOrder && nls.get('NLS_COMP') === 'BINARY') return null;
    return collationFor(nls.get('NLS_SORT'));
  }

  private compareValues(a: CellValue, b: CellValue, forOrder = false): number {
    if (typeof a === 'string' && typeof b === 'string') {
      const collation = this.activeCollation(forOrder);
      if (collation !== null) return collation.compare(a, b);
    }
    const instant = (value: CellValue): boolean =>
      (value instanceof Date && !(value instanceof WallDate)) || isInstantText(value);
    if (!instant(a) && !instant(b)) return compareOracleValues(a, b);
    const zone = this.serverZone();
    const wall = (value: CellValue): CellValue => (instant(value) ? coerceDateValue(value, zone) : value);
    return compareOracleValues(wall(a), wall(b));
  }

  private expandSelectItems(items: SelectItem[], columns: StorageColMeta[]): { name: string; alias?: string; colIndex: number; dataType: import('../engine/catalog/DataType').ColumnDataType; expr?: Expression }[] {
    const result: { name: string; alias?: string; colIndex: number; dataType: import('../engine/catalog/DataType').ColumnDataType; expr?: Expression }[] = [];
    for (const item of items) {
      if (item.expr.type === 'Star') {
        const starTable = (item.expr as StarExpr).table?.toUpperCase();
        if (starTable && columns.length > 0) {
          // table.* — validate the table alias exists in columns
          const hasTable = columns.some(c => {
            const qNames = (c as StorageColMeta & { _qualifiedNames?: string[] })._qualifiedNames;
            return qNames?.some(qn => qn.toUpperCase().startsWith(starTable + '.'));
          });
          if (!hasTable) {
            throw new OracleError(904, `"${starTable}".*: invalid identifier`);
          }
          // Only include columns from this table
          for (const col of columns) {
            const qNames = (col as StorageColMeta & { _qualifiedNames?: string[] })._qualifiedNames;
            if ((col as { invisible?: boolean }).invisible) continue;
            if (qNames?.some(qn => qn.toUpperCase().startsWith(starTable + '.'))) {
              result.push({ name: col.name, colIndex: col.ordinalPosition, dataType: col.dataType });
            }
          }
        } else {
          for (const col of columns) {
            if ((col as { invisible?: boolean }).invisible) continue;
            result.push({ name: col.name, colIndex: col.ordinalPosition, dataType: col.dataType });
          }
        }
      } else if (item.expr.type === 'Identifier') {
        const colIdx = this.resolveColumnIndex(item.expr, columns);
        if (colIdx >= 0) {
          result.push({ name: this.identifierHeading(item.expr, columns), alias: item.alias, colIndex: colIdx, dataType: columns[colIdx].dataType });
        } else {
          const name = item.expr.name.toUpperCase();
          const table = (item.expr as IdentifierExpr).table?.toUpperCase();
          // Check if it's a known pseudo-column or package reference
          const knownPseudo = (!table && PSEUDO_COLUMN_NAMES.includes(name)) || this.namesElementObject(item.expr, columns) || this.attributeOfColumn(item.expr, columns) !== null;
          const knownPackage = !!table && ['DBMS_RANDOM', 'DBMS_UTILITY', 'DBMS_LOB'].includes(table);
          const correlated = this.outerColumnScopes.some(scope => this.resolveColumnIndex(item.expr, scope) >= 0);
          if (!knownPseudo && !knownPackage && !correlated && columns.length > 0 && !this.isStoredFunctionName([item.expr.schema?.toUpperCase(), table, name].filter(part => part !== undefined).join('.'))) {
            const displayName = table ? `${table}.${name}` : name;
            throw this.unresolvedColumn(displayName);
          }
          const attribute = this.attributeOfColumn(item.expr, columns);
          result.push({ name: item.alias || (attribute === null ? name : `${table}.${name}`), colIndex: -1, dataType: this.typeOfExpression(attribute ?? item.expr, columns), expr: item.expr });
        }
      } else {
        const alias = item.alias || writtenName(item.sourceText || this.exprToString(item.expr)).toUpperCase();
        result.push({ name: alias, alias: item.alias, colIndex: -1, dataType: this.selectItemType(item.expr, columns), expr: item.expr });
      }
    }
    return result;
  }

  private invalidateTriggersOf(schema: string, tableName: string, columns?: readonly string[]): void {
    const table = this.storage.getTableMeta(schema, tableName);
    const word = (name: string): RegExp => new RegExp(`(?<![\\w$#\\uE000-\\uEFFF])${name.replace(/[$#]/g, '\\$&')}(?![\\w$#\\uE000-\\uEFFF])`, 'i');
    const mentions = (trigger: TriggerMeta): boolean => {
      if (columns === undefined) return true;
      const text = `${trigger.body} ${trigger.whenCondition ?? ''}`;
      if (columns.some(column => word(column).test(text))) return true;
      const referencesColumns = /:\s*(?:NEW|OLD)\s*\./i.test(text) || (table?.columns ?? []).some(column => word(column.name).test(text));
      return !referencesColumns;
    };
    for (const trigger of this.storage.getAllTriggers()) {
      if (trigger.tableSchema.toUpperCase() === schema && trigger.tableName.toUpperCase() === tableName && mentions(trigger)) trigger.valid = false;
    }
  }

  sequenceVisible(qualifier: string | null, name: string): boolean {
    const target = this.resolveSequenceTarget(qualifier ?? this.context.currentSchema, name, qualifier !== null);
    return this.storage.sequenceExists(target.schema, target.name);
  }

  accessFailure(qualifier: string | null, name: string, operation: DmlOperation): string | null {
    try {
      const { schema, name: target } = this.resolveTableTarget(qualifier ?? undefined, name);
      if (this.storage.getViewMeta(schema, target) || this.storage.getTableMeta(schema, target)) this.privileges.requireObjectAccess(schema, target, operation);
      return null;
    } catch (error) {
      return error instanceof OracleError ? error.message : null;
    }
  }

  accessFailureWithoutRoles(qualifier: string | null, name: string, operation: DmlOperation): string | null {
    return this.privileges.withoutRoles(() => this.accessFailure(qualifier, name, operation));
  }

  private static readonly unknownFunctions = new Map<string, boolean>();

  isUnknownSqlFunction(name: string): boolean {
    const known = OracleExecutor.unknownFunctions.get(name);
    if (known !== undefined) return known;
    const position = { offset: 0, line: 1, column: 1 };
    let unknown = false;
    if (!isAggregateFunction(name) && resolveWindowFunction(name) === undefined) {
      try {
        this.evaluateExpression({ type: 'FunctionCall', name, args: [], position } as FunctionCallExpr, [], []);
      } catch (error) {
        unknown = error instanceof OracleError && error.message.startsWith(oracleError(ORACLE_ERRORS.ORA_00904, writtenName(name)));
      }
    }
    OracleExecutor.unknownFunctions.set(name, unknown);
    return unknown;
  }

  private isStoredFunctionName(name: string): boolean {
    return this.commandHost?.hasStoredFunction(this, name) === true;
  }

  private exprToString(expr: Expression): string {
    switch (expr.type) {
      case 'Literal': return String(expr.value ?? 'NULL');
      case 'Identifier': return [expr.schema, expr.table, expr.name].filter((part): part is string => part !== undefined).join('.');
      case 'Star': return expr.table === undefined ? '*' : `${expr.table}.*`;
      case 'FunctionCall': return `${expr.name}(${expr.distinct ? 'DISTINCT ' : ''}${expr.args.map((argument) => this.exprToString(argument)).join(',')})`;
      case 'BinaryExpr': return `${this.exprToString(expr.left)} ${expr.operator} ${this.exprToString(expr.right)}`;
      default: return 'EXPR';
    }
  }

}


