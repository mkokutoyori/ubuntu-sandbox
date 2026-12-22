import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { SHARED_POOL } from '../memory/SystemGlobalArea';
import { libraryCacheAdviceColumns, libraryCacheAdviceRows } from './_poolAdvice';

registerView({
  name: 'V$SHARED_POOL_ADVICE',
  comment: 'Shared pool sizing advisor',
  query({ instance, runtime }) {
    const sga = instance.sga;
    return queryResult(libraryCacheAdviceColumns('SHARED_POOL'), libraryCacheAdviceRows(sga.size(SHARED_POOL), sga.granuleSize, runtime));
  },
});
