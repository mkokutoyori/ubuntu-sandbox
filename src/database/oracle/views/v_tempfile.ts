import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { bytesToBlocks, DEFAULT_BLOCK_SIZE } from './_fileSize';
import { SEEDED_CREATION_SCN, SEEDED_CREATION_TIME } from './_datafileHeader';

registerView({
  name: 'V$TEMPFILE',
  comment: 'Temporary files',
  query({ storage }) {
    return queryResult(
      [
        col.num('FILE#'), col.num('CREATION_CHANGE#'), col.date('CREATION_TIME'), col.num('TS#'), col.num('RFILE#'), col.str('STATUS', 7), col.str('ENABLED', 10),
        col.num('BYTES'), col.num('BLOCKS'), col.num('CREATE_BYTES'), col.num('BLOCK_SIZE'), col.str('NAME', 513),
      ],
      storage.listTempfiles().map(file => {
        const tablespace = storage.getTablespace(file.tablespace);
        const blockSize = tablespace?.blockSize || DEFAULT_BLOCK_SIZE;
        const creation = tablespace?.datafiles.find(datafile => datafile.path === file.path)?.creation;
        const offline = tablespace?.datafiles.find(datafile => datafile.path === file.path)?.offline === true;
        const bytes = offline ? 0 : file.sizeBytes;
        return [
          file.fileNo, creation?.scn ?? SEEDED_CREATION_SCN, creation === undefined ? SEEDED_CREATION_TIME : new Date(creation.timeMs), tablespace?.number ?? 0, 1, offline ? 'OFFLINE' : 'ONLINE', 'READ WRITE',
          bytes, bytesToBlocks(bytes, blockSize), file.sizeBytes, blockSize, file.path,
        ];
      }),
    );
  },
});
