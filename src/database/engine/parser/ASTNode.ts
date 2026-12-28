/**
 * ASTNode — Abstract Syntax Tree nodes for SQL statements.
 *
 * Shared across all SQL dialects. Dialect-specific nodes (e.g., Oracle's
 * CONNECT BY, PG's RETURNING) extend these base interfaces.
 *
 * All nodes carry a `position` for error reporting.
 */

import type { SourcePosition } from '../lexer/Token';
import type { XPathExpression } from '../../oracle/xml/XPathSyntax';

// ── Base ────────────────────────────────────────────────────────────

export interface ASTNode {
  type: string;
  position: SourcePosition;
}

// ── Expressions ─────────────────────────────────────────────────────

export interface LiteralExpr extends ASTNode {
  type: 'Literal';
  dataType: 'number' | 'string' | 'null' | 'boolean' | 'date' | 'timestamp' | 'interval';
  value: string | number | null | boolean | Date;
  binaryFloating?: 'BINARY_DOUBLE' | 'BINARY_FLOAT';
  emptyString?: boolean;
  aggregatedXml?: boolean;
  settledAs?: import('../catalog/DataType').ColumnDataType;
  written?: string;
  intervalPrecision?: { readonly leading: number; readonly fraction: number };
}

export interface IntervalLiteralText {
  readonly text: string;
  readonly textOffset: number;
  readonly fields: readonly string[];
  readonly precisions: ReadonlyArray<{ readonly field: string; readonly value: number; readonly offset: number }>;
}

export interface IdentifierExpr extends ASTNode {
  type: 'Identifier';
  /** Optional schema/table qualifier */
  schema?: string;
  table?: string;
  name: string;
  outerJoin?: boolean;
}

export interface StarExpr extends ASTNode {
  type: 'Star';
  /** Optional table qualifier: table.* */
  table?: string;
}

export interface BinaryExpr extends ASTNode {
  type: 'BinaryExpr';
  operator: string;
  left: Expression;
  right: Expression;
}

export interface UnaryExpr extends ASTNode {
  type: 'UnaryExpr';
  operator: string; // NOT, -, +, EXISTS
  operand: Expression;
}

export interface QuantifiedExpr extends ASTNode {
  type: 'QuantifiedExpr';
  expr: Expression;
  operator: string;
  quantifier: 'ANY' | 'ALL';
  values: Expression[] | SelectStatement;
}

export interface TupleExpr extends ASTNode {
  type: 'TupleExpr';
  items: Expression[];
}

export interface BetweenExpr extends ASTNode {
  type: 'BetweenExpr';
  expr: Expression;
  low: Expression;
  high: Expression;
  negated: boolean;
}

export interface InExpr extends ASTNode {
  type: 'InExpr';
  expr: Expression;
  values: Expression[] | SelectStatement;
  negated: boolean;
}

export interface LikeExpr extends ASTNode {
  type: 'LikeExpr';
  expr: Expression;
  pattern: Expression;
  escape?: Expression;
  negated: boolean;
}

export interface IsNullExpr extends ASTNode {
  type: 'IsNullExpr';
  expr: Expression;
  negated: boolean;
}

export interface IsFloatingClassExpr extends ASTNode {
  type: 'IsFloatingClassExpr';
  expr: Expression;
  negated: boolean;
  floatingClass: 'NAN' | 'INFINITE';
}

export interface FunctionCallExpr extends ASTNode {
  type: 'FunctionCall';
  schema?: string;
  name: string;
  args: Expression[];
  argNames?: (string | null)[];
  distinct?: boolean;
  /** Analytic window specification */
  over?: WindowSpec;
  withinGroup?: OrderByItem[];
  keep?: { rank: 'FIRST' | 'LAST'; orderBy: OrderByItem[] };
  ignoreNulls?: boolean;
  fromLast?: boolean;
  conversionDefault?: Expression;
  listaggOverflow?: { truncate: boolean; indicator: string; withCount: boolean };
  xml?: XmlCallDetail;
}

export interface XmlCallDetail {
  form?: 'DOCUMENT' | 'CONTENT';
  attributes?: readonly string[];
  names?: ReadonlyArray<string | null>;
  targetType?: TypeSpec;
  indent?: number;
  encoding?: string;
  version?: string;
  standalone?: string;
  query?: XPathExpression;
}

export interface XmlPassedValue { expr: Expression; name: string | null }

export interface XmlTableColumn { name: string; type: TypeSpec | null; path: XPathExpression | null; defaultValue: Expression | null }

export interface XmlTableRef extends ASTNode {
  type: 'XmlTableRef';
  query: XPathExpression;
  passed: XmlPassedValue[];
  namespaces?: Readonly<Record<string, string>>;
  columns: XmlTableColumn[] | null;
  optional?: true;
  alias?: string;
}

export interface CaseExpr extends ASTNode {
  type: 'CaseExpr';
  /** Simple CASE: the value being compared */
  operand?: Expression;
  whenClauses: { when: Expression; then: Expression }[];
  elseClause?: Expression;
}

export interface SubqueryExpr extends ASTNode {
  type: 'SubqueryExpr';
  query: SelectStatement;
  selectColumn?: number;
}

export interface CastExpr extends ASTNode {
  type: 'CastExpr';
  expr: Expression;
  targetType: TypeSpec;
  multiset?: true;
  conversionDefault?: Expression;
  validate?: { format?: Expression; nlsParams?: Expression };
}

export interface SequenceExpr extends ASTNode {
  type: 'SequenceExpr';
  schema?: string;
  sequenceName: string;
  operation: 'NEXTVAL' | 'CURRVAL';
}

export interface BindVariableExpr extends ASTNode {
  type: 'BindVariable';
  name: string;
}

export interface ParenExpr extends ASTNode {
  type: 'ParenExpr';
  expr: Expression;
}

/** Union of all expression types. */
export type Expression =
  | LiteralExpr | IdentifierExpr | StarExpr
  | BinaryExpr | UnaryExpr
  | BetweenExpr | InExpr | LikeExpr | IsNullExpr | IsFloatingClassExpr | QuantifiedExpr | TupleExpr
  | FunctionCallExpr | CaseExpr | SubqueryExpr
  | CastExpr | SequenceExpr | BindVariableExpr | ParenExpr | AttributeExpr | AttributeAssignExpr;

export interface AttributeAssignExpr extends ASTNode {
  type: 'AttributeAssignExpr';
  table: { schema: string; name: string; alias: string };
  holder: Expression;
  column: string;
  path: string[];
  value: Expression;
}

export interface AttributeExpr extends ASTNode {
  type: 'AttributeExpr';
  expr: Expression;
  attribute: string;
}

// ── Type specifications ─────────────────────────────────────────────

export interface TypeSpec extends ASTNode {
  type: 'TypeSpec';
  name: string;
  precision?: number;
  scale?: number;
  lengthUnit?: 'CHAR' | 'BYTE';
  written?: string;
}

// ── Window / Analytic ───────────────────────────────────────────────

export interface WindowSpec {
  partitionBy?: Expression[];
  orderBy?: OrderByItem[];
  frame?: WindowFrame;
}

export interface WindowFrame {
  type: 'ROWS' | 'RANGE';
  start: FrameBound;
  end?: FrameBound;
}

export interface FrameBound {
  type: 'UNBOUNDED_PRECEDING' | 'UNBOUNDED_FOLLOWING' | 'CURRENT_ROW' | 'PRECEDING' | 'FOLLOWING';
  value?: Expression;
}

// ── Select Items & Clauses ──────────────────────────────────────────

export interface SelectItem extends ASTNode {
  type: 'SelectItem';
  expr: Expression;
  alias?: string;
  sourceText?: string;
}

export interface OrderByItem extends ASTNode {
  type: 'OrderByItem';
  expr: Expression;
  direction: 'ASC' | 'DESC';
  nullsPosition?: 'FIRST' | 'LAST';
}

// ── Table References ────────────────────────────────────────────────

export interface VersionsClause {
  readonly kind: 'TIMESTAMP' | 'SCN';
  readonly low: Expression | null;
  readonly high: Expression | null;
}

export interface TableRef extends ASTNode {
  type: 'TableRef';
  schema?: string;
  name: string;
  alias?: string;
  dbLink?: string;
  partition?: string;
  partitionFor?: Expression[];
  subpartition?: string;
  versions?: VersionsClause;
  asOf?: { kind: 'TIMESTAMP' | 'SCN'; expr: Expression };
  sample?: { percent: number; block: boolean; seed?: number };
  pivot?: PivotClause;
  inlineQuery?: SelectStatement;
  collection?: SelectStatement;
  restriction?: ViewRestrictionClause;
}

