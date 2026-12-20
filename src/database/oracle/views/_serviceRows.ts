import type { ColumnSpec } from './_columns';
import type { ViewContext } from './types';
import type { DatabaseService } from '../services/DatabaseServiceRegistry';
import { ROOT_CONTAINER_ID } from '../services/DatabaseServiceRegistry';
import { sqlIdentity } from './sqlId';

type ServiceRow = Record<string, string | number | null>;

const RETENTION_SECONDS = 86400;
const REPLAY_INITIATION_TIMEOUT_SECONDS = 300;

const IDENTITY: readonly ColumnSpec[] = [
  ['SERVICE_ID', 'num'], ['NAME', 'str', 64], ['NAME_HASH', 'num'], ['NETWORK_NAME', 'str', 512],
  ['CREATION_DATE', 'date'], ['CREATION_DATE_HASH', 'num'],
];

const DYNAMIC_TAIL: readonly ColumnSpec[] = [
  ['AQ_HA_NOTIFICATION', 'str', 3], ['CLB_GOAL', 'str', 5], ['COMMIT_OUTCOME', 'str', 3],
  ['RETENTION_TIME', 'num'], ['REPLAY_INITIATION_TIMEOUT', 'num'], ['SESSION_STATE_CONSISTENCY', 'str', 128],
  ['GLOBAL', 'str', 3],
];

const DYNAMIC_END: readonly ColumnSpec[] = [
  ['SQL_TRANSLATION_PROFILE', 'str', 261], ['MAX_LAG_TIME', 'str', 128], ['STOP_OPTION', 'str', 128],
  ['FAILOVER_RESTORE', 'str', 128], ['DRAIN_TIMEOUT', 'num'], ['TABLE_FAMILY_ID', 'num'], ['CON_ID', 'num'],
];

export const KNOWN_SERVICE_COLUMNS: readonly ColumnSpec[] = [
  ...IDENTITY, ['GOAL', 'str', 12], ['DTP', 'str', 1], ...DYNAMIC_TAIL, ['PDB', 'str', 128], ...DYNAMIC_END,
];

export const ACTIVE_SERVICE_COLUMNS: readonly ColumnSpec[] = [
  ...IDENTITY, ['GOAL', 'str', 12], ['DTP', 'str', 1], ['BLOCKED', 'str', 2], ...DYNAMIC_TAIL, ['CON_NAME', 'str', 128], ...DYNAMIC_END,
];

export const DICTIONARY_SERVICE_COLUMNS: readonly ColumnSpec[] = [
  ...IDENTITY,
  ['FAILOVER_METHOD', 'str', 64], ['FAILOVER_TYPE', 'str', 64], ['FAILOVER_RETRIES', 'num'], ['FAILOVER_DELAY', 'num'],
  ['MIN_CARDINALITY', 'num'], ['MAX_CARDINALITY', 'num'], ['GOAL', 'str', 12], ['DTP', 'str', 1], ['ENABLED', 'str', 3],
  ['AQ_HA_NOTIFICATIONS', 'str', 3], ['CLB_GOAL', 'str', 5], ['EDITION', 'str', 128], ['COMMIT_OUTCOME', 'str', 3],
  ['RETENTION_TIMEOUT', 'num'], ['REPLAY_INITIATION_TIMEOUT', 'num'], ['SESSION_STATE_CONSISTENCY', 'str', 128],
  ['GLOBAL_SERVICE', 'str', 3], ['PDB', 'str', 128], ['SQL_TRANSLATION_PROFILE', 'str', 261], ['MAX_LAG_TIME', 'str', 128],
  ['GSM_FLAGS', 'num'], ['PQ_SVC', 'str', 64], ['STOP_OPTION', 'str', 13], ['FAILOVER_RESTORE', 'str', 6],
  ['DRAIN_TIMEOUT', 'num'], ['TABLE_FAMILY_ID', 'num'], ['PLACEMENT_POLICY', 'num'], ['RESET_STATE', 'str', 6],
  ['VCSPARE1', 'str', 1024], ['NSPARE1', 'num'],
];

export const CONTAINER_SERVICE_COLUMNS: readonly ColumnSpec[] = [...DICTIONARY_SERVICE_COLUMNS, ['CON_ID', 'num']];

const isInternal = (service: DatabaseService): boolean => service.kind === 'background' || service.kind === 'users';
const yesNo = (flag: boolean): string => (flag ? 'YES' : 'NO');
const yesNoLetter = (flag: boolean): string => (flag ? 'Y' : 'N');

function identity(service: DatabaseService): ServiceRow {
  return {
    SERVICE_ID: service.serviceId,
    NAME: service.name,
    NAME_HASH: sqlIdentity(service.name).hashValue,
    NETWORK_NAME: service.networkName,
    CREATION_DATE: service.createdAt.toISOString(),
    CREATION_DATE_HASH: sqlIdentity(service.createdAt.toISOString()).hashValue,
  };
}

export function dynamicServiceRow(service: DatabaseService): ServiceRow {
  return {
    ...identity(service),
    GOAL: service.goal ?? 'NONE', DTP: yesNoLetter(service.dtp), BLOCKED: 'NO', AQ_HA_NOTIFICATION: yesNo(service.aqHaNotifications),
    CLB_GOAL: isInternal(service) ? 'SHORT' : service.clbGoal, COMMIT_OUTCOME: 'NO',
    RETENTION_TIME: RETENTION_SECONDS, REPLAY_INITIATION_TIMEOUT: REPLAY_INITIATION_TIMEOUT_SECONDS,
    GLOBAL: 'NO', PDB: service.containerName, CON_NAME: service.containerName,
    STOP_OPTION: 'NONE', FAILOVER_RESTORE: 'NONE', DRAIN_TIMEOUT: 0, TABLE_FAMILY_ID: 0,
    CON_ID: service.containerId,
  };
}

export function dictionaryServiceRow(service: DatabaseService): ServiceRow {
  return {
    ...identity(service),
    FAILOVER_METHOD: service.failover.method, FAILOVER_TYPE: service.failover.type,
    FAILOVER_RETRIES: service.failover.retries, FAILOVER_DELAY: service.failover.delay,
    GOAL: service.goal, DTP: yesNoLetter(service.dtp), ENABLED: 'NO', AQ_HA_NOTIFICATIONS: yesNo(service.aqHaNotifications),
    CLB_GOAL: service.clbGoal, EDITION: service.edition, COMMIT_OUTCOME: 'NO', GLOBAL_SERVICE: 'NO', PDB: service.containerName,
    CON_ID: service.containerId,
  };
}

export function visibleServices(services: readonly DatabaseService[], { sessionContainerId }: ViewContext): DatabaseService[] {
  const container = sessionContainerId ?? ROOT_CONTAINER_ID;
  return services
    .filter(service => container === ROOT_CONTAINER_ID || service.containerId === container)
    .sort((a, b) => a.serviceId - b.serviceId);
}

export function containerServices(services: readonly DatabaseService[], { sessionContainerId }: ViewContext): DatabaseService[] {
  const container = sessionContainerId ?? ROOT_CONTAINER_ID;
  return services.filter(service => service.containerId === container).sort((a, b) => a.serviceId - b.serviceId);
}
