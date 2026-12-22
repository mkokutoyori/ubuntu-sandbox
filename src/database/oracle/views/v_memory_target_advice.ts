import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { parseSize } from './_fileSize';
import { effectiveParameterValues } from './_params';
import { SGA_TARGET_ADVICE_FACTORS, toMegabytes } from '../memory/MemoryAdvice';

registerView({
  name: 'V$MEMORY_TARGET_ADVICE',
  comment: 'Memory target sizing advisor',
  query({ instance }) {
    const memoryTarget = parseSize(effectiveParameterValues(instance).get('memory_target'));
    return queryResult(
      [col.num('MEMORY_SIZE'), col.num('MEMORY_SIZE_FACTOR'), col.num('ESTD_DB_TIME'), col.num('ESTD_DB_TIME_FACTOR'), col.num('VERSION')],
      memoryTarget === 0 ? [] : SGA_TARGET_ADVICE_FACTORS.map(factor => [toMegabytes(memoryTarget * factor), factor, 0, 1, 0]),
    );
  },
});
