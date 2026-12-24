import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_HIST_SYSSTAT',
  comment: 'Historical SYSSTAT values',
  query({ instance }) {
    return queryResult(
      [col.num('SNAP_ID'), col.num('DBID'), col.num('INSTANCE_NUMBER'), col.num('STAT_ID'), col.str('STAT_NAME', 64), col.num('VALUE')],
      instance.awrManager.getSnapshots().flatMap(snapshot =>
        snapshot.sysStats.map(statistic => [snapshot.snapId, instance.getDbId(), snapshot.instanceNumber, statistic.statId, statistic.statName, statistic.value])),
    );
  },
});