export interface PivotAggregate { fn: string; column?: string; star?: boolean; alias?: string }
export interface PivotValue { literal: string | number | null; label?: string }

export type PivotClause =
  | { kind: 'PIVOT'; aggregates: PivotAggregate[]; forColumns: string[]; values: PivotValue[][] }
  | { kind: 'UNPIVOT'; includeNulls: boolean; valueColumns: string[]; keyColumns: string[]; entries: { columns: string[]; labels: Array<string | number | null> }[] };

export type SetOperator = 'UNION' | 'UNION_ALL' | 'INTERSECT' | 'MINUS';

export interface SubqueryTableRef extends ASTNode {
  type: 'SubqueryTableRef';
  query: SelectStatement;
  alias: string;
  pivot?: PivotClause;
  lateral?: boolean;
  enclosed?: boolean;
}

export interface JoinClause extends ASTNode {
  type: 'JoinClause';
  joinType: 'INNER' | 'LEFT' | 'RIGHT' | 'FULL' | 'CROSS' | 'NATURAL';
  natural?: boolean;
  table: TableReference;
  on?: Expression;
  using?: string[];
}

export interface JsonTableColumn {
  name: string;
  kind: 'PATH' | 'EXISTS' | 'ORDINALITY' | 'NESTED';
  type?: TypeSpec;
  path?: string;
  defaultOnEmpty?: string | number | null;
  nested?: JsonTableColumn[];
}

export interface JsonTableRef extends ASTNode {
  type: 'JsonTableRef';
  document: Expression;
  path: string;
  columns: JsonTableColumn[];
  alias?: string;
}

export interface TableFunctionRef extends ASTNode {
  type: 'TableFunctionRef';
  optional?: true;
  source: Expression;
  name: string[];
  args: Expression[];
  argNames?: (string | null)[];
  alias?: string;
}

export type TableReference = TableRef | SubqueryTableRef | JsonTableRef | XmlTableRef | TableFunctionRef;

// ── WITH clause (CTE) ──────────────────────────────────────────────

export interface WithClause extends ASTNode {
  type: 'WithClause';
  recursive: boolean;
  ctes: CTEDefinition[];
}

export interface CTEDefinition extends ASTNode {
  type: 'CTEDefinition';
  name: string;
  columns?: string[];
  query: SelectStatement;
  search?: { breadthFirst: boolean; keys: OrderByItem[]; setName: string; setOffset: number };
  cycle?: { columns: string[]; columnOffsets: number[]; setName: string; markValue: Expression; defaultValue: Expression };
}

// ── Hierarchical Query (Oracle) ─────────────────────────────────────

export interface ConnectByClause extends ASTNode {
  type: 'ConnectByClause';
  condition: Expression;
  noCycle: boolean;
  startWith?: Expression;
}

// ── RETURNING clause ────────────────────────────────────────────────

export interface ReturningClause extends ASTNode {
  type: 'ReturningClause';
  columns: Expression[];
  into: string[];
}

// ── Constraint definitions ──────────────────────────────────────────

export type ViewRestrictionClause = 'CHECK OPTION' | 'READ ONLY';

export interface SegmentSpaceChange {
  space: 'ALLOCATE' | 'DEALLOCATE';
  bytes?: number;
  file?: string;
}

export interface ConstraintIndexClause {
  local?: boolean;
  create?: CreateIndexStatement;
  name?: string;
  tablespace?: string;
}

export interface ColumnConstraint extends ASTNode {
  type: 'ColumnConstraint';
  constraintName?: string;
  constraintType: 'NOT_NULL' | 'NULL' | 'UNIQUE' | 'PRIMARY_KEY' | 'CHECK' | 'REFERENCES';
  checkExpr?: Expression;
  refTable?: string;
  refColumn?: string;
  onDelete?: 'CASCADE' | 'SET_NULL';
  enabled?: boolean;
  validated?: boolean;
  rely?: boolean;
  usingIndex?: ConstraintIndexClause;
  deferrable?: boolean;
  initiallyDeferred?: boolean;
}

export interface TableConstraint extends ASTNode {
  type: 'TableConstraint';
  constraintName?: string;
  constraintType: 'UNIQUE' | 'PRIMARY_KEY' | 'FOREIGN_KEY' | 'CHECK';
  columns: string[];
  checkExpr?: Expression;
  refTable?: string;
  refColumns?: string[];
  onDelete?: 'CASCADE' | 'SET_NULL';
  enabled?: boolean;
  validated?: boolean;
  rely?: boolean;
  usingIndex?: ConstraintIndexClause;
  deferrable?: boolean;
  initiallyDeferred?: boolean;
}

// ── Column Definition ───────────────────────────────────────────────

export interface EncryptionAlgorithmName {
  readonly name: string;
  readonly offset: number;
}

export interface ColumnEncryptionClause {
  readonly algorithm?: EncryptionAlgorithmName;
  readonly salt: boolean;
  readonly integrity: string;
}

export interface ColumnDefinition extends ASTNode {
  type: 'ColumnDefinition';
  name: string;
  dataType: TypeSpec;
  defaultValue?: Expression;
  defaultText?: string;
  /**
   * `GENERATED [ALWAYS|BY DEFAULT] AS IDENTITY`. `always` interdit de
   * fournir la valeur soi-même ; les deux nombres viennent des options
   * entre parenthèses et sont confiés à la séquence sous-jacente.
   */
  identity?: IdentityClause;
  defaultOnNull?: boolean;
  invisible?: boolean;
  virtual?: { expr: Expression; text: string };
  encryption?: ColumnEncryptionClause;
  dropIdentity?: boolean;
  constraints: ColumnConstraint[];
}

// ── Assignment (for UPDATE SET) ─────────────────────────────────────

export interface Assignment extends ASTNode {
  type: 'Assignment';
  column: string;
  qualifier?: string;
  value: Expression;
}

export interface ColumnTarget {
  position: SourcePosition;
  column: string;
  qualifier?: string;
  columnOffset: number;
}

// ── Statements ──────────────────────────────────────────────────────

export interface SelectStatement extends ASTNode {
  type: 'SelectStatement';
  withClause?: WithClause;
  distinct?: boolean;
  columns: SelectItem[];
  from?: TableReference[];
  joins?: JoinClause[];
  where?: Expression;
  connectBy?: ConnectByClause;
  groupBy?: Expression[];
  groupingSets?: Expression[][];
  orderSiblings?: boolean;
  having?: Expression;
  orderBy?: OrderByItem[];
  fetch?: { offset?: Expression; count?: Expression; percent?: boolean; withTies?: boolean };
  forUpdate?: { columns?: string[]; wait?: number | 'NOWAIT' | 'SKIP_LOCKED' };
  /** Set operations */
  setOp?: { op: SetOperator; right: SelectStatement };
}

export interface MultiInsertTarget {
  table: TableRef;
  columns?: string[];
  columnTargets?: ColumnTarget[];
  values?: Expression[];
  errorLogging?: ErrorLoggingClause;
}

export interface MultiInsert {
  mode: 'ALL' | 'FIRST';
  clauses: Array<{ when?: Expression; targets: MultiInsertTarget[] }>;
  otherwise: MultiInsertTarget[];
  query: SelectStatement;
}

export interface InsertStatement extends ASTNode {
  viewCheck?: Expression;
  type: 'InsertStatement';
  multi?: MultiInsert;
  table: TableRef;
  columns?: string[];
  columnTargets?: ColumnTarget[];
  values?: Expression[][];
  query?: SelectStatement;
  returning?: ReturningClause;
  errorLogging?: ErrorLoggingClause;
}

export interface ErrorLoggingClause {
  table?: { schema?: string; name: string; offset: number };
  tag?: Expression;
  rejectLimit: number | 'UNLIMITED';
  rejectLimitOffset: number;
}

export interface UpdateStatement extends ASTNode {
  type: 'UpdateStatement';
  table: TableRef;
  assignments: Assignment[];
  where?: Expression;
  returning?: ReturningClause;
  errorLogging?: ErrorLoggingClause;
}

export interface DeleteStatement extends ASTNode {
  type: 'DeleteStatement';
  table: TableRef;
  where?: Expression;
  returning?: ReturningClause;
  errorLogging?: ErrorLoggingClause;
}

