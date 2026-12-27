/**
 * Tiny helpers for declaring Oracle view columns concisely.
 */

import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleClob, oracleDate, parseOracleType } from '../../engine/catalog/DataType';

export const col = {
  str: (name: string, len = 30): ColumnMeta => ({ name, dataType: oracleVarchar2(len) }),
  char: (name: string, len: number): ColumnMeta => ({ name, dataType: parseOracleType('CHAR', len) }),
  num: (name: string, precision = 10): ColumnMeta => ({ name, dataType: oracleNumber(precision) }),
  tstz: (name: string): ColumnMeta => ({ name, dataType: parseOracleType('TIMESTAMP WITH TIME ZONE', 9) }),
  date: (name: string): ColumnMeta => ({ name, dataType: oracleDate() }),
  clob: (name: string): ColumnMeta => ({ name, dataType: oracleClob() }),
  raw: (name: string, len: number): ColumnMeta => ({ name, dataType: parseOracleType('RAW', len) }),
  long: (name: string): ColumnMeta => ({ name, dataType: { name: 'LONG', baseType: 'CLOB', nullable: true } }),
};

export type ColumnSpec = readonly [name: string, kind: 'str' | 'num' | 'date' | 'long' | 'clob' | 'raw', width?: number];

export function columnsOf(spec: readonly ColumnSpec[]): ColumnMeta[] {
  return spec.map(([name, kind, width]) => (kind === 'str' ? col.str(name, width ?? 128) : kind === 'num' ? col.num(name) : kind === 'long' ? col.long(name) : kind === 'clob' ? col.clob(name) : kind === 'raw' ? col.raw(name, width ?? 16) : col.date(name)));
}

export function rowsOf(spec: readonly ColumnSpec[], objects: readonly Record<string, string | number | null>[]): (string | number | null)[][] {
  return objects.map(object => spec.map(([name]) => object[name] ?? null));
}
