import type { ColumnDataType } from '../../engine/catalog/DataType';
import { DESCRIPTION_FIELDS, TYPE_NAME_FIELDS } from './dynamicDescriptionTypes';
import { PlsqlRecord, type Scalar } from './PlsqlValue';

export const DESCRIPTION_NAME_LIMIT = 32;

const CHARACTER_SET_ID = 873;
const NATIONAL_CHARACTER_SET_ID = 2000;

interface TypeDescription { readonly code: number; readonly length: number; readonly form?: 1 | 2 }

const TYPES: Readonly<Record<string, TypeDescription>> = {
  NUMBER: { code: 2, length: 22 }, FLOAT: { code: 2, length: 22 }, INTEGER: { code: 2, length: 22 }, DATE: { code: 12, length: 7 }, LONG: { code: 8, length: 0, form: 1 },
  ROWID: { code: 11, length: 16 }, UROWID: { code: 208, length: 4000 }, CLOB: { code: 112, length: 4000, form: 1 }, NCLOB: { code: 112, length: 4000, form: 2 },
  BLOB: { code: 113, length: 4000 }, BFILE: { code: 114, length: 530 }, BINARY_FLOAT: { code: 100, length: 4 }, BINARY_DOUBLE: { code: 101, length: 8 },
  TIMESTAMP: { code: 180, length: 11 }, 'TIMESTAMP WITH TIME ZONE': { code: 181, length: 13 }, 'TIMESTAMP WITH LOCAL TIME ZONE': { code: 231, length: 11 },
  'INTERVAL YEAR TO MONTH': { code: 182, length: 5 }, 'INTERVAL DAY TO SECOND': { code: 183, length: 11 },
};
const CHARACTER_CODES: Readonly<Record<string, readonly [code: number, form: 1 | 2 | 0]>> = {
  VARCHAR2: [1, 1], VARCHAR: [1, 1], NVARCHAR2: [1, 2], CHAR: [96, 1], NCHAR: [96, 2], RAW: [23, 0],
};
const NATIONAL_BYTES = 2;
const UNSCALED = -127;

function typeDescription(type: ColumnDataType): TypeDescription {
  const name = type.name.toUpperCase();
  const character = CHARACTER_CODES[name];
  if (character !== undefined) {
    const [code, form] = character;
    return { code, length: (type.precision ?? 1) * (form === 2 ? NATIONAL_BYTES : 1), form: form === 0 ? undefined : form };
  }
  return TYPES[name.replace(/\s*\(\d+\)/g, '')] ?? TYPES.NUMBER;
}

export function columnDescription(name: string, type: ColumnDataType, withTypeName: boolean, internalLength?: number): PlsqlRecord {
  const { code, length, form } = typeDescription(type);
  const numeric = code === 2;
  const fractional = /^(?:TIMESTAMP|INTERVAL DAY)/i.test(type.name);
  const values: Readonly<Record<string, Scalar>> = {
    COL_TYPE: code, COL_MAX_LEN: internalLength ?? length, COL_NAME: name, COL_NAME_LEN: name.length, COL_SCHEMA_NAME: null, COL_SCHEMA_NAME_LEN: 0,
    COL_PRECISION: numeric ? type.precision ?? 0 : 0,
    COL_SCALE: numeric ? type.scale ?? (type.precision === undefined ? UNSCALED : 0) : fractional ? type.precision ?? 6 : 0,
    COL_CHARSETID: form === undefined ? 0 : form === 2 ? NATIONAL_CHARACTER_SET_ID : CHARACTER_SET_ID, COL_CHARSETFORM: form ?? 0, COL_NULL_OK: type.nullable !== false,
    COL_TYPE_NAME: null, COL_TYPE_NAME_LEN: 0,
  };
  const record = new PlsqlRecord(withTypeName ? 'DBMS_SQL.DESC_REC3' : 'DBMS_SQL.DESC_REC');
  for (const [fieldName, fieldType] of [...DESCRIPTION_FIELDS, ...(withTypeName ? TYPE_NAME_FIELDS : [])]) {
    record.fields.set(fieldName, { type: fieldType, value: values[fieldName], constant: false });
  }
  return record;
}
