import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { adviceFactor, cacheAdviceSizes, toMegabytes } from '../memory/MemoryAdvice';

const DEFAULT_POOL_ID = 3;

registerView({
  name: 'V$DB_CACHE_ADVICE',
  comment: 'Buffer cache advice',
  query({ instance, runtime }) {
    const sga = instance.sga;
    const physicalReads = runtime.statistics.systemValue('physical reads');
    const workingSet = instance.bufferCache.cachedBlockCount();
    return queryResult(
      [
        col.num('ID'), col.str('NAME', 20), col.num('BLOCK_SIZE'), col.str('ADVICE_STATUS', 3), col.num('SIZE_FOR_ESTIMATE'), col.num('SIZE_FACTOR'),
        col.num('BUFFERS_FOR_ESTIMATE'), col.num('ESTD_PHYSICAL_READ_FACTOR'), col.num('ESTD_PHYSICAL_READS'), col.num('ESTD_PHYSICAL_READ_TIME'),
        col.num('ESTD_PCT_OF_DB_TIME_FOR_READS'), col.num('ESTD_CLUSTER_READS'), col.num('ESTD_CLUSTER_READ_TIME'),
      ],
      sga.bufferPools().flatMap(pool => cacheAdviceSizes(pool.current, sga.granuleSize).map(size => {
        const buffers = sga.buffersIn(size, pool.blockSize);
        const poolWorkingSet = pool.id === DEFAULT_POOL_ID ? workingSet : 0;
        const readFactor = buffers >= poolWorkingSet ? 1 : adviceFactor(poolWorkingSet, buffers);
        const reads = pool.id === DEFAULT_POOL_ID ? Math.round(physicalReads * readFactor) : 0;
        return [
          pool.id, pool.name, pool.blockSize, 'ON', toMegabytes(size), adviceFactor(size, pool.current),
          buffers, readFactor, reads, 0, 0, 0, 0,
        ];
      })),
    );
  },
});
