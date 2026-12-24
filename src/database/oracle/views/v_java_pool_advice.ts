import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { JAVA_POOL } from '../memory/SystemGlobalArea';
import { libraryCacheAdviceColumns, libraryCacheAdviceRows } from './_poolAdvice';

registerView({
  name: 'V$JAVA_POOL_ADVICE',
  comment: 'Java pool advice',
  query({ instance, runtime }) {
    const sga = instance.sga;
    return queryResult(libraryCacheAdviceColumns('JAVA_POOL'), libraryCacheAdviceRows(sga.size(JAVA_POOL), sga.granuleSize, runtime));
  },
});
