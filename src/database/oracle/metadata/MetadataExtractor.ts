/**
 * MetadataExtractor — Re-render the CREATE statement for any object
 * the catalog knows about.
 *
 * This is the engine behind `DBMS_METADATA.GET_DDL` on a real Oracle
 * database. `GET_DDL` is the canonical object-management tool: DBAs
 * use it to script tables, indexes, views and procedures out of one
 * environment and into another. The simulator's executor mutates the
 * catalog as DDL runs; this extractor walks back from the catalog and
 * reconstructs the SQL text.
 *
 * Returns the rendered DDL or `null` if the object is not found.
 * `null` mirrors the `ORA-31603` Oracle would raise for an unknown
 * object — the caller decides whether to surface the error.
 */

import { indexedTableSchemaOf } from '../../engine/storage/BaseStorage';
import type { SystemTrigger } from '../triggers/SystemTrigger';
import type { OracleStorage } from '../OracleStorage';
import type { OracleCatalog } from '../OracleCatalog';
import { dictionarySourceLines } from '../views/dba_source';
import type { TypeRegistry } from './TypeRegistry';
import type { ColumnDataType } from '../../engine/catalog/DataType';
import type { ColumnMeta, ConstraintMeta, TableMeta, ViewMeta, IndexMeta,
              SequenceMeta, SynonymMeta, TriggerMeta } from '../../engine/storage/BaseStorage';

export type MetadataObjectType =
  | 'TABLE' | 'VIEW' | 'INDEX' | 'SEQUENCE' | 'SYNONYM'
  | 'TRIGGER' | 'USER' | 'ROLE' | 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE_BODY' | 'PACKAGE_SPEC' | 'TYPE';

export const METADATA_OBJECT_TYPES: ReadonlySet<string> = new Set<MetadataObjectType>(['TABLE', 'VIEW', 'INDEX', 'SEQUENCE', 'SYNONYM', 'TRIGGER', 'USER', 'ROLE', 'PROCEDURE', 'FUNCTION', 'PACKAGE', 'PACKAGE_BODY', 'PACKAGE_SPEC', 'TYPE']);

const traceLines = (lines: ReadonlyArray<readonly [string, number]>): string =>
  [...lines.map(([unit, line]) => `ORA-06512: at "SYS.${unit}", line ${line}`), 'ORA-06512: at line 1'].join('\n');

export const GET_DDL_NOT_FOUND_TRACE = traceLines([['DBMS_METADATA', 6731], ['DBMS_SYS_ERROR', 105], ['DBMS_METADATA', 2588], ['DBMS_METADATA', 2827], ['DBMS_METADATA', 3608], ['DBMS_METADATA', 5008], ['DBMS_METADATA', 5336], ['DBMS_METADATA', 6702], ['DBMS_METADATA', 9734]]);

export const GET_DDL_NOT_FOUND_SHORT_TRACE = traceLines([['DBMS_METADATA', 6731], ['DBMS_SYS_ERROR', 105], ['DBMS_METADATA', 6718], ['DBMS_METADATA', 9734]]);

export const GET_DEPENDENT_DDL_NOT_FOUND_TRACE = traceLines([['DBMS_METADATA', 6731], ['DBMS_SYS_ERROR', 86], ['DBMS_METADATA', 6722], ['DBMS_METADATA', 9829]]);
export const GET_DDL_INVALID_TYPE_TRACE = traceLines([['DBMS_METADATA', 6731], ['DBMS_METADATA', 6516], ['DBMS_SYS_ERROR', 105], ['DBMS_METADATA_INT', 4166], ['DBMS_METADATA_INT', 4643], ['DBMS_METADATA_INT', 9660], ['DBMS_METADATA', 6459], ['DBMS_METADATA', 6572], ['DBMS_METADATA', 9734]]);

const NON_EDITIONED_OWNERS: ReadonlySet<string> = new Set(['SYS', 'SYSTEM']);

function editionOf(owner: string): string {
  return NON_EDITIONED_OWNERS.has(owner) ? 'NONEDITIONABLE' : 'EDITIONABLE';
}

