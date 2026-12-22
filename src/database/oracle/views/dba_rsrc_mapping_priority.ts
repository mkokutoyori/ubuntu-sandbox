import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS: readonly ColumnSpec[] = [['ATTRIBUTE', 'str'], ['PRIORITY', 'num'], ['STATUS', 'str']];

registerView({
  name: 'DBA_RSRC_MAPPING_PRIORITY',
  comment: 'the consumer group mapping attribute priorities',
  query({ instance }) {
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, instance.resourceManager.versions().flatMap(({ catalog, status }) =>
      catalog.prioritiesInOrder().map(([attribute, priority]) => ({ ATTRIBUTE: attribute, PRIORITY: priority, STATUS: status })))));
  },
});
