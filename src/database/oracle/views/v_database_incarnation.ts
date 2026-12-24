import { queryResult } from '../../engine/executor/ResultSet';
import { col } from './_columns';
import { registerView } from './registry';
import type { OracleInstance } from '../OracleInstance';

function flashbackReaches(instance: OracleInstance, nextResetScn: number | undefined): boolean {
  if (!instance.flashbackOn) return false;
  const oldest = instance.getFlashbackLogs()[0];
  return nextResetScn === undefined || (oldest !== undefined && nextResetScn > oldest.scn);
}

registerView({
  name: 'V$DATABASE_INCARNATION',
  comment: 'Database incarnations',
  query({ instance }) {
    const incarnations = instance.getIncarnations();
    return queryResult(
      [
        col.num('INCARNATION#'), col.num('RESETLOGS_CHANGE#'), col.date('RESETLOGS_TIME'),
        col.num('PRIOR_RESETLOGS_CHANGE#'), col.date('PRIOR_RESETLOGS_TIME'), col.str('STATUS', 7),
        col.num('RESETLOGS_ID'), col.num('PRIOR_INCARNATION#'), col.str('FLASHBACK_DATABASE_ALLOWED', 26), col.num('CON_ID'),
      ],
      incarnations.map((incarnation, index) => {
        const prior = incarnations.find(candidate => candidate.key === incarnation.priorKey);
        return [
          incarnation.key, incarnation.resetScn, incarnation.resetTime,
          prior?.resetScn ?? 0, prior?.resetTime ?? null, incarnation.status,
          instance.stampAt(incarnation.resetTime.getTime()), prior?.key ?? 0,
          flashbackReaches(instance, incarnations[index + 1]?.resetScn) ? 'YES' : 'NO', 0,
        ];
      }),
    );
  },
});