export class MetadataExtractor {
  constructor(
    private readonly storage: OracleStorage,
    private readonly catalog: OracleCatalog,
    private readonly types?: TypeRegistry,
  ) {}

  getDictionaryDdl(objectType: MetadataObjectType, name: string, owner: string): string | null {
    const ddl = this.dictionaryDdl(objectType, name, owner);
    return ddl === null ? null : `\n${ddl}`;
  }

  private dictionaryDdl(objectType: MetadataObjectType, name: string, owner: string): string | null {
    const o = owner.toUpperCase();
    const n = name.toUpperCase();
    switch (objectType) {
      case 'PROCEDURE':
      case 'FUNCTION':
      case 'PACKAGE_BODY': return this.unitDictionaryDdl(objectType === 'PACKAGE_BODY' ? 'PACKAGE BODY' : objectType, o, n);
      case 'PACKAGE_SPEC': return this.unitDictionaryDdl('PACKAGE', o, n);
      case 'PACKAGE': {
        const spec = this.unitDictionaryDdl('PACKAGE', o, n);
        if (spec === null) return null;
        const body = this.unitDictionaryDdl('PACKAGE BODY', o, n);
        return body === null ? spec : `${spec}\n${body.replace(/^ {2}/, '')}`;
      }
      case 'TRIGGER': return this.triggerDictionaryDdl(o, n) ?? this.getDdl(objectType, n, o);
      case 'TYPE': {
        const written = this.types?.getSource(o, n);
        if (written === undefined) return null;
        return `  ${this.headerOf('TYPE', o, n, dictionarySourceLines(written.split('\n')))}`;
      }
      case 'TABLE': return this.tableDictionaryDdl(o, n) ?? this.getDdl(objectType, n, o);
      case 'INDEX': return this.indexDictionaryDdl(o, n) ?? this.getDdl(objectType, n, o);
      case 'VIEW': return this.viewDictionaryDdl(o, n) ?? this.getDdl(objectType, n, o);
      case 'SEQUENCE': return this.sequenceDictionaryDdl(o, n);
      case 'SYNONYM': return this.synonymDictionaryDdl(o, n);
      default: return this.getDdl(objectType, n, o);
    }
  }

  private static readonly STORAGE_CLAUSE = '  STORAGE(INITIAL 65536 NEXT 1048576 MINEXTENTS 1 MAXEXTENTS 2147483645\n  PCTINCREASE 0 FREELISTS 1 FREELIST GROUPS 1\n  BUFFER_POOL DEFAULT FLASH_CACHE DEFAULT CELL_FLASH_CACHE DEFAULT)';

  private columnTypeText(c: ColumnMeta): string {
    const type = c.dataType;
    const name = type.name.toUpperCase();
    if (name === 'NUMBER') {
      if (type.precision === undefined && type.scale === undefined) return 'NUMBER';
      if (type.precision === undefined) return `NUMBER(*,${type.scale})`;
      return type.scale !== undefined && type.scale !== 0 ? `NUMBER(${type.precision},${type.scale})` : `NUMBER(${type.precision})`;
    }
    if (name === 'FLOAT') return type.precision !== undefined ? `FLOAT(${type.precision})` : 'FLOAT(126)';
    if (name === 'TIMESTAMP') return `TIMESTAMP (${type.precision ?? 6})`;
    if ((name === 'VARCHAR2' || name === 'CHAR' || name === 'NVARCHAR2' || name === 'NCHAR') && type.precision !== undefined) return `${name}(${type.precision}${type.charSemantics ? ' CHAR' : ''})`;
    return this.renderType(type);
  }

  getTableDdlWithoutKeys(owner: string, name: string): string | null {
    return this.tableDictionaryDdl(owner, name, () => false) ?? this.tableDdl(owner, name);
  }

  getConstraintDdl(owner: string, table: string, constraint: ConstraintMeta): string | null {
    const meta = this.storage.getTableMeta(owner, table);
    return meta === undefined ? null : `ALTER TABLE "${owner}"."${meta.name}" ADD ${this.keyClause(meta, constraint).trim()}`;
  }

