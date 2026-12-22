import { col } from './_columns';
import type { ColumnMeta } from '../../engine/executor/ResultSet';
import type { OracleRuntimeState } from './OracleRuntimeState';
import { adviceFactor, poolAdviceSizes, toMegabytes } from '../memory/MemoryAdvice';

const LIBRARY_CACHE_BYTES_PER_OBJECT = Math.round(42 * 1024 * 1024 / 2113);

export function libraryCacheAdviceColumns(prefix: string): ColumnMeta[] {
  return [
    col.num(`${prefix}_SIZE_FOR_ESTIMATE`), col.num(`${prefix}_SIZE_FACTOR`), col.num('ESTD_LC_SIZE'), col.num('ESTD_LC_MEMORY_OBJECTS'),
    col.num('ESTD_LC_TIME_SAVED'), col.num('ESTD_LC_TIME_SAVED_FACTOR'), col.num('ESTD_LC_LOAD_TIME'), col.num('ESTD_LC_LOAD_TIME_FACTOR'),
    col.num('ESTD_LC_MEMORY_OBJECT_HITS'),
  ];
}

export function libraryCacheAdviceRows(current: number, granule: number, runtime: OracleRuntimeState): (number | null)[][] {
  if (current === 0) return [];
  const objects = runtime.sqlCache.size;
  const hits = Math.max(0, runtime.counters.parseTotal - runtime.counters.parseHard);
  return poolAdviceSizes(current, granule).map(size => [
    toMegabytes(size), adviceFactor(size, current), toMegabytes(objects * LIBRARY_CACHE_BYTES_PER_OBJECT), objects,
    hits, 1, runtime.counters.parseHard, 1, hits,
  ]);
}
