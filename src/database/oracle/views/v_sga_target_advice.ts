import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { SHARED_POOL } from '../memory/SystemGlobalArea';
import { SGA_TARGET_ADVICE_FACTORS, toMegabytes } from '../memory/MemoryAdvice';

const CENTISECONDS_PER_SECOND = 100;

registerView({
  name: 'V$SGA_TARGET_ADVICE',
  comment: 'SGA target sizing advisor',
  query({ instance, runtime }) {
    const sga = instance.sga;
    const others = sga.targetSize - sga.databaseBuffers();
    const dbTime = Math.round(runtime.statistics.systemValue('DB time') / CENTISECONDS_PER_SECOND);
    const physicalReads = runtime.statistics.systemValue('physical reads');
    return queryResult(
      [
        col.num('SGA_SIZE'), col.num('SGA_SIZE_FACTOR'), col.num('ESTD_DB_TIME'), col.num('ESTD_DB_TIME_FACTOR'), col.num('ESTD_PHYSICAL_READS'),
        col.num('ESTD_BUFFER_CACHE_SIZE'), col.num('ESTD_SHARED_POOL_SIZE'),
      ],
      SGA_TARGET_ADVICE_FACTORS.map(factor => {
        const size = Math.round(sga.targetSize * factor / sga.granuleSize) * sga.granuleSize;
        return [
          toMegabytes(size), factor, dbTime, 1, physicalReads,
          toMegabytes(Math.max(0, size - others)), toMegabytes(sga.size(SHARED_POOL)),
        ];
      }),
    );
  },
});