  private tableDictionaryDdl(owner: string, name: string, includes: (constraint: ConstraintMeta) => boolean = () => true): string | null {
    const t = this.storage.getTableMeta(owner, name);
    if (!t || t.organizationIndex || t.partitioning || t.columns.some(c => c.identity !== undefined || c.invisible)) return null;
    const constraintOf = (column: ColumnMeta): ConstraintMeta | undefined => t.constraints.find(k => k.type === 'NOT_NULL' && k.columns.length === 1 && k.columns[0] === column.name);
    const columnLines = t.columns.map(c => {
      if (c.virtual) return `\t"${c.name}" ${this.columnTypeText(c).replace(/\s*\(.*$/, '')} GENERATED ALWAYS AS (${c.virtual.text}) VIRTUAL`;
      const notNull = constraintOf(c);
      const def = c.defaultText !== undefined ? ` DEFAULT ${c.defaultText}` : c.defaultValue !== undefined && c.defaultValue !== null ? ` DEFAULT ${this.renderLiteral(c.defaultValue as string | number | Date)}` : '';
      const nn = notNull === undefined ? '' : ` ${notNull.generated === false ? `CONSTRAINT "${notNull.name}" ` : ''}NOT NULL ${notNull.enabled === false ? 'DISABLE' : 'ENABLE'}`;
      return `\t"${c.name}" ${this.columnTypeText(c)}${def}${nn}`;
    });
    const typeRank: Record<string, number> = { CHECK: 0, PRIMARY_KEY: 1, UNIQUE: 2, FOREIGN_KEY: 3 };
    const rank = (k: ConstraintMeta): number => typeRank[k.type] * 1e12 + (k.generated === false ? 1e11 : Number(/(\d+)$/.exec(k.name)?.[1] ?? 0));
    const keyed = t.constraints.filter(k => k.type !== 'NOT_NULL' && includes(k)).map((k, i) => ({ k, i })).sort((a, b) => rank(a.k) - rank(b.k) || a.i - b.i).map(entry => entry.k);
    const constraintLines = keyed.map(k => this.keyClause(t, k));
    const head = `  CREATE ${t.temporary ? 'GLOBAL TEMPORARY ' : ''}TABLE "${owner}"."${t.name}"\n   (${[...columnLines, ...constraintLines].join(',\n').replace(/^\t/, '\t')}\n   )`;
    if (t.temporary) return `${head} ON COMMIT ${t.onCommit === 'DELETE_ROWS' ? 'DELETE' : 'PRESERVE'} ROWS`;
    const physical = t.physical ?? {};
    const lines = [
      `${head} SEGMENT CREATION ${t.segmentCreated === true ? 'IMMEDIATE' : 'DEFERRED'}`,
      `  PCTFREE ${physical.pctFree ?? (t.compression?.enabled ? 0 : 10)} PCTUSED ${physical.pctUsed ?? 40} INITRANS ${physical.initTrans ?? 1} MAXTRANS ${physical.maxTrans ?? 255}`,
      ` ${t.compression?.enabled ? `COMPRESS ${!t.compression.for || t.compression.for === 'BASIC' ? 'BASIC' : `FOR ${t.compression.for}`}` : 'NOCOMPRESS'} ${physical.logging === false ? 'NOLOGGING' : 'LOGGING'}`,
    ];
    if (t.segmentCreated === true) lines.push(MetadataExtractor.STORAGE_CLAUSE);
    lines.push(`  TABLESPACE "${t.tablespace ?? 'USERS'}"`);
    for (const column of t.columns.filter(c => /^(?:CLOB|BLOB|NCLOB)$/i.test(c.dataType.name))) {
      lines.push(` LOB ("${column.name}") STORE AS SECUREFILE (`, `  TABLESPACE "${t.tablespace ?? 'USERS'}" ENABLE STORAGE IN ROW CHUNK 8192`);
      if (t.segmentCreated === true) {
        lines.push('  NOCACHE LOGGING  NOCOMPRESS  KEEP_DUPLICATES', '  STORAGE(INITIAL 106496 NEXT 1048576 MINEXTENTS 1 MAXEXTENTS 2147483645', '  PCTINCREASE 0', '  BUFFER_POOL DEFAULT FLASH_CACHE DEFAULT CELL_FLASH_CACHE DEFAULT))');
      } else lines.push('  NOCACHE LOGGING  NOCOMPRESS  KEEP_DUPLICATES )');
    }
    return lines.join('\n');
  }

