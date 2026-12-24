import type { OracleCatalog } from '../OracleCatalog';
import type { OracleInstance } from '../OracleInstance';
import type { OracleRuntimeState } from './OracleRuntimeState';

export interface SessionCounts {
  readonly current: number;
  readonly highWater: number;
  readonly users: number;
  readonly usersHighWater: number;
}

export function liveSessionCounts(catalog: OracleCatalog, instance: OracleInstance, runtime: OracleRuntimeState): SessionCounts {
  const background = instance.getBackgroundProcesses().length;
  const users = catalog.getSecurityEngine()?.sessions.getAllSessions().length ?? 0;
  const current = background + users;
  const highWater = Math.max(current, runtime.statistics.sessionsHighWater);
  return { current, highWater, users, usersHighWater: highWater - background };
}
