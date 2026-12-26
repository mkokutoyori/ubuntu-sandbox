import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { rawTransactionId } from '../flashback/VersionsClause';
import { registerView } from './registry';

registerView({
  name: 'DBA_PRIVATE_TEMP_TABLES',
  comment: 'Description of all private temporary tables in the database',
  query({ storage, catalog, runtime }) {
    const sessions = catalog.getSecurityEngine()?.sessions.getAllSessions() ?? [];
    const transactions = [...runtime.transactions.values()].filter(transaction => transaction.status === 'ACTIVE');
    return queryResult(
      [
        col.num('SID'), col.num('SERIAL#'), col.num('INST_ID'), col.str('OWNER', 128), col.str('TABLE_NAME', 128), col.str('TABLESPACE_NAME', 128), col.str('DURATION', 128),
        col.num('NUM_ROWS'), col.num('BLOCKS'), col.num('AVG_ROW_LEN'), col.date('LAST_ANALYZED'), col.str('TXN_ID', 8), col.num('SAVE_POINT_NUM'),
      ],
      storage.privateTablesOfSessions().map(({ sid, meta }) => {
        const transaction = transactions.find(candidate => candidate.sessionId === String(sid));
        return [
          sid, sessions.find(session => session.sid === sid)?.serial ?? null, 1, meta.schema, meta.name, meta.tablespace ?? 'TEMP',
          meta.privateDefinition === 'DROP' ? 'TRANSACTION' : 'SESSION', 0, 0, 0, null, transaction === undefined ? null : rawTransactionId(transaction.txId), 0,
        ];
      }),
    );
  },
});
