import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$SQL_PLAN_STATISTICS',
  comment: 'Plan-line runtime statistics',
  query() {
    return queryResult(
      [
        col.str('SQL_ID', 13),
        col.num('PLAN_HASH_VALUE'),
        col.num('CHILD_NUMBER'),
        col.num('OPERATION_ID'),
        col.num('EXECUTIONS'),
        col.num('LAST_OUTPUT_ROWS'),
        col.num('LAST_CR_BUFFER_GETS'),
        col.num('LAST_CU_BUFFER_GETS'),
        col.num('LAST_DISK_READS'),
        col.num('LAST_ELAPSED_TIME'),
      ],
      [],
    );
  },
});
