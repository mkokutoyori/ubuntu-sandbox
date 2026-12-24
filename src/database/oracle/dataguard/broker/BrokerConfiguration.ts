import type { ProtectionMode } from '../DataGuardConfiguration';

export type LogTransportMode = 'SYNC' | 'ASYNC' | 'FASTSYNC';

export interface BrokerDatabase {
  readonly label: string;
  readonly identifier: string;
  connectIdentifier: string;
  logXptMode: LogTransportMode;
  properties: Record<string, string>;
  serving: boolean;
  disabled: boolean;
  needsReinstate: boolean;
}

export interface BrokerObserver {
  readonly name: string;
  readonly host: string;
}

export interface FastStartFailover {
  enabled: boolean;
  threshold: number;
  lagLimit: number;
  errors: number[];
  health: Record<string, boolean>;
}

export interface BrokerConfiguration {
  created: boolean;
  enabled: boolean;
  everEnabled: boolean;
  configurationName: string;
  primaryName: string;
  self: string;
  divergenceScn: number;
  protectionMode: ProtectionMode;
  properties: Record<string, string>;
  fsfo: FastStartFailover;
  observers: BrokerObserver[];
  databases: Map<string, BrokerDatabase>;
}

export const BROKER_CONFIGURATION_PARAMETER = '_dg_broker_config';
export const LOG_XPT_MODE = 'LogXptMode';
export const FAST_START_FAILOVER_TARGET = 'FastStartFailoverTarget';
export const DG_CONNECT_IDENTIFIER = 'DGConnectIdentifier';
export const ANY_TARGET = 'any';
const MONITORED = '(monitor)';

const DEFAULT_HEALTH_CONDITIONS: Readonly<Record<string, boolean>> = {
  'Corrupted Controlfile': true, 'Corrupted Dictionary': true, 'Inaccessible Logfile': false, 'Stuck Archiver': false, 'Datafile Write Errors': true,
};

export function emptyBrokerConfiguration(): BrokerConfiguration {
  return {
    created: false, enabled: false, everEnabled: false, configurationName: '', primaryName: '', self: '', divergenceScn: 0, protectionMode: 'MAXIMUM PERFORMANCE',
    properties: {}, fsfo: { enabled: false, threshold: 30, lagLimit: 30, errors: [], health: { ...DEFAULT_HEALTH_CONDITIONS } }, observers: [], databases: new Map(),
  };
}

export function brokerDatabase(label: string, identifier: string, connectIdentifier: string): BrokerDatabase {
  return { label, identifier, connectIdentifier, logXptMode: 'ASYNC', properties: {}, serving: true, disabled: false, needsReinstate: false };
}

export function serializeBrokerConfiguration(state: BrokerConfiguration, self: string): string {
  return JSON.stringify({ ...state, self, databases: [...state.databases] });
}

export function brokerConfigurationOf(holder: { getParameter(name: string): string | undefined }): BrokerConfiguration {
  const stored = holder.getParameter(BROKER_CONFIGURATION_PARAMETER);
  if (stored === undefined || stored === '') return emptyBrokerConfiguration();
  const parsed = JSON.parse(stored) as Omit<BrokerConfiguration, 'databases'> & { databases: [string, BrokerDatabase][] };
  return { ...emptyBrokerConfiguration(), ...parsed, databases: new Map(parsed.databases) };
}

export function primaryOf(state: BrokerConfiguration): BrokerDatabase | undefined {
  return state.databases.get(state.primaryName);
}

export function standbysOf(state: BrokerConfiguration): [string, BrokerDatabase][] {
  return [...state.databases].filter(([name]) => name !== state.primaryName);
}

export function labelOf(state: BrokerConfiguration, name: string): string {
  return state.databases.get(name)?.label ?? name;
}

export function failoverTargetProperty(state: BrokerConfiguration): string {
  return primaryOf(state)?.properties[FAST_START_FAILOVER_TARGET] ?? '';
}

