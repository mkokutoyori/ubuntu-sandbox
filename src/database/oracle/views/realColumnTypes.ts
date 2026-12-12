import type { ResultSet } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleChar, oracleNumber, oracleTimestamp, type ColumnDataType } from '../../engine/catalog/DataType';
import overlay from './realColumnTypes.json';
import notNull from './realNotNullColumns.json';

const TYPES = overlay as Record<string, Record<string, string>>;
const NOT_NULL = notNull as Record<string, string[]>;

function typeOf(code: string): ColumnDataType | null {
  const body = code.slice(1);
  if (code[0] === 'V') return oracleVarchar2(Number(body));
  if (code[0] === 'C') return oracleChar(Number(body));
  if (code[0] === 'T') return oracleTimestamp(Number(body));
  if (code[0] === 'N') {
    if (body === '') return oracleNumber();
    const [precision, scale] = body.split(',');
    return oracleNumber(Number(precision), scale === undefined ? undefined : Number(scale));
  }
  return null;
}

export function withRealColumnTypes(viewName: string, result: ResultSet | null): ResultSet | null {
  const types = TYPES[viewName];
  const required = NOT_NULL[viewName];
  if (!result || !result.isQuery || (types === undefined && required === undefined)) return result;
  result.columns = result.columns.map(column => {
    const code = types?.[column.name];
    const typed = code === undefined ? null : typeOf(code);
    const dataType = typed ?? column.dataType;
    return typed === null && !required?.includes(column.name) ? column : { ...column, dataType: required?.includes(column.name) ? { ...dataType, nullable: false } : dataType };
  });
  return result;
}