export interface MergeStatement extends ASTNode {
  type: 'MergeStatement';
  target: TableRef;
  source: TableReference;
  on: Expression;
  whenMatched?: { assignments: Assignment[]; where?: Expression; deleteWhere?: Expression };
  whenNotMatched?: { columns: string[]; columnTargets: ColumnTarget[]; values: Expression[]; where?: Expression };
  errorLogging?: ErrorLoggingClause;
}

// ── DDL Statements ──────────────────────────────────────────────────

export interface PhysicalAttributes {
  pctFree?: number;
  pctUsed?: number;
  initTrans?: number;
  maxTrans?: number;
  logging?: boolean;
  cache?: boolean;
  parallel?: number;
  parallelInstances?: number;
  initial?: string;
  next?: string;
}

export interface IdentityClause {
  always: boolean;
  onNull?: boolean;
  endsAt: number;
  options: Omit<AlterSequenceStatement, 'type' | 'position' | 'schema' | 'name'>;
}

export interface LobStorageOptions {
  basic?: boolean;
  tablespace?: string;
  inRow?: boolean;
  cache?: boolean;
}

export interface IndexOrganizationOptions {
  compress?: number;
  pctThreshold?: number;
  including?: string;
  overflow?: boolean;
}

export interface ClusterTarget {
  schema?: string;
  name: string;
  nameOffset: number;
}

export interface ClusterPlacement extends ClusterTarget {
  columns: { name: string; offset: number }[];
}

export interface ClusterColumnDefinition {
  name: string;
  position: import('../lexer/Token').SourcePosition;
  dataType: TypeSpec;
  sort?: boolean;
}

export interface CreateClusterStatement extends ASTNode, ClusterTarget {
  type: 'CreateClusterStatement';
  columns: ClusterColumnDefinition[];
  size?: number;
  hashKeys?: number;
  hashExpression?: string;
  singleTable?: boolean;
  tablespace?: { name: string; offset: number };
  physical?: PhysicalAttributes;
}

export interface AlterClusterStatement extends ASTNode, ClusterTarget {
  type: 'AlterClusterStatement';
  size?: number;
  physical?: PhysicalAttributes;
  space?: SegmentSpaceChange;
}

export interface DropClusterStatement extends ASTNode, ClusterTarget {
  type: 'DropClusterStatement';
  includingTables?: boolean;
  cascadeConstraints?: boolean;
}

export interface TruncateClusterStatement extends ASTNode, ClusterTarget {
  type: 'TruncateClusterStatement';
  reuseStorage?: boolean;
}

export interface TableProperties {
  privateDefinition?: 'DROP' | 'PRESERVE';
  cluster?: ClusterPlacement;
  tablespace?: string;
  onCommit?: 'DELETE_ROWS' | 'PRESERVE_ROWS';
  organizationIndex?: boolean;
  indexOrganization?: IndexOrganizationOptions;
  external?: ExternalTableClause;
  lobStorage?: { columns: string[]; options: LobStorageOptions }[];
  partitioning?: PartitioningClause;
  physical?: PhysicalAttributes;
  compress?: string;
  hybridColumnar?: boolean;
  rowMovement?: boolean;
  segmentCreation?: 'IMMEDIATE' | 'DEFERRED';
  nestedTables?: NestedTableStorageClause[];
}

export interface NestedTableStorageClause extends ASTNode {
  type: 'NestedTableStorageClause';
  item: string[];
  storageTable: string;
  storageOffset: number;
  locator: boolean;
  constraints: TableConstraint[];
  organizationIndex?: boolean;
  tablespace?: string;
}

export interface CreateTableStatement extends ASTNode, TableProperties {
  type: 'CreateTableStatement';
  orReplace?: boolean;
  temporary?: boolean;
  schema?: string;
  name: string;
  columns: ColumnDefinition[];
  constraints: TableConstraint[];
  asSelect?: SelectStatement;
}

export interface NamedDirectory {
  readonly name: string;
  readonly offset: number;
}

export interface ExternalTableClause {
  driver?: string;
  defaultDirectory?: NamedDirectory;
  accessParameters?: { readonly start: number; readonly end: number };
  locations?: { readonly directory?: NamedDirectory; readonly file: string }[];
  rejectLimit?: number | 'UNLIMITED';
  unsupportedOption?: boolean;
}

export interface PartitioningClause {
  type: 'PartitioningClause';
  strategy: 'RANGE' | 'LIST' | 'HASH' | 'REFERENCE' | 'SYSTEM';
  columns: string[];
  interval?: string;
  partitionCount?: number;
  partitions: PartitionSpec[];
  subpartitioning?: SubpartitioningClause;
}

export interface SubpartitioningClause {
  strategy: 'RANGE' | 'LIST' | 'HASH';
  columns: string[];
  count?: number;
  template?: SubpartitionSpec[];
}

export interface SubpartitionSpec {
  name: string;
  boundExprs?: Expression[];
  tablespace?: string;
}

export interface PartitionSpec {
  name: string;
  highValue?: string;
  boundExprs?: Expression[];
  tablespace?: string;
  subpartitions?: SubpartitionSpec[];
  subpartitionCount?: number;
}

export interface RenameStatement extends ASTNode {
  type: 'RenameStatement';
  schema?: string;
  name: string;
  newName: string;
}

export interface AlterTableStatement extends ASTNode {
  type: 'AlterTableStatement';
  schema?: string;
  name: string;
  actions: AlterTableAction[];
}

export type IndexMaintenance = 'all' | 'global';

export type AlterTableAction =
  | { action: 'PHYSICAL'; attributes: PhysicalAttributes }
  | ({ action: 'ALLOCATE_EXTENT' | 'DEALLOCATE_UNUSED' } & SegmentSpaceChange)
  | { action: 'ADD_COLUMN'; column: ColumnDefinition; nestedTables?: NestedTableStorageClause[] }
  | { action: 'MODIFY_COLUMN'; column: ColumnDefinition }
  | { action: 'DROP_COLUMN'; columnName: string; cascadeConstraints?: boolean }
  | { action: 'SET_UNUSED'; columnNames: string[] }
  | { action: 'DROP_UNUSED_COLUMNS' }
  | { action: 'ADD_CONSTRAINT'; constraint: TableConstraint }
  | { action: 'DROP_CONSTRAINT'; constraintName: string; cascade?: boolean; indexAction?: 'KEEP' | 'DROP' }
  | { action: 'DROP_KEY'; key: 'PRIMARY' | 'UNIQUE'; columns?: string[]; cascade?: boolean; indexAction?: 'KEEP' | 'DROP' }
  | { action: 'RENAME_CONSTRAINT'; oldName: string; newName: string }
  | { action: 'SET_CONSTRAINT_STATE'; constraintName?: string; key?: { kind: 'PRIMARY_KEY' } | { kind: 'UNIQUE'; columns: string[] }; cascade?: boolean; enabled?: boolean; validate?: boolean; initiallyDeferred?: boolean; rely?: boolean }
  | { action: 'RENAME_COLUMN'; oldName: string; newName: string }
  | { action: 'RENAME_TABLE'; newName: string; qualified?: boolean }
  | { action: 'MOVE_TABLESPACE'; tablespace: string; online?: boolean }
  | { action: 'STORAGE'; initialAt?: number }
  | { action: 'MOVE_COMPRESS'; compressionLevel?: string }
  | { action: 'SHRINK_SPACE'; compact?: boolean; cascade?: boolean; table?: boolean }
  | { action: 'ROW_MOVEMENT'; enabled: boolean }
  | { action: 'READ_ONLY'; readOnly: boolean }
  | { action: 'EXTERNAL'; clause: ExternalTableClause }
  | { action: 'ADD_PARTITION'; name?: string; boundExprs?: Expression[]; tablespace?: string }
  | { action: 'COALESCE_PARTITION' }
  | { action: 'DROP_PARTITION'; names: string[]; forExprs?: Expression[]; updateIndexes?: IndexMaintenance }
  | { action: 'TRUNCATE_PARTITION'; names: string[]; forExprs?: Expression[]; updateIndexes?: IndexMaintenance }
  | { action: 'TRUNCATE_SUBPARTITION'; names: string[] }
  | { action: 'DROP_SUBPARTITION'; names: string[] }
  | { action: 'RENAME_SUBPARTITION'; oldName: string; newName: string }
  | { action: 'RENAME_PARTITION'; oldName?: string; forExprs?: Expression[]; newName: string }
  | { action: 'MODIFY_PARTITION'; name?: string; forExprs?: Expression[]; localIndexes?: 'UNUSABLE' | 'REBUILD'; space?: SegmentSpaceChange }
  | { action: 'MOVE_PARTITION'; name?: string; forExprs?: Expression[]; tablespace?: string; updateIndexes?: IndexMaintenance }
  | { action: 'EXCHANGE_PARTITION'; subpartition: boolean; name?: string; forExprs?: Expression[]; schema?: string; table: string; validation: boolean; includingIndexes: boolean; updateIndexes?: IndexMaintenance }
  | { action: 'SPLIT_PARTITION'; name?: string; forExprs?: Expression[]; boundExprs: Expression[]; into: { name?: string; tablespace?: string }[]; updateIndexes?: IndexMaintenance }
  | { action: 'MERGE_PARTITIONS'; names: string[]; into: { name?: string; tablespace?: string }; updateIndexes?: IndexMaintenance }
  | { action: 'ALL_TRIGGERS'; enabled: boolean }
  | { action: 'ADD_SUPPLEMENTAL_LOG_GROUP'; logGroupName: string; columns: string[]; always: boolean }
  | { action: 'DROP_SUPPLEMENTAL_LOG_GROUP'; logGroupName: string }
  | { action: 'ADD_SUPPLEMENTAL_LOG_DATA'; mode: 'PRIMARY_KEY' | 'UNIQUE' | 'FOREIGN_KEY' | 'ALL' }
  | { action: 'ENCRYPT_COLUMN'; columnName: string; offset: number; encryption: ColumnEncryptionClause }
  | { action: 'DECRYPT_COLUMN'; columnName: string; offset: number }
  | { action: 'REKEY'; algorithm?: EncryptionAlgorithmName }
  | { action: 'FLASHBACK_ARCHIVE'; archive?: string }
  | { action: 'NO_FLASHBACK_ARCHIVE' }
  | { action: 'INMEMORY' }
  | { action: 'NO_INMEMORY' };

