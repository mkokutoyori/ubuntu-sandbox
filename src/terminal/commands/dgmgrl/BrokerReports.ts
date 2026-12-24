import { ORACLE_CONFIG, ORACLE_ERRORS, oracleError, oracleMessageTemplate } from '@/database/oracle/OracleConfig';
import type { ProtectionMode } from '@/database/oracle/dataguard/DataGuardConfiguration';
import {
  activeFailoverTarget, configurationProperties, databaseProperties, labelOf, potentialFailoverTargets, primaryOf, standbysOf,
  type BrokerConfiguration, type BrokerDatabase, type BrokerObserver,
} from '@/database/oracle/dataguard/broker/BrokerConfiguration';
import { DGMGRL_MESSAGES, brokerMessage } from '@/database/oracle/dataguard/broker/BrokerMessages';

export interface MemberFacts {
  readonly dbUniqueName: string;
  readonly instanceName: string;
  readonly hostName: string;
  readonly brokerRunning: boolean;
  readonly applying: boolean;
  readonly openReadOnly: boolean;
  readonly standbyLogs: number;
  readonly onlineLogs: number;
  readonly transportLag: number | null;
  readonly applyLag: number | null;
  readonly protectionReached: boolean;
  readonly transportFailing: boolean;
}

export type MemberReading = { readonly reached: true; readonly facts: MemberFacts } | { readonly reached: false; readonly error: string };

export interface MemberIssue {
  readonly severity: 'Error' | 'Warning';
  readonly text: string;
}

export type MemberReader = (name: string) => MemberReading;

export const PROTECTION_LABEL: Readonly<Record<ProtectionMode, string>> = {
  'MAXIMUM PERFORMANCE': 'MaxPerformance',
  'MAXIMUM AVAILABILITY': 'MaxAvailability',
  'MAXIMUM PROTECTION': 'MaxProtection',
};

export function failoverModeLabel(state: BrokerConfiguration): string {
  return state.protectionMode === 'MAXIMUM PERFORMANCE' ? 'Enabled in Potential Data Loss Mode' : 'Enabled in Zero Data Loss Mode';
}

const failoverLine = (state: BrokerConfiguration): string => `Fast-Start Failover: ${state.fsfo.enabled ? failoverModeLabel(state) : ' Disabled'}`;

function inactiveReason(state: BrokerConfiguration, database: BrokerDatabase): string | null {
  if (database.needsReinstate) return ORACLE_ERRORS.ORA_16661;
  if (database.disabled) return ORACLE_ERRORS.ORA_16749;
  return state.everEnabled ? null : ORACLE_ERRORS.ORA_16905;
}

const isInactive = (database: BrokerDatabase): boolean => database.needsReinstate || database.disabled;

function protectionWarnings(state: BrokerConfiguration): MemberIssue[] {
  const target = state.databases.get(activeFailoverTarget(state) ?? '');
  const belowMode: MemberIssue = { severity: 'Warning', text: ORACLE_ERRORS.ORA_16629 };
  if (!state.fsfo.enabled) return [belowMode];
  const unsynchronized: MemberIssue = { severity: 'Warning', text: ORACLE_ERRORS.ORA_16817 };
  return target !== undefined && isInactive(target) ? [unsynchronized, belowMode] : [unsynchronized];
}

export function memberIssues(state: BrokerConfiguration, name: string, read: MemberReader): MemberIssue[] {
  const database = state.databases.get(name);
  if (database === undefined || !state.enabled || isInactive(database)) return [];
  const reading = read(name);
  if (reading.reached === false) return [{ severity: 'Error', text: reading.error }];
  const { facts } = reading;
  if (!facts.brokerRunning) return [{ severity: 'Error', text: ORACLE_ERRORS.ORA_16525 }];
  const primary = name === state.primaryName;
  const issues: MemberIssue[] = [];
  if (primary && facts.transportFailing) issues.push({ severity: 'Error', text: ORACLE_ERRORS.ORA_16778 });
  if (!primary && database.serving && !facts.applying) issues.push({ severity: 'Error', text: ORACLE_ERRORS.ORA_16766 });
  if (facts.standbyLogs === 0) issues.push({ severity: 'Warning', text: ORACLE_ERRORS.ORA_16789 });
  if (state.fsfo.enabled && state.observers.length === 0 && (primary || name === activeFailoverTarget(state))) issues.push({ severity: 'Warning', text: ORACLE_ERRORS.ORA_16819 });
  if (primary && !facts.protectionReached) issues.push(...protectionWarnings(state));
  return issues;
}

