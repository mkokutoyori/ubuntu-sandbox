import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { NON_CDB_CONTAINER_ID } from './realColumnTypes';

registerView({
  name: 'V$BLOCK_CHANGE_TRACKING',
  comment: 'Status of block change tracking',
  query({ instance }) {
    const tracking = instance.changeTracking;
    return queryResult(
      [col.str('STATUS', 10), col.str('FILENAME', 513), col.num('BYTES'), col.num('CON_ID')],
      [tracking === null
        ? ['DISABLED', null, null, NON_CDB_CONTAINER_ID]
        : ['ENABLED', tracking.path, tracking.sizeBytes, NON_CDB_CONTAINER_ID]],
    );
  },
});