export interface DropTableStatement extends ASTNode {
  type: 'DropTableStatement';
  schema?: string;
  name: string;
  cascade?: boolean;
  purge?: boolean;
}

export type TruncatedStorage = 'DROP' | 'DROP ALL' | 'REUSE';

export interface TruncateTableStatement extends ASTNode {
  type: 'TruncateTableStatement';
  storage?: TruncatedStorage;
  schema?: string;
  name: string;
  nameOffset?: number;
  cascade?: boolean;
}

export interface CreateIndexStatement extends ASTNode {
  type: 'CreateIndexStatement';
  unique?: boolean;
  bitmap?: boolean;
  schema?: string;
  name: string;
  table: string;
  tableSchema?: string;
  columns: { name: string; expr?: Expression; direction?: 'ASC' | 'DESC'; expression?: string }[];
  cluster?: ClusterTarget;
  online?: boolean;
  tablespace?: string;
  local?: boolean;
  visible?: boolean;
  reverse?: boolean;
  compress?: number | 'ALL';
  physical?: PhysicalAttributes;
}

export interface DropIndexStatement extends ASTNode {
  type: 'DropIndexStatement';
  schema?: string;
  name: string;
}

export interface CreateSequenceStatement extends ASTNode {
  type: 'CreateSequenceStatement';
  schema?: string;
  name: string;
  startWith?: number;
  incrementBy?: number;
  minValue?: number | 'NOMINVALUE';
  maxValue?: number | 'NOMAXVALUE';
  cache?: number | 'NOCACHE';
  cycle?: boolean;
  order?: boolean;
  keep?: boolean;
  conflictingOrderAt?: number;
}

export interface DropSequenceStatement extends ASTNode {
  type: 'DropSequenceStatement';
  schema?: string;
  name: string;
}

export interface CreateViewStatement extends ASTNode {
  type: 'CreateViewStatement';
  orReplace?: boolean;
  force?: boolean;
  schema?: string;
  name: string;
  constraints?: TableConstraint[];
  columns?: string[];
  query: SelectStatement;
  withCheckOption?: boolean;
  withReadOnly?: boolean;
  constraintName?: string;
}

export interface DropViewStatement extends ASTNode {
  type: 'DropViewStatement';
  schema?: string;
  name: string;
  cascade?: boolean;
}

// ── DCL Statements (Privileges) ─────────────────────────────────────

export interface GrantStatement extends ASTNode {
  type: 'GrantStatement';
  privileges: string[];
  objectType?: string;
  objectSchema?: string;
  objectName?: string;
  /** All grantees specified after TO — at least one element. */
  grantees: string[];
  /** Convenience alias for grantees[0]; preserved for legacy consumers. */
  grantee: string;
  /**
   * Column list collected from `priv(col1, col2, …)` clauses. Keyed by the
   * upper-cased privilege name so `GRANT SELECT(a), UPDATE(b)` round-trips
   * cleanly. Absent entries denote a whole-table grant.
   */
  privilegeColumns?: Record<string, string[]>;
  withGrantOption?: boolean;
  withAdminOption?: boolean;
  codeGrantee?: { kind: 'PACKAGE' | 'FUNCTION' | 'PROCEDURE'; schema?: string; name: string };
  passwords?: string[];
}

export interface RevokeStatement extends ASTNode {
  type: 'RevokeStatement';
  privileges: string[];
  objectType?: string;
  objectSchema?: string;
  objectName?: string;
  grantees: string[];
  grantee: string;
  privilegeColumns?: Record<string, string[]>;
  /**
   * Present when the statement is `REVOKE {ADMIN|GRANT} OPTION FOR p
   * FROM g` — the privilege itself is preserved, only the option is
   * stripped from the dictionary row.
   */
  codeGrantee?: { kind: 'PACKAGE' | 'FUNCTION' | 'PROCEDURE'; schema?: string; name: string };
  strippingOption?: 'ADMIN' | 'GRANT';
}

// ── User/Role Management ────────────────────────────────────────────

export interface CreateUserStatement extends ASTNode {
  type: 'CreateUserStatement';
  username: string;
  password?: string;
  passwordByHash?: boolean;
  /** EXTERNAL: OS-authenticated; GLOBAL: directory-authenticated. */
  authenticationKind?: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL';
  /** Distinguished name for GLOBAL auth (IDENTIFIED GLOBALLY AS '...'). */
  externalName?: string;
  defaultTablespace?: string;
  temporaryTablespace?: string;
  quota?: { size: string; tablespace: string }[];
  profile?: string;
  accountLocked?: boolean;
  passwordExpired?: boolean;
}

export interface AlterUserStatement extends ASTNode {
  type: 'AlterUserStatement';
  username: string;
  password?: string;
  /** Switch authentication kind via IDENTIFIED EXTERNALLY / GLOBALLY. */
  authenticationKind?: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL';
  /** Optional principal / DN that follows AS '<…>' in the IDENTIFIED clause. */
  externalName?: string;
  defaultTablespace?: string;
  temporaryTablespace?: string;
  quota?: { size: string; tablespace: string }[];
  profile?: string;
  accountLock?: boolean;
  accountUnlock?: boolean;
  passwordExpire?: boolean;
  /**
   * `DEFAULT ROLE …` clause. Mirrors Oracle's modes:
   *   ALL                 → every granted role default-on (the implicit default)
   *   NONE                → no role default-on
   *   LIST {r1, r2, …}    → only the named roles default-on
   *   EXCEPT {r1, …}      → every role default-on except the named ones
   */
  defaultRoleSpec?: { mode: 'ALL' | 'NONE' | 'LIST' | 'EXCEPT'; roles: string[] };
  /**
   * Set when the statement uses `IDENTIFIED BY VALUES '<hash>'` — the
   * password literal is an already-hashed verifier, not a clear-text
   * password. The simulator accepts the hash as the new password but
   * does not attempt to interpret it.
   */
  passwordByHash?: boolean;
  /**
   * `REPLACE <oldPassword>` suffix on `IDENTIFIED BY new`. Captured so
   * the executor could enforce the user's existing password when the
   * profile demands it; for now we only validate the syntax.
   */
  replacePassword?: string;
  /**
   * `GRANT|REVOKE CONNECT THROUGH <proxy> [WITH ROLE <role>]` proxy-
   * authentication clause. The simulator persists it through the
   * catalog so `PROXY_USERS` reports the relationship.
   */
  proxy?: { mode: 'GRANT' | 'REVOKE'; proxy: string; roleMode?: 'ALL' | 'ONLY' | 'EXCEPT' | 'NONE'; roles?: { name: string; offset: number }[]; authenticationRequired?: boolean };
  proxyOnlyConnect?: boolean;
}

