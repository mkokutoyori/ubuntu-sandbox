import { parseOracleType, type ColumnDataType } from '../../engine/catalog/DataType';

const KEY_BYTES = 16;

export const NESTED_TABLE_ID = 'NESTED_TABLE_ID';
export const nestedKeyType = (): ColumnDataType => parseOracleType('RAW', KEY_BYTES);
