import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { PlanDirective } from '../resource/ResourceManager';

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8];

const UNENFORCED_COLUMNS: readonly ColumnSpec[] = [
  ['PARALLEL_TARGET_PERCENTAGE', 'num'], ['PARALLEL_DEGREE_LIMIT_P1', 'num'], ['SWITCH_IO_MEGABYTES', 'num'], ['SWITCH_IO_REQS', 'num'],
  ['SWITCH_ESTIMATE', 'str', 5], ['UNDO_POOL', 'num'], ['MAX_IDLE_BLOCKER_TIME', 'num'], ['MAX_UTILIZATION_LIMIT', 'num'],
  ['PARALLEL_QUEUE_TIMEOUT', 'num'], ['SWITCH_TIME_IN_CALL', 'num'], ['SWITCH_IO_LOGICAL', 'num'], ['SWITCH_ELAPSED_TIME', 'num'],
  ['PARALLEL_SERVER_LIMIT', 'num'], ['UTILIZATION_LIMIT', 'num'], ['PARALLEL_STMT_CRITICAL', 'str', 12], ['SESSION_PGA_LIMIT', 'num'],
  ['PQ_TIMEOUT_ACTION', 'str', 6], ['SHARES', 'num'],
];

const COLUMNS: readonly ColumnSpec[] = [
  ['PLAN', 'str'], ['GROUP_OR_SUBPLAN', 'str'], ['TYPE', 'str', 14],
  ...LEVELS.map((level): ColumnSpec => [`CPU_P${level}`, 'num']), ...LEVELS.map((level): ColumnSpec => [`MGMT_P${level}`, 'num']),
  ['ACTIVE_SESS_POOL_P1', 'num'], ['QUEUEING_P1', 'num'], ['SWITCH_GROUP', 'str'], ['SWITCH_FOR_CALL', 'str', 5], ['SWITCH_TIME', 'num'],
  ['MAX_EST_EXEC_TIME', 'num'], ['MAX_IDLE_TIME', 'num'], ...UNENFORCED_COLUMNS, ['COMMENTS', 'str', 2000], ['STATUS', 'str'],
  ['MANDATORY', 'str', 3],
];

const utilizationLimit = ({ unenforced }: PlanDirective) => unenforced.UTILIZATION_LIMIT ?? unenforced.MAX_UTILIZATION_LIMIT ?? null;

registerView({
  name: 'DBA_RSRC_PLAN_DIRECTIVES',
  comment: 'all the resource plan directives',
  query({ instance }) {
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, instance.resourceManager.versions().flatMap(({ catalog, status }) =>
      catalog.directives.map(directive => ({
        PQ_TIMEOUT_ACTION: 'CANCEL', PARALLEL_STMT_CRITICAL: 'FALSE',
        ...directive.unenforced,
        UTILIZATION_LIMIT: utilizationLimit(directive), MAX_UTILIZATION_LIMIT: utilizationLimit(directive),
        PLAN: directive.plan, GROUP_OR_SUBPLAN: directive.groupOrSubplan, TYPE: directive.type,
        ...Object.fromEntries(LEVELS.flatMap(level => [[`CPU_P${level}`, directive.mgmt[level - 1]], [`MGMT_P${level}`, directive.mgmt[level - 1]]])),
        ACTIVE_SESS_POOL_P1: directive.activeSessPool, QUEUEING_P1: directive.queueing, SWITCH_GROUP: directive.switchGroup,
        SWITCH_FOR_CALL: directive.switchForCall ? 'TRUE' : 'FALSE', SWITCH_TIME: directive.switchTime,
        MAX_EST_EXEC_TIME: directive.maxEstExecTime, MAX_IDLE_TIME: directive.maxIdleTime, COMMENTS: directive.comment,
        STATUS: status, MANDATORY: directive.mandatory ? 'YES' : 'NO',
      })))));
  },
});