export interface DropUserStatement extends ASTNode {
  type: 'DropUserStatement';
  username: string;
  cascade?: boolean;
}

export interface CreateRoleStatement extends ASTNode {
  type: 'CreateRoleStatement';
  name: string;
  /**
   * How holders of the role must authenticate when SET ROLE is issued:
   *   - `'NONE'` — default, role is enabled without a credential;
   *   - `'PASSWORD'` — explicit `IDENTIFIED BY <pw>`;
   *   - `'EXTERNAL'` — `IDENTIFIED EXTERNALLY`;
   *   - `'GLOBAL'`   — `IDENTIFIED GLOBALLY`.
   */
  authenticationKind?: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL' | 'APPLICATION';
  applicationSchema?: string;
  applicationPackage?: string;
  password?: string;
}

export interface AlterRoleStatement extends ASTNode {
  type: 'AlterRoleStatement';
  name: string;
  authenticationKind: 'NONE' | 'PASSWORD' | 'EXTERNAL' | 'GLOBAL' | 'APPLICATION';
  applicationSchema?: string;
  applicationPackage?: string;
  password?: string;
}

export interface DropRoleStatement extends ASTNode {
  type: 'DropRoleStatement';
  name: string;
}

// ── Transaction Statements ──────────────────────────────────────────

export interface CommitStatement extends ASTNode {
  type: 'CommitStatement';
  force?: string;
}

export interface RollbackStatement extends ASTNode {
  type: 'RollbackStatement';
  savepoint?: string;
  force?: string;
}

export interface SavepointStatement extends ASTNode {
  type: 'SavepointStatement';
  name: string;
}

export interface SetTransactionStatement extends ASTNode {
  type: 'SetTransactionStatement';
  isolationLevel?: 'READ_COMMITTED' | 'SERIALIZABLE';
  readOnly?: boolean;
  name?: string;
  rollbackSegment?: string;
}

/**
 * `SET ROLE {role [IDENTIFIED BY pw] [, …] | ALL [EXCEPT role, …] | NONE}`.
 * Replaces the session's enabled-role set wholesale — Oracle never adds
 * incrementally.
 */
export interface SetRoleStatement extends ASTNode {
  type: 'SetRoleStatement';
  mode: 'ALL' | 'NONE' | 'LIST';
  /** Roles to enable (`LIST`) or to leave out (`ALL EXCEPT`). */
  roles: { name: string; password?: string }[];
}

export interface SetConstraintsStatement extends ASTNode {
  type: 'SetConstraintsStatement';
  all: boolean;
  names?: string[];
  nameOffsets?: number[];
  mode: 'DEFERRED' | 'IMMEDIATE';
}

// ── Oracle Instance Commands ────────────────────────────────────────

export interface StartupStatement extends ASTNode {
  type: 'StartupStatement';
  mode?: 'NOMOUNT' | 'MOUNT';
  force?: boolean;
  restrict?: boolean;
  pfile?: string;
}

export interface ShutdownStatement extends ASTNode {
  type: 'ShutdownStatement';
  mode?: 'NORMAL' | 'IMMEDIATE' | 'TRANSACTIONAL' | 'ABORT';
}

export type ParameterValueForm = 'number' | 'string' | 'signed' | 'word';

export interface AlterSystemStatement extends ASTNode {
  type: 'AlterSystemStatement';
  action: string;
  parameter?: string;
  value?: string;
  valueOffset?: number;
  optionsOffset?: number;
  writtenAs?: ParameterValueForm;
  deferred?: boolean;
  comment?: string;
  scope?: 'MEMORY' | 'SPFILE' | 'BOTH';
  instanceSid?: string;
  misplacedSidOffset?: number;
  /** For KILL SESSION / DISCONNECT SESSION: 'sid,serial#' */
  sessionId?: string;
  immediate?: boolean;
  postTransaction?: boolean;
  noReplay?: boolean;
  force?: boolean;
}

export interface DatafileMove {
  file: string | number;
  target?: string;
  reuse: boolean;
  keep: boolean;
}

export interface AlterDatabaseStatement extends ASTNode {
  type: 'AlterDatabaseStatement';
  action: string;
  details?: string;
  datafileMove?: DatafileMove;
  fileRenames?: Array<[string, string]>;
}

// ── Tablespace Statements ───────────────────────────────────────────

export interface DatafileSpec {
  readonly path: string;
  readonly size: string;
  readonly reuse?: boolean;
  readonly autoextend?: { readonly on: boolean; readonly next?: string; readonly maxSize?: string };
  readonly nameAt: number;
}

export interface CreateTablespaceStatement extends ASTNode {
  type: 'CreateTablespaceStatement';
  name: string;
  temporary?: boolean;
  undo?: boolean;
  datafiles: readonly DatafileSpec[];
  endsAt: number;
  forceLogging?: boolean;
  offline?: boolean;
  flashbackOn?: boolean;
  uniformSize?: string;
  /** Optional storage-attribute clauses — propagated to TablespaceMeta. */
  logging?: boolean;
  extentManagement?: 'LOCAL' | 'DICTIONARY';
  segmentSpaceManagement?: 'AUTO' | 'MANUAL';
  allocationType?: 'SYSTEM' | 'UNIFORM' | 'USER';
  encrypted?: boolean;
  encryptionAlgorithm?: EncryptionAlgorithmName;
  bigfile?: boolean;
  blockSize?: string;
}

export interface DropTablespaceStatement extends ASTNode {
  type: 'DropTablespaceStatement';
  name: string;
  includeContents?: boolean;
  includeDatafiles?: boolean;
}

export type AlterTablespaceAction =
  | { kind: 'ADD_DATAFILE'; file: DatafileSpec; temporary: boolean }
  | { kind: 'RESIZE'; size: string }
  | { kind: 'AUTOEXTEND'; on: boolean; nextSize?: string; maxSize?: string }
  | { kind: 'ONLINE' }
  | { kind: 'OFFLINE'; mode?: 'NORMAL' | 'TEMPORARY' | 'IMMEDIATE' }
  | { kind: 'TEMPFILE_STATE'; online: boolean }
  | { kind: 'READ_ONLY' }
  | { kind: 'READ_WRITE' }
  | { kind: 'RENAME_TO'; newName: string }
  | { kind: 'DROP_DATAFILE'; file: string | number; temporary: boolean }
  | { kind: 'BEGIN_BACKUP' }
  | { kind: 'END_BACKUP' }
  | { kind: 'LOGGING' }
  | { kind: 'NOLOGGING' }
  | { kind: 'FORCE_LOGGING' }
  | { kind: 'NO_FORCE_LOGGING' }
  | { kind: 'FLASHBACK_ON' }
  | { kind: 'FLASHBACK_OFF' }
  | { kind: 'SHRINK_SPACE' }
  | { kind: 'COALESCE' }
  | { kind: 'DEFAULT_ATTRIBUTES' }
  | { kind: 'RETENTION'; guarantee: boolean }
  | { kind: 'RENAME_DATAFILE'; oldPath: string; newPath: string }
  | { kind: 'ENCRYPTION'; verb: 'ENCRYPT' | 'DECRYPT' | 'REKEY'; algorithm?: EncryptionAlgorithmName };

export interface AlterTablespaceStatement extends ASTNode {
  type: 'AlterTablespaceStatement';
  name: string;
  action: AlterTablespaceAction;
}

export interface CreateDiskgroupStatement extends ASTNode {
  type: 'CreateDiskgroupStatement';
  name: string;
  redundancy: 'EXTERNAL' | 'NORMAL' | 'HIGH';
  /** Disks paired with their literal paths (and optional NAME / SIZE). */
  disks: { path: string; name?: string; sizeMb?: number }[];
}

export interface DropDiskgroupStatement extends ASTNode {
  type: 'DropDiskgroupStatement';
  name: string;
  includingContents: boolean;
}

export type AlterDiskgroupAction =
  | { kind: 'ADD_DISK'; disks: { path: string; name?: string; sizeMb?: number; failgroup?: string }[] }
  | { kind: 'DROP_DISK'; identifiers: string[] }
  | { kind: 'REBALANCE'; power?: number }
  | { kind: 'MOUNT' }
  | { kind: 'DISMOUNT' };

export interface AlterDiskgroupStatement extends ASTNode {
  type: 'AlterDiskgroupStatement';
  name: string;
  action: AlterDiskgroupAction;
}

