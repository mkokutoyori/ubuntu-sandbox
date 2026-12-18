import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { STATISTICS } from '../statistics/SystemStatistics';
import { listedSessionSids, sessionStatisticValue } from './_statistics';

registerView({
  name: 'V$SESSTAT',
  comment: 'Session statistics',
  query({ catalog, runtime, sessionSid }) {
    return queryResult(
      [col.num('SID'), col.num('STATISTIC#'), col.num('VALUE')],
      listedSessionSids(catalog, sessionSid).flatMap(sid =>
        STATISTICS.map(statistic => [sid, statistic.number, sessionStatisticValue(statistic.name, sid, runtime)])),
    );
  },
});
