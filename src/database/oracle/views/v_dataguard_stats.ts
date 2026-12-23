import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { hostNowDate } from '../time/OracleHostClock';

registerView({
  name: 'V$DATAGUARD_STATS',
  comment: 'Data Guard lag and apply statistics',
  query({ instance, runtime }) {
    const rows: (string | number | null)[][] = [];
    const pad = (n: number) => String(n).padStart(2, '0');
    const now = hostNowDate();
    const computed = `${pad(now.getUTCMonth() + 1)}/${pad(now.getUTCDate())}/${now.getUTCFullYear()} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`;
    const dbid = instance.getDbId();
    const lag = (n: number) => `+00 ${String(Math.floor(n / 3600)).padStart(2, '0')}:${String(Math.floor((n % 3600) / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    if (instance.databaseRole === 'PHYSICAL STANDBY') {
      const received = runtime.archivedLogs.filter((log) => log.registrar === 'RFS');
      const behind = received.find((log) => !instance.logIsApplied(log));
      const applying = instance.managedRecoveryActive || instance.appliedSequence > 0;
      const applyLag = !applying ? null : lag(behind === undefined ? 0 : Math.max(1, Math.floor((now.getTime() - behind.firstTime) / 1000)));
      const source = instance.dbUniqueName;
      const daysToSeconds = 'day(2) to second(0) interval';
      rows.push(
        [dbid, source, 'transport lag', received.length === 0 ? null : lag(0), daysToSeconds, computed, computed, 0],
        [dbid, source, 'apply lag', applyLag, daysToSeconds, computed, computed, 0],
        [dbid, source, 'apply finish time', null, 'day(2) to second(3) interval', computed, null, 0],
        [dbid, source, 'estimated startup time', '6', 'second', computed, null, 0],
      );
    }
    if (instance.databaseRole === 'PRIMARY') for (const s of instance.dataGuard.getStandbys()) {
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
