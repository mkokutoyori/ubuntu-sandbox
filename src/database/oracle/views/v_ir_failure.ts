import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const FAILURE_CLASS = 'PERSISTENT_DATA';
const oracleInstant = (ms: number | undefined): string | null => (ms === undefined ? null : new Date(ms).toISOString());

const COLUMNS = [
  col.num('FAILURE_ID'), col.num('PARENT_ID'), col.num('CHILD_COUNT'), col.str('CLASS_NAME', 129), col.date('TIME_DETECTED'), col.date('MODIFIED'), col.str('DESCRIPTION', 1024), col.str('IMPACTS', 1024), col.str('PRIORITY', 8), col.str('STATUS', 12),
];

registerView({
  name: 'V$IR_FAILURE',
  comment: 'Failures the Data Recovery Advisor knows',
  query({ instance }) {
    return queryResult(COLUMNS, instance.observedFailures().history().map(failure => [
      failure.id, failure.parentId ?? 0, failure.children.length, FAILURE_CLASS, oracleInstant(failure.detectedAt), oracleInstant(failure.modifiedAt),
      failure.summary, failure.impact ?? null, failure.priority, failure.status,
    ]));
  },
});
