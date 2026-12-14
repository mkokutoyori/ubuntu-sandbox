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
      default: return this.getDdl(objectType, n, o);
    }
  }

  private headerOf(keyword: string, owner: string, name: string, lines: readonly string[]): string {
    const first = lines[0].replace(new RegExp(`^${keyword.replace(' ', '\\s+')}\\s+(?:"?[\\w$#]+"?\\s*\\.\\s*)?"?${name}"?`, 'i'), `CREATE OR REPLACE ${editionOf(owner)} ${keyword} "${owner}"."${name}"`);
    return [first, ...lines.slice(1)].join('\n');
  }

  private unitDictionaryDdl(unitType: string, owner: string, name: string): string | null {
    const unit = this.catalog.getStoredUnits().find(x => x.schema.toUpperCase() === owner && x.name.toUpperCase() === name && x.type.toUpperCase() === unitType);
    if (!unit) return null;
    if (unit.sourceLines.length === 0) return this.storedUnitDdl(unitType === 'PACKAGE BODY' ? 'PACKAGE_BODY' : unitType as 'PROCEDURE', owner, name);
    return `  ${this.headerOf(unitType, owner, name, dictionarySourceLines(unit.sourceLines))}`;
  }

  private triggerDictionaryDdl(owner: string, name: string): string | null {
    const trigger = this.storage.getAllTriggers().find(x => x.schema.toUpperCase() === owner && x.name.toUpperCase() === name);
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
    return `  CREATE ${bitmap}${unique}INDEX "${owner}"."${idx.name}"\n  ON "${owner}"."${idx.tableName}" (${cols})${idx.local ? ' LOCAL' : ''}${ts};`;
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
    if (!t) return null;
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
