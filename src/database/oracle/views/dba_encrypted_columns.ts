import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { columnAlgorithmLabel } from '../security/TdeCipher';
import { registerView } from './registry';

registerView({
  name: 'DBA_ENCRYPTED_COLUMNS',
  comment: 'Encrypted columns',
  query({ storage }) {
    return queryResult(
      [
        col.str('OWNER', 128),
        col.str('TABLE_NAME', 128),
        col.str('COLUMN_NAME', 128),
        col.str('ENCRYPTION_ALG', 29),
        col.str('SALT', 3),
        col.str('INTEGRITY_ALG', 12),
      ],
      storage.encryptedTables().flatMap((meta) => meta.columns.flatMap(({ name, encryption }) => (encryption === undefined ? [] : [
        [meta.schema, meta.name, name, columnAlgorithmLabel(encryption.algorithm), encryption.salt ? 'YES' : 'NO', encryption.integrity],
      ]))),
    );
  },
});
