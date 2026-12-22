import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS: readonly ColumnSpec[] = [
  ['CONSUMER_GROUP_ID', 'num'], ['CONSUMER_GROUP', 'str'], ['CPU_METHOD', 'str'], ['MGMT_METHOD', 'str'], ['INTERNAL_USE', 'str', 3],
  ['COMMENTS', 'str', 2000], ['CATEGORY', 'str'], ['STATUS', 'str'], ['MANDATORY', 'str', 3],
];

registerView({
  name: 'DBA_RSRC_CONSUMER_GROUPS',
  comment: 'all the resource consumer groups',
  query({ instance }) {
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, instance.resourceManager.versions().flatMap(({ catalog, status }) =>
      [...catalog.groups.values()].map(group => ({
        CONSUMER_GROUP_ID: group.id, CONSUMER_GROUP: group.name, CPU_METHOD: group.method, MGMT_METHOD: group.method,
        INTERNAL_USE: 'NO', COMMENTS: group.comment, CATEGORY: group.category, STATUS: status, MANDATORY: group.mandatory ? 'YES' : 'NO',
      })))));
  },
});
