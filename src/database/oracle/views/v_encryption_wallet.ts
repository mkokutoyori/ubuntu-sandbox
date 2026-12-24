import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$ENCRYPTION_WALLET',
  comment: 'Encryption wallet status',
  query({ instance }) {
    const keystore = instance.keystore.status();
    return queryResult(
      [
        col.str('WRL_TYPE', 20),
        col.str('WRL_PARAMETER', 4000),
        col.str('STATUS', 30),
        col.str('WALLET_TYPE', 20),
        col.str('WALLET_ORDER', 9),
        col.str('KEYSTORE_MODE', 8),
        col.str('FULLY_BACKED_UP', 9),
        col.num('CON_ID'),
      ],
      [['FILE', keystore.location === '' ? null : keystore.location, keystore.status, keystore.walletType, 'SINGLE', 'NONE', keystore.fullyBackedUp, 0]],
    );
  },
});