const FAST_START_FAILOVER_WARNINGS: readonly string[] = [ORACLE_ERRORS.ORA_16817, ORACLE_ERRORS.ORA_16819];

function summarized(issues: readonly MemberIssue[]): readonly MemberIssue[] {
  if (issues.length < 2) return issues;
  if (issues.some(({ severity }) => severity === 'Error')) return [{ severity: 'Error', text: ORACLE_ERRORS.ORA_16810 }];
  const aboutFailover = issues.some(({ text }) => FAST_START_FAILOVER_WARNINGS.includes(text));
  return [{ severity: 'Warning', text: aboutFailover ? ORACLE_ERRORS.ORA_16824 : ORACLE_ERRORS.ORA_16809 }];
}

type Status = 'SUCCESS' | 'WARNING' | 'ERROR' | 'DISABLED';

function worstOf(issues: readonly MemberIssue[]): Status {
  if (issues.some(({ severity }) => severity === 'Error')) return 'ERROR';
  return issues.length > 0 ? 'WARNING' : 'SUCCESS';
}

function memberBlock(state: BrokerConfiguration, name: string, issues: readonly MemberIssue[]): string[] {
  const database = state.databases.get(name)!;
  if (name === state.primaryName) return [`  ${database.label} - Primary database`, ...issues.map(({ severity, text }) => `    ${severity}: ${text}`)];
  const target = state.fsfo.enabled && name === activeFailoverTarget(state) ? '(*) ' : '';
  const inactive = state.enabled && isInactive(database);
  return [
    `    ${database.label} - ${target}Physical standby database ${inactive ? '(disabled)' : ''}`,
    ...(inactive ? [`      ${inactiveReason(state, database)}`] : issues.map(({ severity, text }) => `      ${severity}: ${text}`)),
  ];
}

export function showConfiguration(state: BrokerConfiguration, read: MemberReader, verbose: boolean): string[] {
  const names = [state.primaryName, ...standbysOf(state).map(([name]) => name)];
  const issues = new Map(names.map((name) => [name, summarized(memberIssues(state, name, read))]));
  const blocks = names.map((name) => memberBlock(state, name, issues.get(name) ?? []));
  const members = blocks.flatMap((block, index) => (block.length > 1 && index < blocks.length - 1 ? [...block, ''] : block));
  const status = state.enabled ? worstOf([...issues.values()].flat()) : 'DISABLED';
  return [
    '', `Configuration - ${state.configurationName}`, '', `  Protection Mode: ${PROTECTION_LABEL[state.protectionMode]}`, '  Members:', ...members, '',
    ...(verbose && state.fsfo.enabled ? ['  (*) Fast-Start Failover target', ''] : []),
    ...(verbose ? ['  Properties:', ...propertyLines(configurationProperties(state)), ''] : []),
    failoverLine(state), ...(verbose && state.fsfo.enabled ? failoverSummary(state).filter((line) => line !== '' && !line.startsWith('  Protection Mode')) : []), '',
    'Configuration Status:', verbose || status === 'DISABLED' ? status : `${status}   (status updated 0 seconds ago)`, '',
  ];
}

const propertyLines = (properties: readonly (readonly [string, string])[]): string[] => properties.map(([name, value]) => `    ${name.padEnd(32)}= '${value}'`);

