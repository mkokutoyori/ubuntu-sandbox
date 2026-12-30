import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const SNAP_LEVEL = { BASIC: 0, TYPICAL: 1, ALL: 2 } as const;

registerView({
  name: 'DBA_HIST_SNAPSHOT',
  comment: 'AWR snapshots',
  query({ instance }) {
    return queryResult(
      [
        col.num('SNAP_ID'), col.num('DBID'), col.num('INSTANCE_NUMBER'), col.date('STARTUP_TIME'), col.date('BEGIN_INTERVAL_TIME'), col.date('END_INTERVAL_TIME'),
        col.str('FLUSH_ELAPSED', 30), col.num('SNAP_LEVEL'), col.num('ERROR_COUNT'), col.num('SNAP_FLAG'),
      ],
      instance.awrManager.getSnapshots().map(snapshot => [
        snapshot.snapId, instance.getDbId(), snapshot.instanceNumber, snapshot.startupTime.toISOString(), snapshot.beginInterval.toISOString(), snapshot.endInterval.toISOString(),
        '+0 0:0:0.1', SNAP_LEVEL[snapshot.snapLevel], 0, snapshot.manual ? 1 : 0,
      ]),
    );
  },
});
