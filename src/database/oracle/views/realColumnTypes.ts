import type { ResultSet } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleChar, oracleNumber, type ColumnDataType } from '../../engine/catalog/DataType';
import overlay from './realColumnTypes.json';

const TYPES = overlay as Record<string, Record<string, string>>;

function typeOf(code: string): ColumnDataType | null {
  const body = code.slice(1);
  if (code[0] === 'V') return oracleVarchar2(Number(body));
  if (code[0] === 'C') return oracleChar(Number(body));
  if (code[0] === 'N') {
    if (body === '') return oracleNumber();
    const [precision, scale] = body.split(',');
    return oracleNumber(Number(precision), scale === undefined ? undefined : Number(scale));
  }
  return null;
}

export function withRealColumnTypes(viewName: string, result: ResultSet | null): ResultSet | null {
  const types = TYPES[viewName];
  if (!result || !result.isQuery || types === undefined) return result;
  result.columns = result.columns.map(column => {
    const code = types[column.name];
    const dataType = code === undefined ? null : typeOf(code);
    return dataType === null ? column : { ...column, dataType };
  });
  return result;
}
