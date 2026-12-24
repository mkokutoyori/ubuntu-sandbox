import type { OracleCatalog } from '../OracleCatalog';
import type { OracleRuntimeState } from './OracleRuntimeState';
import type { StatisticName } from '../statistics/SystemStatistics';
import type { OracleInstance } from '../OracleInstance';
import { liveSessionCounts } from './_sessionCounts';

export function systemStatisticValue(name: StatisticName, catalog: OracleCatalog, instance: OracleInstance, runtime: OracleRuntimeState): number {
  return name === 'logons current' ? liveSessionCounts(catalog, instance, runtime).current : runtime.statistics.systemValue(name);
}

export function sessionStatisticValue(name: StatisticName, sid: number, runtime: OracleRuntimeState): number {
  if (name === 'logons current') return 1;
  return runtime.statistics.sessionValue(sid, name);
}

export function listedSessionSids(catalog: OracleCatalog, instance: OracleInstance, currentSid: number | undefined): number[] {
  const sids = instance.getBackgroundProcesses().map(process => process.sid);
  for (const session of catalog.getSecurityEngine()?.sessions.getAllSessions() ?? []) {
    if (!sids.includes(session.sid)) sids.push(session.sid);
  }
  if (currentSid !== undefined && !sids.includes(currentSid)) sids.push(currentSid);
  return sids;
}
