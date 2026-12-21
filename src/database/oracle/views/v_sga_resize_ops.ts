import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { RESIZE_OPERATION_COLUMNS, resizeOperationRows } from './_sgaComponents';

registerView({
  name: 'V$SGA_RESIZE_OPS',
  comment: 'Completed SGA resize operations',
  query({ instance }) {
    return queryResult(RESIZE_OPERATION_COLUMNS, resizeOperationRows(instance));
  },
});
