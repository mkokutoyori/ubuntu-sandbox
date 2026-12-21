import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { parseSize } from './_fileSize';
import { effectiveParameterValues } from './_params';
import { PGA_TARGET_ADVICE_FACTORS, pgaAdviceTarget } from '../memory/MemoryAdvice';

const OVERALLOCATED_BELOW_FACTOR = 0.5;

registerView({
  name: 'V$PGA_TARGET_ADVICE',
  comment: 'PGA target advice',
  query({ instance }) {
    const target = parseSize(effectiveParameterValues(instance).get('pga_aggregate_target'));
    return queryResult(
      [
        col.num('PGA_TARGET_FOR_ESTIMATE'), col.num('PGA_TARGET_FACTOR'), col.str('ADVICE_STATUS', 3), col.num('BYTES_PROCESSED'), col.num('ESTD_TIME'),
        col.num('ESTD_EXTRA_BYTES_RW'), col.num('ESTD_PGA_CACHE_HIT_PERCENTAGE'), col.num('ESTD_OVERALLOC_COUNT'),
      ],
      PGA_TARGET_ADVICE_FACTORS.map(factor => [
        pgaAdviceTarget(target, factor), factor, 'ON', 0, 0, 0, 100, factor < OVERALLOCATED_BELOW_FACTOR ? 1 : 0,
      ]),
    );
  },
});
