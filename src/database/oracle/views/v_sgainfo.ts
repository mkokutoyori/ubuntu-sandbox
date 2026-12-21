import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { JAVA_POOL, LARGE_POOL, SHARED_IO_POOL, SHARED_POOL, STREAMS_POOL } from '../memory/SystemGlobalArea';

registerView({
  name: 'V$SGAINFO',
  comment: 'SGA component breakdown',
  query({ instance }) {
    const sga = instance.sga;
    return queryResult(
      [col.str('NAME', 32), col.num('BYTES'), col.str('RESIZEABLE', 3)],
      [
        ['Fixed SGA Size', sga.fixedSize, 'No'],
        ['Redo Buffers', sga.redoBuffers, 'No'],
        ['Buffer Cache Size', sga.databaseBuffers(), 'Yes'],
        ['In-Memory Area Size', 0, 'No'],
        ['Shared Pool Size', sga.size(SHARED_POOL), 'Yes'],
        ['Large Pool Size', sga.size(LARGE_POOL), 'Yes'],
        ['Java Pool Size', sga.size(JAVA_POOL), 'Yes'],
        ['Streams Pool Size', sga.size(STREAMS_POOL), 'Yes'],
        ['Shared IO Pool Size', sga.size(SHARED_IO_POOL), 'Yes'],
        ['Data Transfer Cache Size', 0, 'Yes'],
        ['Granule Size', sga.granuleSize, 'No'],
        ['Maximum SGA Size', sga.maximumSize, 'No'],
        ['Startup overhead in Shared Pool', sga.startupOverheadInSharedPool, 'No'],
        ['Free SGA Memory Available', sga.freeMemory, null],
      ],
    );
  },
});
