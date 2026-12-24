import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { transactionXid } from './v_transaction';

registerView({
  name: 'V$LOCK',
  comment: 'Active locks',
  query({ runtime, instance }) {
    const cols = [
      { name: 'ADDR', dataType: oracleVarchar2(16) },
      { name: 'SID', dataType: oracleNumber(10) },
      { name: 'TYPE', dataType: oracleVarchar2(2) },
      { name: 'ID1', dataType: oracleNumber(20) },
      { name: 'ID2', dataType: oracleNumber(20) },
      { name: 'LMODE', dataType: oracleNumber(10) },
      { name: 'REQUEST', dataType: oracleNumber(10) },
      { name: 'BLOCK', dataType: oracleNumber(10) },
    ];
    const transactionLockIds = (sessionId: string): [number, number] | null => {
      const transaction = [...runtime.transactions.values()].find(t => t.status === 'ACTIVE' && !t.readOnly && t.sessionId === sessionId);
      if (transaction === undefined) return null;
      const xid = transactionXid(transaction.txId);
      return [xid.usn * 65536 + xid.slot, xid.sqn];
    };
    const lmLocks = instance.lockManager.getHeldLocks();
    const blockers = new Set(instance.lockManager.getBlockers().map(b => b.holderSession));
    const rows: (string | number)[][] = lmLocks.length > 0
      ? lmLocks.map(l => {
        const [id1, id2] = l.type === 'TX' ? transactionLockIds(l.request > 0 ? instance.lockManager.holderAwaitedBy(l.sessionId) ?? l.sessionId : l.sessionId) ?? [l.id1, l.id2] : [l.id1, l.id2];
        return [l.sid, l.type, id1, id2, l.lmode, l.request, l.type === 'TX' && l.lmode === 6 && blockers.has(l.sessionId) ? 1 : 0];
      })
      : runtime.locks.map(l => [l.sid, l.type, l.id1, l.id2, l.lmode, l.request, l.block]);
    for (const t of runtime.transactions.values()) {
      if (t.status !== 'ACTIVE' || t.readOnly || (t.usedUrec === 0 && instance.lockManager.rowWait(t.sessionId) !== undefined)) continue;
      const xid = transactionXid(t.txId);
      const hasTx = rows.some(r => r[1] === 'TX' && r[0] === (parseInt(t.sessionId, 10) || 0) && r[4] === 6);
      if (!hasTx) rows.push([parseInt(t.sessionId, 10) || 0, 'TX', xid.usn * 65536 + xid.slot, xid.sqn, 6, 0, blockers.has(t.sessionId) ? 1 : 0]);
    }
    return queryResult(cols, rows.map((r, i) => [`0x${(0x4000 + i).toString(16).toUpperCase()}`, ...r]));
  },
});
