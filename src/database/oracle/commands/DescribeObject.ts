import type { OracleDatabase } from '../OracleDatabase';
import type { OracleExecutor } from '../OracleExecutor';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { identifierNamed, objectNameParts } from './SqlPlusObjectName';
import { writtenName } from '../naming/QuotedNames';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { dictionaryColumns, relationColumns, type DescribedColumn } from './RelationColumns';
import { describedType, typeRefText } from './DescribedType';
import { builtinPackageSpec } from '../packages/BuiltinPackageSpecs';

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

export function describeObject(...request: Parameters<typeof describedAsStored>): DescribedObject {
  const executor = request[1];
  const described = executor === null ? describedAsStored(...request) : executor.withinSessionTables(() => describedAsStored(...request));
  switch (described.kind) {
    case 'columns': return { ...described, columns: described.columns.map((column) => ({ ...column, name: writtenName(column.name) })) };
    case 'package': return { ...described, members: described.members.map(withWrittenParameters) };
    case 'unit': return withWrittenParameters(described);
    case 'missing': return { ...described, error: writtenName(described.error) };
    default: return described;
  }
}

const withWrittenParameters = <T extends { readonly name: string; readonly parameters: readonly DescribedArgument[] }>(unit: T): T => ({
  ...unit, name: writtenName(unit.name), parameters: unit.parameters.map((parameter) => ({ ...parameter, name: writtenName(parameter.name) })),
});

function describedAsStored(
  db: OracleDatabase,
  executor: OracleExecutor | null,
  currentSchema: string,
  objectName: string,
  followed: ReadonlySet<string> = new Set(),
): DescribedObject {
  const parts = objectNameParts(objectName);
  const schema = parts.length === 2 ? identifierNamed(parts[0]) : currentSchema;
  const name = identifierNamed(parts[parts.length - 1]);

  if (db.storage.getTableMeta(schema, name)?.columns.some(column => String(column.dataType.name) === '')) return { kind: 'missing', error: ORACLE_ERRORS.ORA_24372 };
  const columns = relationColumns(db, executor, schema, name);
  if (columns !== null) return { kind: 'columns', columns };

  const behindSynonym = (synonym: { readonly tableOwner: string; readonly tableName: string }): DescribedObject => {
    const key = `${schema}.${name}`;
    if (followed.has(key)) return { kind: 'circular-synonym' };
    return describeObject(db, executor, currentSchema, `${synonym.tableOwner}.${synonym.tableName}`, new Set([...followed, key]));
  };
  const privateSynonym = db.storage.getAllSynonyms().find(synonym => !synonym.isPublic && synonym.name.toUpperCase() === name && synonym.owner.toUpperCase() === schema);
  if (privateSynonym?.dbLink === undefined && privateSynonym !== undefined) return behindSynonym(privateSynonym);

  const displayed = (subprogram: { readonly returnType?: string; readonly parameters: readonly DescribedArgument[] }): { returnType?: string; parameters: DescribedArgument[] } => {
    const columnsOf = (relation: string): readonly DescribedColumn[] => {
      const path = relation.split('.');
      const table = path[path.length - 1];
      const owner = path.length > 1 ? path[0] : currentSchema;
      return relationColumns(db, executor, owner, table) ?? relationColumns(db, executor, 'SYS', table) ?? [];
    };
    const plain = (declared: string): string => {
      const subtype = db.packageSubtype(currentSchema, declared);
      return subtype === undefined ? declared : typeRefText(subtype);
    };
    return {
      ...(subprogram.returnType !== undefined ? { returnType: describedType(plain(subprogram.returnType), columnsOf) } : {}),
      parameters: subprogram.parameters.map(parameter => ({ ...parameter, dataType: describedType(plain(parameter.dataType), columnsOf) })),
    };
  };

  const unit = db.getStoredUnit(schema, name) ?? db.getStoredUnit('SYS', name);
  if (unit) {
    const members = unit.type === 'PACKAGE' ? db.describePackage(unit.schema, unit.name) : undefined;
    if (members) return { kind: 'package', members: members.map(member => ({ ...member, ...displayed(member) })) };
    return {
      kind: 'unit',
      type: unit.type,
      name: unit.name,
      typed: objectName.trim(),
      ...displayed({
        ...(unit.returnType !== undefined ? { returnType: unit.returnType } : {}),
        parameters: unit.parameters.map((parameter) => ({
          name: parameter.name, dataType: parameter.dataType, mode: parameter.mode, hasDefault: Boolean(parameter.defaultValue),
        })),
      }),
    };
  }

  const dictionary = schema === 'PUBLIC' ? null : dictionaryColumns(db, currentSchema, schema, name);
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

  const builtin = builtinPackageSpec(name);
  if (builtin !== null && (parts.length === 1 ? schema === 'SYS' || builtin.hasPublicSynonym : schema === 'SYS')) {
    if (db.catalog.canExecuteSysPackage(executor?.getContext().currentUser ?? currentSchema, name)) return { kind: 'package', members: builtin.members };
    if (parts.length === 1) return { kind: 'missing', error: oracleError(ORACLE_ERRORS.ORA_04043, `"SYS"."${name}"`) };
  }

  if (db.storage.getSequence(schema, name)) return { kind: 'sequence' };

  const publicSynonym = db.storage.getAllSynonyms().find(synonym => synonym.isPublic && synonym.name.toUpperCase() === name);
  if (publicSynonym?.dbLink === undefined && publicSynonym !== undefined) return behindSynonym(publicSynonym);

  return {
    kind: 'missing',
    error: db.storage.getViewMeta(schema, name) !== undefined ? ORACLE_ERRORS.ORA_24372 : oracleError(ORACLE_ERRORS.ORA_04043, followed.size > 0 ? `"${schema}"."${name}"` : objectName.trim()),
  };
}

