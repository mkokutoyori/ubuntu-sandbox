import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS = [
  col.num('ADVISE_ID'), col.num('FAILURE_ID'), col.str('MANUAL_REPAIRS_ONLY', 3),
];

registerView({
  name: 'V$IR_FAILURE_SET',
  comment: 'Failures each ADVISE FAILURE dealt with',
  query({ instance }) {
    return queryResult(COLUMNS, instance.failures.advicesGiven().flatMap(advice => advice.failureIds.map(id => [advice.id, id, advice.repair === undefined ? 'YES' : 'NO'])));
  },
});
