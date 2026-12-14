/**
 * DBA_OBJECT_USAGE — index usage monitoring (native Oracle 12c+,
 * replaces V$OBJECT_USAGE from 9i/11g). Populated by
 * ALTER INDEX … MONITORING USAGE.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const two = (value: number): string => String(value).padStart(2, '0');

function monitoringStamp(date: Date | undefined | null): string {
  if (!date) return '';
  return `${two(date.getMonth() + 1)}/${two(date.getDate())}/${date.getFullYear()} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

registerView({
  name: 'DBA_OBJECT_USAGE',
  comment: 'Index usage monitoring',
  query({ instance }) {
    const mon = instance.getIndexUsageMonitor();
    const records = mon ? mon.getRecords() : [];
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('INDEX_NAME', 128),
        col.str('TABLE_NAME', 128),
        col.str('MONITORING', 3),
        col.str('USED', 3),
        col.str('START_MONITORING', 19),
        col.str('END_MONITORING', 19),
      ],
      records.map(r => [
        r.owner, r.indexName, r.tableName,
        r.monitoring ? 'YES' : 'NO',
        r.used ? 'YES' : 'NO',
        monitoringStamp(r.startMonitoring),
        monitoringStamp(r.endMonitoring),
      ]),
    );
  },
});

// V$OBJECT_USAGE — 9i/11g name still queried by some legacy scripts.
registerView({
  name: 'V$OBJECT_USAGE',
  comment: 'Index usage monitoring (per-session view)',
  query({ instance, currentUser }) {
    const mon = instance.getIndexUsageMonitor();
    const records = (mon ? mon.getRecords() : []).filter(r => r.owner.toUpperCase() === currentUser.toUpperCase());
    return queryResult(
      [
        col.str('INDEX_NAME', 128),
        col.str('TABLE_NAME', 128),
        col.str('MONITORING', 3),
        col.str('USED', 3),
        col.str('START_MONITORING', 19),
        col.str('END_MONITORING', 19),
      ],
      records.map(r => [
        r.indexName, r.tableName,
        r.monitoring ? 'YES' : 'NO',
        r.used ? 'YES' : 'NO',
        monitoringStamp(r.startMonitoring),
        monitoringStamp(r.endMonitoring),
      ]),
    );
  },
});
