import type { ExternalDefinition } from '../external/ExternalDefinition';
import { isPrivateTable } from '../temporary/PrivateTemporaryTables';
import { ColumnLayout } from '../nested/ColumnLayout';
import { dataLengthOf } from '../views/dba_tab_columns';
import { findUserType } from '../functions/TypeElements';
import { degreeText } from '../views/_parallelDegree';
import { indexPartitionOf } from '../partitioning/IndexPartitions';
import type { ColumnMeta, ConstraintMeta, IndexMeta, PartitionMeta, PartitioningMeta, SequenceMeta, TableMeta } from '../../engine/storage/BaseStorage';
import { indexedTableSchemaOf, indexOwnerOf, isValidated } from '../../engine/storage/BaseStorage';
import type { OracleCatalog } from '../OracleCatalog';
import { sequenceLastNumber } from '../sequences/SequenceRules';
import { autoextendIncrementBytes, type DatafileEntry, type OracleStorage } from '../OracleStorage';
import { parseSize } from '../views/_fileSize';
import { DAY_RESOURCES, profileLimitNumber } from '../security/ProfileLimitValidator';
import { deriveStoredVerifiers } from '../security/storedVerifier';
import { ALL_PROFILE_PARAMETERS } from '../security/types';
import { accountLifecycle } from '../views/accountLifecycle';
import { SYSTEM_PRIVILEGE_MAP } from '../security/systemPrivileges';
import type { SystemTrigger } from '../triggers/SystemTrigger';
import { declaredNoneditionable, dictionarySourceLines } from '../views/dba_source';
import { DEFAULT_DDL_TRANSFORM, unprettied, type DdlTransform } from './DdlTransform';
import type { TypeRegistry } from './TypeRegistry';

export type DictionaryObjectType =
  | 'CLUSTER' | 'TABLE' | 'VIEW' | 'INDEX' | 'SEQUENCE' | 'SYNONYM' | 'TRIGGER' | 'USER' | 'ROLE' | 'PROFILE' | 'TABLESPACE'
  | 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE_SPEC' | 'PACKAGE_BODY' | 'TYPE' | 'TYPE_SPEC' | 'TYPE_BODY'
  | 'MATERIALIZED_VIEW' | 'MATERIALIZED_VIEW_LOG' | 'CONSTRAINT' | 'REF_CONSTRAINT';

export type DependentObjectType = 'INDEX' | 'TRIGGER' | 'CONSTRAINT' | 'REF_CONSTRAINT' | 'COMMENT' | 'OBJECT_GRANT';
export type GrantedObjectType = 'SYSTEM_GRANT' | 'ROLE_GRANT' | 'OBJECT_GRANT' | 'DEFAULT_ROLE' | 'TABLESPACE_QUOTA';

export const DICTIONARY_OBJECT_TYPES: ReadonlySet<string> = new Set<DictionaryObjectType>([
  'CLUSTER', 'TABLE', 'VIEW', 'INDEX', 'SEQUENCE', 'SYNONYM', 'TRIGGER', 'USER', 'ROLE', 'PROFILE', 'TABLESPACE', 'PROCEDURE', 'FUNCTION',
  'PACKAGE', 'PACKAGE_SPEC', 'PACKAGE_BODY', 'TYPE', 'TYPE_SPEC', 'TYPE_BODY', 'MATERIALIZED_VIEW', 'MATERIALIZED_VIEW_LOG', 'CONSTRAINT', 'REF_CONSTRAINT',
]);
export const DEPENDENT_OBJECT_TYPES: ReadonlySet<string> = new Set<DependentObjectType>(['INDEX', 'TRIGGER', 'CONSTRAINT', 'REF_CONSTRAINT', 'COMMENT', 'OBJECT_GRANT']);
export const GRANTED_OBJECT_TYPES: ReadonlySet<string> = new Set<GrantedObjectType>(['SYSTEM_GRANT', 'ROLE_GRANT', 'OBJECT_GRANT', 'DEFAULT_ROLE', 'TABLESPACE_QUOTA']);

const BUFFER_POOL = '  BUFFER_POOL DEFAULT FLASH_CACHE DEFAULT CELL_FLASH_CACHE DEFAULT)';
const DEFERRED_STORAGE = `  STORAGE(\n${BUFFER_POOL}`;
const DEFAULT_INITIAL_EXTENT = 65536;
const DEFAULT_NEXT_EXTENT = 1048576;
const PARTITION_INITIAL_EXTENT = 8388608;
const SECUREFILE_INITIAL_EXTENT = 106496;
const NON_EDITIONED_OWNERS: ReadonlySet<string> = new Set(['SYS', 'SYSTEM', 'PUBLIC']);
const KEY_TYPES: ReadonlySet<string> = new Set(['PRIMARY_KEY', 'UNIQUE']);
const SECONDS_PER_DAY = 86400;
const MEGABYTE = 1024 * 1024;

const quoted = (name: string): string => `"${name}"`;
const listOf = (names: readonly string[]): string => names.map(quoted).join(', ');
const literal = (text: string): string => `'${text.replace(/'/g, "''")}'`;

const STORED_VERIFIER = /^(?:[ST]:[0-9A-F]+|[0-9A-F]{16}$)/;
const GENERATED_CONSTRAINT_NAME = /^SYS_C\d+$/;

function editionOf(owner: string): string {
  return NON_EDITIONED_OWNERS.has(owner) ? 'NONEDITIONABLE' : 'EDITIONABLE';
}

const systemPrivilegeNumber = (name: string): number => SYSTEM_PRIVILEGE_MAP.find(entry => entry[1] === name)?.[0] ?? 0;

const OBJECT_PRIVILEGE_ORDER = ['ALTER', 'AUDIT', 'COMMENT', 'DELETE', 'GRANT', 'INDEX', 'INSERT', 'LOCK', 'RENAME', 'SELECT', 'UPDATE', 'REFERENCES', 'EXECUTE'];

function storageOf(initial: number, next: number): string {
  return `  STORAGE(INITIAL ${initial} NEXT ${next} MINEXTENTS 1 MAXEXTENTS 2147483645\n  PCTINCREASE 0 FREELISTS 1 FREELIST GROUPS 1\n${BUFFER_POOL}`;
}

function maximumOf(file: DatafileEntry): string {
  if (!file.maxSize || file.maxSize.toUpperCase() === 'UNLIMITED') return '32767M';
  const bytes = parseSize(file.maxSize);
  return bytes % MEGABYTE === 0 ? `${bytes / MEGABYTE}M` : String(bytes);
}

function sequenceOptions(sequence: SequenceMeta, start: number): string {
  const maximum = sequence.maxValue >= 1e27 ? '9'.repeat(28) : String(sequence.maxValue);
  const minimum = sequence.minValue <= -1e26 ? `-${'9'.repeat(27)}` : String(sequence.minValue);
  return `MINVALUE ${minimum} MAXVALUE ${maximum} INCREMENT BY ${sequence.incrementBy} START WITH ${start} ${sequence.cache > 1 ? `CACHE ${sequence.cache} ` : 'NOCACHE  '}${sequence.order ? 'ORDER  ' : 'NOORDER  '}${sequence.cycle ? 'CYCLE  ' : 'NOCYCLE  '}${sequence.keep ? 'KEEP  ' : 'NOKEEP  '}NOSCALE  `;
}

