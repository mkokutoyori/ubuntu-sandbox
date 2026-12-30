import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'DBA_HIST_WR_CONTROL',
  comment: 'AWR retention configuration',
  query({ instance }) {
    const { intervalMinutes, retentionMinutes, topnSql } = instance.awrManager.getSettings();
    const interval = (minutes: number): string => `+${Math.floor(minutes / 1440)} ${Math.floor(minutes / 60) % 24}:${minutes % 60}:0`;
    return queryResult(
      [col.num('DBID'), col.str('SNAP_INTERVAL', 24), col.str('RETENTION', 24), col.str('TOPNSQL', 24)],
      [[instance.getDbId(), interval(intervalMinutes), interval(retentionMinutes), topnSql === null ? 'DEFAULT' : String(topnSql)]],
    );
  },
});
