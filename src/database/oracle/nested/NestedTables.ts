import { valueAt } from './NestedStorage';
import type { ResultSet } from '../../engine/executor/ResultSet';
import type {
  ColumnDefinition, DeleteStatement, Expression, IdentifierExpr, InsertStatement, NestedTableStorageClause, SelectStatement, TableConstraint, TableRef, UpdateStatement,
} from '../../engine/parser/ASTNode';
import type { CellValue, ColumnMeta, ConstraintMeta, IndexMeta, NestedColumnStorage, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { indexOwnerOf } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure, oracleFailureAt } from '../OracleFailure';
import type { OracleStorage } from '../OracleStorage';
import { elementColumns, elementRows, objectOfRow, shapeOfCollection } from '../functions/CollectionRows';
import { findUserType, type UserType } from '../functions/TypeElements';
import { asTypeInstance, TypeInstance, typeInstanceCell } from '../functions/TypeInstance';
import type { TypeRegistry } from '../metadata/TypeRegistry';
import type { ColumnLayout } from './ColumnLayout';
import { NESTED_TABLE_ID, nestedKeyType } from './NestedTableKey';
import { exactName } from '../naming/QuotedNames';
import { collectionItems, itemPath, writtenItem } from './UserTypeColumns';

const ROW_KEY_WIDTH = 32;

export type CollectionDml = InsertStatement | UpdateStatement | DeleteStatement;

export interface NestedTablesDeps {
  storage: OracleStorage;
  types: TypeRegistry;
  currentSchema(): string;
  resolveTable(ref: TableRef): { schema: string; name: string };
  select(query: SelectStatement): ResultSet;
  selectionOf(ref: TableRef, meta: TableMeta, where: Expression | undefined): (row: StorageRow) => boolean;
  storeCell(table: TableMeta, row: StorageRow, column: number, value: CellValue): void;
  waitedFor(table: TableMeta, row: StorageRow, retry: () => ResultSet): ResultSet | null;
  withoutUndo<T>(run: () => T): T;
  tableNameUsed(schema: string, name: string): boolean;
  constraintOf(definition: TableConstraint, generatedName: () => string): ConstraintMeta;
  indexConstraints(meta: TableMeta): void;
  layout: ColumnLayout;
  generatedConstraintName(): string;
  objectIdOf(schema: string, table: string): number | undefined;
}

export function columnPath(expression: Expression): string[] | null {
  if (expression.type === 'ParenExpr') return columnPath(expression.expr);
  if (expression.type === 'Identifier') return [...(expression.schema === undefined ? [] : [expression.table!]), expression.name].map(part => part.toUpperCase());
  if (expression.type !== 'AttributeExpr') return null;
  const holder = columnPath(expression.expr);
  return holder === null ? null : [...holder, expression.attribute];
}

export interface PlacedColumn {
  readonly name: string;
  readonly typeName: string;
  readonly offset: number;
}

export const placedColumn = (column: ColumnDefinition): PlacedColumn => ({
  name: column.name.toUpperCase(), typeName: column.dataType.written ?? column.dataType.name, offset: column.dataType.position.offset,
});

interface NestedItem {
  readonly path: readonly string[];
  readonly typeName: string;
  readonly offset: number;
}

export interface NestedPlacement {
  readonly item: NestedItem;
  readonly clause: NestedTableStorageClause;
}

const STORAGE_NAME_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const generatedStorageName = (): string => exactName(`SYSNT${Array.from({ length: 24 }, () => STORAGE_NAME_LETTERS[Math.floor(Math.random() * STORAGE_NAME_LETTERS.length)]).join('')}`);

const rowKey = (position: number): string => (position + 1).toString(16).toUpperCase().padStart(ROW_KEY_WIDTH, '0');

export function withAttribute(cell: CellValue, attributes: readonly string[], value: CellValue): CellValue {
  const [name, ...deeper] = attributes;
  if (name === undefined) return value;
  const instance = asTypeInstance(cell);
  if (instance === null) return null;
  const at = instance.attributeNames.indexOf(name);
  return typeInstanceCell(instance.holding(instance.values.map((held, index) => (index === at ? withAttribute(held as CellValue, deeper, value) : held))));
}

