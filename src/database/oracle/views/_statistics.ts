import type { OracleCatalog } from '../OracleCatalog';
import type { OracleRuntimeState } from './OracleRuntimeState';
import type { StatisticName } from '../statistics/SystemStatistics';
import { BACKGROUND_SESSIONS, liveSessionCounts } from './_sessionCounts';

export function systemStatisticValue(name: StatisticName, catalog: OracleCatalog, runtime: OracleRuntimeState): number {
  return name === 'logons current' ? liveSessionCounts(catalog, runtime).current : runtime.statistics.systemValue(name);
}

export function sessionStatisticValue(name: StatisticName, sid: number, runtime: OracleRuntimeState): number {
  if (name === 'logons current') return 1;
  if (name === 'logons cumulative' && isBackgroundSid(sid)) return 1;
  return runtime.statistics.sessionValue(sid, name);
}

export function listedSessionSids(catalog: OracleCatalog, currentSid: number | undefined): number[] {
  const sids = BACKGROUND_SESSIONS.map((_, index) => index + 1);
  for (const session of catalog.getSecurityEngine()?.sessions.getAllSessions() ?? []) {
    if (!sids.includes(session.sid)) sids.push(session.sid);
  }
  if (currentSid !== undefined && !sids.includes(currentSid)) sids.push(currentSid);
  return sids;
}

function isBackgroundSid(sid: number): boolean {
  return sid >= 1 && sid <= BACKGROUND_SESSIONS.length;
}
