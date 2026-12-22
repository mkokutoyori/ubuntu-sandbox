import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { datafileHeaders } from './_datafileHeader';

registerView({
  name: 'V$RECOVER_FILE',
  comment: 'Files needing recovery',
  query({ storage, instance }) {
    return queryResult(
      [
        col.num('FILE#'),
        col.str('ONLINE', 7),
        col.str('ONLINE_STATUS', 7),
        col.str('ERROR', 18),
        col.num('CHANGE#'),
        col.date('TIME'),
      ],
      datafileHeaders(storage, instance)
        .filter((header) => header.missing || header.needsRecovery || header.offlineNormal)
        .map((header) => {
          const status = header.offline ? 'OFFLINE' : 'ONLINE';
          if (header.missing || header.offlineNormal) return [header.fileNo, status, status, header.missing ? 'FILE NOT FOUND' : 'OFFLINE NORMAL', 0, null];
          return [header.fileNo, status, status, null, header.checkpoint.scn, header.checkpoint.time];
        }),
    );
  },
});
