import type { AntimalwareRelease, MalwareThreat } from './DefenderCatalog';

export const DEFENDER_LOG = 'Microsoft-Windows-Windows Defender/Operational';
export const DEFENDER_SOURCE = 'Microsoft-Windows-Windows Defender';

export interface DefenderEvent {
  readonly id: number;
  readonly level: 'Information' | 'Warning' | 'Error';
  readonly message: string;
}

export interface DetectionFacts {
  readonly threat: MalwareThreat;
  readonly resource: string;
  readonly source: string;
  readonly user: string;
  readonly process: string;
  readonly definitions: string;
  readonly release: AntimalwareRelease;
}

const PRODUCT = 'Microsoft Defender Antivirus';

function detailed(heading: string, lines: ReadonlyArray<readonly [label: string, value: string]>): string {
  return [heading, ...lines.map(([label, value]) => ` \t${label}: ${value}`)].join('\n');
}

const threatLink = ({ name, id }: MalwareThreat): string =>
  `https://go.microsoft.com/fwlink/?linkid=37020&name=${name}&threatid=${id}&enterprise=0`;

function describeDetection({ threat, resource, source, user, process }: DetectionFacts): ReadonlyArray<readonly [string, string]> {
  return [
    ['Name', threat.name], ['ID', String(threat.id)], ['Severity', threat.severity.name], ['Category', threat.category],
    ['Path', resource], ['Detection Origin', 'Local machine'], ['Detection Type', 'Concrete'], ['Detection Source', source],
    ['User', user], ['Process Name', process],
  ];
}

function describeVersions({ definitions, release }: DetectionFacts): ReadonlyArray<readonly [string, string]> {
  return [
    ['Security intelligence Version', `AV: ${definitions}, AS: ${definitions}, NIS: ${definitions}`],
    ['Engine Version', `AM: ${release.engine}, NIS: ${release.engine}`],
  ];
}

export function malwareDetected(facts: DetectionFacts): DefenderEvent {
  const heading = `${PRODUCT} has detected malware or other potentially unwanted software.\n For more information please see the following:\n${threatLink(facts.threat)}`;
  return { id: 1116, level: 'Warning', message: detailed(heading, [...describeDetection(facts), ...describeVersions(facts)]) };
}

export function actionTaken(facts: DetectionFacts, action: string): DefenderEvent {
  const heading = `${PRODUCT} took action to protect this machine from malware or other potentially unwanted software.\n For more information please see the following:\n${threatLink(facts.threat)}`;
  return {
    id: 1117, level: 'Information',
    message: detailed(heading, [
      ...describeDetection(facts), ['Action', action], ['Action Status', 'No additional actions required'],
      ['Error Code', '0x00000000'], ['Error description', 'The operation completed successfully. '], ...describeVersions(facts),
    ]),
  };
}

export function itemRestored(facts: DetectionFacts): DefenderEvent {
  const { threat, resource, user } = facts;
  return {
    id: 1009, level: 'Information',
    message: detailed(`${PRODUCT} restored an item from quarantine.\n For more information please see the following:\n${threatLink(threat)}`, [
      ['Name', threat.name], ['ID', String(threat.id)], ['Severity', threat.severity.name], ['Category', threat.category],
      ['Path', resource], ['User', user], ...describeVersions(facts),
    ]),
  };
}

export interface ScanFacts { readonly id: string; readonly parameters: string; readonly resources: string; readonly user: string }

const describeScan = ({ id, parameters }: ScanFacts): ReadonlyArray<readonly [string, string]> =>
  [['Scan ID', id], ['Scan Type', 'Antimalware'], ['Scan Parameters', parameters]];

export function scanStarted(facts: ScanFacts): DefenderEvent {
  const resources: ReadonlyArray<readonly [string, string]> = facts.resources === '' ? [] : [['Scan Resources', facts.resources]];
  return { id: 1000, level: 'Information', message: detailed('An antimalware scan started.', [...describeScan(facts), ...resources, ['User', facts.user]]) };
}

export function scanFinished(facts: ScanFacts): DefenderEvent {
  return { id: 1001, level: 'Information', message: detailed('An antimalware scan finished.', [...describeScan(facts), ['User', facts.user], ['Scan Time', '00:00:00']]) };
}

export function realTimeProtection(enabled: boolean): DefenderEvent {
  return {
    id: enabled ? 5000 : 5001, level: 'Information',
    message: `${PRODUCT} real-time protection scanning for malware and other potentially unwanted software was ${enabled ? 'enabled' : 'disabled'}.`,
  };
}

export function configurationChanged(before: string, after: string): DefenderEvent {
  const heading = `${PRODUCT} configuration changed. If this event is unexpected, you should review the settings as the event might be the result of malware.`;
  return { id: 5007, level: 'Information', message: detailed(heading, [['Old value', before], ['New value', after]]) };
}

export function changeBlocked(value: string): DefenderEvent {
  return { id: 5013, level: 'Information', message: detailed(`Tamper protection blocked a change to ${PRODUCT}.`, [['Value', value]]) };
}

export function definitionsUpdated(current: string, previous: string, user: string, engines: { current: string; previous: string }): DefenderEvent {
  return {
    id: 2000, level: 'Information',
    message: detailed(`${PRODUCT} signature version was updated.`, [
      ['Current Signature Version', current], ['Previous Signature Version', previous], ['Signature Type', 'Antivirus'], ['Update Type', 'Delta'],
      ['User', user], ['Current Engine Version', engines.current], ['Previous Engine Version', engines.previous],
    ]),
  };
}

export function definitionsUpdateFailed(facts: { previous: string; user: string; engine: string; server: string; code: string }): DefenderEvent {
  return {
    id: 2001, level: 'Error',
    message: detailed(`${PRODUCT} encountered an error trying to update signatures.`, [
      ['New security intelligence version', ''], ['Previous security intelligence version', facts.previous],
      ['Update Source', facts.server], ['Update Stage', 'Search'], ['Signature Type', 'Antivirus'], ['Update Type', 'Full'], ['User', facts.user],
      ['Current Engine Version', ''], ['Previous Engine Version', facts.engine], ['Error code', facts.code],
    ]),
  };
}
