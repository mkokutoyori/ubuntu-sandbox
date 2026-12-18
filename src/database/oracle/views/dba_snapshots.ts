import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_SNAPSHOTS',
  comment: 'All materialized views',
  query({ catalog }) {
    return queryResult(
      columnsOf([
        ['OWNER', 'str'], ['NAME', 'str'], ['TABLE_NAME', 'str'], ['MASTER_VIEW', 'str'], ['MASTER_OWNER', 'str'], ['MASTER', 'str'],
        ['MASTER_LINK', 'str'], ['CAN_USE_LOG', 'str', 3], ['UPDATABLE', 'str', 3], ['REFRESH_METHOD', 'str', 11],
        ['LAST_REFRESH', 'date'], ['ERROR', 'num'], ['FR_OPERATIONS', 'str', 10], ['CR_OPERATIONS', 'str', 10], ['TYPE', 'str', 8],
        ['NEXT', 'str', 200], ['START_WITH', 'date'], ['REFRESH_GROUP', 'num'], ['UPDATE_TRIG', 'str'], ['UPDATE_LOG', 'str'],
        ['QUERY', 'long'], ['MASTER_ROLLBACK_SEG', 'str'], ['STATUS', 'str', 7], ['REFRESH_MODE', 'str', 8], ['PREBUILT', 'str', 3],
      ]),
      catalog.getMaterializedViews().map(mv => [
        mv.owner, mv.name, mv.name, mv.name, mv.baseTables[0]?.schema ?? null, mv.baseTables[0]?.table ?? null,
        null, 'YES', 'NO', 'PRIMARY KEY',
        mv.lastRefresh, 0, mv.refreshMethod === 'COMPLETE' ? 'REGENERATE' : 'VALID', mv.refreshMethod === 'COMPLETE' ? 'VALID' : 'REGENERATE', mv.refreshMethod,
        null, null, null, null, null,
        mv.queryText, null, mv.buildMode === 'DEFERRED' || mv.staleness === 'UNUSABLE' ? 'INVALID' : 'VALID', mv.refreshMode, 'NO',
      ]),
    );
  },
});
