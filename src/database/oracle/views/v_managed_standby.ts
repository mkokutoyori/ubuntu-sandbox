import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$MANAGED_STANDBY',
  comment: 'Log transport and apply processes of the database',
  query({ instance, runtime }) {
    const rows: (string | number | null)[][] = [];
    for (const p of instance.getBackgroundProcesses().filter(b => b.name.startsWith('ARC'))) {
      rows.push(['ARCH', String(p.pid), 'CONNECTED', 'ARCH', String(p.pid), String(instance.getDbId()), 'N/A', 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    }
    const process = (name: string, status: string, client: string, thread: number, sequence: number): void => {
      rows.push([name, String(instance.getBackgroundProcesses()[0]?.pid ?? 0), status, client, 'N/A', 'N/A', 'N/A', 0, thread, sequence, 0, 0, 0, 0, 0, 0]);
    };
    if (instance.state !== 'SHUTDOWN') for (let index = 0; index < 2; index++) process('DGRD', 'ALLOCATED', 'N/A', 0, 0);
    if (instance.isOpen && instance.databaseRole === 'PRIMARY') {
      const reached = instance.standbyDestinations().filter(({ destId }) => instance.getTransportState(destId)?.status === 'VALID');
      reached.forEach(() => process('LNS', 'WRITING', 'LNS', 1, instance.getRedoLogGroups().find((group) => group.status === 'CURRENT')?.sequence ?? 0));
    }
    const received = runtime.archivedLogs.filter((log) => log.registrar === 'RFS').at(-1);
    if (received !== undefined && instance.state !== 'SHUTDOWN' && instance.databaseRole === 'PHYSICAL STANDBY') {
      process('RFS', 'IDLE', 'Archival', 1, 0);
      process('RFS', 'IDLE', 'LGWR', 1, received.sequence + 1);
    }
    if (instance.managedRecoveryActive) {
      rows.push(['MRP0', String(instance.getBackgroundProcesses()[0]?.pid ?? 0), instance.archiveGap() === null ? 'WAIT_FOR_LOG' : 'WAIT_FOR_GAP', 'N/A', 'N/A', 'N/A', 'N/A', 0, 1, instance.appliedSequence + 1, 0, 0, 0, 0, 0, 0]);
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
