import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import type { ViewContext } from './types';
import { transactionXid } from '../storage/UndoSegments';
import { hostNowMs } from '../time/OracleHostClock';
import type { LockMode } from '../lock/LockManager';

export interface SessionLock {
  readonly sid: number;
  readonly type: string;
  readonly id1: number;
  readonly id2: number;
  readonly lmode: LockMode;
  readonly request: LockMode;
  readonly ctime: number;
  readonly block: number;
}

const EXCLUSIVE: LockMode = 6;

export function sessionLocks({ runtime, instance }: Pick<ViewContext, 'runtime' | 'instance'>): SessionLock[] {
  const now = hostNowMs();
  const secondsSince = (ms: number): number => Math.max(0, Math.floor((now - ms) / 1000));
  const transactionLockIds = (sessionId: string): [number, number] | null => {
    const transaction = [...runtime.transactions.values()].find(t => t.status === 'ACTIVE' && !t.readOnly && t.sessionId === sessionId);
    if (transaction === undefined) return null;
    const xid = transactionXid(transaction.txId);
    return [xid.usn * 65536 + xid.slot, xid.sqn];
  };
  const held = instance.lockManager.getHeldLocks();
  const blockers = new Set(instance.lockManager.getBlockers().map(b => b.holderSession));
  const locks: SessionLock[] = held.length > 0
    ? held.map(l => {
      const [id1, id2] = l.type === 'TX' ? transactionLockIds(l.request > 0 ? instance.lockManager.holderAwaitedBy(l.sessionId) ?? l.sessionId : l.sessionId) ?? [l.id1, l.id2] : [l.id1, l.id2];
      const block = l.type === 'TX' && l.lmode === EXCLUSIVE && blockers.has(l.sessionId) ? 1 : 0;
      return { sid: l.sid, type: l.type, id1, id2, lmode: l.lmode, request: l.request, ctime: secondsSince(l.acquiredAt), block };
    })
    : runtime.locks.map(l => ({ sid: l.sid, type: l.type, id1: l.id1, id2: l.id2, lmode: l.lmode as LockMode, request: l.request as LockMode, ctime: 0, block: l.block }));
  for (const t of runtime.transactions.values()) {
    if (t.status !== 'ACTIVE' || t.readOnly || (t.usedUrec === 0 && instance.lockManager.rowWait(t.sessionId) !== undefined)) continue;
    const sid = parseInt(t.sessionId, 10) || 0;
    if (locks.some(lock => lock.type === 'TX' && lock.sid === sid && lock.lmode === EXCLUSIVE)) continue;
    const xid = transactionXid(t.txId);
    locks.push({
      sid, type: 'TX', id1: xid.usn * 65536 + xid.slot, id2: xid.sqn, lmode: EXCLUSIVE, request: 0, ctime: secondsSince(t.startedAt), block: blockers.has(t.sessionId) ? 1 : 0,
    });
  }
  return locks;
}

registerView({
  name: 'V$LOCK',
  comment: 'Active locks',
  query(context) {
    return queryResult(
      [
        { name: 'ADDR', dataType: oracleVarchar2(16) },
        { name: 'SID', dataType: oracleNumber(10) },
        { name: 'TYPE', dataType: oracleVarchar2(2) },
        { name: 'ID1', dataType: oracleNumber(20) },
        { name: 'ID2', dataType: oracleNumber(20) },
        { name: 'LMODE', dataType: oracleNumber(10) },
        { name: 'REQUEST', dataType: oracleNumber(10) },
        col.num('CTIME'),
        { name: 'BLOCK', dataType: oracleNumber(10) },
      ],
      sessionLocks(context).map((lock, i) => [
        `0x${(0x4000 + i).toString(16).toUpperCase()}`, lock.sid, lock.type, lock.id1, lock.id2, lock.lmode, lock.request, lock.ctime, lock.block,
      ]),
    );
  },
});
