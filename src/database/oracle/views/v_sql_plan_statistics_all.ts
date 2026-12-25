import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { PLAN_LINE_COLUMNS, planLineRows } from './_planLines';
import { registerView } from './registry';

registerView({
  name: 'V$SQL_PLAN_STATISTICS_ALL',
  comment: 'Combined plan + runtime stats',
  query({ instance, runtime }) {
    const executions = (sqlId: unknown): number => runtime.sqlCache.get(String(sqlId))?.executions ?? 0;
    return queryResult([...PLAN_LINE_COLUMNS, col.num('EXECUTIONS')], planLineRows(instance, runtime).map(line => [...line, executions(line[0])]));
  },
});