export class NestedTables {
  private running = false;

  constructor(private readonly deps: NestedTablesDeps) {}

  refuseDirectAccess(meta: TableMeta | undefined | null, offset: number): void {
    if (meta?.nestedIn !== undefined && !this.running) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_22812);
    if (meta?.columns.some(column => String(column.dataType.name) === '')) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_04063, 'table', `${meta.schema}.${meta.name}`);
  }

  placements(schema: string, columns: readonly PlacedColumn[], clauses: readonly NestedTableStorageClause[], otherNames: readonly string[]): NestedPlacement[] {
    const items = columns.flatMap(column => this.itemsOf([column.name], column.typeName, schema, column.offset));
    const placed = new Map<string, NestedPlacement>();
    for (const clause of clauses) {
      const written = writtenItem(clause.item);
      const item = items.find(candidate => writtenItem(candidate.path) === written);
      if (item === undefined) {
        const column = columns.find(candidate => candidate.name === clause.item[0]);
        if (column === undefined) throw oracleFailureAt(clause.position.offset, ORACLE_ERRORS.ORA_00904_UNNAMED);
        throw oracleFailureAt(column.offset, ORACLE_ERRORS.ORA_22912);
      }
      if (placed.has(written)) throw oracleFailureAt(clause.position.offset, ORACLE_ERRORS.ORA_22911);
      placed.set(written, { item, clause });
    }
    const unplaced = items.find(item => !placed.has(writtenItem(item.path)));
    if (unplaced !== undefined) throw oracleFailureAt(unplaced.offset, ORACLE_ERRORS.ORA_22913);
    const taken = new Set(otherNames);
    for (const { clause } of placed.values()) {
      if (taken.has(clause.storageTable) || this.deps.tableNameUsed(schema, clause.storageTable)) throw oracleFailureAt(clause.storageOffset, ORACLE_ERRORS.ORA_00955);
      taken.add(clause.storageTable);
    }
    return items.map(item => placed.get(writtenItem(item.path))!);
  }

  createStorage(schema: string, table: string, placements: readonly NestedPlacement[]): void {
    const parent = this.deps.storage.getTableMeta(schema, table)!;
    const keyNames = placements.map(() => this.deps.generatedConstraintName()).reverse();
    for (const [position, { item, clause }] of placements.entries()) {
      const shape = shapeOfCollection(this.deps.types, item.typeName, schema)!;
      const columns: ColumnMeta[] = elementColumns(shape).map(({ name, dataType }, ordinalPosition) => ({ name, dataType, ordinalPosition }));
      columns.push({ name: NESTED_TABLE_ID, dataType: nestedKeyType(), ordinalPosition: columns.length, invisible: true });
      const constraints = clause.constraints.map(definition => this.deps.constraintOf(definition, () => this.deps.generatedConstraintName()));
      const [typeOwner, typeName] = item.typeName.split('.');
      const storage: TableMeta = {
        schema, name: clause.storageTable, columns, constraints, tablespace: clause.tablespace ?? parent.tablespace, rowCount: 0, segmentCreated: parent.segmentCreated, nestedIn: parent.name,
        ...(shape.object === undefined ? {} : { elementType: `${shape.object.owner}.${shape.object.typeName}` }), ...(clause.organizationIndex ? { organizationIndex: true } : {}),
      };
      this.deps.storage.createTable(storage);
      const nested: NestedColumnStorage = {
        item: writtenItem(item.path), storageTable: clause.storageTable, typeOwner, typeName, keyName: keyNames[position], ...(clause.locator ? { locator: true } : {}),
      };
      parent.nestedColumns = [...(parent.nestedColumns ?? []), nested];
      this.createSystemIndexes(parent, storage, nested);
      this.deps.indexConstraints(this.deps.storage.getTableMeta(schema, clause.storageTable)!);
    }
  }

  addGeneratedStorage(table: TableMeta, path: readonly string[]): void {
    const root = this.typeNameAt(table, path);
    if (root === undefined) return;
    const placements = collectionItems(this.deps.types, path, root.typeName, root.schema).filter(({ type }) => type.collType === 'TABLE').map(({ path: item, type }): NestedPlacement => {
      const position = { offset: 0, line: 1, column: 1 };
      const clause: NestedTableStorageClause = { type: 'NestedTableStorageClause', position, locator: false, item: [...item], storageTable: generatedStorageName(), storageOffset: 0, constraints: [] };
      return { item: { path: item, typeName: `${type.owner}.${type.typeName}`, offset: 0 }, clause };
    });
    if (placements.length > 0) this.createStorage(table.schema, table.name, placements);
  }

  private typeNameAt(table: TableMeta, [column, ...attributes]: readonly string[]): { typeName: string; schema: string } | undefined {
    const declared = table.columns.find(candidate => candidate.name === column);
    return attributes.reduce<{ typeName: string; schema: string } | undefined>((held, name) => {
      const user = held === undefined ? undefined : findUserType(this.deps.types, held.typeName, held.schema);
      const attribute = user?.form === 'object' ? user.type.attributes.find(candidate => candidate.name === name) : undefined;
      return attribute === undefined ? undefined : { typeName: attribute.typeName, schema: user!.type.owner };
    }, declared === undefined ? undefined : { typeName: String(declared.dataType.name), schema: table.schema });
  }

  dropStorage(parent: TableMeta, column: string): void {
    this.dropItems(parent, item => item === column || item.startsWith(`"${column}".`));
  }

  dropItems(parent: TableMeta, leaves: (item: string) => boolean): void {
    const leaving = (parent.nestedColumns ?? []).filter(nested => leaves(nested.item));
    if (leaving.length === 0) return;
    for (const nested of leaving) {
      this.deps.storage.dropTable(parent.schema, nested.storageTable);
      this.deps.storage.dropIndex(parent.schema, nested.keyName);
    }
    parent.nestedColumns = (parent.nestedColumns ?? []).filter(nested => !leaving.includes(nested));
  }

  renameColumn(parent: TableMeta, from: string, to: string): void {
    parent.nestedColumns = parent.nestedColumns?.map(nested => ({ ...nested, item: nested.item === from ? to : nested.item.replace(`"${from}".`, `"${to}".`) }));
  }

  renameTable(schema: string, from: string, to: string): void {
    const renamed = this.deps.storage.getTableMeta(schema, to);
    if (renamed?.nestedIn !== undefined) {
      const parent = this.deps.storage.getTableMeta(schema, renamed.nestedIn);
      if (parent !== undefined && parent !== null) parent.nestedColumns = parent.nestedColumns?.map(nested => (nested.storageTable === from ? { ...nested, storageTable: to } : nested));
    }
    for (const nested of renamed?.nestedColumns ?? []) this.deps.storage.getTableMeta(schema, nested.storageTable)!.nestedIn = to;
  }

  change<S extends CollectionDml>(statement: S, run: (rewritten: S) => ResultSet): ResultSet {
    const query = statement.table.collection!;
    const located = this.locate(query);
    const storage = this.deps.storage.getTableMeta(located.parent.schema, located.placement.storageTable)!;
    const waited = this.deps.waitedFor(located.parent, located.row, () => this.change(statement, run));
    if (waited !== null) return waited;
    const key = rowKey(located.position);
    const { result, value } = this.deps.withoutUndo(() => {
      try {
        this.fill(storage, located.parent, located.placement, this.keysAcrossRows(storage) ? null : located.position);
        const table: TableRef = { ...statement.table, schema: storage.schema, name: storage.name, collection: undefined, alias: statement.table.alias ?? storage.name };
        const result = this.whileRunning(() => run(this.restrictedTo(key, { ...statement, table }, storage)));
        const changed = this.deps.storage.getRows(storage.schema, storage.name).filter(row => row[storage.columns.length - 1] === key);
        return { result, value: this.collectionOf(located.collection, storage, changed) };
      } finally {
        this.deps.storage.truncateTable(storage.schema, storage.name);
        delete storage.columns[storage.columns.length - 1].defaultExpr;
      }
    });
    this.deps.storeCell(located.parent, located.row, located.column, withAttribute(located.row[located.column], located.attributes, value));
    return result;
  }

  requireUniqueElements(parent: TableMeta, row: StorageRow, replaced: StorageRow | undefined): void {
    for (const placement of parent.nestedColumns ?? []) {
      const storage = this.deps.storage.getTableMeta(parent.schema, placement.storageTable);
      if (storage === undefined || storage === null) continue;
      for (const index of this.uniqueKeysOf(storage)) {
        const positions = index.columns.map(name => storage.columns.findIndex(column => column.name === name));
        const others = positions.includes(storage.columns.length - 1) ? [] : this.deps.storage.getRows(parent.schema, parent.name).filter(other => other !== replaced && other !== row);
        const seen = new Set(others.flatMap(other => this.rowsOf(storage, parent, placement, other, '')).map(element => JSON.stringify(positions.map(at => element[at]))));
        for (const element of this.rowsOf(storage, parent, placement, row, '')) {
          const text = JSON.stringify(positions.map(at => element[at]));
          if (seen.has(text)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_00001, `${index.owner}.${index.name}`);
          seen.add(text);
        }
      }
    }
  }

  private itemsOf(path: readonly string[], typeName: string, schema: string, offset: number): NestedItem[] {
    return collectionItems(this.deps.types, path, typeName, schema)
      .filter(({ type }) => type.collType === 'TABLE')
      .map(({ path: held, type }) => ({ path: held, typeName: `${type.owner}.${type.typeName}`, offset }));
  }

  private createSystemIndexes(parent: TableMeta, storage: TableMeta, nested: NestedColumnStorage): void {
    const holder = this.deps.layout.of(parent).find(column => column.item === nested.item && column.virtual)!.internalId;
    const objectId = String(this.deps.objectIdOf(parent.schema, parent.name) ?? 0).padStart(10, '0');
    this.deps.storage.createIndex(storage.schema, {
      name: `SYS_FK${objectId}N${String(holder).padStart(5, '0')}$`, tableSchema: storage.schema, tableName: storage.name, columns: [NESTED_TABLE_ID], unique: false, tablespace: storage.tablespace,
    });
    this.deps.storage.createIndex(parent.schema, {
      name: nested.keyName, tableSchema: parent.schema, tableName: parent.name, columns: [nested.item], unique: false, nestedKey: true, tablespace: parent.tablespace,
    });
  }

  private locate(query: SelectStatement): { parent: TableMeta; placement: NestedColumnStorage; collection: Extract<UserType, { form: 'collection' }>; row: StorageRow; position: number; column: number; attributes: string[] } {
    if (query.columns.length > 1) throw oracleFailureAt(query.position.offset, ORACLE_ERRORS.ORA_02324);
    const answered = this.deps.select(query);
    const declared = findUserType(this.deps.types, answered.columns[0].dataType.name, this.deps.currentSchema());
    if (declared?.form !== 'collection') throw oracleFailureAt(query.position.offset, ORACLE_ERRORS.ORA_22905);
    if (declared.type.collType !== 'TABLE') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_25015);
    if (answered.rows.length > 1) throw oracleFailureAt(query.position.offset, ORACLE_ERRORS.ORA_01427);
    if (answered.rows.length === 0 || answered.rows[0][0] === null) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22908);
    const from = query.from?.[0];
    const path = columnPath(query.columns[0].expr);
    if (from?.type !== 'TableRef' || path === null) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_25015);
    const target = this.deps.resolveTable(from);
    const parent = this.deps.storage.getTableMeta(target.schema, target.name);
    const placement = parent?.nestedColumns?.find(nested => nested.item === writtenItem(path));
    if (parent === undefined || parent === null || placement === undefined) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_25015);
    const [name, ...attributes] = path;
    const column = parent.columns.findIndex(candidate => candidate.name === name);
    const rows = this.deps.storage.getRows(target.schema, target.name);
    const selected = this.deps.selectionOf(from, parent, query.where);
    const position = rows.findIndex(row => valueAt(row[column], attributes) !== null && selected(row));
    if (position < 0) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22908);
    return { parent, placement, collection: declared, row: rows[position], position, column, attributes };
  }

  private uniqueKeysOf(storage: TableMeta): Array<{ owner: string; name: string; columns: readonly string[] }> {
    const indexes = this.deps.storage.getIndexes(storage.schema, storage.name).filter((index: IndexMeta) => index.unique)
      .map(index => ({ owner: indexOwnerOf(index, storage.schema), name: index.name, columns: index.columns }));
    const constraints = storage.constraints.filter(constraint => (constraint.type === 'PRIMARY_KEY' || constraint.type === 'UNIQUE') && !indexes.some(index => index.name === (constraint.indexName ?? constraint.name)))
      .map(constraint => ({ owner: storage.schema, name: constraint.name, columns: constraint.columns }));
    return [...indexes, ...constraints];
  }

  private keysAcrossRows(storage: TableMeta): boolean {
    return this.uniqueKeysOf(storage).some(key => !key.columns.includes(NESTED_TABLE_ID));
  }

  private rowsOf(storage: TableMeta, parent: TableMeta, placement: NestedColumnStorage, row: StorageRow, key: string): StorageRow[] {
    const [name, ...attributes] = itemPath(placement.item);
    const instance = asTypeInstance(valueAt(row[parent.columns.findIndex(column => column.name === name)], attributes));
    const shape = shapeOfCollection(this.deps.types, `${placement.typeOwner}.${placement.typeName}`, parent.schema)!;
    return elementRows(shape, instance?.values ?? []).map(cells => [...cells, key]);
  }

  private fill(storage: TableMeta, parent: TableMeta, placement: NestedColumnStorage, only: number | null): void {
    this.deps.storage.getRows(parent.schema, parent.name).forEach((row, position) => {
      if (only !== null && only !== position) return;
      for (const element of this.rowsOf(storage, parent, placement, row, rowKey(position))) this.deps.storage.insertRow(storage.schema, storage.name, element);
    });
  }

  private restrictedTo<S extends CollectionDml>(key: string, statement: S, storage: TableMeta): S {
    const position = statement.position;
    const literal: Expression = { type: 'Literal', position, dataType: 'string', value: key };
    if (statement.type === 'InsertStatement') {
      storage.columns[storage.columns.length - 1].defaultExpr = literal;
      return statement;
    }
    const identifier: IdentifierExpr = { type: 'Identifier', position, table: statement.table.alias, name: NESTED_TABLE_ID };
    const own: Expression = { type: 'BinaryExpr', position, operator: '=', left: identifier, right: literal };
    return { ...statement, where: statement.where === undefined ? own : { type: 'BinaryExpr', position, operator: 'AND', left: own, right: statement.where } };
  }

  private whileRunning<T>(run: () => T): T {
    this.running = true;
    try { return run(); } finally { this.running = false; }
  }

  private collectionOf(collection: Extract<UserType, { form: 'collection' }>, storage: TableMeta, rows: readonly StorageRow[]): CellValue {
    const { owner, typeName } = collection.type;
    const shape = shapeOfCollection(this.deps.types, `${owner}.${typeName}`, storage.schema)!;
    const values = rows.map(row => (shape.object === undefined ? row[0] : objectOfRow(shape.object, row.slice(0, -1))));
    return typeInstanceCell(new TypeInstance(owner, typeName, 'NESTED TABLE', shape.object?.attributes.map(attribute => attribute.name) ?? [], values));
  }

  requireStorageDroppable(meta: TableMeta, offset: number): void {
    if (meta.nestedIn !== undefined) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_22914);
  }

  requireStorageAlterable(meta: TableMeta, offset: number): void {
    if (meta.nestedIn !== undefined) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_22915);
  }

  refuseInTemporary(columns: readonly PlacedColumn[], schema: string): void {
    if (columns.some(column => this.itemsOf([column.name], column.typeName, schema, 0).length > 0)) throw oracleFailure(ORACLE_ERRORS.ORA_14457);
  }
}
