/**
 * V$LOG_HISTORY — historical online redo log sequences.
 *
 * Each `oracle.archive-log.created` event surfaces here as a row, since
 * a switched-out group becomes a piece of redo history.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$LOG_HISTORY',
  comment: 'Online redo log history',
  query({ instance, runtime }) {
    return queryResult(
      [
        col.num('RECID'),
        col.num('STAMP'),
        col.num('THREAD#'),
        col.num('SEQUENCE#'),
        col.date('FIRST_TIME'),
        col.num('FIRST_CHANGE#'),
        col.num('NEXT_CHANGE#'),
        col.str('ARCHIVED', 3),
        col.num('RESETLOGS_CHANGE#'),
        col.date('RESETLOGS_TIME'),
      ],
      runtime.archivedLogs.map((l) => {
        const incarnation = instance.incarnationOfResetlogsId(l.resetlogsId);
        return [
          l.recid, instance.stampAt(l.nextTime), l.thread, l.sequence,
          new Date(l.firstTime).toISOString(),
          l.firstScn, l.nextScn,
          'YES', incarnation.resetScn, incarnation.resetTime,
        ];
      })
    );
  },
});
