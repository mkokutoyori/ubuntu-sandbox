import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS = [
  col.num('ADVISE_ID'), col.num('RANK'), col.str('REQUIRED', 3), col.str('MESSAGE', 1024),
];

registerView({
  name: 'V$IR_MANUAL_CHECKLIST',
  comment: 'Manual actions each ADVISE FAILURE proposed',
  query({ instance }) {
    return queryResult(COLUMNS, instance.failures.advicesGiven().flatMap(advice => advice.actions.map((action, rank) => [advice.id, rank, action.required ? 'YES' : 'NO', action.message])));
  },
});