export interface AnalyzeStatement extends ASTNode {
  type: 'AnalyzeStatement';
  /** TABLE | INDEX | CLUSTER. */
  target: 'TABLE' | 'INDEX' | 'CLUSTER';
  schema?: string;
  name: string;
  nameOffset: number;
  /** COMPUTE STATISTICS | ESTIMATE STATISTICS | VALIDATE STRUCTURE | DELETE STATISTICS. */
  action: 'COMPUTE_STATISTICS' | 'ESTIMATE_STATISTICS' | 'VALIDATE_STRUCTURE' | 'DELETE_STATISTICS' | 'LIST_CHAINED_ROWS';
  readsIndexes?: boolean;
  chainedRowsTable?: string;
}

export interface FlashbackStatement extends ASTNode {
  type: 'FlashbackStatement';
  /** DATABASE | TABLE. */
  target: 'DATABASE' | 'TABLE';
  schema?: string;
  name?: string;
  /** Raw SCN / TIMESTAMP / RESTORE POINT / BEFORE DROP clause. */
  to: string;
  toKind?: 'SCN' | 'TIMESTAMP' | 'BEFORE_DROP' | 'RESETLOGS' | 'RESTORE_POINT' | 'RAW';
  restorePoint?: string;
  renameTo?: string;
  toExpr?: Expression;
  before?: boolean;
  standby?: boolean;
}

export interface PurgeStatement extends ASTNode {
  type: 'PurgeStatement';
  /** TABLE | INDEX | RECYCLEBIN | DBA_RECYCLEBIN | TABLESPACE … */
  target: 'RECYCLEBIN' | 'DBA_RECYCLEBIN' | 'TABLE' | 'INDEX' | 'TABLESPACE' | 'USER';
  schema?: string;
  name?: string;
}

export interface CreateControlFileStatement extends ASTNode {
  type: 'CreateControlFileStatement';
  database: string;
  setsName: boolean;
  resetlogs: boolean;
  archiveLogMode: boolean;
  redoGroups: { group: number; members: string[]; sizeBytes: number }[];
  datafiles: string[];
}

export interface CreatePfileSpfileStatement extends ASTNode {
  type: 'CreatePfileSpfileStatement';
  /** What we're writing — PFILE or SPFILE. */
  target: 'PFILE' | 'SPFILE';
  /** Explicit output path; absent means the default $ORACLE_HOME/dbs/… location. */
  outputPath?: string;
  /** Where the parameters come from. MEMORY=current running values. */
  source: 'PFILE' | 'SPFILE' | 'MEMORY';
  /** Explicit source path when source=PFILE|SPFILE. */
  sourcePath?: string;
}

// ── PL/SQL Blocks (basic) ───────────────────────────────────────────

export interface PLSQLBlock extends ASTNode {
  type: 'PLSQLBlock';
  declarations: PLSQLDeclaration[];
  body: PLSQLStatement[];
  exceptionHandlers: PLSQLExceptionHandler[];
}

export interface PLSQLDeclaration extends ASTNode {
  type: 'PLSQLDeclaration';
  name: string;
  dataType?: TypeSpec;
  constant?: boolean;
  notNull?: boolean;
  defaultValue?: Expression;
  anchorType?: string;   // %TYPE, %ROWTYPE
  anchorRef?: string;    // table.column%TYPE
}

export interface PLSQLStatement extends ASTNode {
  type: 'PLSQLStatement';
  statementType: string;
  body: string;
}

export interface PLSQLExceptionHandler extends ASTNode {
  type: 'PLSQLExceptionHandler';
  exceptionName: string;
  body: PLSQLStatement[];
}

// ── CREATE TRIGGER ──────────────────────────────────────────────────

export interface CreateTriggerStatement extends ASTNode {
  type: 'CreateTriggerStatement';
  orReplace?: boolean;
  schema?: string;
  name: string;
  timing: 'BEFORE' | 'AFTER' | 'INSTEAD OF';
  events: Array<'INSERT' | 'UPDATE' | 'DELETE'>;
  tableName: string;
  tableSchema?: string;
  forEachRow?: boolean;
  whenCondition?: string;
  disabled?: boolean;
  follows?: Array<{ schema?: string; name: string }>;
  body: string;
}

export interface AlterTriggerStatement extends ASTNode {
  type: 'AlterTriggerStatement';
  schema?: string;
  name: string;
  action: 'ENABLE' | 'DISABLE' | 'COMPILE' | 'RENAME';
  newName?: string;
}

export interface DropTriggerStatement extends ASTNode {
  type: 'DropTriggerStatement';
  schema?: string;
  name: string;
}

// ── EXPLAIN PLAN ────────────────────────────────────────────────────

export interface ExplainPlanStatement extends ASTNode {
  type: 'ExplainPlanStatement';
  statementId?: string;
  targetSchema?: string;
  targetTable?: string;
  targetTableOffset?: number;
  statement: Statement;
}

// ── Synonym ─────────────────────────────────────────────────────────

export interface CreateSynonymStatement extends ASTNode {
  type: 'CreateSynonymStatement';
  orReplace?: boolean;
  isPublic?: boolean;
  schema?: string;
  name: string;
  targetSchema?: string;
  targetName: string;
  dbLink?: string;
}

export interface DropSynonymStatement extends ASTNode {
  type: 'DropSynonymStatement';
  isPublic?: boolean;
  schema?: string;
  name: string;
}

// ── ALTER SEQUENCE ──────────────────────────────────────────────────

export type ViewConstraintTarget = { readonly name: string } | { readonly key: 'PRIMARY' } | { readonly key: 'UNIQUE'; readonly columns: string[] };

export type ViewConstraintChange =
  | { readonly kind: 'ADD'; readonly constraint: TableConstraint }
  | { readonly kind: 'MODIFY'; readonly target: ViewConstraintTarget; readonly rely: boolean }
  | { readonly kind: 'DROP'; readonly target: ViewConstraintTarget };

export interface AlterViewStatement extends ASTNode {
  type: 'AlterViewStatement';
  schema?: string;
  name: string;
  editioningOnly?: boolean;
  constraintChange?: ViewConstraintChange;
}

export interface AlterSequenceStatement extends ASTNode {
  type: 'AlterSequenceStatement';
  schema?: string;
  name: string;
  startWith?: number;
  incrementBy?: number;
  minValue?: number | 'NOMINVALUE';
  maxValue?: number | 'NOMAXVALUE';
  cache?: number | 'NOCACHE';
  cycle?: boolean;
  order?: boolean;
  keep?: boolean;
  conflictingOrderAt?: number;
  restart?: { startWith?: number };
}

// ── ALTER INDEX ─────────────────────────────────────────────────────

export interface AlterIndexStatement extends ASTNode {
  type: 'AlterIndexStatement';
  schema?: string;
  name: string;
  action: 'REBUILD' | 'RENAME' | 'UNUSABLE' | 'MONITORING_USAGE' | 'NOMONITORING_USAGE' | 'VISIBLE' | 'INVISIBLE' | 'COALESCE' | 'LOGGING' | 'NOLOGGING' | 'PHYSICAL' | 'INVALID_OPTION' | 'PARTITION_UNUSABLE' | 'RENAME_PARTITION' | 'SPACE';
  space?: SegmentSpaceChange;
  newName?: string;
  partition?: string;
  partitionAt?: number;
  subpartition?: boolean;
  tablespace?: string;
  tablespaceAt?: number;
  online?: boolean;
  physical?: PhysicalAttributes;
  compress?: number | 'ALL' | 'NONE';
  reverse?: boolean;
}

// ── Profile management ──────────────────────────────────────────────

export interface CreateProfileStatement extends ASTNode {
  type: 'CreateProfileStatement';
  profileName: string;
  limits: Map<string, string>;
}

export interface AlterProfileStatement extends ASTNode {
  type: 'AlterProfileStatement';
  profileName: string;
  limits: Map<string, string>;
}

export interface AlterResourceCostStatement extends ASTNode {
  type: 'AlterResourceCostStatement';
  costs: Map<string, string>;
}

export interface DropProfileStatement extends ASTNode {
  type: 'DropProfileStatement';
  profileName: string;
  cascade?: boolean;
}

// ── AUDIT / NOAUDIT ──────────────────────────────────────────────────

export interface AuditObjectTarget {
  schema?: string;
  name: string;
}

