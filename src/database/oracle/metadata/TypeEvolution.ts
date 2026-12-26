import type { AlterTypeStatement, MalformedType, TypeAlteration, TypeAttribute } from '../../engine/parser/ASTNode';
import type { BaseStorage, CellValue, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { parseOracleType } from '../../engine/catalog/DataType';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { oracleFailure, oracleFailureAt } from '../OracleFailure';
import { OracleError } from '../../engine/types/DatabaseError';
import { AFTER_COLLECTION_TYPE, encounteredMessage, ignoredSymbolMessage } from '../plsql/ExpectedSymbols';
import { findUserType, sizedType } from '../functions/TypeElements';
import { asTypeInstance, TypeInstance, typeInstanceCell } from '../functions/TypeInstance';
import { writtenItem } from '../nested/UserTypeColumns';
import { duplicatedName, unresolvedTypeError, type NamedTypeState } from './TypeCompilation';
import { dependentTables, dependentTypes, type TypeName } from './TypeDependencies';
import type { CollectionType, ObjectType, ObjectTypeAttribute, TypeRegistry } from './TypeRegistry';

const END_OF_TEXT = 'end-of-file';
const LARGEST_LIMIT = 2147483647;
const ANALYSIS_STOPPED = `ORA-06550: line 0, column 0:\n${ORACLE_ERRORS.PLSQL_ANALYSIS_TERMINATED}`;
const withoutCode = (message: string): string => message.replace(/^ORA-\d+: /, '');

type Size = Pick<ObjectTypeAttribute, 'length' | 'precision' | 'scale'>;

function widens(from: { typeName: string } & Size, to: TypeAttribute): boolean {
  if (from.typeName !== to.typeName) return false;
  if (from.length !== null) return (to.length ?? 0) >= from.length;
  if (to.precision === undefined) return true;
  if (from.precision === null) return false;
  const [fromScale, toScale] = [from.scale ?? 0, to.scale ?? 0];
  return toScale >= fromScale && to.precision - toScale >= from.precision - fromScale;
}

const declared = (attribute: TypeAttribute): ObjectTypeAttribute => ({
  name: attribute.name, position: 0, typeName: attribute.typeName, typeMod: null, typeOwner: null,
  length: attribute.length ?? null, precision: attribute.precision ?? null, scale: attribute.scale ?? null, charUsed: attribute.charUsed ?? 'B',
});

interface AttributeChanges {
  readonly added: string[];
  readonly dropped: string[];
}

export interface TypeEvolutionServices {
  readonly types: TypeRegistry;
  readonly storage: BaseStorage;
  resolve(writtenName: string, owner: string): NamedTypeState;
  addNestedStorage(table: TableMeta, path: readonly string[]): void;
  dropNestedStorage(table: TableMeta, item: string): void;
  invalidateDependentsOf(owner: string, name: string): void;
}

export class TypeEvolution {
  constructor(private readonly services: TypeEvolutionServices) {}

  alter(owner: string, statement: AlterTypeStatement, text: string): void {
    const { types, storage } = this.services;
    const name = { owner, typeName: statement.name };
    const object = types.getObjectTypes().find(type => type.owner === owner && type.typeName === statement.name && !type.predefined);
    if (object === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_04043, statement.name);
    const collection = types.getCollectionTypes().find(type => type.owner === owner && type.typeName === statement.name);
    const [first] = statement.alterations;
    if (first?.action === 'replace') return this.replace(object, first);
    if (statement.convertsToSubstitutable === true && !statement.alterations.some(change => change.action === 'final' && !change.holds)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22344);
    if (statement.malformed !== undefined) throw this.aborted(name, statement.malformed);
    const changes: AttributeChanges = { added: [], dropped: [] };
    const evolved = collection === undefined ? statement.alterations.reduce((type, change) => this.changedObject(type, change, changes), object) : object;
    const evolvedCollection = collection === undefined ? undefined : statement.alterations.reduce((type, change) => this.changedCollection(type, change), collection);
    if (collection === undefined && evolved.attributes.length === 0) throw this.failed(name, oracleError(ORACLE_ERRORS.PLS_00589, name.typeName), false);
    const tables = dependentTables(types, storage, name);
    const dependents = this.dependentsOf(name);
    if (statement.dependents === undefined && (tables.length > 0 || dependents.length > 0)) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22312);
    if (!evolved.instantiable && object.instantiable && tables.length > 0) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22327);
    this.services.invalidateDependentsOf(owner, statement.name);
    for (const table of tables) for (const attribute of changes.dropped) this.dropAttribute(table, name, attribute);
    types.replaceObjectType(evolved);
    if (evolvedCollection !== undefined) types.replaceCollectionType(evolvedCollection);
    types.recordAlteration(owner, statement.name, text);
    for (const dependent of dependents) types.recordNewVersion(dependent.owner, dependent.typeName);
    for (const table of tables) this.reshapeTable(table, name, changes, evolved);
  }

  private replace(type: ObjectType, { definition }: Extract<TypeAlteration, { action: 'replace' }>): void {
    if (this.services.types.versionOf(type.owner, type.typeName) > 1) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22308);
    const shape = (attributes: readonly { name: string; typeName: string; length?: number | null; precision?: number | null; scale?: number | null }[]): string =>
      JSON.stringify(attributes.map(({ name, typeName, length, precision, scale }) => [name, typeName, length ?? null, precision ?? null, scale ?? null]));
    if (shape(type.attributes) !== shape(definition.attributes ?? [])) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_22319);
  }

  private dependentsOf(type: TypeName): TypeName[] {
    const reached: TypeName[] = [];
    const visit = (from: TypeName): void => {
      for (const dependent of dependentTypes(this.services.types, from)) {
        if (reached.some(known => known.owner === dependent.owner && known.typeName === dependent.typeName)) continue;
        reached.push(dependent);
        visit(dependent);
      }
    };
    visit(type);
    return reached;
  }

  private failed({ owner, typeName }: TypeName, reason: string, stopped = true): OracleError {
    const lines = [withoutCode(ORACLE_ERRORS.ORA_22324), oracleError(ORACLE_ERRORS.ORA_22328, owner, typeName), reason, ...(stopped ? [ANALYSIS_STOPPED] : [])];
    return new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_22324), lines.join('\n'), 0);
  }

  private aborted({ owner, typeName }: TypeName, { offset, symbol, expected, ignored }: MalformedType): OracleError {
    const line = this.services.types.sourceLinesOf(owner, typeName).length + 1;
    const lines = [
      withoutCode(ORACLE_ERRORS.ORA_06545), `ORA-06550: line ${line}, column ${offset + (symbol === END_OF_TEXT ? 1 : 2)}:`, (ignored === true ? ignoredSymbolMessage : encounteredMessage)(symbol, expected),
      'ORA-06550: line 0, column 0:', oracleError(ORACLE_ERRORS.PLS_00565, typeName),
    ];
    return new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_06545), lines.join('\n'), 0);
  }

  private requireKnown(type: TypeName, { typeName }: TypeAttribute): void {
    const state = this.services.resolve(typeName, type.owner);
    if (state !== 'known') throw this.failed(type, unresolvedTypeError(typeName, type.owner, state));
  }

  private changedObject(type: ObjectType, change: TypeAlteration, changes: AttributeChanges): ObjectType {
    switch (change.action) {
      case 'add': {
        for (const attribute of change.attributes) this.requireKnown(type, attribute);
        const attributes = [...type.attributes, ...change.attributes.map(declared)];
        if (duplicatedName(attributes.map(attribute => attribute.name)) !== undefined) throw this.failed(type, ORACLE_ERRORS.PLS_00410);
        changes.added.push(...change.attributes.map(attribute => attribute.name));
        return { ...type, attributes };
      }
      case 'drop':
        for (const name of change.names) this.requireAttribute(type, name);
        changes.dropped.push(...change.names);
        return { ...type, attributes: type.attributes.filter(attribute => !change.names.includes(attribute.name)) };
      case 'modify':
        return change.attributes.reduce((current, wanted) => {
          const held = this.requireAttribute(current, wanted.name);
          if (!widens(held, wanted)) throw this.failed(type, oracleError(ORACLE_ERRORS.PLS_00719, wanted.name));
          return { ...current, attributes: current.attributes.map(attribute => (attribute === held ? { ...held, ...declared(wanted) } : attribute)) };
        }, type);
      case 'final': return { ...type, finalType: change.holds };
      case 'instantiable': return { ...type, instantiable: change.holds };
      case 'limit':
        throw this.aborted(type, { offset: change.offset, symbol: 'LIMIT', expected: ['attribute'] });
      case 'element': throw this.failed(type, ORACLE_ERRORS.PLS_00729);
      default: return type;
    }
  }

  private requireAttribute(type: ObjectType, name: string): ObjectTypeAttribute {
    const held = type.attributes.find(attribute => attribute.name === name);
    if (held === undefined) throw this.failed(type, oracleError(ORACLE_ERRORS.PLS_00715, name));
    return held;
  }

  private changedCollection(type: CollectionType, change: TypeAlteration): CollectionType {
    if (change.action === 'limit') {
      if (type.collType !== 'VARRAY') throw this.failed(type, ORACLE_ERRORS.PLS_00727);
      if (change.limit < (type.upperBound ?? 0) || change.limit > LARGEST_LIMIT) throw this.failed(type, ORACLE_ERRORS.PLS_00728, false);
      return { ...type, upperBound: change.limit };
    }
    if (change.action === 'element') {
      if (type.elemTypeName === change.element.typeName && findUserType(this.services.types, type.elemTypeName, type.owner) !== undefined) throw this.failed(type, ORACLE_ERRORS.PLS_00730);
      if (!widens({ typeName: type.elemTypeName, length: type.length, precision: type.precision, scale: type.scale }, change.element)) throw this.failed(type, ORACLE_ERRORS.PLS_00729);
      const { length, precision, scale } = declared(change.element);
      return { ...type, length, precision, scale };
    }
    throw this.failed(type, encounteredMessage(change.action.toUpperCase(), AFTER_COLLECTION_TYPE), false);
  }

  private placesOf(table: TableMeta, type: TypeName): string[][] {
    const places: string[][] = [];
    const visit = (typeName: string, schema: string, path: string[]): void => {
      const user = findUserType(this.services.types, typeName, schema);
      if (user?.form !== 'object') return;
      if (user.type.owner === type.owner && user.type.typeName === type.typeName) places.push(path);
      for (const attribute of user.type.attributes) visit(attribute.typeName, user.type.owner, [...path, attribute.name]);
    };
    for (const column of table.columns) visit(String(column.dataType.name), table.schema, [column.name]);
    return places;
  }

  private dropAttribute(table: TableMeta, type: TypeName, attribute: string): void {
    const { storage } = this.services;
    if (table.elementType === `${type.owner}.${type.typeName}`) {
      for (const index of storage.getIndexes(table.schema, table.name)) if (index.columns.includes(attribute)) storage.dropIndex(index.owner ?? table.schema, index.name);
      storage.dropColumn(table.schema, table.name, attribute);
      return;
    }
    for (const place of this.placesOf(table, type)) {
      const path = [...place, attribute];
      const gone = new RegExp(`(?<![\\w$#])"?${path.map(part => part.replace(/[$#]/g, '\\$&')).join('"?\\s*\\.\\s*"?')}(?![\\w$#])`, 'i');
      for (const index of storage.getIndexes(table.schema, table.name)) {
        if ((index.expressions ?? []).some(expression => expression !== null && gone.test(expression))) storage.dropIndex(index.owner ?? table.schema, index.name);
      }
      table.constraints = table.constraints.filter(constraint => !gone.test(constraint.checkExpression ?? ''));
      this.services.dropNestedStorage(table, writtenItem(path));
      const item = writtenItem(path);
      table.lateItems = table.lateItems?.filter(late => late.item !== item && !late.item.startsWith(`${item}.`));
    }
  }

  private reshapeTable(table: TableMeta, type: TypeName, { added, dropped }: AttributeChanges, evolved: ObjectType): void {
    const { storage, types } = this.services;
    if (table.elementType === `${type.owner}.${type.typeName}`) {
      for (const attribute of evolved.attributes) {
        const size = sizedType(attribute.typeName, attribute);
        const dataType = parseOracleType(size.name, size.precision, size.scale);
        if (added.includes(attribute.name)) storage.addColumn(table.schema, table.name, { name: attribute.name, dataType, ordinalPosition: table.columns.length });
        else for (const column of table.columns) if (column.name === attribute.name) column.dataType = dataType;
      }
      return;
    }
    const late = this.placesOf(table, type).flatMap(place => added.map(attribute => [...place, attribute]));
    if (late.length > 0) table.lateItems = [...(table.lateItems ?? []), ...late.map(path => ({ item: writtenItem(path), after: table.columns.length }))];
    const fresh = new Set([...added, ...dropped]);
    const reshaped = (value: unknown): unknown => {
      const instance = asTypeInstance(value);
      if (instance === null) return value;
      const user = findUserType(types, instance.typeName, instance.owner);
      if (user === undefined) return value;
      if (user.form === 'collection') {
        const element = findUserType(types, user.type.elemTypeName, user.type.owner);
        const names = element?.form === 'object' ? element.type.attributes.map(attribute => attribute.name) : instance.attributeNames;
        return new TypeInstance(instance.owner, instance.typeName, instance.kind, names, instance.values.map(reshaped), instance.shownValues.map(reshaped), user.type.length ?? instance.elementLength);
      }
      const names = user.type.attributes.map(attribute => attribute.name);
      const forgets = (name: string): boolean => instance.owner === type.owner && instance.typeName === type.typeName && fresh.has(name);
      const kept = (values: readonly unknown[]): unknown[] => names.map(name => (forgets(name) ? null : reshaped(values[instance.attributeNames.indexOf(name)] ?? null)));
      return new TypeInstance(instance.owner, instance.typeName, instance.kind, names, kept(instance.values), kept(instance.shownValues), instance.elementLength);
    };
    storage.rewriteRows(table.schema, table.name, (rows: StorageRow[]) => {
      for (const row of rows) row.forEach((cell, index) => { if (asTypeInstance(cell) !== null) row[index] = typeInstanceCell(reshaped(cell) as TypeInstance) as CellValue; });
    });
    for (const path of late) this.services.addNestedStorage(table, path);
  }
}