export interface DescribeHeadings { readonly name: string; readonly nullable: string; readonly type: string }

const DESCRIBE_HEADINGS: DescribeHeadings = { name: 'Name', nullable: 'Null?', type: 'Type' };

export function describedColumnsTable(cols: ReadonlyArray<DescribedColumn>, lineWidth: number, numbered = false, headings = DESCRIBE_HEADINGS): string[] {
  const output: string[] = [];
  const typeWidth = Math.max(1, Math.round(0.4 * (lineWidth - 11)));
  const nameWidth = Math.max(1, lineWidth - 11 - typeWidth);
  const lead = numbered ? ' '.repeat(11) : ' ';
  const shownNameWidth = numbered ? nameWidth - 10 : nameWidth;
  output.push(`${lead}${padToWidth(headings.name, shownNameWidth + 1)}${padToWidth(headings.nullable, 9)}${headings.type}`);
  output.push(`${lead}${'-'.repeat(shownNameWidth)} -------- ${'-'.repeat(typeWidth)}`);
  let lineNumber = 0;
  for (const col of cols) {
    lineNumber++;
    const nullable = col.nullable ? '' : 'NOT NULL';
    let typeStr = col.type;
    if (col.type.startsWith('INTERVAL')) {
      typeStr = col.type;
    } else if (col.type.startsWith('TIMESTAMP') && col.precision !== undefined) {
      typeStr = col.type.replace('TIMESTAMP', `TIMESTAMP(${col.precision})`);
    } else if (col.precision === 0 && /CHAR/.test(col.type)) {
      typeStr = col.type;
    } else if (col.precision !== undefined) {
      if (col.scale !== undefined && col.scale !== 0) typeStr += `(${col.precision},${col.scale})`;
      else typeStr += col.charSemantics ? `(${col.precision} CHAR)` : `(${col.precision})`;
    } else if (col.type === 'NUMBER' && col.scale !== undefined) {
      typeStr += col.scale === 0 ? '(38)' : `(38,${col.scale})`;
    }
    if (col.type === 'UROWID' && (col.precision === undefined || col.precision === 4000)) typeStr = 'ROWID';
    if (col.encrypted === true) typeStr += ' ENCRYPT';
    const prefix = numbered ? `${String(lineNumber).padStart(5)}      ` : ' ';
    const typeLines = Array.from({ length: Math.max(1, Math.ceil(typeStr.length / typeWidth)) }, (_, i) => typeStr.slice(i * typeWidth, (i + 1) * typeWidth));
    output.push(`${prefix}${padToWidth(col.name, shownNameWidth + 1)}${padToWidth(nullable, 9)}${typeLines[0]}`);
    for (const continuation of typeLines.slice(1)) output.push(`${prefix.replace(/\S/g, ' ')}${' '.repeat(shownNameWidth + 1 + 9)}${continuation}`);
  }
  return output;
}
