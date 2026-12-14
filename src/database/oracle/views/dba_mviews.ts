/**
 * DBA_MVIEWS — materialised views, read from the live catalog registry
 * (CREATE MATERIALIZED VIEW registers there; DML on a base table flips
 * STALENESS to NEEDS_COMPILE at COMMIT; DBMS_MVIEW.REFRESH restores FRESH).
 */

import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_MVIEWS',
  comment: 'Materialised views',
  query({ catalog }) {
    return queryResult(
      columnsOf([
        ['OWNER', 'str'], ['MVIEW_NAME', 'str'], ['CONTAINER_NAME', 'str'], ['QUERY', 'str', 4000], ['QUERY_LEN', 'num'],
        ['UPDATABLE', 'str', 1], ['UPDATE_LOG', 'str'], ['MASTER_ROLLBACK_SEG', 'str'], ['MASTER_LINK', 'str'],
        ['REWRITE_ENABLED', 'str', 1], ['REWRITE_CAPABILITY', 'str', 9], ['REFRESH_MODE', 'str', 9], ['REFRESH_METHOD', 'str', 8],
        ['BUILD_MODE', 'str', 9], ['FAST_REFRESHABLE', 'str', 18], ['LAST_REFRESH_TYPE', 'str', 8], ['LAST_REFRESH_DATE', 'date'],
        ['LAST_REFRESH_END_TIME', 'date'], ['STALENESS', 'str', 19], ['AFTER_FAST_REFRESH', 'str', 19],
        ['UNKNOWN_PREBUILT', 'str', 1], ['UNKNOWN_PLSQL_FUNC', 'str', 1], ['UNKNOWN_EXTERNAL_TABLE', 'str', 1],
        ['UNKNOWN_CONSIDER_FRESH', 'str', 1], ['UNKNOWN_IMPORT', 'str', 1], ['UNKNOWN_TRUSTED_FD', 'str', 1],
        ['COMPILE_STATE', 'str', 19], ['USE_NO_INDEX', 'str', 1], ['STALE_SINCE', 'date'], ['NUM_PCT_TABLES', 'num'],
        ['NUM_FRESH_PCT_REGIONS', 'num'], ['NUM_STALE_PCT_REGIONS', 'num'], ['SEGMENT_CREATED', 'str', 3],
        ['EVALUATION_EDITION', 'str'], ['UNUSABLE_BEFORE', 'str'], ['UNUSABLE_BEGINNING', 'str'], ['DEFAULT_COLLATION', 'str', 100],
        ['ON_QUERY_COMPUTATION', 'str', 1], ['AUTO', 'str', 10], ['CONCURRENT_REFRESH_ENABLED', 'str', 1],
      ]),
      catalog.getMaterializedViews().map(mv => [
        mv.owner, mv.name, mv.name, mv.queryText, mv.queryText.length,
        'N', null, null, null,
        mv.rewriteEnabled ? 'Y' : 'N', 'GENERAL', mv.refreshMode, mv.refreshMethod,
        mv.buildMode, 'DIRLOAD_DML', mv.buildMode === 'DEFERRED' ? 'NA' : mv.refreshMethod === 'FAST' ? 'FAST' : 'COMPLETE', mv.lastRefresh,
        mv.lastRefresh, mv.staleness, mv.refreshMethod === 'COMPLETE' || mv.staleness === 'UNUSABLE' ? 'NA' : mv.staleness,
        'N', 'N', 'N', 'N', 'N', 'N',
        mv.staleness === 'NEEDS_COMPILE' ? 'NEEDS_COMPILE' : 'VALID', 'N', null, 0,
        null, null, 'YES',
        null, null, null, 'USING_NLS_COMP',
        'N', 'NO', 'N',
      ]),
    );
  },
});
