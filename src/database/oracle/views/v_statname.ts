import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { CLUSTER_STATISTICS, STATISTICS, type StatisticDefinition } from '../statistics/SystemStatistics';

registerView({
  name: 'V$STATNAME',
  comment: 'Names and classes of system statistics',
  query() {
    return queryResult(
      [col.num('STATISTIC#'), col.str('NAME', 64), col.num('CLASS'), col.num('STAT_ID'), col.str('DISPLAY_NAME', 64)],
      ([...STATISTICS, ...CLUSTER_STATISTICS] as StatisticDefinition[])
        .sort((left, right) => left.number - right.number)
        .map(statistic => [statistic.number, statistic.name, statistic.statisticClass, statistic.id, statistic.displayName ?? statistic.name]),
    );
  },
});
