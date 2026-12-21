import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { RESIZE_OPERATION_COLUMNS, resizeOperationRows } from './_sgaComponents';

registerView({
  name: 'V$MEMORY_RESIZE_OPS',
  comment: 'Automatic memory resize history',
  query({ instance }) {
    return queryResult(RESIZE_OPERATION_COLUMNS, resizeOperationRows(instance));
  },
});