const agoLabel = (seconds: number): string => `${seconds} second${seconds === 1 ? '' : 's'} ago`;

const lagLine = (label: string, seconds: number | null): string => `  ${label.padEnd(20)}${seconds === null ? '(unknown)' : `${seconds} second${seconds === 1 ? '' : 's'} (computed 0 seconds ago)`}`;

function databaseStatus(state: BrokerConfiguration, name: string, reading: MemberReading, issues: readonly MemberIssue[]): string[] {
  const database = state.databases.get(name)!;
  const reason = isInactive(database) || !state.enabled ? inactiveReason(state, database) : null;
  if (!state.enabled || isInactive(database)) return [reason === null ? 'DISABLED' : `DISABLED - ${reason}`];
  const unread = brokerMessage(DGMGRL_MESSAGES.STATUS_NOT_RETRIEVED, database.label);
  if (reading.reached === false) return [unread, reading.error, oracleError(ORACLE_ERRORS.ORA_16625, database.label)];
  if (!reading.facts.brokerRunning) return [unread, ORACLE_ERRORS.ORA_16525, oracleError(ORACLE_ERRORS.ORA_16625, database.label)];
  return [worstOf(issues)];
}

function issueSection(issues: readonly MemberIssue[], severity: MemberIssue['severity']): string[] {
  const concerned = issues.filter((issue) => issue.severity === severity);
  return concerned.length === 0 ? [] : [`  Database ${severity}(s):`, ...concerned.map(({ text }) => `    ${text}`), ''];
}

export interface DiagnosticPaths {
  readonly alertLog: string;
  readonly brokerLog: string;
}

export function diagnosticPaths(dbUniqueName: string, instanceName: string): DiagnosticPaths {
  const trace = `${ORACLE_CONFIG.DIAG_TRACE}`;
  return { alertLog: `${trace}/alert_${instanceName}.log`, brokerLog: `${trace}/drc${instanceName}.log` };
}

export function showDatabase(state: BrokerConfiguration, name: string, read: MemberReader, verbose: boolean): string[] {
  const database = state.databases.get(name)!;
  const reading = read(name);
  const facts = reading.reached === true && reading.facts.brokerRunning ? reading.facts : null;
  const managed = state.enabled && !isInactive(database);
  const primary = name === state.primaryName;
  const issues = memberIssues(state, name, read).filter(() => facts !== null);
  const known = managed ? facts : null;
  const intended = !state.enabled ? 'OFFLINE' : `${primary ? 'TRANSPORT' : 'APPLY'}-${database.serving ? 'ON' : 'OFF'}`;
  const instanceName = reading.reached === true ? reading.facts.instanceName : name;
  const hostName = reading.reached === true ? reading.facts.hostName : '';
  const paths = diagnosticPaths(database.label, instanceName);
  return [
    '', `Database - ${database.label}`, '', `  Role:               ${primary ? 'PRIMARY' : 'PHYSICAL STANDBY'}`, `  Intended State:     ${intended}`,
    ...(primary ? [] : [
      lagLine('Transport Lag:', known === null ? null : known.transportLag),
      lagLine('Apply Lag:', known === null ? null : known.applyLag),
      `  Average Apply Rate: ${known !== null && known.applying ? '0 Byte/s' : '(unknown)'}`,
      ...(verbose && known !== null ? ['  Active Apply Rate:  0 Byte/s', '  Maximum Apply Rate: 0 Byte/s'] : []),
      `  Real Time Query:    ${known !== null && known.openReadOnly && known.applying ? 'ON' : 'OFF'}`,
    ]),
    '  Instance(s):', `    ${instanceName}`, '',
    ...issueSection(issues, 'Error'), ...issueSection(issues, 'Warning'),
    ...(verbose ? [
      '  Properties:', ...propertyLines(databaseProperties(state, name, { hostName, instanceName })), '',
      '  Log file locations:', `    Alert log               : ${paths.alertLog}`, `    Data Guard Broker log   : ${paths.brokerLog}`, '',
    ] : []),
    'Database Status:', ...databaseStatus(state, name, reading, issues), '',
  ];
}

