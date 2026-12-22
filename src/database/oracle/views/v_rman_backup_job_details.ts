import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { displayDuration, displaySize } from '../storage/RmanJobDisplay';
import type { RuntimeRmanStatusRecord } from './OracleRuntimeState';

const INPUT_TYPE_PRECEDENCE = ['DB FULL', 'RECVR AREA', 'DB INCR', 'DATAFILE FULL', 'DATAFILE INCR', 'ARCHIVELOG', 'CONTROLFILE', 'SPFILE'];

function inputTypeOf(commands: readonly RuntimeRmanStatusRecord[]): string | null {
  const types = new Set(commands.map(command => command.objectType));
  return INPUT_TYPE_PRECEDENCE.find(type => types.has(type)) ?? null;
}

function perSecond(bytes: number, seconds: number | null): number | null {
  return seconds === null || seconds === 0 ? null : Math.round(bytes / seconds);
}

registerView({
  name: 'V$RMAN_BACKUP_JOB_DETAILS',
  comment: 'RMAN backup jobs',
  query({ runtime }) {
    const rows = runtime.rmanStatus.filter(row => row.rowType === 'SESSION').flatMap(session => {
      const backups = runtime.rmanStatus.filter(row => row.rowType === 'COMMAND' && row.operation === 'BACKUP'
        && row.session !== null && row.session.recid === session.recid && row.session.stamp === session.stamp);
      if (backups.length === 0) return [];
      const startTime = Math.min(...backups.map(backup => backup.startTime));
      const endTime = backups.some(backup => backup.endTime === null) ? null : Math.max(...backups.map(backup => backup.endTime ?? 0));
      const elapsedSeconds = endTime === null ? null : Math.floor((endTime - startTime) / 1000);
      const inputBytes = backups.reduce((total, backup) => total + backup.inputBytes, 0);
      const outputBytes = backups.reduce((total, backup) => total + backup.outputBytes, 0);
      const autobackups = backups.reduce((total, backup) => total + backup.autobackups, 0);
      const inputPerSecond = perSecond(inputBytes, elapsedSeconds);
      const outputPerSecond = perSecond(outputBytes, elapsedSeconds);
      return [[
        session.recid, session.recid, session.stamp, backups[0].commandId,
        new Date(startTime).toISOString(),
        endTime === null ? null : new Date(endTime).toISOString(),
        inputBytes, outputBytes, null, null, null,
        backups.find(backup => backup.outputDeviceType !== null)?.outputDeviceType ?? null,
        autobackups, 'NO', autobackups > 0 ? 'YES' : 'NO',
        session.status, inputTypeOf(backups),
        backups.some(backup => backup.optimized) ? 'YES' : 'NO',
        elapsedSeconds,
        outputBytes > 0 ? inputBytes / outputBytes : null,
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
