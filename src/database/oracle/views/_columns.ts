/**
 * Tiny helpers for declaring Oracle view columns concisely.
 */

import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate, parseOracleType } from '../../engine/catalog/DataType';

export const col = {
  str: (name: string, len = 30): ColumnMeta => ({ name, dataType: oracleVarchar2(len) }),
  num: (name: string, precision = 10): ColumnMeta => ({ name, dataType: oracleNumber(precision) }),
  tstz: (name: string): ColumnMeta => ({ name, dataType: parseOracleType('TIMESTAMP WITH TIME ZONE', 9) }),
  date: (name: string): ColumnMeta => ({ name, dataType: oracleDate() }),
  long: (name: string): ColumnMeta => ({ name, dataType: { name: 'LONG', baseType: 'CLOB', nullable: true } }),
};

export type ColumnSpec = readonly [name: string, kind: 'str' | 'num' | 'date' | 'long', width?: number];

export function columnsOf(spec: readonly ColumnSpec[]): ColumnMeta[] {
  return spec.map(([name, kind, width]) => (kind === 'str' ? col.str(name, width ?? 128) : kind === 'num' ? col.num(name) : kind === 'long' ? col.long(name) : col.date(name)));
}

export function rowsOf(spec: readonly ColumnSpec[], objects: readonly Record<string, string | number | null>[]): (string | number | null)[][] {
  return objects.map(object => spec.map(([name]) => object[name] ?? null));
}
