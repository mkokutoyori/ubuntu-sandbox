import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { bytesToBlocks, DEFAULT_BLOCK_SIZE } from './_fileSize';
import { SEEDED_CREATION_SCN, SEEDED_CREATION_TIME } from './_datafileHeader';

registerView({
  name: 'V$TEMPFILE',
  comment: 'Temporary files',
  query({ storage }) {
    const tablespaces = storage.getAllTablespaces();
    return queryResult(
      [
        col.num('FILE#'), col.num('CREATION_CHANGE#'), col.date('CREATION_TIME'), col.num('TS#'), col.num('RFILE#'), col.str('STATUS', 7), col.str('ENABLED', 10),
        col.num('BYTES'), col.num('BLOCKS'), col.num('CREATE_BYTES'), col.num('BLOCK_SIZE'), col.str('NAME', 513),
      ],
      storage.listTempfiles().map(file => {
        const number = tablespaces.findIndex(tablespace => tablespace.name === file.tablespace);
        const blockSize = tablespaces[number]?.blockSize || DEFAULT_BLOCK_SIZE;
        const creation = tablespaces[number]?.datafiles.find(datafile => datafile.path === file.path)?.creation;
        return [
          file.fileNo, creation?.scn ?? SEEDED_CREATION_SCN, creation === undefined ? SEEDED_CREATION_TIME : new Date(creation.timeMs), number, 1, 'ONLINE', 'READ WRITE',
          file.sizeBytes, bytesToBlocks(file.sizeBytes, blockSize), file.sizeBytes, blockSize, file.path,
        ];
      }),
    );
  },
});
