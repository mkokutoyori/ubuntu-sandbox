/**
 * DBA_MVIEW_LOGS — materialised view logs, read from the live registry.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_MVIEW_LOGS',
  comment: 'Materialised view logs',
  query({ catalog }) {
    return queryResult(
      [
        col.str('LOG_OWNER', 128),
        col.str('MASTER', 128),
        col.str('LOG_TABLE', 128),
        col.str('LOG_TRIGGER', 128),
        col.str('ROWIDS', 3),
        col.str('PRIMARY_KEY', 3),
        col.str('OBJECT_ID', 3),
        col.str('FILTER_COLUMNS', 3),
        col.str('SEQUENCE', 3),
        col.str('INCLUDE_NEW_VALUES', 3),
        col.str('PURGE_ASYNCHRONOUS', 3),
        col.str('PURGE_DEFERRED', 3),
        col.date('PURGE_START'),
        col.str('PURGE_INTERVAL', 200),
        col.date('LAST_PURGE_DATE'),
        col.num('LAST_PURGE_STATUS', 22),
        col.num('NUM_ROWS_PURGED', 22),
        col.str('COMMIT_SCN_BASED', 3),
        col.str('STAGING_LOG', 3),
        col.str('AUTO', 6),
      ],
      catalog.getMviewLogs().map(l => [
        l.owner, l.master, l.logTable, null,
        l.withRowid ? 'YES' : 'NO',
        l.withPrimaryKey ? 'YES' : 'NO',
        'NO',
        l.filterColumns.length > 0 ? 'YES' : 'NO',
        l.withSequence ? 'YES' : 'NO',
        l.includeNewValues ? 'YES' : 'NO',
        l.purge.mode === 'ASYNCHRONOUS' ? 'YES' : 'NO', l.purge.mode === 'DEFERRED' ? 'YES' : 'NO',
        l.purge.start, l.purge.interval, l.purge.lastPurge.at, 0, l.purge.lastPurge.rows,
        l.commitScnBased ? 'YES' : 'NO', 'NO', 'NO',
      ]),
    );
  },
});