export function activeFailoverTarget(state: BrokerConfiguration): string | null {
  const candidates = potentialFailoverTargets(state);
  return candidates[0] ?? null;
}

export function potentialFailoverTargets(state: BrokerConfiguration): string[] {
  const wanted = failoverTargetProperty(state);
  const standbys = standbysOf(state).map(([name]) => name);
  if (wanted === '') return [];
  if (wanted.toLowerCase() === ANY_TARGET) return standbys;
  return wanted.split(',').map((name) => name.trim().toUpperCase()).filter((name) => standbys.includes(name));
}

const CONFIGURATION_DEFAULTS: readonly (readonly [string, string])[] = [
  ['FastStartFailoverThreshold', '30'],
  ['OperationTimeout', '30'],
  ['TraceLevel', 'USER'],
  ['FastStartFailoverLagLimit', '30'],
  ['CommunicationTimeout', '180'],
  ['ObserverReconnect', '0'],
  ['FastStartFailoverAutoReinstate', 'TRUE'],
  ['FastStartFailoverPmyShutdown', 'TRUE'],
  ['BystandersFollowRoleChange', 'ALL'],
  ['ObserverOverride', 'FALSE'],
  ['ExternalDestination1', ''],
  ['ExternalDestination2', ''],
  ['PrimaryLostWriteAction', 'CONTINUE'],
];
const SERVICE_NAME_PROPERTY = 'ConfigurationWideServiceName';

export function configurationProperties(state: BrokerConfiguration): [string, string][] {
  const evaluated: Record<string, string> = {
    FastStartFailoverThreshold: String(state.fsfo.threshold),
    FastStartFailoverLagLimit: String(state.protectionMode === 'MAXIMUM PERFORMANCE' ? state.fsfo.lagLimit : 0),
  };
  return [
    ...CONFIGURATION_DEFAULTS.map(([name, initial]): [string, string] => [name, evaluated[name] ?? state.properties[name] ?? initial]),
    [SERVICE_NAME_PROPERTY, state.properties[SERVICE_NAME_PROPERTY] ?? `${state.databases.keys().next().value ?? state.primaryName}_CFG`],
  ];
}

const COMMON_DEFAULTS: readonly (readonly [string, string])[] = [
  ['ObserverConnectIdentifier', ''], [FAST_START_FAILOVER_TARGET, ''], ['PreferredObserverHosts', ''], ['LogShipping', 'ON'], ['RedoRoutes', ''], [LOG_XPT_MODE, 'ASYNC'], ['DelayMins', '0'],
  ['Binding', 'optional'], ['MaxFailure', '0'], ['ReopenSecs', '300'], ['NetTimeout', '30'], ['RedoCompression', 'DISABLE'], ['PreferredApplyInstance', ''], ['ApplyInstanceTimeout', '0'],
  ['ApplyLagThreshold', '30'], ['TransportLagThreshold', '30'], ['TransportDisconnectedThreshold', '30'],
];
const STANDBY_ONLY_DEFAULTS: readonly (readonly [string, string])[] = [['ApplyParallel', 'AUTO'], ['ApplyInstances', '0'], ['StandbyFileManagement', '']];
const ARCHIVING_DEFAULTS: readonly (readonly [string, string])[] = [
  ['ArchiveLagTarget', '0'], ['LogArchiveMaxProcesses', '0'], ['LogArchiveMinSucceedDest', '0'], ['DataGuardSyncLatency', '0'], ['LogArchiveTrace', '0'], ['LogArchiveFormat', ''],
];
const NAME_CONVERSION_DEFAULTS: readonly (readonly [string, string])[] = [['DbFileNameConvert', ''], ['LogFileNameConvert', '']];
const LOCATION_DEFAULTS: readonly (readonly [string, string])[] = [['ArchiveLocation', ''], ['AlternateLocation', ''], ['StandbyArchiveLocation', ''], ['StandbyAlternateLocation', '']];
const MONITORED_PROPERTIES = ['InconsistentProperties', 'InconsistentLogXptProps', 'LogXptStatus', 'SendQEntries', 'RecvQEntries'];
const MONITORED_AFTER_HOST = ['TopWaitEvents', 'SidName'];

