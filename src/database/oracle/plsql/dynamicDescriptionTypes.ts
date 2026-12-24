import type { TypeRef } from './PlsqlAst';
import type { RecordTypeDef } from './PlsqlValue';

const field = (name: string, ...args: number[]): TypeRef => ({ name, args });

export const DESCRIPTION_FIELDS: readonly (readonly [string, TypeRef])[] = [
  ['COL_TYPE', field('BINARY_INTEGER')], ['COL_MAX_LEN', field('BINARY_INTEGER')], ['COL_NAME', field('VARCHAR2', 32767)], ['COL_NAME_LEN', field('BINARY_INTEGER')],
  ['COL_SCHEMA_NAME', field('VARCHAR2', 32)], ['COL_SCHEMA_NAME_LEN', field('BINARY_INTEGER')], ['COL_PRECISION', field('BINARY_INTEGER')],
  ['COL_SCALE', field('BINARY_INTEGER')], ['COL_CHARSETID', field('BINARY_INTEGER')], ['COL_CHARSETFORM', field('BINARY_INTEGER')], ['COL_NULL_OK', field('BOOLEAN')],
];
export const TYPE_NAME_FIELDS: readonly (readonly [string, TypeRef])[] = [['COL_TYPE_NAME', field('VARCHAR2', 32767)], ['COL_TYPE_NAME_LEN', field('BINARY_INTEGER')]];

const recordType = (fields: readonly (readonly [string, TypeRef])[]): RecordTypeDef => ({ fields: fields.map(([name, type]) => ({ name, type, init: null })) });

export const DESCRIPTION_RECORD_TYPES: Readonly<Record<string, RecordTypeDef>> = {
  DESC_REC: recordType(DESCRIPTION_FIELDS), DESC_REC2: recordType(DESCRIPTION_FIELDS),
  DESC_REC3: recordType([...DESCRIPTION_FIELDS, ...TYPE_NAME_FIELDS]), DESC_REC4: recordType([...DESCRIPTION_FIELDS, ...TYPE_NAME_FIELDS]),
};
