import type { CreateTypeStatement, TypeAttribute } from '../../engine/parser/ASTNode';
import type { PlsqlCompilationError } from '../plsql/unitSource';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { encounteredMessage, storedErrorText } from '../plsql/ExpectedSymbols';

export type NamedTypeState = 'known' | 'forward' | 'invalid' | 'unknown';
export type TypeResolver = (writtenName: string) => NamedTypeState;

const LONGEST_TEXT = 32767;
const LARGEST_PRECISION = 38;
const SIZED_TEXT = /^(?:VARCHAR2?|NVARCHAR2|N?CHAR|RAW)$/;
const LENGTH_REQUIRED = /^(?:VARCHAR2?|NVARCHAR2|RAW)$/;
const ANALYSIS_TERMINATED: PlsqlCompilationError = { line: 0, position: 0, text: ORACLE_ERRORS.PLSQL_ANALYSIS_TERMINATED };

export function unresolvedTypeError(typeName: string, owner: string, state: NamedTypeState): string {
  return state === 'invalid' || state === 'forward' ? oracleError(ORACLE_ERRORS.PLS_00905, typeName.includes('.') ? typeName : `${owner}.${typeName}`) : oracleError(ORACLE_ERRORS.PLS_00201, typeName);
}

export function duplicatedName(names: readonly string[]): string | undefined {
  return names.find((name, index) => names.indexOf(name) !== index);
}

function writtenTypes(type: CreateTypeStatement): TypeAttribute[] {
  if (type.form === 'object') return type.attributes ?? [];
  return [{ name: '', typeName: type.elemType ?? '', typeOffset: type.elemOffset, sizeOffset: type.elemSizeOffset, ...type.elemSize }];
}

export function typeCompilationErrors(type: CreateTypeStatement, sql: string, owner: string, resolve: TypeResolver): PlsqlCompilationError[] {
  const start = type.sourceOffset ?? 0;
  const at = (offset: number | undefined, text: string): PlsqlCompilationError => {
    const before = sql.slice(start, offset ?? start);
    return { line: before.split('\n').length, position: before.length - before.lastIndexOf('\n'), text };
  };
  const name = type.name.toUpperCase();
  if (type.malformed !== undefined) return [at(type.malformed.offset, storedErrorText(encounteredMessage(type.malformed.symbol, type.malformed.expected)))];
  if (type.forward === true) return [];
  const written = writtenTypes(type);
  if (type.form === 'object' && written.length === 0) return [at(undefined, oracleError(ORACLE_ERRORS.PLS_00589, name))];
  for (const { typeName, typeOffset, sizeOffset, length, precision } of written) {
    if (LENGTH_REQUIRED.test(typeName) && length === undefined) return [at(typeOffset, ORACLE_ERRORS.PLS_00215)];
    if (SIZED_TEXT.test(typeName) && length !== undefined && (length < 1 || length > LONGEST_TEXT)) return [at(sizeOffset, ORACLE_ERRORS.PLS_00215)];
    if (typeName === 'NUMBER' && precision !== undefined && (precision < 1 || precision > LARGEST_PRECISION)) return [at(sizeOffset, ORACLE_ERRORS.PLS_00216)];
  }
  const duplicate = duplicatedName(written.map(attribute => attribute.name));
  if (duplicate !== undefined) return [at(written.find(attribute => attribute.name === duplicate)!.nameOffset, ORACLE_ERRORS.PLS_00410), ANALYSIS_TERMINATED];
  if (written.some(({ typeName }) => typeName === name || typeName === `${owner}.${name}`)) return [at(undefined, oracleError(ORACLE_ERRORS.PLS_00318, name)), ANALYSIS_TERMINATED];
  for (const { typeName, typeOffset } of written) {
    const state = resolve(typeName);
    if (state !== 'known') return [at(typeOffset, unresolvedTypeError(typeName, owner, state)), ANALYSIS_TERMINATED];
  }
  return [];
}
