/**
 * DBA_JOBS — legacy DBMS_JOB jobs. None in the simulator.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { col } from './_columns';

registerView({
  name: 'DBA_JOBS',
  comment: 'DBMS_JOB scheduled jobs',
  query() {
    return queryResult(
      [
        col.num('JOB', 22),
        col.str('LOG_USER', 128),
        col.str('PRIV_USER', 128),
        col.str('SCHEMA_USER', 128),
        col.date('LAST_DATE'),
        col.str('LAST_SEC', 8),
        col.date('THIS_DATE'),
        col.str('THIS_SEC', 8),
        col.date('NEXT_DATE'),
        col.str('NEXT_SEC', 8),
        col.num('TOTAL_TIME', 22),
        col.str('BROKEN', 1),
        col.str('INTERVAL', 4000),
        col.num('FAILURES', 22),
        col.str('WHAT', 4000),
        col.str('NLS_ENV', 4000),
        { name: 'MISC_ENV', dataType: { name: 'RAW', baseType: 'RAW', precision: 32, nullable: true } },
        col.num('INSTANCE', 22),
      ],
      []
    );
  },
});