export interface AuditStatement extends ASTNode {
  type: 'AuditStatement';
  /** First option — kept for backward compatibility. */
  auditOption: string;
  /** All comma-separated options (e.g. AUDIT SELECT, UPDATE ON t). */
  auditOptions?: string[];
  /** Present for object-level auditing: AUDIT ... ON [schema.]object. */
  onObject?: AuditObjectTarget;
  byUser?: string;
  byUsers?: string[];
  byMode?: 'ACCESS' | 'SESSION';
  whenever?: 'SUCCESSFUL' | 'NOT SUCCESSFUL';
  onSpecial?: AuditSpecialTarget;
  inSessionCurrent?: boolean;
  container?: 'CURRENT' | 'ALL';
}

export interface AuditSpecialTarget {
  kind: 'DEFAULT' | 'DIRECTORY' | 'MINING MODEL' | 'SQL TRANSLATION PROFILE';
  schema?: string;
  name?: string;
}

export interface NoauditStatement extends ASTNode {
  type: 'NoauditStatement';
  auditOption: string;
  auditOptions?: string[];
  onObject?: AuditObjectTarget;
  onSpecial?: AuditSpecialTarget;
  byUser?: string;
  byUsers?: string[];
  whenever?: 'SUCCESSFUL' | 'NOT SUCCESSFUL';
  container?: 'CURRENT' | 'ALL';
}

/**
 * `COMMENT ON {TABLE|COLUMN|MATERIALIZED VIEW} <name> IS '<text>'`.
 * The catalog stores the text so DBA_TAB_COMMENTS / DBA_COL_COMMENTS
 * can surface it. Real Oracle treats this as a DDL statement with its
 * own action_name in the audit trail.
 */
export interface CommentStatement extends ASTNode {
  type: 'CommentStatement';
  target: 'TABLE' | 'COLUMN' | 'MATERIALIZED_VIEW' | 'OPERATOR' | 'INDEXTYPE' | 'MINING_MODEL';
  schema?: string;
  tableName: string;
  nameOffset: number;
  /** Set only when target === 'COLUMN'. */
  columnName?: string;
  text: string;
}

/**
 * `ADMINISTER KEY MANAGEMENT …` — TDE wallet & master-key administration.
 * The statement is dispatched on `operation`; the rest of the clause
 * (location, identifier, tag, etc.) is captured for the executor.
 */
export interface AdministerKeyManagementStatement extends ASTNode {
  type: 'AdministerKeyManagementStatement';
  operation:
    | 'CREATE_KEYSTORE'
    | 'OPEN_KEYSTORE'
    | 'CLOSE_KEYSTORE'
    | 'SET_KEY'
    | 'CREATE_AUTO_LOGIN_KEYSTORE'
    | 'BACKUP_KEYSTORE'
    | 'ALTER_PASSWORD'
    | 'MERGE_KEYSTORE'
    | 'EXPORT_KEYS'
    | 'IMPORT_KEYS';
  /** Filesystem location for the keystore (CREATE / BACKUP / AUTO_LOGIN). */
  location?: string;
  /** Optional keystore backup destination. */
  toLocation?: string;
  /** Wallet/keystore password (from `IDENTIFIED BY "…"`). */
  password?: string;
  /** Tag used in SET KEY USING TAG '…'. */
  tag?: string;
  /** Backup identifier when BACKUP KEYSTORE USING '<id>'. */
  backupId?: string;
  newPassword?: string;
  forceKeystore?: boolean;
  /** TRUE when the statement carries WITH BACKUP. */
  withBackup?: boolean;
}

export interface AuditPolicyClauses {
  privileges: string[];
  standardActions: string[];
  objectActions: { action: string; objectSchema?: string; objectName: string }[];
  componentActions: { component: string; action: string }[];
  roles: string[];
}

export interface CreateAuditPolicyStatement extends ASTNode, AuditPolicyClauses {
  type: 'CreateAuditPolicyStatement';
  name: string;
  condition?: string;
  evaluation?: 'STATEMENT' | 'SESSION' | 'INSTANCE';
  onlyToplevel?: boolean;
  container?: 'CURRENT' | 'ALL';
}

export interface AlterAuditPolicyStatement extends ASTNode {
  type: 'AlterAuditPolicyStatement';
  name: string;
  add?: AuditPolicyClauses;
  drop?: AuditPolicyClauses;
  condition?: { text: string; evaluation: 'STATEMENT' | 'SESSION' | 'INSTANCE' | null } | 'DROP';
  onlyToplevel?: boolean;
}

export interface AuditContextStatement extends ASTNode {
  type: 'AuditContextStatement';
  namespace: string;
  attributes: string[];
  byUser?: string;
  disable?: boolean;
}

export interface DropAuditPolicyStatement extends ASTNode {
  type: 'DropAuditPolicyStatement';
  name: string;
}

export interface AuditPolicyStatement extends ASTNode {
  type: 'AuditPolicyStatement';
  policyName: string;
  byUsers?: string[];
  exceptUsers?: string[];
  byGrantedRoles?: string[];
  whenever?: 'SUCCESSFUL' | 'NOT SUCCESSFUL';
  disable?: boolean;
}

/**
 * `LOCK TABLE [schema.]table IN <mode> MODE [NOWAIT]` — explicit DML
 * lock acquisition. Modes follow the six Oracle TM lock modes.
 */
export interface LockTableStatement extends ASTNode {
  type: 'LockTableStatement';
  schema?: string;
  table: string;
  lockMode: 'ROW SHARE' | 'ROW EXCLUSIVE' | 'SHARE UPDATE' | 'SHARE' | 'SHARE ROW EXCLUSIVE' | 'EXCLUSIVE' | 'INVALID';
  nowait: boolean;
  modeOffset?: number;
}

export interface CreateRestorePointStatement extends ASTNode {
  type: 'CreateRestorePointStatement';
  name: string;
  guarantee: boolean;
  preserve?: boolean;
  asOf?: { kind: 'SCN' | 'TIMESTAMP'; expr: Expression };
}

export interface DropRestorePointStatement extends ASTNode {
  type: 'DropRestorePointStatement';
  name: string;
}

/** `CREATE FLASHBACK ARCHIVE [DEFAULT] name TABLESPACE ts [QUOTA n M] RETENTION n {DAY|MONTH|YEAR}`. */
export interface CreateFlashbackArchiveStatement extends ASTNode {
  type: 'CreateFlashbackArchiveStatement';
  name: string;
  isDefault: boolean;
  tablespace: string;
  quotaMb: number | null;
  retentionDays: number;
}

/** `DROP FLASHBACK ARCHIVE name`. */
export interface DropFlashbackArchiveStatement extends ASTNode {
  type: 'DropFlashbackArchiveStatement';
  name: string;
}

/** `{CREATE|DROP|ALTER} PLUGGABLE DATABASE name [OPEN [READ {ONLY|WRITE}] | CLOSE | …]`. */
export interface PluggableDatabaseStatement extends ASTNode {
  type: 'PluggableDatabaseStatement';
  operation: 'CREATE' | 'DROP' | 'ALTER';
  name: string;
  openMode?: 'READ ONLY' | 'READ WRITE';
  close?: boolean;
}

export interface TypeSize {
  length?: number;
  precision?: number;
  scale?: number;
  charUsed?: 'B' | 'C';
}

export interface TypeAttribute extends TypeSize {
  name: string;
  typeName: string;
  nameOffset?: number;
  typeOffset?: number;
  sizeOffset?: number;
}

export interface MalformedType {
  readonly offset: number;
  readonly symbol: string;
  readonly expected: readonly string[];
  readonly ignored?: boolean;
}

export type TypeAlteration =
  | { readonly action: 'add' | 'modify'; readonly attributes: readonly TypeAttribute[] }
  | { readonly action: 'drop'; readonly names: readonly string[] }
  | { readonly action: 'limit'; readonly limit: number; readonly offset: number }
  | { readonly action: 'element'; readonly element: TypeAttribute }
  | { readonly action: 'final' | 'instantiable'; readonly holds: boolean }
  | { readonly action: 'method' }
  | { readonly action: 'replace'; readonly definition: CreateTypeStatement };

export interface AlterTypeStatement extends ASTNode {
  type: 'AlterTypeStatement';
  schema?: string;
  name: string;
  alterations: readonly TypeAlteration[];
  dependents?: 'cascade' | 'invalidate';
  convertsToSubstitutable?: boolean;
  malformed?: MalformedType;
}