function invalidTargetReason(state: BrokerConfiguration, name: string): string | null {
  const database = state.databases.get(name)!;
  if (isInactive(database)) return 'member is disabled';
  if (state.protectionMode !== 'MAXIMUM PERFORMANCE' && database.logXptMode === 'ASYNC') return 'effective redo transport mode is incompatible with the configuration protection mode';
  return null;
}

function failoverSummary(state: BrokerConfiguration): string[] {
  const target = state.fsfo.enabled ? activeFailoverTarget(state) : null;
  const potentials = potentialFailoverTargets(state);
  const lagLimit = state.protectionMode === 'MAXIMUM PERFORMANCE' ? state.fsfo.lagLimit : 0;
  const observer = state.observers[0]?.name ?? '(none)';
  const setting = (name: string): string => configurationProperties(state).find(([known]) => known === name)?.[1] ?? '';
  const reconnect = setting('ObserverReconnect');
  return [
    `  Protection Mode:    ${PROTECTION_LABEL[state.protectionMode]}`, `  Lag Limit:          ${lagLimit} seconds`, '', `  Threshold:          ${state.fsfo.threshold} seconds`,
    `  Active Target:      ${target === null ? '(none)' : labelOf(state, target)}`,
    `  Potential Targets:  ${potentials.length === 0 ? '(none)' : `"${potentials.map((name) => labelOf(state, name)).join(', ')}"`}`,
    ...potentials.map((name) => { const reason = invalidTargetReason(state, name); return `    ${labelOf(state, name)}    ${reason === null ? 'valid' : `invalid - ${reason}`}`; }),
    `  Observer:           ${observer}`, `  Shutdown Primary:   ${setting('FastStartFailoverPmyShutdown')}`, `  Auto-reinstate:     ${setting('FastStartFailoverAutoReinstate')}`,
    `  Observer Reconnect: ${reconnect === '0' ? '(none)' : `${reconnect} seconds`}`, `  Observer Override:  ${setting('ObserverOverride')}`,
  ];
}

export function showFastStartFailover(state: BrokerConfiguration): string[] {
  const errors = state.fsfo.errors.map((code) => `    ORA-${code}: ${oracleMessageTemplate(code) ?? `Message ${code} not found; product=RDBMS; facility=ORA`}`);
  return [
    '', failoverLine(state), '', ...failoverSummary(state), '', 'Configurable Failover Conditions', '  Health Conditions:',
    ...Object.entries(state.fsfo.health).map(([condition, on]) => `    ${condition.padEnd(31)}${on ? 'YES' : ' NO'}`), '',
    '  Oracle Error Conditions:', ...(errors.length === 0 ? ['    (none)'] : errors), '',
  ];
}

export interface ObserverPings {
  readonly primaryAtMs: number | null;
  readonly targetAtMs: number | null;
}

export function showObserver(state: BrokerConfiguration, pingsOf: (observer: BrokerObserver) => ObserverPings, nowMs: number): string[] {
  const { enabled } = state.fsfo;
  const target = activeFailoverTarget(state);
  const age = (atMs: number | null): string => (atMs === null ? '(unknown)' : agoLabel(Math.max(0, Math.round((nowMs - atMs) / 1000))));
  const summary = enabled ? ['', `  Primary:            ${primaryOf(state)?.label ?? state.primaryName}`, `  Active Target:      ${target === null ? '(none)' : labelOf(state, target)}`] : ['', 'Fast-Start Failover: DISABLED'];
  const observers = state.observers.flatMap((observer, index) => {
    const pings = pingsOf(observer);
    const standing = enabled ? ` - ${index === 0 ? 'Master' : 'Backup'}` : '';
    return [
      '', `Observer "${observer.name}"${standing}`, '', `  Host Name:                    ${observer.host}`, `  Last Ping to Primary:         ${age(enabled ? pings.primaryAtMs : null)}`,
      ...(enabled ? [`  Last Ping to Target:          ${age(pings.targetAtMs)}`] : []),
    ];
  });
  if (observers.length === 0) return ['', `Configuration - ${state.configurationName}`, ...(enabled ? [] : summary), '', DGMGRL_MESSAGES.NO_OBSERVERS, ''];
  return ['', `Configuration - ${state.configurationName}`, ...summary, ...observers, ''];
}

