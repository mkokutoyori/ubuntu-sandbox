import type { OracleDatabase } from '../OracleDatabase';
import type { OracleExecutor } from '../OracleExecutor';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { identifierNamed, objectNameParts } from './SqlPlusObjectName';
import { dictionaryColumns, relationColumns, type DescribedColumn } from './RelationColumns';

export interface DescribedArgument {
  readonly name: string;
  readonly dataType: string;
  readonly mode: 'IN' | 'OUT' | 'IN OUT';
  readonly hasDefault: boolean;
}

export interface DescribedSubprogram {
  readonly name: string;
  readonly kind: 'PROCEDURE' | 'FUNCTION';
  readonly returnType?: string;
  readonly parameters: readonly DescribedArgument[];
}

export type DescribedObject =
  | { readonly kind: 'columns'; readonly columns: readonly DescribedColumn[] }
  | { readonly kind: 'package'; readonly members: readonly DescribedSubprogram[] }
  | {
    readonly kind: 'unit';
    readonly type: string;
    readonly name: string;
    readonly typed: string;
    readonly returnType?: string;
    readonly parameters: readonly DescribedArgument[];
  }
  | { readonly kind: 'sequence' }
  | { readonly kind: 'circular-synonym' }
  | { readonly kind: 'missing'; readonly error: string };

export function describeObject(
  db: OracleDatabase,
  executor: OracleExecutor | null,
  currentSchema: string,
  objectName: string,
  followed: ReadonlySet<string> = new Set(),
): DescribedObject {
  const parts = objectNameParts(objectName);
  const schema = parts.length === 2 ? identifierNamed(parts[0]) : currentSchema;
  const name = identifierNamed(parts[parts.length - 1]);

  const columns = relationColumns(db, executor, schema, name);
  if (columns !== null) return { kind: 'columns', columns };

  const unit = db.getStoredUnit(schema, name) ?? db.getStoredUnit('SYS', name);
  if (unit) {
    const members = unit.type === 'PACKAGE' ? db.describePackage(unit.schema, unit.name) : undefined;
    if (members) return { kind: 'package', members };
    return {
      kind: 'unit',
      type: unit.type,
      name: unit.name,
      typed: objectName.trim(),
      ...(unit.returnType !== undefined ? { returnType: unit.returnType } : {}),
      parameters: unit.parameters.map((parameter) => ({
        name: parameter.name, dataType: parameter.dataType, mode: parameter.mode, hasDefault: Boolean(parameter.defaultValue),
      })),
    };
  }

  const dictionary = dictionaryColumns(db, currentSchema, schema, name);
  if (dictionary !== null) return { kind: 'columns', columns: dictionary };

  const objectType = db.instance.types.getObjectTypes().find(candidate => candidate.owner === schema && candidate.typeName === name && candidate.typeCode === 'OBJECT');
  if (objectType !== undefined) {
    return {
      kind: 'columns',
      columns: objectType.attributes.map((attribute): DescribedColumn => ({
        name: attribute.name, nullable: true, type: attribute.typeName,
        ...(attribute.precision !== null ? { precision: attribute.precision } : attribute.length !== null ? { precision: attribute.length } : {}),
        ...(attribute.scale !== null ? { scale: attribute.scale } : {}),
      })),
    };
  }

  if (db.storage.getSequence(schema, name)) return { kind: 'sequence' };

  const synonym = db.storage.getAllSynonyms().find(s => s.name.toUpperCase() === name && (s.isPublic || s.owner.toUpperCase() === schema));
  if (synonym && synonym.dbLink === undefined) {
    const key = `${schema}.${name}`;
    if (followed.has(key)) return { kind: 'circular-synonym' };
    return describeObject(db, executor, currentSchema, `${synonym.tableOwner}.${synonym.tableName}`, new Set([...followed, key]));
  }

  return {
    kind: 'missing',
    error: db.storage.getViewMeta(schema, name) !== undefined ? ORACLE_ERRORS.ORA_24372 : oracleError(ORACLE_ERRORS.ORA_04043, followed.size > 0 ? `"${schema}"."${name}"` : objectName.trim()),
  };
}
