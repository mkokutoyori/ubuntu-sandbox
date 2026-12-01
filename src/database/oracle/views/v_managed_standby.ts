import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$MANAGED_STANDBY',
  comment: 'Log transport and apply processes of the database',
  query({ instance }) {
    const rows: (string | number | null)[][] = [];
    for (const p of instance.getBackgroundProcesses().filter(b => b.name.startsWith('ARC'))) {
      rows.push(['ARCH', String(p.pid), 'CONNECTED', 'ARCH', String(p.pid), String(instance.getDbId()), 'N/A', 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    }
    if (instance.managedRecoveryActive) {
      rows.push(['MRP0', String(instance.getBackgroundProcesses()[0]?.pid ?? 0), 'APPLYING_LOG', 'N/A', 'N/A', 'N/A', 'N/A', 0, 1, instance.appliedSequence + 1, 0, 0, 0, 0, 0, 0]);
    }
    return queryResult(
      [
        col.str('PROCESS', 9),
        col.str('PID', 24),
        col.str('STATUS', 20),
        col.str('CLIENT_PROCESS', 8),
        col.str('CLIENT_PID', 40),
        col.str('CLIENT_DBID', 40),
        col.str('GROUP#', 40),
        col.num('RESETLOG_ID'),
        col.num('THREAD#'),
        col.num('SEQUENCE#'),
        col.num('BLOCK#'),
        col.num('BLOCKS'),
        col.num('DELAY_MINS'),
        col.num('KNOWN_AGENTS'),
        col.num('ACTIVE_AGENTS'),
        col.num('CON_ID'),
      ],
      rows,
    );
  },
});
