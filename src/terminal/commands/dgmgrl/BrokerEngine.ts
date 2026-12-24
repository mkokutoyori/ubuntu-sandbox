import type { HostCapableDevice } from '@/network';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import type { OracleInstance } from '@/database/oracle/OracleInstance';
import { StandbyDatabase, type ProtectionMode } from '@/database/oracle/dataguard/DataGuardConfiguration';
import { readArchiveDestinations } from '@/database/oracle/dataguard/ArchiveDestination';
import {
  ANY_TARGET, BROKER_CONFIGURATION_PARAMETER, DG_CONNECT_IDENTIFIER, FAST_START_FAILOVER_TARGET, LOG_XPT_MODE, acceptsPropertyValue, activeFailoverTarget, brokerConfigurationOf, brokerDatabase, configurationProperties,
  dataGuardConfigValue, databaseProperties, emptyBrokerConfiguration, failoverTargetProperty, isSettableProperty, labelOf, potentialFailoverTargets, primaryOf, redoDestination, serializeBrokerConfiguration, standbysOf,
  type BrokerConfiguration, type BrokerDatabase, type LogTransportMode,
} from '@/database/oracle/dataguard/broker/BrokerConfiguration';
import { commandForm, readCommand, type CommandArguments, type CommandForm } from '@/database/oracle/dataguard/broker/BrokerGrammar';
import { DGMGRL_MESSAGES, brokerMessage, brokerNotStarted, objectNotFound, refused, undetermined } from '@/database/oracle/dataguard/broker/BrokerMessages';
import { answerLines, brokerStatement, decodeBrokerRequest, encodeAnswer, type BrokerLink, type BrokerRequest, type ObservedConfiguration } from './BrokerRequest';
import { registerBrokerCommandRunner } from '@/adapters/OracleBrokerDmon';
import { getDefaultScheduler } from '@/events/Scheduler';
import { primaryIpv4 } from '../oracleNet';
import {
  failoverModeLabel, memberIssues, showConfiguration, showDatabase, showFastStartFailover, showObserver, switchoverKeepsProtection, validateDatabase, type MemberFacts, type MemberReader, type MemberReading,
} from './BrokerReports';
import { remoteExecute, type RemoteLogon } from './RemoteStatements';

const PROTECTION_WORDS: Readonly<Record<string, ProtectionMode>> = {
  MAXPERFORMANCE: 'MAXIMUM PERFORMANCE',
  MAXAVAILABILITY: 'MAXIMUM AVAILABILITY',
  MAXPROTECTION: 'MAXIMUM PROTECTION',
};
const TRANSPORT_MODES: readonly LogTransportMode[] = ['SYNC', 'ASYNC', 'FASTSYNC'];
const START_APPLY = 'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE DISCONNECT FROM SESSION';
const MAX_OBSERVERS = 3;
const HIGHEST_ERROR_CODE = 65535;
const DONE = 'Database altered.';

const FOR_THE_PRIMARY = /^(ADD|ENABLE|DISABLE|REMOVE|EDIT|STOP|REGISTER|REINSTATE|SWITCHOVER|SHOW\s+OBSERVER)\b/i;
const CHANGES_THE_CONFIGURATION = /^(CREATE|ADD|ENABLE|DISABLE|REMOVE|EDIT|STOP|REGISTER|REINSTATE)\b/i;
const NEEDS_ENABLED_CONFIGURATION = /^(ENABLE|DISABLE)\s+FAST_START\s+FAILOVER$/i;
const REFUSED_UNDER_FAST_START_FAILOVER = /^(DISABLE\s+CONFIGURATION|REMOVE\s+(CONFIGURATION|DATABASE)|EDIT\s+CONFIGURATION\s+SET\s+PROTECTION\s+MODE)\b/i;

