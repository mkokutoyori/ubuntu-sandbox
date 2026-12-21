import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { BUFFER_POOL_SET_COUNT } from '../memory/SystemGlobalArea';
import { toMegabytes } from '../memory/MemoryAdvice';

registerView({
  name: 'V$BUFFER_POOL',
  comment: 'Buffer pool configuration',
  query({ instance }) {
    const sga = instance.sga;
    return queryResult(
      [
        col.num('ID'), col.str('NAME', 20), col.num('BLOCK_SIZE'), col.str('RESIZE_STATE', 10), col.num('CURRENT_SIZE'), col.num('BUFFERS'),
        col.num('TARGET_SIZE'), col.num('TARGET_BUFFERS'), col.num('PREV_SIZE'), col.num('PREV_BUFFERS'), col.num('LO_BNUM'), col.num('HI_BNUM'),
        col.num('LO_SETID'), col.num('HI_SETID'), col.num('SET_COUNT'),
      ],
      sga.bufferPools().map(pool => {
        const buffers = sga.buffersIn(pool.current, pool.blockSize);
        return [
          pool.id, pool.name, pool.blockSize, 'STATIC', toMegabytes(pool.current), buffers, toMegabytes(pool.current), buffers,
          toMegabytes(pool.previous), sga.buffersIn(pool.previous, pool.blockSize), 0, 0,
          (pool.id - 1) * BUFFER_POOL_SET_COUNT + 1, pool.id * BUFFER_POOL_SET_COUNT, BUFFER_POOL_SET_COUNT,
        ];
      }),
    );
  },
});