  private keyClause(t: TableMeta, k: ConstraintMeta): string {
    const quoted = (columns: readonly string[]): string => columns.map(c => `"${c}"`).join(', ');
    const state = (k: ConstraintMeta): string => (k.enabled === false ? 'DISABLE' : 'ENABLE');
    const indexClause = (k: ConstraintMeta): string => `\n  USING INDEX PCTFREE 10 INITRANS 2 MAXTRANS 255${t.physical?.logging === false ? ' NOLOGGING' : ''}${t.segmentCreated === true ? `\n${MetadataExtractor.STORAGE_CLAUSE}` : ''}\n  TABLESPACE "${t.tablespace ?? 'USERS'}"  ${state(k)}`;
    const named = k.generated === false ? `CONSTRAINT "${k.name}" ` : '';
    switch (k.type) {
      case 'PRIMARY_KEY': return `\t ${named}PRIMARY KEY (${quoted(k.columns)})${indexClause(k)}`;
      case 'UNIQUE': return `\t ${named}UNIQUE (${quoted(k.columns)})${indexClause(k)}`;
      case 'FOREIGN_KEY': return `\t ${named}FOREIGN KEY (${quoted(k.columns)})\n\t  REFERENCES "${t.schema}"."${k.refTable}" (${quoted(k.refColumns ?? [])})${k.onDelete ? ` ON DELETE ${k.onDelete.replace('_', ' ')}` : ''} ${state(k)}`;
      default: return `\t ${named}CHECK (${k.checkExpression ?? ''}) ${state(k)}`;
    }
  }

  private indexDictionaryDdl(owner: string, name: string): string | null {
    const idx = this.storage.getIndexes(owner).find(candidate => candidate.name.toUpperCase() === name);
    if (!idx || idx.local || idx.reverse || idx.iotTop || (idx.compressPrefix ?? 0) > 0) return null;
    const tableOwner = indexedTableSchemaOf(idx, owner);
    const columns = idx.columns.map((c, i) => `${this.quoteIndexExpression(tableOwner, idx.tableName, idx.expressions?.[i], c)}${idx.descending?.[i] ? ' DESC' : ''}`).join(', ');
    return `  CREATE ${idx.bitmap ? 'BITMAP ' : ''}${idx.unique ? 'UNIQUE ' : ''}INDEX "${owner}"."${idx.name}" ON "${tableOwner}"."${idx.tableName}" (${columns})\n  PCTFREE ${idx.pctFree ?? 10} INITRANS ${idx.initTrans ?? 2} MAXTRANS ${idx.maxTrans ?? 255}${idx.logging === false ? ' NOLOGGING' : ''}${this.backsConstraint(owner, idx.tableName, idx.name) ? '' : ' COMPUTE STATISTICS'}\n  TABLESPACE "${idx.tablespace ?? 'USERS'}"`;
  }

  private backsConstraint(owner: string, table: string, indexName: string): boolean {
    return (this.storage.getTableMeta(owner, table)?.constraints ?? []).some(k => k.name?.toUpperCase() === indexName.toUpperCase() && (k.type === 'PRIMARY_KEY' || k.type === 'UNIQUE'));
  }

