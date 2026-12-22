import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS: readonly ColumnSpec[] = [['ATTRIBUTE', 'str'], ['VALUE', 'str'], ['CONSUMER_GROUP', 'str'], ['STATUS', 'str']];

registerView({
  name: 'DBA_RSRC_GROUP_MAPPINGS',
  comment: 'all the consumer group mappings',
  query({ instance }) {
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, instance.resourceManager.versions().flatMap(({ catalog, status }) =>
      catalog.mappings.map(mapping => ({ ATTRIBUTE: mapping.attribute, VALUE: mapping.value, CONSUMER_GROUP: mapping.consumerGroup, STATUS: status })))));
  },
});
