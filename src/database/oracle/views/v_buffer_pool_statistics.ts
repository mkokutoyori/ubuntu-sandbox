import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { DEFAULT_BUFFER_CACHE } from '../memory/SystemGlobalArea';

const DEFAULT_POOL_ID = 3;

registerView({
  name: 'V$BUFFER_POOL_STATISTICS',
  comment: 'Buffer pool runtime statistics',
  query({ instance, runtime }) {
    let bufferGets = 0, diskReads = 0;
    for (const statement of runtime.sqlCache.values()) {
      bufferGets += statement.bufferGets;
      diskReads += statement.diskReads;
    }
    const sga = instance.sga;
    return queryResult(
      [
        col.num('ID'), col.str('NAME', 20), col.num('BLOCK_SIZE'), col.num('SET_MSIZE'), col.num('CNUM_REPL'), col.num('CNUM_SET'),
        col.num('DB_BLOCK_CHANGE'), col.num('DB_BLOCK_GETS'), col.num('CONSISTENT_GETS'), col.num('PHYSICAL_READS'), col.num('PHYSICAL_WRITES'),
      ],
      sga.bufferPools().map(pool => {
        const buffers = sga.buffersIn(pool.current, pool.blockSize);
        const activity = pool.id === DEFAULT_POOL_ID && sga.size(DEFAULT_BUFFER_CACHE) > 0
          ? [runtime.counters.dml, bufferGets, bufferGets, diskReads, runtime.counters.commits * 4]
          : [0, 0, 0, 0, 0];
        return [pool.id, pool.name, pool.blockSize, buffers, buffers, buffers, ...activity];
      }),
    );
  },
});
