import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { masterKeyIdentifier } from '../security/TdeKeystore';
import { registerView } from './registry';

const ENCRYPTED_KEY_DIGITS = 64;

registerView({
  name: 'V$ENCRYPTED_TABLESPACES',
  comment: 'TDE-encrypted tablespaces',
  query({ storage }) {
    return queryResult(
      [
        col.num('TS#'),
        col.str('ENCRYPTIONALG', 7),
        col.str('ENCRYPTEDTS', 3),
        col.raw('ENCRYPTEDKEY', 32),
        col.raw('MASTERKEYID', 16),
        col.num('BLOCKS_ENCRYPTED'),
        col.num('BLOCKS_DECRYPTED'),
        col.num('KEY_VERSION'),
        col.str('STATUS', 10),
        col.num('CON_ID'),
      ],
      storage.getAllTablespaces().flatMap((ts) => (ts.encryption === undefined ? [] : [[
        ts.number, ts.encryption.key.algorithm, 'YES', ts.encryption.key.wrapped.padEnd(ENCRYPTED_KEY_DIGITS, '0'), masterKeyIdentifier(ts.encryption.key.masterKeyId),
        ts.encryption.blocksEncrypted, 0, ts.encryption.keyVersion, 'NORMAL', 0,
      ]])),
    );
  },
});
