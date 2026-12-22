import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { displayDuration, displaySize } from '../storage/RmanJobDisplay';
import type { RuntimeRmanStatusRecord } from './OracleRuntimeState';
import { RMAN_AUTOBACKUP_OPERATION, type RmanStatusKey } from '../events';

const INPUT_TYPE_PRECEDENCE = ['DB FULL', 'RECVR AREA', 'DB INCR', 'DATAFILE FULL', 'DATAFILE INCR', 'ARCHIVELOG', 'CONTROLFILE', 'SPFILE'];

function inputTypeOf(commands: readonly RuntimeRmanStatusRecord[]): string | null {
  const types = new Set(commands.map(command => command.objectType));
  return INPUT_TYPE_PRECEDENCE.find(type => types.has(type)) ?? null;
}

const BACKUP_OPERATIONS: ReadonlySet<string> = new Set(['BACKUP', 'BACKUP VALIDATE']);

const sameRow = (a: RmanStatusKey | null, b: RmanStatusKey): boolean => a !== null && a.recid === b.recid && a.stamp === b.stamp;

function perSecond(bytes: number, seconds: number | null): number | null {
  return seconds === null || seconds === 0 ? null : Math.round(bytes / seconds);
}

registerView({
  name: 'V$RMAN_BACKUP_JOB_DETAILS',
  comment: 'RMAN backup jobs',
  query({ runtime }) {
    const rows = runtime.rmanStatus.filter(row => row.rowType === 'SESSION').flatMap(session => {
      const backups = runtime.rmanStatus.filter(row => row.rowType === 'COMMAND' && BACKUP_OPERATIONS.has(row.operation) && sameRow(row.session, session));
      if (backups.length === 0) return [];
      const autobackups = runtime.rmanStatus.filter(row => row.operation === RMAN_AUTOBACKUP_OPERATION && row.rowType === 'RECURSIVE OPERATION'
        && backups.some(backup => sameRow(row.parent, backup))).length;
      const startTime = Math.min(...backups.map(backup => backup.startTime));
      const endTime = backups.some(backup => backup.endTime === null) ? null : Math.max(...backups.map(backup => backup.endTime ?? 0));
      const elapsedSeconds = endTime === null ? null : Math.floor((endTime - startTime) / 1000);
      const inputBytes = backups.reduce((total, backup) => total + backup.inputBytes, 0);
      const outputBytes = backups.reduce((total, backup) => total + backup.outputBytes, 0);
      const inputPerSecond = perSecond(inputBytes, elapsedSeconds);
      const outputPerSecond = perSecond(outputBytes, elapsedSeconds);
      return [[
        session.recid, session.recid, session.stamp, backups[0].commandId,
        new Date(startTime).toISOString(),
        endTime === null ? null : new Date(endTime).toISOString(),
        inputBytes, outputBytes, null, null, null,
        backups.find(backup => backup.outputDeviceType !== null)?.outputDeviceType ?? null,
        autobackups, 'NO', autobackups > 0 ? 'YES' : 'NO',
        backups.some(backup => backup.status === 'FAILED') ? 'FAILED' : session.status, inputTypeOf(backups),
        backups.some(backup => backup.optimized) ? 'YES' : 'NO',
        elapsedSeconds,
        outputBytes > 0 ? Math.max(1, inputBytes / outputBytes) : 1,
        inputPerSecond, outputPerSecond,
        displaySize(inputBytes), displaySize(outputBytes),
        inputPerSecond === null ? null : displaySize(inputPerSecond),
        outputPerSecond === null ? null : displaySize(outputPerSecond),
        elapsedSeconds === null ? null : displayDuration(elapsedSeconds * 1000),
      ]];
    });
    return queryResult(
      [
        col.num('SESSION_KEY'),
        col.num('SESSION_RECID'),
        col.num('SESSION_STAMP'),
        col.str('COMMAND_ID', 33),
        col.date('START_TIME'),
        col.date('END_TIME'),
        col.num('INPUT_BYTES'),
        col.num('OUTPUT_BYTES'),
        col.num('STATUS_WEIGHT'),
        col.num('OPTIMIZED_WEIGHT'),
        col.num('OBJECT_TYPE_WEIGHT'),
        col.str('OUTPUT_DEVICE_TYPE', 17),
        col.num('AUTOBACKUP_COUNT'),
        col.str('BACKED_BY_OSB', 3),
        col.str('AUTOBACKUP_DONE', 3),
        col.str('STATUS', 23),
        col.str('INPUT_TYPE', 13),
        col.str('OPTIMIZED', 3),
        col.num('ELAPSED_SECONDS'),
        col.num('COMPRESSION_RATIO'),
        col.num('INPUT_BYTES_PER_SEC'),
        col.num('OUTPUT_BYTES_PER_SEC'),
        col.str('INPUT_BYTES_DISPLAY', 4000),
        col.str('OUTPUT_BYTES_DISPLAY', 4000),
        col.str('INPUT_BYTES_PER_SEC_DISPLAY', 4000),
        col.str('OUTPUT_BYTES_PER_SEC_DISPLAY', 4000),
        col.str('TIME_TAKEN_DISPLAY', 4000),
      ],
      rows,
    );
  },
});