const TRIGGER_STATE_STATEMENT = /\n(?=ALTER TRIGGER (?:"[^"]+"\.)?"[^"]+" (?:ENABLE|DISABLE)$)/;

export function ddlStatements(text: string): string[] {
  return text.split(TRIGGER_STATE_STATEMENT);
}

export class DictionaryDdl {
  constructor(
    private readonly storage: OracleStorage,
    private readonly catalog: OracleCatalog,
    private readonly types?: TypeRegistry,
    private readonly transform: DdlTransform = DEFAULT_DDL_TRANSFORM,
    private readonly sequenceStart: (sequence: SequenceMeta) => number = sequenceLastNumber,
  ) {}

  ddlOf(objectType: DictionaryObjectType, name: string, owner: string): string | null {
    const text = this.render(objectType, name.toUpperCase(), owner.toUpperCase());
    return text === null ? null : this.finished(text);
  }

  dependentDdl(objectType: DependentObjectType, base: string, owner: string): string | null {
    const table = this.storage.getTableMeta(owner, base);
    switch (objectType) {
      case 'INDEX':
        return this.joined(this.storage.getIndexes(owner, base).map(index => this.ddlOf('INDEX', index.name, indexOwnerOf(index, owner))));
      case 'TRIGGER':
        return this.joined(this.storage.getAllTriggers().filter(trigger => trigger.schema.toUpperCase() === owner && trigger.tableName?.toUpperCase() === base).map(trigger => this.ddlOf('TRIGGER', trigger.name, owner)));
      case 'CONSTRAINT':
        return this.joined([
          ...(table?.constraints ?? []).filter(constraint => constraint.type === 'NOT_NULL').map(constraint => this.finished(`  ALTER TABLE ${this.named(owner, base)} MODIFY (${quoted(constraint.columns[0])}${this.notNullClause(constraint)})`)),
          ...this.inTableOrder(table).filter(constraint => constraint.type !== 'FOREIGN_KEY').map(constraint => this.finished(`  ${this.constraintDdl(table!, constraint)}`)),
        ]);
      case 'REF_CONSTRAINT':
        return this.joined(this.inTableOrder(table).filter(constraint => constraint.type === 'FOREIGN_KEY').map(constraint => this.finished(`  ${this.constraintDdl(table!, constraint)}`)));
      case 'COMMENT': return this.comments(base, owner);
      case 'OBJECT_GRANT': return this.joined(this.objectGrants('dependent', grant => grant.schema === owner && grant.object === base));
    }
  }

  grantedDdl(objectType: GrantedObjectType, grantee: string): string | null {
    switch (objectType) {
      case 'SYSTEM_GRANT':
        return this.joined(this.catalog.getSysPrivilegeGrants().filter(grant => grant.grantee === grantee)
          .sort((left, right) => systemPrivilegeNumber(left.privilege) - systemPrivilegeNumber(right.privilege))
          .map(grant => this.finished(`  GRANT ${grant.privilege} TO ${quoted(grantee)}${grant.grantable ? ' WITH ADMIN OPTION' : ''}`)));
      case 'ROLE_GRANT':
        return this.joined(this.catalog.getRoleGrants().filter(grant => grant.grantee === grantee)
          .map(grant => this.finished(`   GRANT ${quoted(grant.role)} TO ${quoted(grantee)}${grant.adminOption ? ' WITH ADMIN OPTION' : ''}`)));
      case 'OBJECT_GRANT': return this.joined(this.objectGrants('granted', grant => grant.grantee === grantee));
      case 'DEFAULT_ROLE': return this.catalog.userExists(grantee) ? this.finished(`   ALTER USER ${quoted(grantee)} DEFAULT ROLE ALL`) : null;
      case 'TABLESPACE_QUOTA':
        return this.joined((this.catalog.getSecurityEngine()?.quotas.getUserQuotas(grantee) ?? []).filter(quota => quota.maxBytes !== 0)
          .map(quota => this.quotaBlock(grantee, quota.tablespace, quota.maxBytes < 0 ? 'UNLIMITED' : String(quota.maxBytes))));
    }
  }

  tableDdlWithoutKeys(owner: string, name: string): string | null {
    return this.table(owner, name, () => false);
  }

  constraintDdlOf(owner: string, table: string, constraint: ConstraintMeta): string | null {
    const meta = this.storage.getTableMeta(owner, table);
    return meta === undefined ? null : this.constraintDdl(meta, constraint);
  }

  private joined(statements: readonly (string | null)[]): string | null {
    const found = statements.filter((statement): statement is string => statement !== null);
    return found.length === 0 ? null : found.join('');
  }

  private finished(text: string): string {
    const terminated = this.transform.SQLTERMINATOR ? this.terminated(text) : text;
    return this.transform.PRETTY ? `\n${terminated}` : unprettied(`\n${terminated}`);
  }

  private terminated(text: string): string {
    const units = text.split(/\n(?=CREATE OR REPLACE |ALTER TRIGGER )/);
    return units.map(unit => (/^\s*CREATE OR REPLACE (?:(?:NON)?EDITIONABLE )?(?:PROCEDURE|FUNCTION|PACKAGE|TRIGGER|TYPE)\b/.test(unit) ? `${unit.replace(/\n$/, '')}\n/${unit.endsWith('\n') ? '\n' : ''}` : `${unit};`)).join('\n');
  }

  private named(owner: string, name: string): string {
    return this.transform.EMIT_SCHEMA ? `${quoted(owner)}.${quoted(name)}` : quoted(name);
  }

  private render(objectType: DictionaryObjectType, name: string, owner: string): string | null {
    switch (objectType) {
      case 'TABLE': return this.table(owner, name, constraint => (constraint.type === 'FOREIGN_KEY' ? this.transform.REF_CONSTRAINTS : true));
      case 'INDEX': return this.index(owner, name);
      case 'VIEW': return this.view(owner, name);
      case 'SEQUENCE': return this.sequence(owner, name);
      case 'CLUSTER': return this.cluster(owner, name);
      case 'SYNONYM': return this.synonym(owner, name);
      case 'TRIGGER': return this.trigger(owner, name);
      case 'PROCEDURE': case 'FUNCTION': return this.unit(objectType, owner, name);
      case 'PACKAGE_SPEC': return this.unit('PACKAGE', owner, name);
      case 'PACKAGE_BODY': return this.unit('PACKAGE BODY', owner, name);
      case 'PACKAGE': return this.specificationAndBody(this.unit('PACKAGE', owner, name), this.unit('PACKAGE BODY', owner, name));
      case 'TYPE': {
        const specification = this.typeSpecification(owner, name);
        return specification === null ? null : `${specification}\n${this.unit('TYPE BODY', owner, name)?.replace(/^ {2}/, '') ?? ''}`;
      }
      case 'TYPE_SPEC': return this.typeSpecification(owner, name);
      case 'TYPE_BODY': return this.unit('TYPE BODY', owner, name);
      case 'USER': return this.user(name);
      case 'ROLE': return this.role(name);
      case 'PROFILE': return this.profile(name);
      case 'TABLESPACE': return this.tablespace(name);
      case 'MATERIALIZED_VIEW_LOG': return null;
      case 'MATERIALIZED_VIEW': return this.materializedView(owner, name);
      case 'CONSTRAINT': case 'REF_CONSTRAINT': return this.constraint(objectType, owner, name);
    }
  }

  private specificationAndBody(specification: string | null, body: string | null): string | null {
    return specification === null || body === null ? specification : `${specification}\n${body.replace(/^ {2}/, '')}`;
  }

  private columnType(column: ColumnMeta, schema: string): string {
    if (String(column.dataType.name) === '') return '';
    const user = this.types === undefined ? undefined : findUserType(this.types, String(column.dataType.name), schema);
    if (user !== undefined) return `${this.named(user.type.owner, user.type.typeName)} `;
    const type = column.dataType;
    const name = type.name.toUpperCase();
    switch (name) {
      case 'NUMBER': case 'NUMERIC': case 'DECIMAL':
        return type.precision === undefined && type.scale === undefined ? 'NUMBER' : `NUMBER(${type.precision ?? '*'},${type.scale ?? 0})`;
      case 'INTEGER': case 'INT': case 'SMALLINT': return 'NUMBER(*,0)';
      case 'FLOAT': case 'DOUBLE PRECISION': case 'REAL': return `FLOAT(${type.precision ?? (name === 'REAL' ? 63 : 126)})`;
      case 'VARCHAR': return `VARCHAR2(${type.precision}${type.charSemantics ? ' CHAR' : ''})`;
      case 'VARCHAR2': case 'CHAR': return `${name}(${type.precision ?? 1}${type.charSemantics ? ' CHAR' : ''})`;
      case 'NVARCHAR2': case 'NCHAR': case 'RAW': return `${name}(${type.precision ?? 1})`;
      case 'UROWID': return `UROWID (${type.precision ?? 4000})`;
      default:
    }
    if (name.startsWith('TIMESTAMP')) return `TIMESTAMP (${type.precision ?? 6})${name.slice('TIMESTAMP'.length)}`;
    if (name.startsWith('INTERVAL')) return name.replace(/ ?\(/g, ' (');
    return name;
  }

  private notNullClause(constraint: ConstraintMeta): string {
    return ` ${constraint.generated === false ? `CONSTRAINT ${quoted(constraint.name)} ` : ''}NOT NULL ${this.stateOf(constraint)}`;
  }

  private stateOf(constraint: ConstraintMeta): string {
    if (constraint.enabled === false) return isValidated(constraint) ? 'DISABLE VALIDATE' : 'DISABLE';
    return isValidated(constraint) ? 'ENABLE' : 'ENABLE NOVALIDATE';
  }

  private defaultOf(column: ColumnMeta): string {
    if (column.defaultText === undefined && (column.defaultValue === undefined || column.defaultValue === null)) return '';
    const value = column.defaultValue;
    const text = column.defaultText ?? (value instanceof Date ? `TO_DATE('${value.toISOString().slice(0, 10)}','YYYY-MM-DD')` : typeof value === 'number' ? String(value) : literal(String(value)));
    return ` DEFAULT ${column.defaultOnNull ? 'ON NULL ' : ''}${text}`;
  }

  private columnLine(table: TableMeta, column: ColumnMeta): string {
    const head = `\t${quoted(column.name)} ${this.columnType(column, table.schema)}${column.invisible ? ' INVISIBLE' : ''}`;
    if (column.virtual) return `${head} GENERATED ALWAYS AS (${this.quotingColumns(table, column.virtual.text)}) VIRTUAL `;
    const notNull = table.constraints.find(constraint => constraint.type === 'NOT_NULL' && constraint.columns.length === 1 && constraint.columns[0] === column.name);
    if (column.identity !== undefined) {
      const sequence = this.storage.getSequence(table.schema, column.identity.sequence);
      const mode = column.identity.always ? 'ALWAYS' : `BY DEFAULT${column.identity.onNull ? ' ON NULL' : ''}`;
      return `${head} GENERATED ${mode} AS IDENTITY ${sequence === undefined ? '' : sequenceOptions(sequence, this.sequenceStart(sequence))}NOT NULL ENABLE`;
    }
    const implied = notNull === undefined && column.defaultOnNull ? ' NOT NULL ENABLE' : '';
    return `${head}${this.defaultOf(column)}${notNull === undefined ? implied : this.notNullClause(notNull)}`;
  }

  private quotingColumns(table: TableMeta | undefined, expression: string): string {
    const names = new Set((table?.columns ?? []).map(column => column.name.toUpperCase()));
    return expression.replace(/"[^"]*"|'(?:[^']|'')*'|[A-Za-z_\uE000-\uEFFF][\w$#\uE000-\uEFFF]*(?!\s*\()\b/g, token =>
      (names.has(token.toUpperCase()) && !/^["']/.test(token) ? quoted(token.toUpperCase()) : token));
  }

  private inTableOrder(table: TableMeta | undefined): ConstraintMeta[] {
    const typeRank: Record<string, number> = { CHECK: 0, PRIMARY_KEY: 1, UNIQUE: 2, FOREIGN_KEY: 3 };
    const rank = (constraint: ConstraintMeta): number => typeRank[constraint.type] * 1e12 + (constraint.generated === false ? 1e11 : Number(/(\d+)$/.exec(constraint.name)?.[1] ?? 0));
    return (table?.constraints ?? []).filter(constraint => constraint.type !== 'NOT_NULL')
      .map((constraint, position) => ({ constraint, position }))
      .sort((left, right) => rank(left.constraint) - rank(right.constraint) || left.position - right.position)
      .map(entry => entry.constraint);
  }

  private constraintDdl(table: TableMeta, constraint: ConstraintMeta): string {
    return `ALTER TABLE ${this.named(table.schema, table.name)} ADD ${this.constraintClause(table, constraint)}`;
  }

  private constraintClause(table: TableMeta, constraint: ConstraintMeta): string {
    const head = constraint.generated === false ? `CONSTRAINT ${quoted(constraint.name)} ` : '';
    const deferral = constraint.deferrable ? ` DEFERRABLE${constraint.initiallyDeferred ? ' INITIALLY DEFERRED' : ''}` : '';
    const state = this.stateOf(constraint);
    switch (constraint.type) {
      case 'PRIMARY_KEY': case 'UNIQUE': {
        const plain = `${head}${constraint.type === 'UNIQUE' ? 'UNIQUE' : 'PRIMARY KEY'} (${listOf(constraint.columns)})${deferral}`;
        if (constraint.enabled === false || table.temporary || (table.organizationIndex && constraint.type === 'PRIMARY_KEY')) return `${plain} ${state}`;
        return `${plain}\n  USING INDEX ${this.keyIndexAttributes(table, constraint)} ${state}`;
      }
      case 'FOREIGN_KEY':
        return `${head}FOREIGN KEY (${listOf(constraint.columns)})\n\t  REFERENCES ${this.named(table.schema, constraint.refTable ?? '')} (${listOf(constraint.refColumns ?? [])})${constraint.onDelete ? ` ON DELETE ${constraint.onDelete.replace('_', ' ')}` : ''}${deferral} ${state}`;
      default: return `${head}CHECK (${constraint.checkExpression ?? ''})${deferral} ${state}`;
    }
  }

  private keyIndexAttributes(table: TableMeta, constraint: ConstraintMeta): string {
    if (!this.transform.SEGMENT_ATTRIBUTES) return '';
    const name = constraint.indexName ?? constraint.name;
    const index = this.storage.getIndexes(table.schema, table.name).find(candidate => candidate.name.toUpperCase() === name.toUpperCase());
    const logging = (index?.logging ?? table.physical?.logging) === false ? 'NOLOGGING ' : '';
    const lines = [`PCTFREE ${index?.pctFree ?? 10} INITRANS ${index?.initTrans ?? 2} MAXTRANS ${index?.maxTrans ?? 255} ${logging}`];
    if (this.transform.STORAGE && table.segmentCreated === true) lines.push(storageOf(DEFAULT_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT));
    if (this.transform.TABLESPACE) lines.push(`  TABLESPACE ${quoted(index?.tablespace ?? table.tablespace ?? 'USERS')} `);
    return lines.join('\n');
  }

  private physicalLine(table: TableMeta): string {
    const physical = table.physical ?? {};
    const freeByDefault = table.compression?.enabled && this.compressionOf(table) === 'COMPRESS BASIC' ? 0 : 10;
    return `PCTFREE ${physical.pctFree ?? freeByDefault} PCTUSED ${physical.pctUsed ?? 40} INITRANS ${physical.initTrans ?? 1} MAXTRANS 255 `;
  }

  private compressionOf(table: TableMeta): string {
    if (!table.compression?.enabled) return 'NOCOMPRESS';
    const kind = (table.compression.for ?? 'BASIC').toUpperCase();
    if (kind === 'BASIC') return 'COMPRESS BASIC';
    return kind === 'OLTP' || kind === 'ADVANCED' ? 'ROW STORE COMPRESS ADVANCED' : `COLUMN STORE COMPRESS FOR ${kind}`;
  }

  private loggingOf(table: TableMeta): string {
    return table.physical?.logging === false ? 'NOLOGGING' : 'LOGGING';
  }

  private table(owner: string, name: string, includes: (constraint: ConstraintMeta) => boolean): string | null {
    const table = this.storage.getTableMeta(owner, name);
    if (isPrivateTable(table)) return null;
    if (table === undefined || table === null || table.nestedIn !== undefined) return null;
    const constraints = this.transform.CONSTRAINTS ? this.inTableOrder(table).filter(includes) : [];
    const inline = this.transform.CONSTRAINTS_AS_ALTER ? [] : constraints;
    const lines = [
      ...table.columns.map(column => this.columnLine(this.transform.CONSTRAINTS ? table : { ...table, constraints: [] }, column)),
      ...inline.map(constraint => `\t ${this.constraintClause(table, constraint)}`),
    ];
    const head = `  CREATE ${table.temporary ? 'GLOBAL TEMPORARY ' : ''}TABLE ${this.named(owner, table.name)} \n   (${lines.join(', \n')}\n   ) `;
    const body = `${head}${this.tableAttributes(table)}`;
    if (!this.transform.CONSTRAINTS_AS_ALTER || constraints.length === 0) return body;
    const terminator = this.transform.SQLTERMINATOR ? ';' : '';
    return [body, ...constraints.map(constraint => this.constraintDdl(table, constraint))].join(`${terminator}\n`);
  }

  private tableAttributes(table: TableMeta): string {
    if (table.temporary) return `ON COMMIT ${table.onCommit === 'DELETE_ROWS' ? 'DELETE' : 'PRESERVE'} ROWS `;
    if (table.external !== undefined) return this.externalOrganization(table.external);
    if (table.organizationIndex) return this.indexOrganization(table);
    if (table.cluster !== undefined) return `CLUSTER ${this.named(table.cluster.schema, table.cluster.name)} (${table.cluster.columns.map(quoted).join(', ')})`;
    const trailing = this.trailingAttributes(table);
    if (table.partitioning !== undefined) {
      const segment = this.transform.SEGMENT_ATTRIBUTES ? `${this.physicalLine(table)}${this.segmentPlace(table, 'deferred')}` : '';
      return `${segment}${this.transform.PARTITIONING ? this.partitioningOf(table, table.partitioning) : ''}${trailing}`;
    }
    if (!this.transform.SEGMENT_ATTRIBUTES) return trailing;
    const creation = this.transform.SEGMENT_CREATION ? `SEGMENT CREATION ${table.segmentCreated === true ? 'IMMEDIATE' : 'DEFERRED'} \n  ` : '';
    return `${creation}${this.physicalLine(table)}\n ${this.compressionOf(table)} ${this.loggingOf(table)}${this.segmentPlace(table, table.segmentCreated === true ? 'created' : 'none')}${trailing}`;
  }

  private externalOrganization(external: ExternalDefinition): string {
    const location = ({ directory, file }: ExternalDefinition['locations'][number]): string => `${directory === null || directory === external.defaultDirectory ? '' : `${quoted(directory)}:`}'${file}'`;
    return [
      '\n   ORGANIZATION EXTERNAL ', `    ( TYPE ${external.driver}`, ...(external.defaultDirectory === null ? [] : [`      DEFAULT DIRECTORY ${quoted(external.defaultDirectory)}`]),
      ...(external.accessParameters === null ? [] : ['      ACCESS PARAMETERS', `      ( ${external.accessParameters}`.replace(/$/, ')')]),
      ...(external.locations.length === 0 ? [] : ['      LOCATION', `       ( ${external.locations.map(location).join(',\n         ')}`, '       )']), '    )',
      `   REJECT LIMIT ${external.rejectLimit} `,
    ].join('\n');
  }

  private segmentPlace(table: TableMeta, storage: 'created' | 'deferred' | 'none'): string {
    const written = !this.transform.STORAGE || storage === 'none' ? '' : `\n${storage === 'deferred' ? DEFERRED_STORAGE : storageOf(parseSize(table.physical?.initial) || DEFAULT_INITIAL_EXTENT, parseSize(table.physical?.next) || DEFAULT_NEXT_EXTENT)}`;
    return `${written}${this.transform.TABLESPACE ? `\n  TABLESPACE ${quoted(table.tablespace ?? 'USERS')} ` : ''}`;
  }

  private trailingAttributes(table: TableMeta): string {
    const lobs = table.columns.filter(column => /^(?:CLOB|BLOB|NCLOB)$/i.test(column.dataType.name)).map(column => this.lobStorage(table, column)).join('');
    const varrays = table.columns.filter(column => this.isLargeVarray(table.schema, column)).map(column => this.varrayStorage(table, column)).join('');
    const { cache, parallel } = table.physical ?? {};
    const degree = parallel === undefined || parallel === 1 ? '' : `PARALLEL ${parallel > 1 && Number.isFinite(parallel) ? `${parallel} ` : ''}`;
    const sharing = cache || degree !== '' ? `\n  ${cache ? ' CACHE ' : ''}${degree}` : '';
    return `${this.transform.SEGMENT_ATTRIBUTES ? lobs + varrays : ''}${this.nestedStorage(table)}${sharing}${table.rowMovement ? ' ENABLE ROW MOVEMENT ' : ''}`;
  }

  private isLargeVarray(schema: string, column: ColumnMeta): boolean {
    const user = this.types === undefined ? undefined : findUserType(this.types, String(column.dataType.name), schema);
    return user?.form === 'collection' && user.type.collType === 'VARRAY' && new ColumnLayout(this.types!, dataLengthOf).isLargeVarray(user.type);
  }

  private varrayStorage(table: TableMeta, column: ColumnMeta): string {
    return `\n VARRAY ${quoted(column.name)} STORE AS SECUREFILE LOB \n  ( TABLESPACE ${quoted(table.tablespace ?? 'USERS')} ENABLE STORAGE IN ROW CHUNK 8192\n  CACHE  NOCOMPRESS  KEEP_DUPLICATES ) `;
  }

  private nestedStorage(table: TableMeta): string {
    return (table.nestedColumns ?? []).map(({ item, storageTable, locator }) => {
      const storage = this.storage.getTableMeta(table.schema, storageTable)!;
      const place = this.transform.TABLESPACE ? `\n  TABLESPACE ${quoted(storage.tablespace ?? 'USERS')}` : '';
      const created = storage.segmentCreated === true && this.transform.STORAGE ? `\n${storageOf(DEFAULT_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT)}` : '';
      const heap = this.transform.SEGMENT_ATTRIBUTES ? ` (PCTFREE 10 PCTUSED 40 INITRANS 1 MAXTRANS 255 LOGGING\n NOCOMPRESS ${created}${place} )` : '';
      const segment = this.transform.SEGMENT_ATTRIBUTES ? `PCTFREE 10 INITRANS 2 MAXTRANS 255 LOGGING${this.transform.STORAGE ? `\n${storageOf(DEFAULT_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT)}` : ''}${place} ` : '';
      const keys = storage.constraints.filter(constraint => constraint.type === 'PRIMARY_KEY').map(constraint => `( PRIMARY KEY (${listOf(constraint.columns)}) ${this.stateOf(constraint)})`).join('');
      const body = storage.organizationIndex ? ` (${keys}\n ORGANIZATION INDEX PCTTHRESHOLD 50 \n COMPRESS 1 ${segment})` : heap;
      return `\n NESTED TABLE ${item.startsWith('"') ? item : quoted(item)} STORE AS ${quoted(storageTable)}${`\n${body}`} RETURN AS ${locator === true ? 'LOCATOR' : 'VALUE'}`;
    }).join('');
  }

  private lobStorage(table: TableMeta, column: ColumnMeta): string {
    const options = column.lobStorage ?? {};
    const place = `\n  TABLESPACE ${quoted(options.tablespace ?? table.tablespace ?? 'USERS')} ${options.inRow === false ? 'DISABLE' : 'ENABLE'} STORAGE IN ROW CHUNK 8192`;
    const cached = options.cache ? 'CACHE' : 'NOCACHE';
    const created = table.segmentCreated === true && this.transform.STORAGE;
    if (options.basic) {
      const storage = created ? `\n${storageOf(DEFAULT_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT)}` : '';
      return `\n LOB (${quoted(column.name)}) STORE AS BASICFILE (${place} RETENTION \n  ${cached} ${options.cache ? '' : 'LOGGING '}${storage}) `;
    }
    const storage = created ? `\n  STORAGE(INITIAL ${SECUREFILE_INITIAL_EXTENT} NEXT ${DEFAULT_NEXT_EXTENT} MINEXTENTS 1 MAXEXTENTS 2147483645\n  PCTINCREASE 0\n${BUFFER_POOL}` : '';
    return `\n LOB (${quoted(column.name)}) STORE AS SECUREFILE (${place}\n  ${cached} LOGGING  NOCOMPRESS  KEEP_DUPLICATES ${storage}) `;
  }

  private indexOrganization(table: TableMeta): string {
    const options = table.indexOrganization ?? {};
    const creation = this.transform.SEGMENT_ATTRIBUTES && this.transform.SEGMENT_CREATION ? `SEGMENT CREATION ${table.segmentCreated === true ? 'IMMEDIATE' : 'DEFERRED'} ` : '';
    const compression = options.compress === undefined ? 'NOCOMPRESS' : `COMPRESS ${options.compress}`;
    const physical = `${compression} PCTFREE ${table.physical?.pctFree ?? 10} INITRANS ${table.physical?.initTrans ?? 2} MAXTRANS 255 ${this.loggingOf(table)}`;
    const overflow = options.overflow ? `${options.including === undefined ? '' : ` INCLUDING ${quoted(options.including.toUpperCase())}`} OVERFLOW\n PCTFREE 10 PCTUSED 40 INITRANS 1 MAXTRANS 255 LOGGING${this.transform.TABLESPACE ? `\n  TABLESPACE ${quoted(table.tablespace ?? 'USERS')} ` : ''}` : '';
    if (!this.transform.SEGMENT_ATTRIBUTES) return '\n  ORGANIZATION INDEX ';
    return `${creation}\n  ORGANIZATION INDEX ${physical}${this.segmentPlace(table, table.segmentCreated === true ? 'created' : 'deferred')}\n PCTTHRESHOLD ${options.pctThreshold ?? 50}${overflow}`;
  }

  private partitioningOf(table: TableMeta, partitioning: PartitioningMeta): string {
    const interval = partitioning.interval ? ` INTERVAL (${partitioning.interval.toUpperCase().replace(/\s*([(),])\s*/g, '$1')})` : '';
    const subpartitioning = partitioning.subpartitioning;
    const type = partitioning.type === 'COMPOSITE' ? 'RANGE' : partitioning.type;
    const head = [`\n  PARTITION BY ${type} (${listOf(partitioning.columns)})${interval} `];
    if (subpartitioning !== undefined) {
      head.push(`\n  SUBPARTITION BY ${subpartitioning.type} (${listOf(subpartitioning.columns)}) `);
      if (subpartitioning.template !== undefined && subpartitioning.template.length > 0) {
        const entries = subpartitioning.template.map(entry => `    SUBPARTITION ${quoted(entry.name)}${entry.highValue === undefined ? '' : ` ${subpartitioning.type === 'LIST' ? 'VALUES' : 'VALUES LESS THAN'} ( ${this.boundText(entry)} )`}`);
        head.push(`\n  SUBPARTITION TEMPLATE ( \n${entries.join(', \n')} ) `);
      } else if (subpartitioning.type === 'HASH' && subpartitioning.count > 1) head.push(`\n  SUBPARTITIONS ${subpartitioning.count}`);
    }
    const declared = partitioning.partitions.filter(partition => !partition.interval);
    return `${head.join('')}\n (${declared.map(partition => this.partition(table, partitioning, type, partition)).join(', \n ')}) `;
  }

  private boundText(partition: PartitionMeta): string {
    return (partition.highValue ?? '').replace(/^DEFAULT$/i, 'default');
  }

  private creationOf(partition: PartitionMeta): string {
    return this.transform.SEGMENT_ATTRIBUTES && this.transform.SEGMENT_CREATION ? `SEGMENT CREATION ${partition.segmentCreated === true ? 'IMMEDIATE' : 'DEFERRED'} ` : '';
  }

  private partitionPlace(table: TableMeta, partition: PartitionMeta): string {
    return this.transform.TABLESPACE ? `\n  TABLESPACE ${quoted(partition.tablespace ?? table.tablespace ?? 'USERS')} ` : '';
  }

  private partition(table: TableMeta, partitioning: PartitioningMeta, type: string, partition: PartitionMeta): string {
    const bound = type === 'RANGE' ? `  VALUES LESS THAN (${this.boundText(partition)}) ` : type === 'LIST' ? `  VALUES (${this.boundText(partition)}) ` : ' ';
    const head = `PARTITION ${quoted(partition.name)}${bound}`;
    if (!this.transform.SEGMENT_ATTRIBUTES) return head;
    if (partitioning.subpartitioning !== undefined) {
      const attributes = `\n${this.physicalLine(table)}${this.transform.STORAGE ? `\n${DEFERRED_STORAGE}` : ''}${this.partitionPlace(table, partition)}`;
      const templated = (partitioning.subpartitioning.template?.length ?? 0) > 0;
      const subpartitions = templated ? [] : partition.subpartitions ?? [];
      return `${head}${attributes}${subpartitions.length === 0 ? '' : `\n ( ${subpartitions.map(subpartition => this.subpartition(table, partitioning, subpartition)).join(', \n  ')}) `}`;
    }
    if (type === 'HASH') return `${head}${this.creationOf(partition)}${this.partitionPlace(table, partition)}\n ${this.compressionOf(table)} `;
    const storage = !this.transform.STORAGE ? '' : `\n${partition.segmentCreated === true ? storageOf(PARTITION_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT) : DEFERRED_STORAGE}`;
    return `${head}${this.creationOf(partition)}\n  ${this.physicalLine(table)}\n ${this.compressionOf(table)} ${this.loggingOf(table)} ${storage}${this.partitionPlace(table, partition)}`;
  }

  private subpartition(table: TableMeta, partitioning: PartitioningMeta, subpartition: PartitionMeta): string {
    const type = partitioning.subpartitioning?.type;
    const bound = type === 'RANGE' ? `  VALUES LESS THAN (${this.boundText(subpartition)}) ` : type === 'LIST' ? `  VALUES (${this.boundText(subpartition)}) ` : ' ';
    const storage = !this.transform.STORAGE ? '' : `\n${subpartition.segmentCreated === true ? storageOf(PARTITION_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT) : DEFERRED_STORAGE}`;
    return `SUBPARTITION ${quoted(subpartition.name)}${bound}${this.creationOf(subpartition)}${storage}${this.partitionPlace(table, subpartition)}\n ${this.compressionOf(table)} `;
  }

  private index(owner: string, name: string): string | null {
    const index = this.storage.getIndexes(owner).find(candidate => candidate.name.toUpperCase() === name);
    if (index === undefined) return null;
    if (index.onCluster) return this.clusterIndex(owner, index);
    const tableOwner = indexedTableSchemaOf(index, owner);
    const table = this.storage.getTableMeta(tableOwner, index.tableName);
    const columns = index.columns.map((column, position) => {
      const expression = index.expressions?.[position];
      return `${expression ? this.quotingColumns(table, expression) : quoted(column)}${index.descending?.[position] ? ' DESC' : ''}`;
    }).join(', ');
    const head = `  CREATE ${index.bitmap ? 'BITMAP ' : ''}${index.unique ? 'UNIQUE ' : ''}INDEX ${this.named(owner, index.name)} ON ${this.named(tableOwner, index.tableName)} (${columns}) ${index.reverse ? 'REVERSE ' : ''}`;
    const degree = index.parallel !== undefined && index.parallel > 1 ? `\n  PARALLEL ${index.parallel} ` : '';
    if (!this.transform.SEGMENT_ATTRIBUTES) return `${head}\n  ${degree}`;
    const backsKey = index.iotTop === true || this.backsKey(table, index);
    const compressed = index.compressPrefix ?? (index.iotTop ? table?.indexOrganization?.compress ?? 0 : 0);
    const attributes = [
      index.visible === false ? 'INVISIBLE ' : '',
      backsKey || index.local ? '' : 'COMPUTE STATISTICS ',
      compressed > 0 ? `COMPRESS ${compressed} ` : '',
      index.logging === false ? 'NOLOGGING ' : '',
    ].join('');
    const physical = `\n  PCTFREE ${index.pctFree ?? 10} INITRANS ${index.initTrans ?? 2} MAXTRANS ${index.maxTrans ?? 255} ${attributes}`;
    if (index.local && table?.partitioning !== undefined) return `${head}${physical}\n${DEFERRED_STORAGE} LOCAL\n (${this.localPartitions(table, table.partitioning, index).join(', \n ')}) ${degree}`;
    const created = table?.segmentCreated === true || (table?.partitioning?.partitions.some(partition => partition.segmentCreated === true) ?? false);
    const storage = !this.transform.STORAGE ? '' : created ? `\n${storageOf(DEFAULT_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT)}` : index.iotTop ? `\n${DEFERRED_STORAGE}` : '';
    const place = this.transform.TABLESPACE ? `\n  TABLESPACE ${quoted(index.tablespace ?? table?.tablespace ?? 'USERS')} ` : '';
    return `${head}${physical}${storage}${place}${index.visible === false ? ' ' : ''}${degree}`;
  }

  private localPartitions(table: TableMeta, partitioning: PartitioningMeta, index: IndexMeta): string[] {
    return partitioning.partitions.filter(partition => !partition.interval).map(partition => {
      const local = indexPartitionOf(index, partition);
      const head = `PARTITION ${quoted(local.name)} NOCOMPRESS `;
      const place = `\n  TABLESPACE ${quoted(local.tablespace ?? table.tablespace ?? 'USERS')} `;
      if (partitioning.type === 'HASH') return `${head}${place}`;
      const storage = partition.segmentCreated === true ? storageOf(DEFAULT_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT) : DEFERRED_STORAGE;
      return `${head}\n  PCTFREE ${index.pctFree ?? 10} INITRANS ${index.initTrans ?? 2} MAXTRANS ${index.maxTrans ?? 255} ${index.logging === false ? 'NOLOGGING' : 'LOGGING'} \n${storage}${place}`;
    });
  }

  private backsKey(table: TableMeta | undefined, index: IndexMeta): boolean {
    return (table?.constraints ?? []).some(constraint => KEY_TYPES.has(constraint.type) && !constraint.indexReused && (constraint.indexName ?? constraint.name)?.toUpperCase() === index.name.toUpperCase());
  }

  private view(owner: string, name: string): string | null {
    const view = this.storage.getViewMeta(owner, name);
    if (!view) return null;
    const columns = view.columns && view.columns.length > 0 ? ` (${listOf(view.columns.map(column => column.replace(/"/g, '').toUpperCase()))})` : '';
    const check = view.withCheckOption ? '\n  WITH CHECK OPTION' : view.withReadOnly ? '\n  WITH READ ONLY' : '';
    const text = view.sourceText?.trim() ?? `${view.queryText}${check}`;
    const named = view.constraintName === undefined || GENERATED_CONSTRAINT_NAME.test(view.constraintName) ? text : `${text} CONSTRAINT ${quoted(view.constraintName)}`;
    return `  CREATE OR REPLACE ${this.transform.FORCE ? 'FORCE ' : ''}${view.noneditionable ? 'NONEDITIONABLE' : editionOf(owner)} VIEW ${this.named(owner, view.name)}${columns} AS \n  ${named}`;
  }

  private cluster(owner: string, name: string): string | null {
    const cluster = this.storage.getCluster(owner, name);
    if (cluster === undefined) return null;
    const { physical = {} } = cluster;
    const columns = cluster.columns.map((column, ordinalPosition) => `${quoted(column.name)} ${this.columnType({ ...column, ordinalPosition }, owner)}${column.sort ? ' SORT' : ''}`);
    const lines = [
      `   CREATE CLUSTER ${this.named(owner, name)}  ( \n \t${columns.join(', \n\t')} ) `,
      ...(cluster.size === undefined ? [] : [`     SIZE ${cluster.size} `]),
      `  PCTFREE ${physical.pctFree ?? 10} PCTUSED ${physical.pctUsed ?? 40} INITRANS ${physical.initTrans ?? 2} MAXTRANS ${physical.maxTrans ?? 255} `,
      ...(this.transform.STORAGE ? [storageOf(parseSize(physical.initial) || DEFAULT_INITIAL_EXTENT, parseSize(physical.next) || DEFAULT_NEXT_EXTENT)] : []),
      ...(this.transform.TABLESPACE ? [`  TABLESPACE ${quoted(cluster.tablespace)} `] : []),
      ...(cluster.singleTable ? ['  SINGLE TABLE '] : []),
      ...(cluster.hashExpression === undefined ? [] : [`  HASH IS ${cluster.hashExpression}`]),
      ...(cluster.hashKeys === undefined ? [] : [`  HASHKEYS ${cluster.hashKeys} `]),
      `  ${physical.cache ? ' CACHE ' : ''}PARALLEL (DEGREE ${degreeText(physical.parallel)} INSTANCES ${degreeText(physical.parallelInstances)}) `,
    ];
    return lines.join('\n');
  }

  private clusterIndex(owner: string, index: IndexMeta): string {
    const attributes = `${index.visible === false ? 'INVISIBLE ' : ''}${index.computedAtBuild ? 'COMPUTE STATISTICS ' : ''}${index.logging === false ? 'NOLOGGING ' : ''}`;
    return [
      `  CREATE INDEX ${this.named(owner, index.name)} ON CLUSTER ${this.named(indexedTableSchemaOf(index, owner), index.tableName)} ${index.reverse ? 'REVERSE ' : ''}`,
      ...(this.transform.SEGMENT_ATTRIBUTES ? [`  PCTFREE ${index.pctFree ?? 10} INITRANS ${index.initTrans ?? 2} MAXTRANS ${index.maxTrans ?? 255} ${attributes}`] : []),
      ...(this.transform.SEGMENT_ATTRIBUTES && this.transform.STORAGE ? [storageOf(DEFAULT_INITIAL_EXTENT, DEFAULT_NEXT_EXTENT)] : []),
      ...(this.transform.SEGMENT_ATTRIBUTES && this.transform.TABLESPACE ? [`  TABLESPACE ${quoted(index.tablespace ?? 'USERS')} `] : []),
    ].join('\n');
  }

  private sequence(owner: string, name: string): string | null {
    const sequence = this.storage.getSequence(owner, name);
    if (!sequence) return null;
    return `   CREATE SEQUENCE  ${this.named(owner, sequence.name)}  ${sequenceOptions(sequence, this.sequenceStart(sequence))}GLOBAL `;
  }

  private synonym(owner: string, name: string): string | null {
    const synonym = this.storage.getSynonym(owner, name);
    if (!synonym) return null;
    const target = `${synonym.tableOwner ? `${quoted(synonym.tableOwner)}.` : ''}${quoted(synonym.tableName)}${synonym.dbLink ? `@${quoted(synonym.dbLink)}` : ''}`;
    return `  CREATE OR REPLACE ${editionOf(synonym.isPublic ? 'PUBLIC' : owner)} ${synonym.isPublic ? `PUBLIC SYNONYM ${quoted(synonym.name)}` : `SYNONYM ${this.named(owner, synonym.name)}`} FOR ${target}`;
  }

  private headed(keyword: string, owner: string, name: string, source: readonly string[]): string {
    const edition = declaredNoneditionable(source[0]) ? 'NONEDITIONABLE' : editionOf(owner);
    const lines = dictionarySourceLines([...source]);
    const bare = lines[0];
    const header = new RegExp(`^${keyword.replace(' ', '\\s+')}\\s+(?:(?:"[^"]+"|[\\w$#\\uE000-\\uEFFF]+)\\s*\\.\\s*)?(?:"[^"]+"|[\\w$#\\uE000-\\uEFFF]+)`, 'i');
    const first = bare.replace(header, () => `CREATE OR REPLACE ${edition} ${keyword} ${this.named(owner, name)}`);
    return `  ${[first.replace(/^(.*?"\."[^"]*")\(/, '$1 ('), ...lines.slice(1)].join('\n')}`;
  }

  private typeSpecification(owner: string, name: string): string | null {
    const [specification, ...alterations] = this.typeStatements(owner, name);
    return specification === undefined ? null : [specification, ...alterations.map(text => ` ${text}`)].join('\n');
  }

  typeStatements(owner: string, name: string): string[] {
    const written = this.types?.getSource(owner, name);
    if (written === undefined) return [];
    const alterations = this.types!.alterationsOf(owner, name);
    const base = alterations.length === 0 ? written : written.replace(/\s*;\s*$/, '');
    const altered = new RegExp(`^(alter\\s+type\\s+)(?:"?[\\w$#\\uE000-\\uEFFF]+"?\\s*\\.\\s*)?"?[\\w$#\\uE000-\\uEFFF]+"?`, 'i');
    const head = this.headed('TYPE', owner, name, base.split('\n'));
    return [alterations.length === 0 ? head : head.replace(/;$/, ''), ...alterations.map(text => text.replace(altered, (_, head: string) => `${head}${this.named(owner, name)}`))];
  }

  private unit(unitType: string, owner: string, name: string): string | null {
    const unit = this.catalog.getStoredUnits().find(candidate => candidate.schema.toUpperCase() === owner && candidate.name.toUpperCase() === name && candidate.type.toUpperCase() === unitType);
    if (unit === undefined) return null;
    if (unit.sourceLines.length === 0) return null;
    return this.headed(unitType, owner, name, unit.sourceLines);
  }

  private systemTrigger(owner: string, name: string): SystemTrigger | undefined {
    return this.catalog.systemTriggers().find(trigger => trigger.owner === owner && trigger.name === name);
  }

  private trigger(owner: string, name: string): string | null {
    const trigger = this.storage.getAllTriggers().find(candidate => candidate.schema.toUpperCase() === owner && candidate.name.toUpperCase() === name)
      ?? this.systemTrigger(owner, name);
    if (!trigger?.sourceText) return null;
    const text = this.headed('TRIGGER', owner, trigger.name, trigger.sourceText.replace(/\s*$/, '').split('\n')).replace(/^([^\n]*?"\."[^"\n]*")\n/, '$1 \n');
    const conditioned = text.replace(/(^|\n)([ \t]*)when\s*(\([\s\S]*?\))\s*(?=(?:begin|declare|call)\b)/i, (_all, start: string, _indent: string, condition: string) => `${start} WHEN ${condition} `);
    return `${conditioned}\nALTER TRIGGER ${this.named(owner, trigger.name)} ${trigger.enabled ? 'ENABLE' : 'DISABLE'}`;
  }

  private constraint(objectType: 'CONSTRAINT' | 'REF_CONSTRAINT', owner: string, name: string): string | null {
    for (const table of this.storage.getAllTables().filter(candidate => candidate.schema.toUpperCase() === owner)) {
      const found = table.constraints.find(constraint => constraint.name?.toUpperCase() === name);
      if (found === undefined) continue;
      if ((found.type === 'FOREIGN_KEY') !== (objectType === 'REF_CONSTRAINT')) return null;
      return found.type === 'NOT_NULL' ? `  ALTER TABLE ${this.named(owner, table.name)} MODIFY (${quoted(found.columns[0])}${this.notNullClause(found)})` : `  ${this.constraintDdl(table, found)}`;
    }
    return null;
  }

  private materializedView(owner: string, name: string): string | null {
    const view = this.catalog.getMaterializedView(owner, name);
    const table = this.storage.getTableMeta(owner, name);
    if (view === undefined || !table) return null;
    return `  CREATE MATERIALIZED VIEW ${this.named(owner, name)} (${listOf(table.columns.map(column => column.name))})\n  SEGMENT CREATION ${table.segmentCreated === true ? 'IMMEDIATE' : 'DEFERRED'}\n  ORGANIZATION HEAP ${this.physicalLine(table)}\n ${this.compressionOf(table)} ${this.loggingOf(table)}${this.segmentPlace(table, table.segmentCreated === true ? 'created' : 'none')}\n  BUILD ${view.buildMode}\n  USING INDEX \n  REFRESH ${view.refreshMethod} ON ${view.refreshMode}\n  USING DEFAULT LOCAL ROLLBACK SEGMENT\n  USING ENFORCED CONSTRAINTS DISABLE ON QUERY COMPUTATION ${view.rewriteEnabled ? 'ENABLE' : 'DISABLE'} QUERY REWRITE\n  AS ${view.queryText.trim()}`;
  }

  private user(name: string): string | null {
    const user = this.catalog.getUser(name);
    if (!user) return null;
    const verifiers = this.catalog.getStoredVerifiers(name)?.spare4;
    const authentication = user.authenticationType === 'EXTERNAL' ? `EXTERNALLY ${user.externalName ? `AS ${literal(user.externalName)}` : ''}`
      : user.authenticationType === 'GLOBAL' ? `GLOBALLY AS ${literal(user.externalName ?? '')}`
        : `BY VALUES '${verifiers ?? ''}'`;
    const supplied = NON_EDITIONED_OWNERS.has(name);
    const lines = [`   ${supplied ? 'ALTER' : 'CREATE'} USER ${quoted(user.username)} IDENTIFIED ${authentication}`];
    if (!supplied) lines.push(`      DEFAULT TABLESPACE ${quoted(user.defaultTablespace)}`);
    lines.push(`      TEMPORARY TABLESPACE ${quoted(user.temporaryTablespace)}`);
    if (user.profile !== 'DEFAULT') lines.push(`      PROFILE ${quoted(user.profile)}`);
    const { accountStatus } = accountLifecycle(this.catalog, user);
    if (/^EXPIRED(?! *\()/.test(accountStatus)) lines.push('      PASSWORD EXPIRE');
    if (accountStatus.includes('LOCKED')) lines.push('      ACCOUNT LOCK');
    return lines.join('\n');
  }

  private role(name: string): string | null {
    if (!this.catalog.getAllRoles().some(role => role.name.toUpperCase() === name)) return null;
    const password = this.catalog.getRolePassword(name);
    return `   CREATE ROLE ${quoted(name)}${password === undefined ? '' : ` IDENTIFIED BY VALUES '${STORED_VERIFIER.test(password) ? password : `${deriveStoredVerifiers(name, password).spare4};`}'`}`;
  }

  private profile(name: string): string | null {
    const limits = new Map((this.catalog.getSecurityEngine()?.profiles.getAllProfileRows() ?? []).filter(row => row.profile === name).map(row => [row.resourceName, row.limit]));
    if (limits.size === 0) return null;
    const limit = (resource: string): string => {
      const value = limits.get(resource) ?? 'DEFAULT';
      const days = DAY_RESOURCES.has(resource) ? profileLimitNumber(value) : NaN;
      return Number.isFinite(days) ? `${Math.round(days * SECONDS_PER_DAY)}/${SECONDS_PER_DAY}` : value;
    };
    return `   ${name === 'DEFAULT' ? 'ALTER' : 'CREATE'} PROFILE ${quoted(name)}\n    LIMIT \n${ALL_PROFILE_PARAMETERS.map(resource => `         ${resource} ${limit(resource)} `).join('\n')}`;
  }

  private tablespace(name: string): string | null {
    const tablespace = this.storage.getTablespace(name);
    if (tablespace === undefined) return null;
    const temporary = tablespace.type === 'TEMPORARY';
    const files = tablespace.datafiles.map((file, position) => {
      const extension = file.autoextend ? `\n  AUTOEXTEND ON NEXT ${autoextendIncrementBytes(file)} MAXSIZE ${maximumOf(file)}` : '';
      return `${position === 0 ? '' : '\n  '}${literal(file.path)} SIZE ${parseSize(file.createdSize ?? file.size)}${extension}`;
    });
    const head = `  CREATE ${tablespace.bigfile ? 'BIGFILE ' : ''}${temporary ? 'TEMPORARY ' : tablespace.type === 'UNDO' ? 'UNDO ' : ''}TABLESPACE ${quoted(name)} ${temporary ? 'TEMPFILE' : 'DATAFILE'} \n  ${files.join(',')}`;
    const extents = tablespace.allocationType === 'UNIFORM' ? `UNIFORM SIZE ${tablespace.nextExtent}` : 'AUTOALLOCATE';
    if (temporary) return `${head}\n  EXTENT MANAGEMENT LOCAL ${extents}`;
    const resized = tablespace.datafiles.filter(file => file.createdSize !== undefined && parseSize(file.createdSize) !== parseSize(file.size)).map(file => `\n   ALTER DATABASE DATAFILE \n  ${literal(file.path)} RESIZE ${parseSize(file.size)}`).join('');
    if (tablespace.type === 'UNDO') return `${head}\n  BLOCKSIZE ${tablespace.blockSize}\n  EXTENT MANAGEMENT LOCAL ${extents}${resized}`;
    const logging = `${tablespace.logging ? 'LOGGING' : 'NOLOGGING'}${tablespace.forceLogging ? ' FORCE LOGGING' : ''}`;
    return `${head}\n  ${logging} ${tablespace.status} PERMANENT BLOCKSIZE ${tablespace.blockSize}\n  EXTENT MANAGEMENT LOCAL ${extents} DEFAULT \n NOCOMPRESS  SEGMENT SPACE MANAGEMENT ${tablespace.segmentSpaceManagement}${resized}`;
  }

  private comments(table: string, owner: string): string | null {
    const columns = this.storage.getTableMeta(owner, table)?.columns.map(column => column.name) ?? [];
    const written = columns.flatMap(column => {
      const text = this.catalog.getColumnComment(owner, table, column);
      return text === null ? [] : [this.finished(`   COMMENT ON COLUMN ${this.named(owner, table)}.${quoted(column)} IS ${literal(text)}`)];
    });
    const own = this.catalog.getTableComment(owner, table);
    return this.joined([...written, own === null ? null : this.finished(`   COMMENT ON TABLE ${this.named(owner, table)}  IS ${literal(own)}`)]);
  }

  private objectGrants(listing: 'dependent' | 'granted', wanted: (grant: { schema: string; object: string; grantee: string }) => boolean): string[] {
    const statement = (privilege: string, schema: string, object: string, grantee: string, grantable: boolean): string =>
      this.finished(`  GRANT ${privilege} ON ${this.named(schema, object)} TO ${quoted(grantee)}${grantable ? ' WITH GRANT OPTION' : ''}`);
    const selected = (schema: string | undefined, object: string | undefined, grantee: string): boolean => wanted({ schema: schema?.toUpperCase() ?? '', object: object?.toUpperCase() ?? '', grantee });
    const onColumns = this.catalog.getColumnPrivileges().filter(grant => selected(grant.objectSchema, grant.objectName, grant.grantee)).map(grant => statement(`${grant.privilege} (${quoted(grant.columnName)})`, grant.objectSchema, grant.objectName, grant.grantee, grant.grantable));
    const onObjects = this.catalog.getTablePrivilegeGrants().filter(grant => selected(grant.objectSchema, grant.objectName, grant.grantee))
      .map((grant, position) => ({ grant, position, object: `${grant.objectSchema}.${grant.objectName}` }));
    const objects = [...new Set(onObjects.map(entry => entry.object))];
    const listed = onObjects
      .sort((left, right) => objects.indexOf(left.object) - objects.indexOf(right.object)
        || OBJECT_PRIVILEGE_ORDER.indexOf(left.grant.privilege) - OBJECT_PRIVILEGE_ORDER.indexOf(right.grant.privilege) || left.position - right.position)
      .map(({ grant }) => statement(grant.privilege, grant.objectSchema!, grant.objectName!, grant.grantee, grant.grantable));
    return listing === 'dependent' ? [...listed, ...onColumns] : [...onColumns, ...listed];
  }

  private quotaBlock(user: string, tablespace: string, amount: string): string {
    return `\n  DECLARE \n  TEMP_COUNT NUMBER; \n  SQLSTR VARCHAR2(200); \nBEGIN \n  SQLSTR := 'ALTER USER ${quoted(user)} QUOTA ${amount} ON ${quoted(tablespace)}';\n  EXECUTE IMMEDIATE SQLSTR;\nEXCEPTION \n  WHEN OTHERS THEN\n    IF SQLCODE = -30041 THEN \n      SQLSTR := 'SELECT COUNT(*) FROM USER_TABLESPACES \n              WHERE TABLESPACE_NAME = ''${tablespace}'' AND CONTENTS = ''TEMPORARY''';\n      EXECUTE IMMEDIATE SQLSTR INTO TEMP_COUNT;\n      IF TEMP_COUNT = 1 THEN RETURN; \n      ELSE RAISE; \n      END IF;\n    ELSE\n      RAISE;\n    END IF;\nEND;${this.transform.SQLTERMINATOR ? '\n/' : ''}`;
  }
}
