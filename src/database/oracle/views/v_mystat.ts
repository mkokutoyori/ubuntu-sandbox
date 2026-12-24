import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { STATISTICS } from '../statistics/SystemStatistics';
import { sessionStatisticValue } from './_statistics';

registerView({
  name: 'V$MYSTAT',
  comment: 'Per-session statistics (current session)',
  query({ runtime, currentUser, sessionSid }) {
    const me = [...runtime.sessions.values()].find(s => s.schema === currentUser.toUpperCase());
    const sid = sessionSid ?? me?.sid ?? 1;
    return queryResult(
      [col.num('SID'), col.num('STATISTIC#'), col.num('VALUE')],
      STATISTICS.map(statistic => [sid, statistic.number, sessionStatisticValue(statistic.name, sid, runtime)]),
    );
  },
});