const srlRow = (online: number, standby: number): string => `    1         ${String(online).padEnd(24)}${String(standby).padEnd(24)}${standby > online ? 'Sufficient SRLs' : 'Insufficient SRLs'}`;

export function validateDatabase(state: BrokerConfiguration, name: string, read: MemberReader, primaryRunning: boolean): string[] {
  const database = state.databases.get(name)!;
  const primary = primaryOf(state)!;
  const reading = read(name);
  const clusterware = (labels: readonly string[]): string[] => [
    '', '  Managed by Clusterware:', ...labels.map((label) => `    ${label}:  NO             `),
    `    Validating static connect identifier for the primary database ${primary.label}...`, `    The static connect identifier allows for a connection to database "${primary.label}".`, '',
  ];
  if (name === state.primaryName) return ['', '  Database Role:    Primary database', '', '  Ready for Switchover:  Yes', ...clusterware([primary.label])];
  if (reading.reached === false) return [`Error: ${reading.error}`, ''];
  if (!reading.facts.brokerRunning) return [`Error: ${ORACLE_ERRORS.ORA_16664}`, ''];
  const primaryReading = read(state.primaryName);
  const source = primaryReading.reached === true ? primaryReading.facts : null;
  const supported = switchoverKeepsProtection(state, name);
  const ready = supported && !isInactive(database) && reading.facts.applying;
  const table = (heading: string, from: string, to: string, online: number, standby: number): string[] => [
    `  ${heading} Log File Groups Configuration:`, '    Thread #  Online Redo Log Groups  Standby Redo Log Groups Status       ',
    `              ${`(${from})`.padEnd(24)}${`(${to})`.padEnd(24)}             `, srlRow(online, standby),
    ...(standby === 0 ? [`    Warning: standby redo logs not configured for thread 1 on ${to}`] : []), '',
  ];
  return [
    '', '  Database Role:     Physical standby database',
    ...(state.protectionMode === 'MAXIMUM PERFORMANCE' ? [] : [`  Protection Mode:   ${PROTECTION_LABEL[state.protectionMode]}`]),
    ...(supported ? [] : ['    Error: Switchover to this standby is not possible since there', '    are no other standbys that can support the protection mode', '']),
    `  Primary Database:  ${primary.label}`, '', `  Ready for Switchover:  ${ready ? 'Yes' : 'No'}`, `  Ready for Failover:    ${isInactive(database) ? 'No' : 'Yes'} (Primary ${primaryRunning ? 'Running' : 'Not Running'})`,
    ...clusterware([primary.label, database.label]),
    ...table('Current', primary.label, database.label, source?.onlineLogs ?? 0, reading.facts.standbyLogs),
    ...table('Future', database.label, primary.label, reading.facts.onlineLogs, source?.standbyLogs ?? 0),
    ...(primary.logXptMode === database.logXptMode ? [] : [
      '  Transport-Related Property Settings:', `    ${'Property'.padEnd(32)}${`${primary.label} Value`.padEnd(25)}${database.label} Value`, `    ${'LogXptMode'.padEnd(32)}${primary.logXptMode.padEnd(25)}${database.logXptMode}`, '',
    ]),
  ];
}

export function switchoverKeepsProtection(state: BrokerConfiguration, target: string): boolean {
  if (state.protectionMode === 'MAXIMUM PERFORMANCE') return true;
  return [...state.databases].some(([name, database]) => name !== target && !isInactive(database) && database.logXptMode !== 'ASYNC');
}
