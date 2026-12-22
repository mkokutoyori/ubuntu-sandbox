import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { STREAMS_POOL } from '../memory/SystemGlobalArea';
import { adviceFactor, poolAdviceSizes, toMegabytes } from '../memory/MemoryAdvice';

registerView({
  name: 'V$STREAMS_POOL_ADVICE',
  comment: 'Streams pool advice',
  query({ instance }) {
    const sga = instance.sga;
    const current = sga.size(STREAMS_POOL);
    return queryResult(
      [
        col.num('STREAMS_POOL_SIZE_FOR_ESTIMATE'), col.num('STREAMS_POOL_SIZE_FACTOR'), col.num('ESTD_SPILL_COUNT'), col.num('ESTD_SPILL_TIME'),
        col.num('ESTD_UNSPILL_COUNT'), col.num('ESTD_UNSPILL_TIME'),
      ],
      current === 0 ? [] : poolAdviceSizes(current, sga.granuleSize).map(size => [toMegabytes(size), adviceFactor(size, current), 0, 0, 0, 0]),
    );
  },
});
