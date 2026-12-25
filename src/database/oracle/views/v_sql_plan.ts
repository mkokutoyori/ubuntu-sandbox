/**
 * V$SQL_PLAN — execution plans for every cached SQL.
 *
 * Reads from `instance.planCache`, which the executor populates on
 * every parse via `PlanGenerator`. Schema matches Oracle 19c
 * V$SQL_PLAN; the JOIN to V$SQL through (SQL_ID, CHILD_NUMBER) works
 * as expected.
 */

import { PLAN_LINE_COLUMNS, planLineRows } from './_planLines';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$SQL_PLAN',
  comment: 'SQL execution plans',
  query({ instance, runtime }) {
    return queryResult(PLAN_LINE_COLUMNS, planLineRows(instance, runtime));
  },
});