  private quoteIndexExpression(owner: string, table: string, expression: string | undefined, column: string): string {
    if (expression === undefined) return `"${column}"`;
    const names = new Set((this.storage.getTableMeta(owner, table)?.columns ?? []).map(c => c.name.toUpperCase()));
    return expression.replace(/"[^"]*"|'[^']*'|[A-Za-z_][\w$#]*(?!\s*\()\b/g, token =>
      names.has(token.toUpperCase()) && !token.startsWith('"') && !token.startsWith("'") ? `"${token.toUpperCase()}"` : token);
  }

  private viewDictionaryDdl(owner: string, name: string): string | null {
    const v = this.storage.getViewMeta(owner, name);
    if (!v?.sourceText) return null;
    if (!v.columns || v.columns.length === 0) return null;
    const names = v.columns.map(c => `"${c.replace(/"/g, '').toUpperCase()}"`);
    const text = v.sourceText.trim();
    return `  CREATE OR REPLACE FORCE ${editionOf(owner)} VIEW "${owner}"."${v.name}" (${names.join(', ')}) AS\n  ${text}`;
  }

  private sequenceDictionaryDdl(owner: string, name: string): string | null {
    const s = this.storage.getSequence(owner, name);
    if (!s) return null;
    return `   CREATE SEQUENCE  "${owner}"."${s.name}"  MINVALUE ${s.minValue} MAXVALUE ${s.maxValue >= 1e28 ? '9'.repeat(28) : s.maxValue} INCREMENT BY ${s.incrementBy} START WITH ${s.startWith ?? s.currentValue + s.incrementBy} ${s.cache > 1 ? `CACHE ${s.cache} ` : 'NOCACHE  '}${s.order ? 'ORDER' : 'NOORDER'}  ${s.cycle ? 'CYCLE' : 'NOCYCLE'}  NOKEEP  NOSCALE  GLOBAL`;
  }

  private synonymDictionaryDdl(owner: string, name: string): string | null {
    const s = this.storage.getSynonym(owner, name);
    if (!s) return null;
    const link = s.dbLink ? `@"${s.dbLink}"` : '';
    return `  CREATE OR REPLACE ${s.isPublic ? '' : `${editionOf(owner)} `}${s.isPublic ? 'PUBLIC ' : ''}SYNONYM ${s.isPublic ? `"${s.name}"` : `"${owner}"."${s.name}"`} FOR ${s.tableOwner ? `"${s.tableOwner}".` : ''}"${s.tableName}"${link}`;
  }

  private headerOf(keyword: string, owner: string, name: string, lines: readonly string[]): string {
    const first = lines[0].replace(new RegExp(`^${keyword.replace(' ', '\\s+')}\\s+(?:"?[\\w$#]+"?\\s*\\.\\s*)?"?${name}"?`, 'i'), `CREATE OR REPLACE ${editionOf(owner)} ${keyword} "${owner}"."${name}"`);
    return [first.replace(/^(.*?"\."[^"]*")\(/, '$1 ('), ...lines.slice(1)].join('\n');
  }

  private unitDictionaryDdl(unitType: string, owner: string, name: string): string | null {
    const unit = this.catalog.getStoredUnits().find(x => x.schema.toUpperCase() === owner && x.name.toUpperCase() === name && x.type.toUpperCase() === unitType);
    if (!unit) return null;
    if (unit.sourceLines.length === 0) return this.storedUnitDdl(unitType === 'PACKAGE BODY' ? 'PACKAGE_BODY' : unitType as 'PROCEDURE', owner, name);
    return `  ${this.headerOf(unitType, owner, name, dictionarySourceLines(unit.sourceLines))}`;
  }

  private systemTrigger(owner: string, name: string): SystemTrigger | undefined {
    return this.catalog.systemTriggers().find(trigger => trigger.owner === owner && trigger.name === name);
  }

  private systemTriggerDdl(trigger: SystemTrigger): string {
    const scope = trigger.scope === 'DATABASE' ? 'DATABASE' : `"${trigger.scopeSchema}".SCHEMA`;
    const when = trigger.whenCondition === null ? '' : `\n  WHEN (${trigger.whenCondition})`;
    return `  CREATE OR REPLACE TRIGGER "${trigger.owner}"."${trigger.name}"\n  ${trigger.timing} ${trigger.events.join(' OR ')} ON ${scope}${trigger.enabled ? '' : '\n  DISABLE'}${when}\n  ${trigger.body}`;
  }

  private triggerDictionaryDdl(owner: string, name: string): string | null {
    const trigger = this.storage.getAllTriggers().find(x => x.schema.toUpperCase() === owner && x.name.toUpperCase() === name)
      ?? this.systemTrigger(owner, name);
    if (!trigger?.sourceText) return null;
    const lines = dictionarySourceLines(trigger.sourceText.replace(/;\s*$/, '').split('\n'));
    const head = lines[0].replace(/^trigger\s+(?:"?[\w$#]+"?\s*\.\s*)?"?[\w$#]+"?/i, `CREATE OR REPLACE ${editionOf(owner)} TRIGGER "${owner}"."${trigger.name}"`);
    return `  ${[head, ...lines.slice(1)].join('\n')}\nALTER TRIGGER "${owner}"."${trigger.name}" ${trigger.enabled ? 'ENABLE' : 'DISABLE'}`;
  }

  /**
   * Reproduce the CREATE statement for `owner.name`. The `objectType`
   * argument matches the way `DBMS_METADATA.GET_DDL('TABLE', 'EMP',
   * 'SCOTT')` is called on real Oracle. Returns `null` when the object
   * does not exist (caller raises ORA-31603).
   */
  getDdl(objectType: MetadataObjectType, name: string, owner: string = 'SYS'): string | null {
    const o = owner.toUpperCase();
    const n = name.toUpperCase();
    switch (objectType) {
      case 'TABLE':     return this.tableDdl(o, n);
      case 'VIEW':      return this.viewDdl(o, n);
      case 'INDEX':     return this.indexDdl(o, n);
      case 'SEQUENCE':  return this.sequenceDdl(o, n);
      case 'SYNONYM':   return this.synonymDdl(o, n);
      case 'TRIGGER':   return this.triggerDdl(o, n);
      case 'USER':      return this.userDdl(n);
      case 'ROLE':      return this.roleDdl(n);
      case 'PROCEDURE':
      case 'FUNCTION':
      case 'PACKAGE':
      case 'PACKAGE_BODY': return this.storedUnitDdl(objectType, o, n);
      default:          return null;
    }
  }

  // ── Per-object renderers ──────────────────────────────────────────

  private tableDdl(owner: string, name: string): string | null {
    const t = this.storage.getTableMeta(owner, name);
    if (!t) return null;
    const lines: string[] = [];
    lines.push(`  CREATE TABLE "${owner}"."${t.name}"`);
    lines.push('   (' + t.columns.map(c => this.columnClause(c, t)).join(',\n    '));
    const constraintClauses = this.constraintClauses(t);
    for (const c of constraintClauses) lines.push('    ,' + c);
    lines.push('   )');
    if (t.tablespace) lines.push(`  TABLESPACE "${t.tablespace}"`);
    if (t.compression?.enabled) {
      lines.push(`  COMPRESS${t.compression.for ? ` FOR ${t.compression.for}` : ''}`);
    }
    if (t.partitioning) {
      const partitioning = t.partitioning;
      lines.push(`  PARTITION BY ${partitioning.type} (${partitioning.columns.map(c => `"${c}"`).join(', ')})`);
      if (partitioning.interval) lines.push(`  INTERVAL (${partitioning.interval.replace(/\s+/g, '')})`);
      const declared = partitioning.partitions.filter(p => !p.interval);
      if (partitioning.type === 'HASH') {
        lines.push(`  PARTITIONS ${declared.length}`);
      } else {
        const clause = partitioning.type === 'LIST' ? 'VALUES' : 'VALUES LESS THAN';
        lines.push('  (' + declared.map(p => `PARTITION "${p.name}" ${clause} (${p.highValue})`).join(',\n   ') + ')');
      }
    }
    return lines.join('\n') + ';';
  }

  private columnClause(c: ColumnMeta, t: TableMeta): string {
    const isNotNull = t.constraints.some(k =>
      k.type === 'NOT_NULL' && k.columns.length === 1 && k.columns[0] === c.name);
    const def = c.defaultValue !== undefined && c.defaultValue !== null
      ? ` DEFAULT ${this.renderLiteral(c.defaultValue as string | number | Date)}`
      : '';
    return `"${c.name}" ${this.renderType(c.dataType)}${def}${isNotNull ? ' NOT NULL' : ''}`;
  }

  private constraintClauses(t: TableMeta): string[] {
    const out: string[] = [];
    for (const k of t.constraints) {
      switch (k.type) {
        case 'PRIMARY_KEY':
          out.push(`CONSTRAINT "${k.name}" PRIMARY KEY (${k.columns.map(c => `"${c}"`).join(', ')})`);
          break;
        case 'UNIQUE':
          out.push(`CONSTRAINT "${k.name}" UNIQUE (${k.columns.map(c => `"${c}"`).join(', ')})`);
          break;
        case 'FOREIGN_KEY':
          out.push(`CONSTRAINT "${k.name}" FOREIGN KEY (${k.columns.map(c => `"${c}"`).join(', ')}) `
            + `REFERENCES "${t.schema}"."${k.refTable}" (${(k.refColumns ?? []).map(c => `"${c}"`).join(', ')})`
            + (k.onDelete ? ` ON DELETE ${k.onDelete.replace('_', ' ')}` : ''));
          break;
        case 'CHECK':
          out.push(`CONSTRAINT "${k.name}" CHECK (${k.checkExpression ?? ''})`);
          break;
      }
    }
    return out;
  }

  private viewDdl(owner: string, name: string): string | null {
    const v: ViewMeta | undefined = this.storage.getViewMeta(owner, name);
    if (!v) return null;
    const cols = v.columns && v.columns.length > 0 ? ` (${v.columns.map(c => `"${c}"`).join(', ')})` : '';
    const opt = v.withCheckOption ? '\n  WITH CHECK OPTION' : v.withReadOnly ? '\n  WITH READ ONLY' : '';
    return `  CREATE OR REPLACE FORCE EDITIONABLE VIEW "${owner}"."${v.name}"${cols} AS\n  ${v.queryText}${opt};`;
  }

  private indexDdl(owner: string, name: string): string | null {
    for (const idx of this.storage.getIndexes(owner)) {
      if (idx.name.toUpperCase() === name) return this.renderIndex(owner, idx);
    }
    return null;
  }

  private renderIndex(owner: string, idx: IndexMeta): string {
    const unique = idx.unique ? 'UNIQUE ' : '';
    const bitmap = idx.bitmap ? 'BITMAP ' : '';
    const cols = idx.columns.map((c, i) => idx.expressions?.[i] ?? `"${c}"`).join(', ');
    const ts = idx.tablespace ? `\n  TABLESPACE "${idx.tablespace}"` : '';
    return `  CREATE ${bitmap}${unique}INDEX "${owner}"."${idx.name}"\n  ON "${indexedTableSchemaOf(idx, owner)}"."${idx.tableName}" (${cols})${idx.local ? ' LOCAL' : ''}${ts};`;
  }

  private sequenceDdl(owner: string, name: string): string | null {
    const s: SequenceMeta | undefined = this.storage.getSequence(owner, name);
    if (!s) return null;
    const cache = s.cache > 1 ? ` CACHE ${s.cache}` : ' NOCACHE';
    const cycle = s.cycle ? ' CYCLE' : ' NOCYCLE';
    return `  CREATE SEQUENCE "${owner}"."${s.name}" MINVALUE ${s.minValue} MAXVALUE ${s.maxValue}`
      + ` INCREMENT BY ${s.incrementBy} START WITH ${s.currentValue + s.incrementBy}${cache} NOORDER${cycle};`;
  }

  private synonymDdl(owner: string, name: string): string | null {
    const s: SynonymMeta | undefined = this.storage.getSynonym(owner, name);
    if (!s) return null;
    const pub = s.isPublic ? 'PUBLIC ' : '';
    const link = s.dbLink ? `@"${s.dbLink}"` : '';
    const qualified = s.isPublic ? `"${s.name}"` : `"${owner}"."${s.name}"`;
    return `  CREATE OR REPLACE ${pub}SYNONYM ${qualified} FOR "${s.tableOwner}"."${s.tableName}"${link};`;
  }

  private triggerDdl(owner: string, name: string): string | null {
    const trigs = this.storage.getAllTriggers();
    const t: TriggerMeta | undefined = trigs.find(x =>
      x.schema.toUpperCase() === owner && x.name.toUpperCase() === name);
    if (!t) {
      const onEvent = this.systemTrigger(owner, name);
      return onEvent === undefined ? null : this.systemTriggerDdl(onEvent);
    }
    const evs = t.events.join(' OR ');
    const each = t.forEachRow ? '\n  FOR EACH ROW' : '';
    const when = t.whenCondition ? `\n  WHEN (${t.whenCondition})` : '';
    const enab = t.enabled ? '' : '\n  DISABLE';
    const body = t.body.replace(/^\s*WHEN\s*\([\s\S]*?\)\s*(?=BEGIN\b|DECLARE\b|CALL\b)/i, '');
    return `  CREATE OR REPLACE TRIGGER "${owner}"."${t.name}"\n  ${t.timing} ${evs} ON "${t.tableSchema}"."${t.tableName}"${each}${when}${enab}\n  ${/;\s*$/.test(body) ? body : `${body};`}`;
  }

  private userDdl(name: string): string | null {
    const u = this.catalog.getUser(name);
    if (!u) return null;
    const auth = u.authenticationType === 'EXTERNAL' ? 'IDENTIFIED EXTERNALLY'
      : u.authenticationType === 'GLOBAL' ? `IDENTIFIED GLOBALLY AS '${u.externalName ?? ''}'`
      : `IDENTIFIED BY VALUES 'S:HIDDEN'`;
    return `  CREATE USER "${u.username}" ${auth}\n  DEFAULT TABLESPACE "${u.defaultTablespace}"`
      + `\n  TEMPORARY TABLESPACE "${u.temporaryTablespace}"\n  PROFILE "${u.profile}"`
      + (u.accountStatus === 'LOCKED' ? '\n  ACCOUNT LOCK' : '') + ';';
  }

  private roleDdl(name: string): string | null {
    // We don't store role definitions explicitly; if it has any grant, we
    // know it exists.
    const cat = this.catalog as unknown as { roleGrants: { role: string }[] };
    const exists = cat.roleGrants.some(r => r.role === name)
      || ['CONNECT', 'RESOURCE', 'DBA', 'AUDIT_ADMIN', 'PUBLIC'].includes(name);
    if (!exists) return null;
    return `  CREATE ROLE "${name}";`;
  }

  private storedUnitDdl(kind: 'PROCEDURE' | 'FUNCTION' | 'PACKAGE' | 'PACKAGE_BODY', owner: string, name: string): string | null {
    const unitType = kind === 'PACKAGE_BODY' ? 'PACKAGE BODY' : kind;
    const u = this.catalog.getStoredUnits().find(x =>
      x.schema.toUpperCase() === owner && x.name.toUpperCase() === name && x.type.toUpperCase() === unitType);
    if (!u) return null;
    if (u.sourceLines.length > 0) return `  ${u.sourceLines.join('\n')};`;
    return `  CREATE OR REPLACE ${u.type} "${owner}"."${u.name}" AS\n${u.body};`;
  }

  // ── Helpers ────────────────────────────────────────────────────────

  private renderType(t: ColumnDataType): string {
    const n = t.name.toUpperCase();
    if (n === 'NUMBER' && t.precision !== undefined) {
      return t.scale !== undefined && t.scale !== 0
        ? `NUMBER(${t.precision},${t.scale})` : `NUMBER(${t.precision})`;
    }
    if ((n === 'VARCHAR2' || n === 'NVARCHAR2' || n === 'CHAR' || n === 'NCHAR' || n === 'RAW') && t.precision) {
      return `${n}(${t.precision})`;
    }
    return n;
  }

  private renderLiteral(v: string | number | Date): string {
    if (typeof v === 'number') return String(v);
    if (v instanceof Date) return `DATE '${v.toISOString().slice(0, 10)}'`;
    return `'${String(v).replace(/'/g, "''")}'`;
  }
}