/**
 * `CREATE [OR REPLACE] TYPE [schema.]name AS {OBJECT (attrs) | VARRAY(n) OF t | TABLE OF t}`.
 */
export interface CreateTypeStatement extends ASTNode {
  type: 'CreateTypeStatement';
  replace?: boolean;
  force?: boolean;
  nameOffset?: number;
  sourceOffset?: number;
  malformed?: MalformedType;
  forward?: boolean;
  elemOffset?: number;
  elemSizeOffset?: number;
  schema?: string;
  name: string;
  form: 'object' | 'collection';
  attributes?: TypeAttribute[];
  finalType?: boolean;
  collKind?: 'VARRAY' | 'TABLE';
  upperBound?: number | null;
  elemType?: string;
  elemSize?: TypeSize;
}

/** `ALTER {PROCEDURE|FUNCTION|PACKAGE} [schema.]name COMPILE [BODY]` — recompile (no-op message). */
export interface AlterCompileStatement extends ASTNode {
  type: 'AlterCompileStatement';
  objectKind: 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'TYPE' | 'SYNONYM';
  isPublic?: boolean;
  schema?: string;
  name: string;
  part?: 'SPECIFICATION' | 'BODY' | 'PACKAGE';
}

export interface SessionSetting {
  name: string;
  value?: string;
  writtenAs?: ParameterValueForm;
  equalSign?: boolean;
  nameIsWord?: boolean;
  nameIsQuoted?: boolean;
  nameOffset?: number;
  valueOffset?: number;
}

export interface AlterSessionStatement extends ASTNode {
  type: 'AlterSessionStatement';
  settings?: SessionSetting[];
  closeDbLink?: string;
  invalidOption?: boolean;
}

// ── Top-level statement union ───────────────────────────────────────

// ── Database links / materialized views ─────────────────────────────
// Parsed for tolerance; execution is a documented stub (no catalog entry).

export interface CreateDbLinkStatement extends ASTNode {
  type: 'CreateDbLinkStatement';
  isPublic: boolean;
  name: string;
  connectUser?: string;
  connectPassword?: string;
  usingAlias?: string;
}

export interface DropDbLinkStatement extends ASTNode {
  type: 'DropDbLinkStatement';
  isPublic: boolean;
  name: string;
}

/**
 * CREATE [OR REPLACE] DIRECTORY name AS 'path' — a directory object maps a
 * SQL name to a path on the database server's host filesystem. Directory
 * objects are always owned by SYS; access is granted via READ/WRITE
 * privileges and consumed by UTL_FILE, external tables, and Data Pump.
 */
export interface CreateDirectoryStatement extends ASTNode {
  type: 'CreateDirectoryStatement';
  orReplace: boolean;
  name: string;
  path: string;
}

export interface DropDirectoryStatement extends ASTNode {
  type: 'DropDirectoryStatement';
  name: string;
}

export interface CreateContextStatement extends ASTNode {
  type: 'CreateContextStatement';
  orReplace: boolean;
  namespace: string;
  schema: string | undefined;
  packageName: string;
  contextType: 'ACCESSED LOCALLY' | 'ACCESSED GLOBALLY' | 'INITIALIZED EXTERNALLY' | 'INITIALIZED GLOBALLY';
}

export interface DropContextStatement extends ASTNode {
  type: 'DropContextStatement';
  namespace: string;
}

export interface CreateMaterializedViewStatement extends ASTNode {
  type: 'CreateMaterializedViewStatement';
  schema?: string;
  name: string;
  query: SelectStatement;
  /** Approximate source text of the defining query (DBA_MVIEWS.QUERY). */
  queryText?: string;
  buildMode?: 'IMMEDIATE' | 'DEFERRED';
  refreshMethod?: 'COMPLETE' | 'FORCE' | 'FAST';
  refreshMode?: 'DEMAND' | 'COMMIT';
  keyedByRowid?: boolean;
}

export interface MviewLogRecording {
  rowid: boolean;
  primaryKey: boolean;
  sequence: boolean;
  objectId: boolean;
  commitScn: boolean;
  filterColumns: { name: string; offset: number }[];
}

export interface MviewLogPurge {
  mode: 'SYNCHRONOUS' | 'ASYNCHRONOUS' | 'DEFERRED';
  start?: Expression;
  next?: Expression;
  nextText?: string;
}

export interface CreateMviewLogStatement extends ASTNode {
  type: 'CreateMviewLogStatement';
  schema?: string;
  table: string;
  recording: MviewLogRecording;
  physical: PhysicalAttributes;
  tablespace?: string;
  includeNewValues: boolean;
  purge?: MviewLogPurge;
}

export interface AlterMviewLogStatement extends ASTNode {
  type: 'AlterMviewLogStatement';
  schema?: string;
  table: string;
  force: boolean;
  added?: MviewLogRecording;
  physical: PhysicalAttributes;
  includeNewValues?: boolean;
  purge?: MviewLogPurge;
}

export interface DropMviewLogStatement extends ASTNode {
  type: 'DropMviewLogStatement';
  schema?: string;
  table: string;
}

export interface AlterMaterializedViewStatement extends ASTNode {
  type: 'AlterMaterializedViewStatement';
  schema?: string;
  name: string;
  action: 'REFRESH' | 'QUERY_REWRITE' | 'COMPILE' | 'CONSIDER_FRESH' | 'RENAME';
  refreshMethod?: 'COMPLETE' | 'FORCE' | 'FAST';
  refreshMode?: 'DEMAND' | 'COMMIT';
  rewriteEnabled?: boolean;
}

export interface DropMaterializedViewStatement extends ASTNode {
  type: 'DropMaterializedViewStatement';
  schema?: string;
  name: string;
}

export type Statement =
  // DML
  | SelectStatement | InsertStatement | UpdateStatement | DeleteStatement | MergeStatement
  // DDL
  | CreateTableStatement | AlterTableStatement | DropTableStatement | TruncateTableStatement
  | CreateIndexStatement | DropIndexStatement
  | CreateSequenceStatement | DropSequenceStatement
  | CreateClusterStatement | AlterClusterStatement | DropClusterStatement | TruncateClusterStatement
  | CreateViewStatement | DropViewStatement
  // DCL
  | GrantStatement | RevokeStatement
  // User/Role
  | CreateUserStatement | AlterUserStatement | DropUserStatement
  | CreateRoleStatement | AlterRoleStatement | DropRoleStatement
  // Transaction
  | CommitStatement | RollbackStatement | SavepointStatement | SetTransactionStatement | SetConstraintsStatement
  | SetRoleStatement
  // Oracle admin
  | StartupStatement | ShutdownStatement | AlterSystemStatement | AlterDatabaseStatement
  | CreateTablespaceStatement | DropTablespaceStatement | AlterTablespaceStatement
  | CreateControlFileStatement | CreatePfileSpfileStatement | AnalyzeStatement
  | FlashbackStatement | PurgeStatement
  | CreateDiskgroupStatement | DropDiskgroupStatement | AlterDiskgroupStatement
  // Explain
  | ExplainPlanStatement
  // Triggers
  | CreateTriggerStatement | DropTriggerStatement | AlterTriggerStatement
  // Synonyms
  | CreateSynonymStatement | DropSynonymStatement
  // Alter
  | AlterSequenceStatement | AlterViewStatement | AlterIndexStatement
  // Profile
  | CreateProfileStatement | AlterProfileStatement | AlterResourceCostStatement | DropProfileStatement
  // Audit
  | AuditStatement | NoauditStatement
  | RenameStatement | CreateAuditPolicyStatement | AlterAuditPolicyStatement | AuditContextStatement | DropAuditPolicyStatement | AuditPolicyStatement
  | AdministerKeyManagementStatement
  | LockTableStatement
  | CreateFlashbackArchiveStatement | DropFlashbackArchiveStatement
  | CreateRestorePointStatement | DropRestorePointStatement
  | PluggableDatabaseStatement
  | CreateTypeStatement | AlterTypeStatement
  | AlterSessionStatement | AlterCompileStatement
  | CommentStatement
  // Directory objects
  | CreateDirectoryStatement | DropDirectoryStatement
  | CreateContextStatement | DropContextStatement
  // Database links / materialized views (stubs)
  | CreateDbLinkStatement | DropDbLinkStatement
  | CreateMaterializedViewStatement | DropMaterializedViewStatement | AlterMaterializedViewStatement
  | CreateMviewLogStatement | AlterMviewLogStatement | DropMviewLogStatement
  // PL/SQL
  | PLSQLBlock;
