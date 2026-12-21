import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$SGA_DYNAMIC_FREE_MEMORY',
  comment: 'Free SGA reserve',
  query({ instance }) {
    return queryResult([col.num('CURRENT_SIZE')], [[instance.sga.freeMemory]]);
  },
});
