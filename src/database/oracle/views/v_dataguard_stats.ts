import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { hostNowDate } from '../time/OracleHostClock';

registerView({
  name: 'V$DATAGUARD_STATS',
  comment: 'Data Guard lag and apply statistics',
  query({ instance, runtime }) {
    const rows: (string | number)[][] = [];
    const pad = (n: number) => String(n).padStart(2, '0');
    const now = hostNowDate();
    const computed = `${pad(now.getUTCMonth() + 1)}/${pad(now.getUTCDate())}/${now.getUTCFullYear()} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`;
    const dbid = instance.getDbId();
    const lag = (n: number) => `+00 ${String(Math.floor(n / 3600)).padStart(2, '0')}:${String(Math.floor((n % 3600) / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    const recu = runtime.archivedLogs[runtime.archivedLogs.length - 1]?.sequence ?? 0;
    const retard = Math.max(0, recu - instance.appliedSequence);
    if (instance.managedRecoveryActive || instance.appliedSequence > 0) {
      rows.push([dbid, instance.config.sid.toUpperCase(), 'apply lag', lag(retard), 'day(2) to second(0) interval', computed, computed, 0]);
      rows.push([dbid, instance.config.sid.toUpperCase(), 'apply finish time', lag(retard), 'day(2) to second(0) interval', computed, computed, 0]);
    }
    for (const s of instance.dataGuard.getStandbys()) {
      rows.push([dbid, s.dbUniqueName, 'apply lag', lag(s.applyLagSeconds), 'day(2) to second(0) interval', computed, computed, 0]);
      rows.push([dbid, s.dbUniqueName, 'transport lag', lag(s.transportLagSeconds), 'day(2) to second(0) interval', computed, computed, 0]);
      rows.push([dbid, s.dbUniqueName, 'estimated startup time', String(s.estimatedFailoverTimeSeconds), 'seconds', computed, computed, 0]);
    }
    return queryResult(
      [
        col.num('SOURCE_DBID'),
        col.str('SOURCE_DB_UNIQUE_NAME', 32),
        col.str('NAME', 32),
        col.str('VALUE', 64),
        col.str('UNIT', 30),
        col.str('TIME_COMPUTED', 30),
        col.str('DATUM_TIME', 30),
        col.num('CON_ID'),
      ],
      rows,
    );
  },
});
