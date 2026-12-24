

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$DATAGUARD_STATUS',
  comment: 'Data Guard runtime status messages',
  query({ instance }) {
    const rows = instance.dataGuardJournal.all().map((message, index) => [
      message.facility, message.severity, message.destId, index + 1, message.errorCode, 'NO', new Date(message.atMs), message.text, 0,
    ]);
    return queryResult(
      [
        col.str('FACILITY', 24),
        col.str('SEVERITY', 13),
        col.num('DEST_ID'),
        col.num('MESSAGE_NUM'),
        col.num('ERROR_CODE'),
        col.str('CALLOUT', 3),
        col.date('TIMESTAMP'),
        col.str('MESSAGE', 256),
        col.num('CON_ID'),
      ],
      rows,
    );
  },
});
