import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { getClusterForDevice } from '../rac/RacClusterRegistry';
import { CLUSTER_STATISTICS, STATISTICS } from '../statistics/SystemStatistics';
import { systemStatisticValue } from './_statistics';

registerView({
  name: 'V$SYSSTAT',
  comment: 'System statistics',
  query({ instance, catalog, runtime }) {
    const cluster = getClusterForDevice(instance.getDeviceId());
    const clusterValues: Record<(typeof CLUSTER_STATISTICS)[number]['name'], number> = {
      'gc cr blocks received': cluster?.gcCrBlocksReceived ?? 0,
      'gc current blocks received': cluster?.gcCurrentBlocksReceived ?? 0,
    };
    const rows = [
      ...STATISTICS.map(statistic => ({ statistic, value: systemStatisticValue(statistic.name, catalog, instance, runtime) })),
      ...CLUSTER_STATISTICS.map(statistic => ({ statistic, value: clusterValues[statistic.name] })),
    ].sort((left, right) => left.statistic.number - right.statistic.number);
    return queryResult(
      [col.num('STATISTIC#'), col.str('NAME', 64), col.num('CLASS'), col.num('VALUE'), col.num('STAT_ID')],
      rows.map(({ statistic, value }) => [statistic.number, statistic.name, statistic.statisticClass, value, statistic.id]),
    );
  },
});