export interface BrokerHostIdentity {
  readonly hostName: string;
  readonly instanceName: string;
}

export function databaseProperties(state: BrokerConfiguration, name: string, host: BrokerHostIdentity): [string, string][] {
  const database = state.databases.get(name);
  if (database === undefined) return [];
  const standby = name !== state.primaryName;
  const target = activeFailoverTarget(state);
  const evaluated: Record<string, string> = {
    [LOG_XPT_MODE]: database.logXptMode,
    ...(state.fsfo.enabled && standby ? { [FAST_START_FAILOVER_TARGET]: name === target ? labelOf(state, state.primaryName) : '' } : {}),
  };
  const values = ([property, initial]: readonly [string, string]): [string, string] => [property, evaluated[property] ?? database.properties[property] ?? initial];
  const staticIdentifier = `(DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=${host.hostName})(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=${name}_DGMGRL)(INSTANCE_NAME=${host.instanceName})(SERVER=DEDICATED)))`;
  return [
    [DG_CONNECT_IDENTIFIER, database.connectIdentifier],
    ...COMMON_DEFAULTS.map(values),
    ...(standby ? STANDBY_ONLY_DEFAULTS.map(values) : []),
    ...ARCHIVING_DEFAULTS.map(values),
    ...(standby ? NAME_CONVERSION_DEFAULTS.map(values) : []),
    ...LOCATION_DEFAULTS.map(values),
    ...MONITORED_PROPERTIES.map((property): [string, string] => [property, MONITORED]),
    ['HostName', host.hostName],
    ['StaticConnectIdentifier', database.properties.StaticConnectIdentifier ?? staticIdentifier],
    ...MONITORED_AFTER_HOST.map((property): [string, string] => [property, MONITORED]),
  ];
}

const FIXED_PROPERTIES = new Set([...MONITORED_PROPERTIES, ...MONITORED_AFTER_HOST, 'HostName']);
const WHOLE_NUMBER = /^\d+$/;
const ONE_OF: Readonly<Record<string, readonly string[]>> = {
  LogShipping: ['ON', 'OFF'], Binding: ['OPTIONAL', 'MANDATORY'], TraceLevel: ['USER', 'SUPPORT'], BystandersFollowRoleChange: ['ALL', 'NONE'],
  FastStartFailoverAutoReinstate: ['TRUE', 'FALSE'], FastStartFailoverPmyShutdown: ['TRUE', 'FALSE'], ObserverOverride: ['TRUE', 'FALSE'],
};

export function isSettableProperty(property: string): boolean {
  return !FIXED_PROPERTIES.has(property);
}

export function acceptsPropertyValue(property: string, initial: string, value: string): boolean {
  const choices = ONE_OF[property];
  if (choices !== undefined) return choices.includes(value.toUpperCase());
  return !WHOLE_NUMBER.test(initial) || WHOLE_NUMBER.test(value);
}

export function redoDestination(database: BrokerDatabase): string {
  const setting = (property: string): string => database.properties[property] ?? COMMON_DEFAULTS.find(([known]) => known === property)?.[1] ?? '';
  const transport = { SYNC: 'SYNC AFFIRM', FASTSYNC: 'SYNC NOAFFIRM', ASYNC: 'ASYNC NOAFFIRM' }[database.logXptMode];
  return [
    `service="${database.identifier}", ${transport} delay=${setting('DelayMins')} ${setting('Binding').toLowerCase()} compression=${setting('RedoCompression').toLowerCase()}`,
    `max_failure=${setting('MaxFailure')} reopen=${setting('ReopenSecs')} db_unique_name="${database.label}" net_timeout=${setting('NetTimeout')}, valid_for=(online_logfile,all_roles)`,
  ].join(' ');
}

export function dataGuardConfigValue(state: BrokerConfiguration): string {
  return `dg_config=(${[...state.databases.values()].map(({ label }) => label).join(',')})`;
}
