import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { MviewLogMeta, OracleCatalog } from '../OracleCatalog';

function subscribersOf(catalog: OracleCatalog, log: MviewLogMeta): { owner: string; id: number; through: string | null }[] {
  return catalog.getMaterializedViews().flatMap((view) => {
    const key = `${view.owner}.${view.name}`;
    const through = log.subscribers.get(key);
    return through === undefined && !log.commitSubscribers.has(key) ? [] : [{ owner: view.owner, id: view.snapshotId, through: through ?? null }];
  });
}

const flag = (holds: boolean): string => (holds ? 'YES' : 'NO');

registerView({
  name: 'DBA_SNAPSHOT_LOGS',
  comment: 'All snapshot logs in the database',
  query({ catalog }) {
    return queryResult(
      [
        col.str('LOG_OWNER', 128), col.str('MASTER', 128), col.str('LOG_TABLE', 128), col.str('LOG_TRIGGER', 128), col.str('ROWIDS', 3), col.str('PRIMARY_KEY', 3),
        col.str('OBJECT_ID', 3), col.str('FILTER_COLUMNS', 3), col.str('SEQUENCE', 3), col.str('INCLUDE_NEW_VALUES', 3), col.date('CURRENT_SNAPSHOTS'), col.num('SNAPSHOT_ID'),
      ],
      catalog.getMviewLogs().flatMap((log) => {
        const described = [
          log.owner, log.master, log.logTable, null, flag(log.withRowid), flag(log.withPrimaryKey), 'NO', flag(log.filterColumns.length > 0), flag(log.withSequence), flag(log.includeNewValues),
        ];
        const subscribers = subscribersOf(catalog, log);
        return subscribers.length === 0 ? [[...described, null, null]] : subscribers.map(({ through, id }) => [...described, through, id]);
      }),
    );
  },
});

registerView({
  name: 'DBA_BASE_TABLE_MVIEWS',
  comment: 'All materialized views with log(s) in the database',
  query({ catalog }) {
    return queryResult(
      [col.str('OWNER', 128), col.str('MASTER', 128), col.date('MVIEW_LAST_REFRESH_TIME'), col.num('MVIEW_ID')],
      catalog.getMviewLogs().flatMap(log => subscribersOf(catalog, log).map(({ through, id }) => [log.owner, log.master, through, id])),
    );
  },
});
