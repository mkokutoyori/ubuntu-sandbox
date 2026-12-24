import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { LOCK_MODE_NAMES, type HeldLock } from '../lock/LockManager';

function lockShown(awaited: HeldLock | undefined): [string, string, string] {
  if (awaited?.type === 'TX') return ['Transaction', LOCK_MODE_NAMES[6], LOCK_MODE_NAMES[6]];
  return ['DML', LOCK_MODE_NAMES[3], LOCK_MODE_NAMES[awaited?.request ?? 6]];
}

registerView({
  name: 'DBA_WAITERS',
  comment: 'Sessions waiting on a lock held by another session',
  query({ instance }) {
    return queryResult(
      [
        col.num('WAITING_SESSION'),
        col.num('HOLDING_SESSION'),
        col.str('LOCK_TYPE', 26),
        col.str('MODE_HELD', 40),
        col.str('MODE_REQUESTED', 40),
        col.num('LOCK_ID1'),
        col.num('LOCK_ID2'),
      ],
      instance.lockManager.getBlockers().map(b => [
        b.waiterSid, b.holderSid, ...lockShown(instance.lockManager.getHeldLocks().find(l => l.sessionId === b.waiterSession && l.request > 0)), 0, 0,
      ]),
    );
  },
});
