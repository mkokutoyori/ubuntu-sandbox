/**
 * DBA_TAB_HISTOGRAMS — column value histograms.
 * Backed by StatisticsManager.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { numberInternalHex } from '../functions/extendedFunctions';

const JULIAN_DAY_OF_UNIX_EPOCH = 2440587.5;

function endpointNumberOf(value: string, baseType: string): number {
  if (baseType === 'DATE' || baseType === 'TIMESTAMP') {
    const parsed = Date.parse(/^\d{4}-\d{2}-\d{2}/.test(value) ? `${value.replace(' ', 'T')}${/[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? '' : 'Z'}` : value);
    return Number.isNaN(parsed) ? 0 : Math.floor(parsed / 86400000 + JULIAN_DAY_OF_UNIX_EPOCH + 0.5) - (parsed % 86400000 === 0 ? 0 : 0);
  }
  if (value.trim() !== '' && !Number.isNaN(Number(value)) && baseType !== 'VARCHAR' && baseType !== 'CHAR') return Number(value);
  let encoded = 0n;
  const bytes = [...new TextEncoder().encode(value)].slice(0, 15);
  for (let i = 0; i < 15; i++) encoded = encoded * 256n + BigInt(bytes[i] ?? 0);
  return Number(Number(encoded).toPrecision(15));
}

registerView({
  name: 'DBA_TAB_HISTOGRAMS',
  comment: 'Column value histograms',
  query({ instance, storage }) {
    const buckets = instance.statistics?.getAllHistogramBuckets() ?? [];
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('TABLE_NAME', 128),
        col.str('COLUMN_NAME', 128),
        col.num('ENDPOINT_NUMBER'),
        col.num('ENDPOINT_VALUE', 38),
        col.str('ENDPOINT_ACTUAL_VALUE', 1000),
        col.str('ENDPOINT_ACTUAL_VALUE_RAW', 64),
        col.num('ENDPOINT_REPEAT_COUNT'),
        col.str('SCOPE', 7),
      ],
      buckets.map(b => {
        const baseType = storage.getTableMeta(b.owner, b.tableName)?.columns.find(c => c.name.toUpperCase() === b.columnName)?.dataType.baseType ?? 'VARCHAR';
        const temporal = baseType === 'DATE' || baseType === 'TIMESTAMP';
        const actual = temporal || b.endpointActualValue === '' ? null : b.endpointActualValue;
        const numeric = actual !== null && actual.trim() !== '' && !Number.isNaN(Number(actual)) && baseType !== 'VARCHAR' && baseType !== 'CHAR';
        const raw = actual === null ? null : numeric ? numberInternalHex(Number(actual)) : Buffer.from(actual, 'utf8').toString('hex').toUpperCase();
        return [
          b.owner, b.tableName, b.columnName,
          b.endpointNumber, endpointNumberOf(b.endpointValue, baseType), actual,
          raw, 0, 'SHARED',
        ];
      }),
    );
  },
});
