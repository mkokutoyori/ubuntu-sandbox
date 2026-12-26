import type { OracleDatabase } from '../OracleDatabase';
import type { OracleExecutor } from '../OracleExecutor';
import type { RelationCatalog } from './ErrorPosition';

export interface DescribedColumn { name: string; nullable: boolean; type: string; precision?: number; scale?: number; charSemantics?: boolean; encrypted?: boolean }

const typeSeenFrom = (schema: string, name: string): string => (name.startsWith(`${schema}.`) ? name.slice(schema.length + 1) : name);

export function relationColumns(db: OracleDatabase, executor: OracleExecutor | null, schema: string, name: string): DescribedColumn[] | null {
  const tableMeta = db.storage.getTableMeta(schema, name);
  if (tableMeta) {
    return tableMeta.columns.filter(c => !c.invisible).map(c => ({
      name: c.name,
      nullable: c.dataType.nullable !== false,
      type: c.dataType.name.toUpperCase() === 'XMLTYPE' ? 'XMLTYPE STORAGE BINARY' : typeSeenFrom(executor?.getContext().currentSchema ?? schema, c.dataType.name),
      precision: c.dataType.precision,
      scale: c.dataType.scale,
      charSemantics: c.dataType.charSemantics,
      ...(c.encryption === undefined ? {} : { encrypted: true }),
    }));
  }
  if (!db.storage.getViewMeta(schema, name) || executor === null) return null;
  try {
    const rs = db.executeSql(executor, `SELECT * FROM ${schema}.${name} WHERE 1=0`);
    if (rs.isQuery && rs.columns.length) {
      return rs.columns.map(c => ({
        name: c.name,
        nullable: c.dataType?.nullable !== false,
        type: typeSeenFrom(executor.getContext().currentSchema, c.dataType?.name ?? 'VARCHAR2'),
        precision: c.dataType?.precision,
        scale: c.dataType?.scale,
        charSemantics: c.dataType?.charSemantics,
      }));
    }
  } catch {
    return null;
  }
  return null;
}

export function dictionaryColumns(db: OracleDatabase, currentSchema: string, schema: string, name: string): DescribedColumn[] | null {
  const columns = (schema === 'SYS'
    ? db.catalog.describeCatalogView(`SYS.${name}`, currentSchema)
    : null)
    ?? db.catalog.describeCatalogView(name, currentSchema);
  return columns && columns.length ? columns : null;
}

export function relationCatalogOf(db: OracleDatabase, executor: OracleExecutor | null, currentSchema: string): RelationCatalog {
  return {
    relationKnown(name: string): boolean {
      const [owner, bare] = name.includes('.') ? name.toUpperCase().split('.') : [currentSchema, name.toUpperCase()];
      return relationColumns(db, executor, owner, bare) !== null || dictionaryColumns(db, currentSchema, name.includes('.') ? owner : 'SYS', bare) !== null;
    },
    columnsOf(table: string): readonly string[] {
      const [owner, name] = (table.includes('.') ? table.split('.') : [currentSchema, table]).map(part => part.toUpperCase());
      return (relationColumns(db, executor, owner, name) ?? dictionaryColumns(db, currentSchema, owner, name))?.map(column => column.name) ?? [];
    },
  };
}
