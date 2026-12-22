/**
 * V$RECOVERY_PROGRESS — progress of the last media recovery of the instance.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$RECOVERY_PROGRESS',
  comment: 'Recovery progress',
  query({ instance }) {
    const recovery = instance.lastMediaRecovery;
    return queryResult(
      [
        col.date('START_TIME'),
        col.str('TYPE', 64),
        col.str('ITEM', 32),
        col.str('UNITS', 32),
        col.num('SOFAR'),
        col.num('TOTAL'),
        col.date('TIMESTAMP'),
        col.str('COMMENTS', 200),
        col.num('CON_ID'),
      ],
      recovery === null ? [] : [[recovery.startedAt, 'Media Recovery', 'Recovery ID', 'RCVID', 0, 0, null, 'RCVID: ', 0]],
    );
  },
});
