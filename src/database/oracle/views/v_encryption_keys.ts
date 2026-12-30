import { queryResult } from '../../engine/executor/ResultSet';
import { hostTimestampTzText } from '../time/OracleHostClock';
import { col } from './_columns';
import { registerView } from './registry';

const NO_PDB_GUID = '0'.repeat(32);
const INSTANCE_SERIAL = 4294967295;

registerView({
  name: 'V$ENCRYPTION_KEYS',
  comment: 'TDE master keys',
  query({ instance, catalog }) {
    const origin = [instance.databaseName, instance.getDbId(), instance.config.sid, 1, INSTANCE_SERIAL, null, 0, 0, NO_PDB_GUID];
    const idOf = (user: string): number => catalog.getAllUsers().find(({ username }) => username === user)?.userId ?? 0;
    const stamp = (atMs: number): string => hostTimestampTzText(instance.hostClock(), atMs);
    const placed = (role: 'CREATOR' | 'ACTIVATING') => [
      col.str(`${role}_DBNAME`, 128), col.num(`${role}_DBID`), col.str(`${role}_INSTANCE_NAME`, 30), col.num(`${role}_INSTANCE_NUMBER`), col.num(`${role}_INSTANCE_SERIAL`),
      col.str(`${role}_PDBNAME`, 128), col.num(`${role}_PDBID`), col.num(`${role}_PDBUID`), col.raw(`${role}_PDBGUID`, 16),
    ];
    return queryResult(
      [
        col.str('KEY_ID', 78), col.str('TAG', 4000), col.tstz('CREATION_TIME'), col.tstz('ACTIVATION_TIME'),
        col.str('CREATOR', 128), col.num('CREATOR_ID'), col.str('USER', 128), col.num('USER_ID'),
        col.str('KEY_USE', 10), col.str('KEYSTORE_TYPE', 17), col.str('ORIGIN', 41), col.str('BACKED_UP', 9),
        ...placed('CREATOR'), ...placed('ACTIVATING'), col.num('CON_ID'),
      ],
      instance.keystore.masterKeys().map((key) => [
        key.keyId, key.tag, stamp(key.createdAt), stamp(key.activatedAt), key.creator, idOf(key.creator), key.creator, idOf(key.creator),
        'TDE', 'SOFTWARE KEYSTORE', 'LOCAL', key.backedUp ? 'YES' : 'NO', ...origin, ...origin, 0,
      ]),
    );
  },
});
