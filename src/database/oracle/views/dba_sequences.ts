/**
 * DBA_SEQUENCES — every sequence in the database, derived from
 * `storage.getAllSequences()`. Mirrors the Oracle 19c column set.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';

function lastNumberOf(s: { minValue: number; maxValue: number; cycle: boolean; currentValue: number; startWith?: number; issued?: number; incrementBy: number; cache: number; cacheFlushedAt?: { lastNumber: number; issued: number } }): number {
  const start = s.cacheFlushedAt?.lastNumber ?? s.startWith ?? s.currentValue + s.incrementBy;
  const issued = (s.issued ?? 0) - (s.cacheFlushedAt?.issued ?? 0);
  if (issued === 0) return start;
  const reserved = s.cache > 1 ? Math.ceil(issued / s.cache) * s.cache : issued;
  if (!s.cycle) return start + reserved * s.incrementBy;
  const step = Math.abs(s.incrementBy);
  const room = s.incrementBy > 0 ? s.maxValue - start : start - s.minValue;
  const beforeWrap = Math.floor(room / step) + 1;
  if (reserved <= beforeWrap) return start + reserved * s.incrementBy;
  const perCycle = Math.floor((s.maxValue - s.minValue) / step) + 1;
  const within = ((reserved - beforeWrap - 1) % perCycle) + 1;
  return s.incrementBy > 0 ? s.minValue + within * step : s.maxValue - within * step;
}

registerView({
  name: 'DBA_SEQUENCES',
  comment: 'Sequences',
  query({ storage }) {
    return queryResult(
      [
        { name: 'SEQUENCE_OWNER', dataType: oracleVarchar2(128) },
        { name: 'SEQUENCE_NAME', dataType: oracleVarchar2(128) },
        { name: 'MIN_VALUE', dataType: oracleNumber(28) },
        { name: 'MAX_VALUE', dataType: oracleNumber(28) },
        { name: 'INCREMENT_BY', dataType: oracleNumber(28) },
        { name: 'CYCLE_FLAG', dataType: oracleVarchar2(1) },
        { name: 'ORDER_FLAG', dataType: oracleVarchar2(1) },
        { name: 'CACHE_SIZE', dataType: oracleNumber(28) },
        { name: 'LAST_NUMBER', dataType: oracleNumber(28) },
        { name: 'SCALE_FLAG', dataType: oracleVarchar2(1) },
        { name: 'EXTEND_FLAG', dataType: oracleVarchar2(1) },
        { name: 'SHARDED_FLAG', dataType: oracleVarchar2(1) },
        { name: 'SESSION_FLAG', dataType: oracleVarchar2(1) },
        { name: 'KEEP_VALUE', dataType: oracleVarchar2(1) },
      ],
      storage.getAllSequences().map(({ schema, sequence: s }) => [
        schema,
        s.name,
        s.minValue,
        s.maxValue,
        s.incrementBy,
        s.cycle ? 'Y' : 'N',
        s.order ? 'Y' : 'N',
        s.cache,
        lastNumberOf(s),
        'N', 'N', 'N', 'N', 'N',
      ]),
    );
  },
});
