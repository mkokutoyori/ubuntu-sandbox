import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

const COLUMNS = [
  col.num('REPAIR_ID'), col.num('ADVISE_ID'), col.str('SUMMARY', 129), col.num('RANK'), col.date('TIME_DETECTED'), col.date('EXECUTED'), col.str('ESTIMATED_DATA_LOSS', 20), col.str('DETAILED_DESCRIPTION', 1024), col.str('REPAIR_SCRIPT', 512), col.num('ESTIMATED_REPAIR_TIME'), col.num('ACTUAL_REPAIR_TIME'), col.str('STATUS', 7),
];

registerView({
  name: 'V$IR_REPAIR',
  comment: 'Automatic repairs each ADVISE FAILURE proposed',
  query({ instance }) {
    return queryResult(COLUMNS, instance.failures.advicesGiven().flatMap(advice => (advice.repair === undefined ? [] : [[
      advice.repair.id, advice.id, 'NO DATA LOSS', 1, new Date(advice.advisedAt).toISOString(), null, 'UNKNOWN', advice.repair.strategy, advice.repair.scriptPath, 0, 0, 'NOT RUN',
    ]])));
  },
});
