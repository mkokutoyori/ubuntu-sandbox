import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$RMAN_OUTPUT',
  comment: 'Messages reported by RMAN',
  query({ runtime }) {
    return queryResult(
      [
        col.num('SID'),
        col.num('RECID'),
        col.num('STAMP'),
        col.num('SESSION_RECID'),
        col.num('SESSION_STAMP'),
        col.str('OUTPUT', 130),
        col.num('RMAN_STATUS_RECID'),
        col.num('RMAN_STATUS_STAMP'),
        col.num('SESSION_KEY'),
      ],
      runtime.rmanOutput.map(line => [
        line.rmanSid, line.recid, line.stamp,
        line.session.recid, line.session.stamp,
        line.output === '' ? null : line.output,
        line.owner.recid, line.owner.stamp,
        line.session.recid,
      ]),
    );
  },
});
