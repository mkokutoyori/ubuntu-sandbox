import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const BYTES_PER_MEGABYTE = 1024 * 1024;

registerView({
  name: 'V$RMAN_STATUS',
  comment: 'Finished and on-going RMAN jobs',
  query({ runtime }) {
    return queryResult(
      [
        col.num('SID'),
        col.num('RECID'),
        col.num('STAMP'),
        col.num('PARENT_RECID'),
        col.num('PARENT_STAMP'),
        col.num('SESSION_RECID'),
        col.num('SESSION_STAMP'),
        col.num('ROW_LEVEL'),
        col.str('ROW_TYPE', 19),
        col.str('COMMAND_ID', 33),
        col.str('OPERATION', 33),
        col.str('STATUS', 23),
        col.num('MBYTES_PROCESSED'),
        col.date('START_TIME'),
        col.date('END_TIME'),
        col.num('INPUT_BYTES'),
        col.num('OUTPUT_BYTES'),
        col.str('OPTIMIZED', 3),
        col.str('OBJECT_TYPE', 13),
        col.str('OUTPUT_DEVICE_TYPE', 17),
        col.str('OSB_ALLOCATED', 3),
      ],
      runtime.rmanStatus.map(row => [
        row.rmanSid, row.recid, row.stamp,
        row.parent?.recid ?? null, row.parent?.stamp ?? null,
        row.session?.recid ?? null, row.session?.stamp ?? null,
        row.rowLevel, row.rowType, row.commandId, row.operation, row.status,
        row.inputBytes > 0 ? Math.round(row.inputBytes / BYTES_PER_MEGABYTE) : null,
        new Date(row.startTime).toISOString(),
        row.endTime === null ? null : new Date(row.endTime).toISOString(),
        row.inputBytes, row.outputBytes,
        row.optimized ? 'YES' : 'NO',
        row.objectType, row.outputDeviceType, 'NO',
      ]),
    );
  },
});
