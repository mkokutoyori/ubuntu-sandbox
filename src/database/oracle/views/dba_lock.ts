import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { ViewContext } from './types';
import { sessionLocks } from './v_lock';
import { LOCK_MODE_NAMES } from '../lock/LockManager';

const LOCK_TYPE_NAMES: Readonly<Record<string, string>> = {
  MR: 'Media Recovery', RT: 'Redo Thread', UN: 'User Name', TX: 'Transaction', TM: 'DML', UL: 'PL/SQL User Lock', DX: 'Distributed Xaction',
  CF: 'Control File', IS: 'Instance State', FS: 'File Set', IR: 'Instance Recovery', ST: 'Disk Space Transaction', TS: 'Temp Segment',
  IV: 'Library Cache Invalidation', LS: 'Log Start or Switch', RW: 'Row Wait', SQ: 'Sequence Number', TE: 'Extend Table', TT: 'Temp Table',
};

function describeLocks(context: ViewContext) {
  return queryResult(
    [
      col.num('SESSION_ID'), col.str('LOCK_TYPE', 26), col.str('MODE_HELD', 40), col.str('MODE_REQUESTED', 40), col.str('LOCK_ID1', 40), col.str('LOCK_ID2', 40),
      col.num('LAST_CONVERT'), col.str('BLOCKING_OTHERS', 40), col.num('CON_ID'),
    ],
    sessionLocks(context).map(lock => [
      lock.sid, LOCK_TYPE_NAMES[lock.type] ?? lock.type, LOCK_MODE_NAMES[lock.lmode], LOCK_MODE_NAMES[lock.request], String(lock.id1), String(lock.id2),
      lock.ctime, lock.block === 1 ? 'Blocking' : 'Not Blocking', 0,
    ]),
  );
}

for (const name of ['DBA_LOCK', 'DBA_LOCKS']) registerView({ name, comment: 'Locks held or requested by the sessions', query: describeLocks });
