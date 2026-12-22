import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { parseSize } from './_fileSize';
import { datafileHeaders } from './_datafileHeader';

const SEED_TIME = new Date('2026-01-01T00:00:00Z');

registerView({
  name: 'V$DATAFILE_HEADER',
  comment: 'Datafile header status',
  query({ storage, instance }) {
    return queryResult(
      [
        col.num('FILE#'),
        col.str('STATUS', 7),
        col.str('ERROR', 18),
        col.str('RECOVER', 3),
        col.str('FUZZY', 3),
        col.num('CREATION_CHANGE#'),
        col.date('CREATION_TIME'),
        col.str('TABLESPACE_NAME', 30),
        col.num('CHECKPOINT_CHANGE#'),
        col.date('CHECKPOINT_TIME'),
        col.num('CHECKPOINT_COUNT'),
        col.num('BYTES'),
        col.num('BLOCKS'),
        col.str('NAME', 513),
      ],
      datafileHeaders(storage, instance).map((header) => {
        const status = header.offline ? 'OFFLINE' : 'ONLINE';
        if (header.missing || header.offlineNormal) return [header.fileNo, status, header.missing ? 'FILE NOT FOUND' : 'OFFLINE NORMAL', null, null, 0, null, null, 0, null, 0, 0, 0, null];
        const bytes = parseSize(header.size);
        return [
          header.fileNo, status, null, header.needsRecovery ? 'YES' : 'NO', instance.state === 'OPEN' && !header.offline ? 'YES' : 'NO',
          100, SEED_TIME, header.tablespace.name, header.checkpoint.scn, header.checkpoint.time, 1,
          bytes, Math.floor(bytes / (header.tablespace.blockSize || 8192)), header.path,
        ];
      }),
    );
  },
});
