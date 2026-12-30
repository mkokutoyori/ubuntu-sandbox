import { columnsOf } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { TEMPORARY_EXTENT_BLOCKS } from '../storage/TemporarySpace';
import { sessionAddr } from './_processAddr';
import { rowsOfView } from './_backupDetails';

const FIRST_TEMPORARY_FILE = 201;

registerView({
  name: 'V$SORT_USAGE',
  comment: 'Temp segment usage per session',
  query(context) {
    const { storage } = context;
    const sessions = new Map(rowsOfView('V$SESSION', context).map((row) => [row.SID, row]));
    return queryResult(
      columnsOf([
        ['USERNAME', 'str', 128], ['USER', 'str', 128], ['SESSION_ADDR', 'raw', 8], ['SESSION_NUM', 'num'], ['SQLADDR', 'raw', 8], ['SQLHASH', 'num'], ['SQL_ID', 'str', 13],
        ['TABLESPACE', 'str', 30], ['CONTENTS', 'str', 9], ['SEGTYPE', 'str', 9], ['SEGFILE#', 'num'], ['SEGBLK#', 'num'], ['EXTENTS', 'num'], ['BLOCKS', 'num'],
        ['SEGRFNO#', 'num'], ['TS#', 'num'], ['CON_ID', 'num'], ['SQL_ID_TEMPSEG', 'str', 13],
      ]),
      storage.temporarySpace.segments().map(({ sid, tablespace, kind, extents, firstExtent }) => {
        const session = sessions.get(sid);
        const username = session?.USERNAME ?? null;
        return [
          username, username, sessionAddr(sid), session?.['SERIAL#'] ?? null, session?.PREV_SQL_ADDR ?? null, session?.PREV_HASH_VALUE ?? null, session?.PREV_SQL_ID ?? null,
          tablespace, 'TEMPORARY', kind, FIRST_TEMPORARY_FILE, (firstExtent + 1) * TEMPORARY_EXTENT_BLOCKS, extents, extents * TEMPORARY_EXTENT_BLOCKS,
          1, storage.getTablespace(tablespace)?.number ?? null, 0, null,
        ];
      }),
    );
  },
});
