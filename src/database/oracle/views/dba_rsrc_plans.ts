import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS: readonly ColumnSpec[] = [
  ['PLAN_ID', 'num'], ['PLAN', 'str'], ['NUM_PLAN_DIRECTIVES', 'num'], ['CPU_METHOD', 'str'], ['MGMT_METHOD', 'str'],
  ['ACTIVE_SESS_POOL_MTH', 'str'], ['PARALLEL_DEGREE_LIMIT_MTH', 'str'], ['QUEUEING_MTH', 'str'], ['SUB_PLAN', 'str', 3],
  ['COMMENTS', 'str', 2000], ['STATUS', 'str'], ['MANDATORY', 'str', 3],
];

registerView({
  name: 'DBA_RSRC_PLANS',
  comment: 'All the resource plans',
  query({ instance }) {
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, instance.resourceManager.versions().flatMap(({ catalog, status }) =>
      [...catalog.plans.values()].map(plan => ({
        PLAN_ID: plan.id, PLAN: plan.name, NUM_PLAN_DIRECTIVES: catalog.directivesOf(plan.name).length, CPU_METHOD: plan.method,
        MGMT_METHOD: plan.method, ACTIVE_SESS_POOL_MTH: 'ACTIVE_SESS_POOL_ABSOLUTE', PARALLEL_DEGREE_LIMIT_MTH: 'PARALLEL_DEGREE_LIMIT_ABSOLUTE',
        QUEUEING_MTH: 'FIFO_TIMEOUT', SUB_PLAN: plan.subPlan ? 'YES' : 'NO', COMMENTS: plan.comment, STATUS: status,
        MANDATORY: plan.mandatory ? 'YES' : 'NO',
      })))));
  },
});