const isQuoted = (token: string): boolean => /^['"]/.test(token);
const unquote = (token = ''): string => token.trim().replace(/^['"]|['"]$/g, '');
const labelTyped = (token = ''): string => (isQuoted(token) ? unquote(token) : token.toLowerCase());
const keyTyped = (token = ''): string => unquote(token).toUpperCase();

export function brokerIdentifierOf(device: HostCapableDevice, instance: OracleInstance): string {
  return `${primaryIpv4(device) ?? 'localhost'}:1521/${instance.config.sid.toUpperCase()}`;
}

export function askBroker(device: HostCapableDevice, identifier: string, request: BrokerRequest, logon?: RemoteLogon): string[] {
  const sent = remoteExecute(device, identifier, [brokerStatement(request)], logon);
  return sent.ok === true ? answerLines(sent.outputs[0]) : refused(sent.error);
}

const alertCursors = new WeakMap<OracleInstance, number>();

function raisedCondition(instance: OracleInstance, state: BrokerConfiguration): boolean {
  const log = instance.getAlertLog();
  const from = alertCursors.get(instance) ?? log.length;
  alertCursors.set(instance, log.length);
  const { health, errors } = state.fsfo;
  const failing: readonly (readonly [string, boolean])[] = [
    ['Stuck Archiver', instance.archiverStuck], ['Datafile Write Errors', instance.datafileWriteError], ['Inaccessible Logfile', instance.logfileInaccessible],
    ['Corrupted Controlfile', instance.controlfileCorrupt], ['Corrupted Dictionary', instance.dictionaryCorrupt],
  ];
  return failing.some(([condition, raised]) => health[condition] && raised)
    || log.slice(from).some((line) => [...line.matchAll(/ORA-0*(\d+)/g)].some((found) => errors.includes(Number(found[1]))));
}

function serviceDestination(instance: OracleInstance, name: string): ReturnType<typeof readArchiveDestinations>[number] | undefined {
  return readArchiveDestinations(instance.getAllParameters()).find(({ kind, dbUniqueName, target }) => kind === 'SERVICE' && (dbUniqueName ?? target).toUpperCase() === name);
}

function setIfDifferent(instance: OracleInstance, parameter: string, value: string): void {
  if ((instance.getParameter(parameter) ?? '') !== value) instance.setParameter(parameter, value, 'BOTH');
}

function shipTo(instance: OracleInstance, name: string, database: BrokerDatabase, shipping: boolean): void {
  const slot = serviceDestination(instance, name)?.destId ?? readArchiveDestinations(instance.getAllParameters()).find(({ destId, kind }) => destId >= 2 && kind === 'UNSET')?.destId ?? 2;
  setIfDifferent(instance, `log_archive_dest_${slot}`, redoDestination(database));
  setIfDifferent(instance, `log_archive_dest_state_${slot}`, shipping && database.properties.LogShipping !== 'OFF' ? 'ENABLE' : 'RESET');
}

function stopShippingTo(instance: OracleInstance, name: string): void {
  const destination = serviceDestination(instance, name);
  if (destination !== undefined) instance.setParameter(`log_archive_dest_${destination.destId}`, '', 'BOTH');
}

function stopAllShipping(instance: OracleInstance): void {
  for (const { kind, destId } of readArchiveDestinations(instance.getAllParameters())) if (kind === 'SERVICE') instance.setParameter(`log_archive_dest_${destId}`, '', 'BOTH');
}

function alignInstance(instance: OracleInstance, state: BrokerConfiguration): void {
  if (!state.created) return;
  if (!state.enabled) return;
  setIfDifferent(instance, 'log_archive_config', dataGuardConfigValue(state));
  instance.guardBrokerResources(state.fsfo.enabled && state.self === state.primaryName);
  const own = state.databases.get(state.self);
  if (own === undefined || own.disabled || own.needsReinstate) return;
  if (instance.databaseRole === 'PRIMARY') {
    if (state.self !== state.primaryName) return;
    for (const [name, database] of standbysOf(state)) {
      if (database.disabled || database.needsReinstate) stopShippingTo(instance, name);
      else shipTo(instance, name, database, own.serving);
    }
    return;
  }
  stopAllShipping(instance);
  if (own.serving && !instance.managedRecoveryActive) instance.startManagedRecovery();
  if (!own.serving && instance.managedRecoveryActive) instance.stopManagedRecovery();
}

function leaveConfiguration(instance: OracleInstance, preserveDestinations: boolean): void {
  if (!preserveDestinations) stopAllShipping(instance);
  setIfDifferent(instance, 'log_archive_config', 'nodg_config');
}

function lagsOf(instance: OracleInstance): { transportLag: number | null; applyLag: number | null } {
  if (instance.databaseRole === 'PRIMARY') return { transportLag: null, applyLag: null };
  return { transportLag: 0, applyLag: instance.applyLagSeconds() };
}

function factsOf(device: HostCapableDevice, instance: OracleInstance): MemberFacts {
  const shipping = readArchiveDestinations(instance.getAllParameters()).filter(({ kind, state }) => kind === 'SERVICE' && state === 'ENABLE');
  return {
    dbUniqueName: instance.dbUniqueName,
    instanceName: instance.config.sid,
    hostName: (device as { getHostname?: () => string }).getHostname?.() ?? device.getId(),
    brokerRunning: instance.brokerRunning,
    applying: instance.managedRecoveryActive,
    openReadOnly: instance.state === 'OPEN' && instance.databaseRole !== 'PRIMARY',
    standbyLogs: instance.getStandbyLogs().length,
    onlineLogs: instance.getRedoLogGroups().length,
    ...lagsOf(instance),
    protectionReached: instance.databaseRole !== 'PRIMARY' || instance.protectionLevel === instance.protectionMode,
    transportFailing: shipping.some(({ destId }) => instance.getTransportState(destId)?.status === 'ERROR'),
  };
}

function readMember(device: HostCapableDevice, identifier: string): MemberReading {
  const sent = remoteExecute(device, identifier, [brokerStatement({ kind: 'facts' })]);
  if (sent.ok === false) return { reached: false, error: sent.error };
  try { return { reached: true, facts: JSON.parse(answerLines(sent.outputs[0])[0]) as MemberFacts }; } catch { return { reached: false, error: ORACLE_ERRORS.ORA_16664 }; }
}

function memberReader(device: HostCapableDevice, instance: OracleInstance, state: BrokerConfiguration): MemberReader {
  const readings = new Map<string, MemberReading>();
  const readOnce = (name: string): MemberReading => {
    if (name === state.self) return { reached: true, facts: factsOf(device, instance) };
    const reading = readMember(device, state.databases.get(name)?.identifier ?? '');
    if (reading.reached === false || name === state.primaryName) return reading;
    return { reached: true, facts: { ...reading.facts, transportLag: transportLagTo(device, instance, state, name) } };
  };
  return (name) => {
    const known = readings.get(name) ?? readOnce(name);
    readings.set(name, known);
    return name === state.self && name !== state.primaryName && known.reached === true ? { reached: true, facts: { ...known.facts, transportLag: transportLagTo(device, instance, state, name) } } : known;
  };
}

function transportLagTo(device: HostCapableDevice, instance: OracleInstance, state: BrokerConfiguration, name: string): number | null {
  if (state.self === state.primaryName) {
    const destination = serviceDestination(instance, name);
    return destination === undefined ? null : instance.transportLagSeconds(destination.destId, getDefaultScheduler().now());
  }
  const sent = remoteExecute(device, primaryOf(state)?.identifier ?? '', [brokerStatement({ kind: 'lag', member: name })]);
  if (sent.ok === false) return null;
  const [lag] = answerLines(sent.outputs[0]);
  return /^\d+$/.test(lag) ? Number(lag) : null;
}

function distribute(device: HostCapableDevice, instance: OracleInstance, state: BrokerConfiguration, formerly: ReadonlyMap<string, BrokerDatabase>): void {
  for (const [name, database] of new Map([...formerly, ...state.databases])) {
    if (name === state.self || database.needsReinstate) continue;
    const stored = state.databases.has(name) ? serializeBrokerConfiguration(state, name) : serializeBrokerConfiguration(emptyBrokerConfiguration(), '');
    remoteExecute(device, database.identifier, [`ALTER SYSTEM SET "${BROKER_CONFIGURATION_PARAMETER}"='${stored}' SCOPE=BOTH`, brokerStatement({ kind: 'align' })]);
  }
  instance.setParameter(BROKER_CONFIGURATION_PARAMETER, serializeBrokerConfiguration(state, state.self), 'BOTH');
  alignInstance(instance, state);
}

function protectionLost(state: BrokerConfiguration, withoutMember: string): boolean {
  if (state.protectionMode === 'MAXIMUM PERFORMANCE') return false;
  return !standbysOf(state).some(([name, { logXptMode, disabled, needsReinstate }]) => name !== withoutMember && logXptMode !== 'ASYNC' && !disabled && !needsReinstate);
}

interface Broker {
  readonly device: HostCapableDevice;
  readonly instance: OracleInstance;
  readonly state: BrokerConfiguration;
  readonly read: MemberReader;
  readonly nowMs: number;
}

type Handler = (broker: Broker, given: CommandArguments, logon: SwitchoverLogon) => string[];

function createConfiguration({ device, instance, state }: Broker, given: CommandArguments): string[] {
  if (state.created) return refused(ORACLE_ERRORS.ORA_16504);
  const primary = keyTyped(given.name);
  if (primary !== instance.dbUniqueName) return refused(ORACLE_ERRORS.ORA_16642);
  Object.assign(state, emptyBrokerConfiguration(), {
    created: true, configurationName: labelTyped(given.configuration), primaryName: primary, self: primary, protectionMode: instance.protectionMode,
    databases: new Map([[primary, brokerDatabase(labelTyped(given.name), brokerIdentifierOf(device, instance), unquote(given.identifier))]]),
  });
  instance.dataGuard.configurationName = state.configurationName.toUpperCase();
  return [brokerMessage(DGMGRL_MESSAGES.CONFIGURATION_CREATED, state.configurationName, labelOf(state, primary))];
}

function addDatabase({ device, instance, state }: Broker, given: CommandArguments): string[] {
  const name = keyTyped(given.name);
  const identifier = unquote(given.identifier);
  if (state.databases.has(name)) return refused(ORACLE_ERRORS.ORA_16557);
  const reading = readMember(device, identifier);
  if (reading.reached === false) return refused(reading.error);
  if (reading.facts.dbUniqueName !== name) return refused(ORACLE_ERRORS.ORA_16642);
  state.databases.set(name, brokerDatabase(labelTyped(given.name), identifier, identifier));
  instance.dataGuard.addStandby(new StandbyDatabase({ dbUniqueName: name, host: identifier, role: 'PHYSICAL STANDBY' }));
  return [brokerMessage(DGMGRL_MESSAGES.DATABASE_ADDED, labelOf(state, name))];
}

function removeConfiguration({ instance, state }: Broker, preserveDestinations: boolean): string[] {
  leaveConfiguration(instance, preserveDestinations);
  Object.assign(state, emptyBrokerConfiguration());
  return [DGMGRL_MESSAGES.CONFIGURATION_REMOVED];
}

function removeDatabase({ instance, state }: Broker, given: CommandArguments): string[] {
  const name = keyTyped(given.name);
  if (!state.databases.has(name)) return objectNotFound(labelTyped(given.name));
  if (name === state.primaryName) return [DGMGRL_MESSAGES.PRIMARY_NOT_REMOVABLE];
  if (failoverTargetProperty(state).toUpperCase().split(',').includes(name)) return refused(ORACLE_ERRORS.ORA_16867);
  if (protectionLost(state, name)) return refused(ORACLE_ERRORS.ORA_16627);
  const label = labelOf(state, name);
  state.databases.delete(name);
  instance.dataGuard.removeStandby(name);
  stopShippingTo(instance, name);
  return [brokerMessage(DGMGRL_MESSAGES.DATABASE_REMOVED, label)];
}

function toggleDatabase({ state }: Broker, token: string | undefined, enabling: boolean): string[] {
  const name = keyTyped(token);
  const database = state.databases.get(name);
  if (database === undefined) return objectNotFound(labelTyped(token));
  if (enabling && !state.enabled) return refused(ORACLE_ERRORS.ORA_16569);
  if (name === state.primaryName) return enabling ? [DGMGRL_MESSAGES.ENABLED] : refused(ORACLE_ERRORS.ORA_16585);
  if (enabling && database.needsReinstate) return refused(ORACLE_ERRORS.ORA_16661);
  if (!enabling && state.fsfo.enabled) return refused(ORACLE_ERRORS.ORA_16654);
  if (!enabling && protectionLost(state, name)) return refused(ORACLE_ERRORS.ORA_16627);
  database.disabled = !enabling;
  return [enabling ? DGMGRL_MESSAGES.ENABLED : DGMGRL_MESSAGES.DISABLED];
}

function editState({ state, read }: Broker, given: CommandArguments): string[] {
  const name = keyTyped(given.name);
  const database = state.databases.get(name);
  if (database === undefined) return objectNotFound(labelTyped(given.name));
  const wanted = keyTyped(given.state);
  const service = name === state.primaryName ? 'TRANSPORT' : 'APPLY';
  if (wanted !== `${service}-ON` && wanted !== `${service}-OFF`) return refused(ORACLE_ERRORS.ORA_16516);
  if (!answers(read(name))) return refused(ORACLE_ERRORS.ORA_16664);
  database.serving = wanted.endsWith('-ON');
  return [DGMGRL_MESSAGES.SUCCEEDED];
}

const answers = (reading: MemberReading): boolean => reading.reached === true && reading.facts.brokerRunning;

function editDatabase({ state, read }: Broker, given: CommandArguments): string[] {
  const name = keyTyped(given.name);
  const database = state.databases.get(name);
  if (database === undefined) return objectNotFound(labelTyped(given.name));
  const wanted = unquote(given.property).toLowerCase();
  const value = unquote(given.value);
  const known = databaseProperties(state, name, { hostName: '', instanceName: '' }).find(([property]) => property.toLowerCase() === wanted);
  if (known === undefined || !isSettableProperty(known[0])) return refused(ORACLE_ERRORS.ORA_16538);
  const [property, current] = known;
  if (state.enabled && !database.disabled && !database.needsReinstate && !answers(read(name))) return refused(ORACLE_ERRORS.ORA_16664);
  if (property === LOG_XPT_MODE) {
    const mode = TRANSPORT_MODES.find((candidate) => candidate === value.toUpperCase());
    if (mode === undefined) return refused(ORACLE_ERRORS.ORA_16790);
    const reading = read(name);
    if (mode !== 'ASYNC' && reading.reached === true && reading.facts.standbyLogs === 0) return refused(ORACLE_ERRORS.ORA_16789);
    if (mode === 'ASYNC' && name !== state.primaryName && protectionLost(state, name)) return refused(ORACLE_ERRORS.ORA_16627);
    database.logXptMode = mode;
  } else if (property === FAST_START_FAILOVER_TARGET) {
    const targets = value.split(',').map((target) => target.trim()).filter((target) => target !== '');
    const valid = value.toLowerCase() === ANY_TARGET || targets.every((target) => state.databases.has(target.toUpperCase()) && target.toUpperCase() !== name);
    if (!valid) return refused(ORACLE_ERRORS.ORA_16902);
    if (state.fsfo.enabled && value.toLowerCase() !== ANY_TARGET && !targets.some((target) => target.toUpperCase() === activeFailoverTarget(state))) return refused(ORACLE_ERRORS.ORA_16654);
    database.properties[property] = value;
  } else if (property === DG_CONNECT_IDENTIFIER) {
    state.databases.set(name, { ...database, connectIdentifier: value, identifier: name === state.primaryName ? database.identifier : value });
  } else {
    if (!acceptsPropertyValue(property, current, value)) return refused(ORACLE_ERRORS.ORA_16790);
    database.properties[property] = value;
  }
  return [brokerMessage(DGMGRL_MESSAGES.PROPERTY_UPDATED, wanted)];
}

function editConfiguration({ state }: Broker, given: CommandArguments): string[] {
  const wanted = unquote(given.property).toLowerCase();
  const value = unquote(given.value);
  const known = configurationProperties(state).find(([property]) => property.toLowerCase() === wanted);
  if (known === undefined) return refused(ORACLE_ERRORS.ORA_16538);
  if (!acceptsPropertyValue(known[0], known[1], value)) return refused(ORACLE_ERRORS.ORA_16790);
  if (known[0] === 'FastStartFailoverThreshold') state.fsfo.threshold = Number(value);
  else if (known[0] === 'FastStartFailoverLagLimit') state.fsfo.lagLimit = Number(value);
  else state.properties[known[0]] = value.toUpperCase();
  return [brokerMessage(DGMGRL_MESSAGES.PROPERTY_UPDATED, wanted)];
}

function setProtection({ instance, state }: Broker, mode: ProtectionMode): string[] {
  if (mode !== 'MAXIMUM PERFORMANCE' && !standbysOf(state).some(([, { logXptMode, disabled }]) => logXptMode !== 'ASYNC' && !disabled)) return refused(ORACLE_ERRORS.ORA_16627);
  const answer = instance.setProtectionMode(mode);
  if (/ORA-16072/.test(answer)) return refused(ORACLE_ERRORS.ORA_16627);
  if (answer !== DONE) return refused(answer);
  state.protectionMode = mode;
  return [DGMGRL_MESSAGES.SUCCEEDED];
}

function toggleCondition({ instance, state }: Broker, token: string | undefined, enabling: boolean): string[] {
  const value = unquote(token);
  const { errors, health } = state.fsfo;
  if (/^\d+$/.test(value)) {
    const code = Number(value);
    if (code > HIGHEST_ERROR_CODE) return refused(ORACLE_ERRORS.ORA_16524);
    if (enabling && errors.includes(code)) return refused(ORACLE_ERRORS.ORA_16619);
    if (!enabling && !errors.includes(code)) return refused(ORACLE_ERRORS.ORA_16538);
    state.fsfo.errors = enabling ? [...errors, code] : errors.filter((known) => known !== code);
    if (enabling) alertCursors.set(instance, instance.getAlertLog().length);
    return [DGMGRL_MESSAGES.SUCCEEDED];
  }
  const condition = Object.keys(health).find((known) => known.toLowerCase() === value.toLowerCase());
  if (condition === undefined) return refused(ORACLE_ERRORS.ORA_16540);
  if (health[condition] === enabling) return refused(enabling ? ORACLE_ERRORS.ORA_16619 : ORACLE_ERRORS.ORA_16538);
  health[condition] = enabling;
  return [DGMGRL_MESSAGES.SUCCEEDED];
}

function enableFastStartFailover({ instance, state, read }: Broker): string[] {
  const standbys = standbysOf(state);
  const primary = primaryOf(state)!;
  if (failoverTargetProperty(state) === '' && standbys.length === 1) primary.properties[FAST_START_FAILOVER_TARGET] = standbys[0][1].label;
  const targets = potentialFailoverTargets(state);
  const eligible = targets.some((name) => {
    const { logXptMode, disabled, needsReinstate } = state.databases.get(name)!;
    const reading = read(name);
    const synchronized = state.protectionMode === 'MAXIMUM PERFORMANCE' || logXptMode !== 'ASYNC';
    return synchronized && !disabled && !needsReinstate && answers(reading) && reading.reached === true && reading.facts.standbyLogs > 0;
  });
  if (!eligible || instance.getStandbyLogs().length === 0) return refused(ORACLE_ERRORS.ORA_16693, [`  Potential Targets:  ${targets.length === 0 ? '(none)' : `"${failoverTargetProperty(state)}"`}`, '']);
  state.fsfo.enabled = true;
  return [...(instance.flashbackOn ? [] : [`Warning: ${ORACLE_ERRORS.ORA_16827}`, '']), `${failoverModeLabel(state)}.`];
}

function stopObserver({ state }: Broker, given: CommandArguments): string[] {
  const which = given.observer === undefined ? undefined : unquote(given.observer);
  if (state.observers.length === 0) return refused(ORACLE_ERRORS.ORA_16877);
  const all = which?.toUpperCase() === 'ALL' || (which === undefined && state.observers.length === 1);
  if (!all && !state.observers.some(({ name }) => name.toLowerCase() === which?.toLowerCase())) return refused(ORACLE_ERRORS.ORA_16873);
  state.observers = all ? [] : state.observers.filter(({ name }) => name.toLowerCase() !== which!.toLowerCase());
  return [DGMGRL_MESSAGES.OBSERVER_STOPPED];
}

function registerObserver({ state }: Broker, observer: string, host: string): string[] {
  const refusedToStart = (error: string): string[] => [`Error: ${error}`, '', DGMGRL_MESSAGES.OBSERVER_NOT_STARTED];
  if (state.observers.some(({ name }) => name.toLowerCase() === observer.toLowerCase())) return refusedToStart(ORACLE_ERRORS.ORA_16814);
  if (state.observers.length >= MAX_OBSERVERS) return refusedToStart(ORACLE_ERRORS.ORA_16647);
  state.observers.push({ name: observer, host });
  return [];
}

const pingParameter = (observer: string): string => `_dg_observer_${observer.toLowerCase()}`;

function recordPing({ instance, state, nowMs }: Broker, observer: string, targetAtMs: string): string[] {
  if (!state.observers.some(({ name }) => name === observer)) return ['unknown'];
  instance.setParameter(pingParameter(observer), `${nowMs},${targetAtMs}`, 'BOTH');
  if (!state.fsfo.enabled || !raisedCondition(instance, state)) return ['registered'];
  instance.logAlertEvent('Data Guard broker: a fast-start failover condition was raised, shutting down the primary');
  instance.shutdown('ABORT');
  return ['condition'];
}

const switchoverRefused = (state: BrokerConfiguration, error: string): string[] => [DGMGRL_MESSAGES.SWITCHOVER_NOW, ...refused(error), brokerMessage(DGMGRL_MESSAGES.SWITCHOVER_REFUSED, labelOf(state, state.primaryName))];

function switchoverObstacle({ state, read }: Broker, target: string): string | null {
  if (target === state.primaryName) return ORACLE_ERRORS.ORA_16558;
  const database = state.databases.get(target)!;
  if (!state.enabled) return ORACLE_ERRORS.ORA_16569;
  if (database.needsReinstate || database.disabled) return ORACLE_ERRORS.ORA_16541;
  if (!switchoverKeepsProtection(state, target)) return ORACLE_ERRORS.ORA_16627;
  return memberIssues(state, target, read).some(({ severity }) => severity === 'Error') ? ORACLE_ERRORS.ORA_16608 : null;
}

export interface SwitchoverLogon {
  readonly connectedTo: string;
  readonly byOperatingSystem: boolean;
  readonly role: string;
}

function connectionToNewPrimary(name: string, instanceName: string, logon: SwitchoverLogon): { lines: string[]; admitted: boolean } {
  if (logon.connectedTo === name) return { lines: [], admitted: true };
  const asked = [brokerMessage(DGMGRL_MESSAGES.CONNECTION_REQUIRED, name), DGMGRL_MESSAGES.CONNECTING];
  if (!logon.byOperatingSystem) return { lines: [...asked, brokerMessage(DGMGRL_MESSAGES.CONNECTED_TO, name), `Connected as ${logon.role}.`], admitted: true };
  return { lines: [...asked, ORACLE_ERRORS.ORA_01017, '', DGMGRL_MESSAGES.NO_LONGER_CONNECTED, '', brokerMessage(DGMGRL_MESSAGES.CONNECT_TO_INSTANCE, instanceName, name), ''], admitted: false };
}

function switchover(broker: Broker, { name: token }: CommandArguments, logon: SwitchoverLogon): string[] {
  const { device, instance, state, read } = broker;
  const target = keyTyped(token);
  if (!state.databases.has(target)) return objectNotFound(labelTyped(token));
  const obstacle = switchoverObstacle(broker, target);
  if (obstacle !== null) return switchoverRefused(state, obstacle);
  const reading = read(target);
  const targetInstance = reading.reached === true ? reading.facts.instanceName : target;
  const connection = connectionToNewPrimary(target, targetInstance, logon);
  if (!connection.admitted) return [DGMGRL_MESSAGES.SWITCHOVER_NOW, ...connection.lines];
  const former = state.primaryName;
  const formerInstance = instance.config.sid;
  const answer = instance.requestSwitchover(target);
  if (answer !== DONE) return switchoverRefused(state, answer);
  if (!logon.byOperatingSystem) instance.startup('MOUNT');
  remoteExecute(device, state.databases.get(target)!.identifier, ['ALTER DATABASE OPEN']);
  state.primaryName = target;
  distribute(device, instance, state, new Map());
  const startUp = [brokerMessage(DGMGRL_MESSAGES.STARTUP_REQUIRED, formerInstance, labelOf(state, former)), brokerMessage(DGMGRL_MESSAGES.STARTING_INSTANCE, formerInstance)];
  const opening = [DGMGRL_MESSAGES.SWITCHOVER_NOW, ...connection.lines, brokerMessage(DGMGRL_MESSAGES.NEW_PRIMARY_OPENING, labelOf(state, target)), ...startUp];
  if (logon.byOperatingSystem) return [...opening, ORACLE_ERRORS.ORA_01017, '', DGMGRL_MESSAGES.FINISH_SWITCHOVER, brokerMessage(DGMGRL_MESSAGES.START_AND_MOUNT, formerInstance, labelOf(state, former)), ''];
  const connected = brokerMessage(DGMGRL_MESSAGES.CONNECTED_TO, former);
  return [...opening, 'Connected to an idle instance.', 'ORACLE instance started.', connected, 'Database mounted.', connected, brokerMessage(DGMGRL_MESSAGES.SWITCHOVER_SUCCEEDED, labelTyped(token))];
}

function failover({ device, instance, state }: Broker, token: string | undefined, byObserver: boolean): string[] {
  const target = keyTyped(token);
  if (!state.databases.has(target)) return objectNotFound(labelTyped(token));
  const failed = (error: string): string[] => [DGMGRL_MESSAGES.FAILOVER_NOW, ...refused(error), DGMGRL_MESSAGES.FAILOVER_REFUSED];
  if (target === state.primaryName) return failed(ORACLE_ERRORS.ORA_16585);
  if (target !== state.self) return failed(ORACLE_ERRORS.ORA_16600);
  if (state.databases.get(target)!.needsReinstate) return failed(ORACLE_ERRORS.ORA_16661);
  const answer = instance.failover();
  if (answer !== DONE) return failed(answer);
  instance.openDatabase();
  const lost = state.primaryName;
  state.primaryName = target;
  state.databases.get(lost)!.needsReinstate = true;
  state.divergenceScn = instance.getCurrentScn();
  instance.dataGuard.protectionMode = state.protectionMode;
  state.fsfo.enabled = byObserver && state.fsfo.enabled;
  if (state.fsfo.enabled) state.databases.get(target)!.properties[FAST_START_FAILOVER_TARGET] = labelOf(state, lost);
  distribute(device, instance, state, new Map());
  return [DGMGRL_MESSAGES.FAILOVER_NOW, brokerMessage(DGMGRL_MESSAGES.FAILOVER_SUCCEEDED, labelTyped(token))];
}

function reinstate({ device, instance, state }: Broker, given: CommandArguments): string[] {
  const name = keyTyped(given.name);
  const typed = labelTyped(given.name);
  const database = state.databases.get(name);
  if (database === undefined) return objectNotFound(typed);
  const announced = brokerMessage(DGMGRL_MESSAGES.REINSTATING, typed);
  const failed = (error: string): string[] => [announced, ...refused(error), brokerMessage(DGMGRL_MESSAGES.NOT_REINSTATED, typed)];
  if (!database.needsReinstate) return failed(ORACLE_ERRORS.ORA_16815);
  for (const statement of [`FLASHBACK DATABASE TO BEFORE SCN ${state.divergenceScn}`, 'ALTER DATABASE CONVERT TO PHYSICAL STANDBY']) {
    const done = remoteExecute(device, database.identifier, [statement]);
    const problem = done.ok === false ? done.error : done.outputs[0].split('\n').find((line) => /^ORA-\d+/.test(line.trim()))?.trim();
    if (problem === undefined) continue;
    instance.logAlertEvent(`Data Guard broker: REINSTATE DATABASE ${name} failed on "${statement}": ${problem}`);
    return failed(ORACLE_ERRORS.ORA_16653);
  }
  database.needsReinstate = false;
  distribute(device, instance, state, new Map());
  remoteExecute(device, database.identifier, [START_APPLY]);
  instance.switchLogfile();
  return [announced, brokerMessage(DGMGRL_MESSAGES.REINSTATED, typed)];
}

function showProperty(properties: readonly (readonly [string, string])[], token: string): string[] {
  const known = properties.find(([property]) => property.toLowerCase() === unquote(token).toLowerCase());
  return known === undefined ? refused(ORACLE_ERRORS.ORA_16538) : [`  ${known[0]} = '${known[1]}'`];
}

function showDatabaseProperty({ state, read }: Broker, given: CommandArguments): string[] {
  const name = keyTyped(given.name);
  if (!state.databases.has(name)) return objectNotFound(labelTyped(given.name));
  const reading = read(name);
  const host = reading.reached === true ? reading.facts : { hostName: '', instanceName: name };
  return showProperty(databaseProperties(state, name, host), given.property ?? '');
}

const showDatabaseReport = (verbose: boolean): Handler => ({ state, read }, { name }) =>
  (state.databases.has(keyTyped(name)) ? showDatabase(state, keyTyped(name), read, verbose) : objectNotFound(labelTyped(name)));

const enableConfiguration: Handler = ({ state }) => {
  state.enabled = true;
  state.everEnabled = true;
  return [DGMGRL_MESSAGES.ENABLED];
};

const disableConfiguration: Handler = ({ state }) => {
  state.enabled = false;
  return [DGMGRL_MESSAGES.DISABLED];
};

const disableFastStartFailover: Handler = ({ state }) => {
  state.fsfo.enabled = false;
  return [DGMGRL_MESSAGES.DISABLED];
};

const showObservers: Handler = ({ instance, state, nowMs }) => showObserver(state, ({ name }) => {
  const [primaryAtMs, targetAtMs] = (instance.getParameter(pingParameter(name)) ?? '').split(',').map((at) => (at === '' ? null : Number(at)));
  return { primaryAtMs: primaryAtMs ?? null, targetAtMs: targetAtMs ?? null };
}, nowMs);

const validateMember: Handler = ({ state, read }, { name }) =>
  (state.databases.has(keyTyped(name)) ? validateDatabase(state, keyTyped(name), read, read(state.primaryName).reached) : objectNotFound(labelTyped(name)));

const FORMS: readonly CommandForm<Handler>[] = [
  commandForm('CREATE CONFIGURATION <configuration> [AS] PRIMARY DATABASE IS <name> CONNECT IDENTIFIER IS <identifier>', createConfiguration),
  commandForm('ADD DATABASE <name> AS CONNECT IDENTIFIER IS <identifier> [MAINTAINED AS PHYSICAL]', addDatabase),
  commandForm('ENABLE CONFIGURATION', enableConfiguration),
  commandForm('DISABLE CONFIGURATION', disableConfiguration),
  commandForm('ENABLE DATABASE <name>', (broker, { name }) => toggleDatabase(broker, name, true)),
  commandForm('DISABLE DATABASE <name>', (broker, { name }) => toggleDatabase(broker, name, false)),
  commandForm('REMOVE CONFIGURATION PRESERVE DESTINATIONS', (broker) => removeConfiguration(broker, true)),
  commandForm('REMOVE CONFIGURATION', (broker) => removeConfiguration(broker, false)),
  commandForm('REMOVE DATABASE <name> [PRESERVE DESTINATIONS]', removeDatabase),
  commandForm('SHOW CONFIGURATION', ({ state, read }) => showConfiguration(state, read, false)),
  commandForm('SHOW CONFIGURATION VERBOSE', ({ state, read }) => showConfiguration(state, read, true)),
  commandForm('SHOW CONFIGURATION <property>', ({ state }, { property }) => showProperty(configurationProperties(state), property ?? '')),
  commandForm('SHOW DATABASE VERBOSE <name>', showDatabaseReport(true)),
  commandForm('SHOW DATABASE <name>', showDatabaseReport(false)),
  commandForm('SHOW DATABASE <name> <property>', showDatabaseProperty),
  commandForm('SHOW INSTANCE [VERBOSE] <name> [<property>]', (_broker, { name }) => [brokerMessage(DGMGRL_MESSAGES.INSTANCE_NOT_FOUND, labelTyped(name))]),
  commandForm('SHOW FAST_START FAILOVER', ({ state }) => showFastStartFailover(state)),
  commandForm('SHOW OBSERVER', showObservers),
  commandForm('EDIT DATABASE <name> SET STATE = <state>', editState),
  commandForm('EDIT DATABASE <name> SET PROPERTY <property> = <value>', editDatabase),
  ...Object.entries(PROTECTION_WORDS).map(([word, mode]) => commandForm<Handler>(`EDIT CONFIGURATION SET PROTECTION MODE [AS] ${word}`, (broker) => setProtection(broker, mode))),
  commandForm('EDIT CONFIGURATION SET PROPERTY <property> = <value>', editConfiguration),
  commandForm('ENABLE FAST_START FAILOVER', enableFastStartFailover),
  commandForm('ENABLE FAST_START FAILOVER CONDITION <condition>', (broker, { condition }) => toggleCondition(broker, condition, true)),
  commandForm('DISABLE FAST_START FAILOVER [FORCE]', disableFastStartFailover),
  commandForm('DISABLE FAST_START FAILOVER CONDITION <condition>', (broker, { condition }) => toggleCondition(broker, condition, false)),
  commandForm('STOP OBSERVER [<observer>]', stopObserver),
  commandForm('VALIDATE DATABASE [VERBOSE] <name>', validateMember),
  commandForm('SWITCHOVER TO <name> [WAIT [<seconds>]]', switchover),
  commandForm('FAILOVER TO <name> [IMMEDIATE]', (broker, { name }) => failover(broker, name, false)),
  commandForm('REINSTATE DATABASE <name>', reinstate),
];

export function complaintAbout(typed: string): string[] | null {
  const reading = readCommand(typed, FORMS);
  return reading.understood === false ? reading.complaint : null;
}

function execute(broker: Broker, typed: string, logon: SwitchoverLogon): string[] {
  const { state } = broker;
  const reading = readCommand(typed, FORMS);
  if (reading.understood === false) return reading.complaint;
  const command = typed.trim().replace(/\s*;$/, '');
  const creating = /^CREATE\b/i.test(command);
  if (!state.created && !creating) return /^(REMOVE|ADD|STOP)\b/i.test(command) ? refused(ORACLE_ERRORS.ORA_16532) : undetermined(ORACLE_ERRORS.ORA_16532);
  if (state.fsfo.enabled && REFUSED_UNDER_FAST_START_FAILOVER.test(command)) return refused(ORACLE_ERRORS.ORA_16654);
  if (!state.enabled && NEEDS_ENABLED_CONFIGURATION.test(command)) return refused(ORACLE_ERRORS.ORA_16569);
  return reading.handler(broker, reading.given, logon);
}

const brokerOf = (device: HostCapableDevice, instance: OracleInstance, state: BrokerConfiguration): Broker => ({
  device, instance, state, read: memberReader(device, instance, state), nowMs: getDefaultScheduler().now(),
});

export function runBrokerCommand(device: HostCapableDevice, instance: OracleInstance, typed: string, link: BrokerLink): string[] {
  const state = brokerConfigurationOf(instance);
  const logon: SwitchoverLogon = { connectedTo: link.connectedTo ?? instance.dbUniqueName, byOperatingSystem: link.byOperatingSystem, role: link.role };
  const complaint = complaintAbout(typed);
  if (complaint !== null) return complaint;
  if (!instance.brokerRunning) return brokerNotStarted(typed);
  if (state.created && state.self !== state.primaryName && FOR_THE_PRIMARY.test(typed.trim())) {
    if (!state.enabled && /^\s*REMOVE\s+CONFIGURATION\b/i.test(typed)) return refused(ORACLE_ERRORS.ORA_16569);
    return askBroker(device, primaryOf(state)!.identifier, { kind: 'command', typed, link: { ...logon } });
  }
  const formerly = new Map(state.databases);
  const answer = execute(brokerOf(device, instance, state), typed, logon);
  if (CHANGES_THE_CONFIGURATION.test(typed.trim())) distribute(device, instance, state, formerly);
  return answer;
}

function observedConfiguration(state: BrokerConfiguration): ObservedConfiguration {
  return {
    primary: state.primaryName,
    primaryIdentifier: primaryOf(state)?.identifier ?? '',
    failover: { enabled: state.fsfo.enabled, threshold: state.fsfo.threshold, lagLimit: state.fsfo.lagLimit, target: activeFailoverTarget(state) },
    autoReinstate: configurationProperties(state).some(([name, value]) => name === 'FastStartFailoverAutoReinstate' && value === 'TRUE'),
    losesData: state.protectionMode === 'MAXIMUM PERFORMANCE',
    members: standbysOf(state).map(([name, { label, identifier, needsReinstate }]) => ({ name, label, identifier, needsReinstate })),
  };
}

export function answerBrokerRequest(device: HostCapableDevice, instance: OracleInstance, request: BrokerRequest): string[] {
  const state = brokerConfigurationOf(instance);
  switch (request.kind) {
    case 'command': return runBrokerCommand(device, instance, request.typed, request.link);
    case 'facts': return [JSON.stringify(factsOf(device, instance))];
    case 'align': alignInstance(instance, state); return [];
    case 'lag': return [String(transportLagTo(device, instance, state, request.member) ?? 'unknown')];
    case 'observed': return state.created && instance.brokerRunning ? [JSON.stringify(observedConfiguration(state))] : undetermined(instance.brokerRunning ? ORACLE_ERRORS.ORA_16532 : ORACLE_ERRORS.ORA_16525);
    case 'register': return changing(device, instance, state, (broker) => registerObserver(broker, request.observer, request.host));
    case 'ping': return recordPing(brokerOf(device, instance, state), request.observer, String(request.targetAtMs));
    case 'take-over': return failover(brokerOf(device, instance, state), `'${request.member}'`, true);
  }
}

function changing(device: HostCapableDevice, instance: OracleInstance, state: BrokerConfiguration, change: (broker: Broker) => string[]): string[] {
  const answer = change(brokerOf(device, instance, state));
  distribute(device, instance, state, new Map());
  return answer;
}

registerBrokerCommandRunner((device, database, text) => encodeAnswer(answerBrokerRequest(device, database.instance, decodeBrokerRequest(text))));
