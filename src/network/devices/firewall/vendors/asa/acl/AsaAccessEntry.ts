import { renderEtherTypeEntry, type AsaEtherTypeEntry } from './AsaEtherType';
import { renderWebtypeEntry, type AsaWebtypeEntry } from './AsaWebtypeEntry';
import { LOGGING_SEVERITIES } from '../../../../inspection/config/LoggingConfig';
import { parseAclAddress, renderAddress, type AsaAddress, type AsaNameResolver } from './AsaAddress';
import {
  carriesIcmpTypes, carriesPorts, numericIcmp, numericPortMatch, parseIcmpArgument, parsePortMatch, renderIcmp, renderPortMatch, type PortMatch,
} from './AsaService';
import { asaProtocol, asaProtocolNumber } from './AsaLiterals';
import type { WordCursor } from './WordCursor';

export type AsaServiceSelector =
  | { readonly kind: 'protocol'; readonly protocol: string }
  | { readonly kind: 'object' | 'object-group'; readonly name: string };

export type AsaPortSelector = PortMatch | { readonly group: string };

export type AsaLogSetting =
  | { readonly mode: 'disable' | 'default' }
  | { readonly mode: 'flow'; readonly severity: number; readonly intervalSec: number };

export interface AsaExtendedEntry {
  readonly kind: 'extended';
  readonly action: 'permit' | 'deny';
  readonly service: AsaServiceSelector;
  readonly source: AsaAddress;
  readonly sourcePort?: AsaPortSelector;
  readonly destination: AsaAddress;
  readonly destinationPort?: AsaPortSelector;
  readonly icmpType?: number;
  readonly icmpCode?: number;
  readonly icmpGroup?: string;
  readonly log?: AsaLogSetting;
  readonly timeRange?: string;
  readonly inactive: boolean;
}

export interface AsaStandardEntry {
  readonly kind: 'standard';
  readonly action: 'permit' | 'deny';
  readonly destination: AsaAddress;
}

export interface AsaRemark {
  readonly kind: 'remark';
  readonly text: string;
}

export type AsaAclEntry = AsaExtendedEntry | AsaStandardEntry | AsaWebtypeEntry | AsaEtherTypeEntry | AsaRemark;

export type GroupKind = 'network' | 'service' | 'protocol' | 'icmp-type';

export const ASA_DEFAULT_LOG_SEVERITY = 6;
export const ASA_DEFAULT_LOG_INTERVAL_SEC = 300;
const REMARK_LIMIT = 100;

export function parseAclAction(words: WordCursor): 'permit' | 'deny' {
  return words.require((word) => (word === 'permit' || word === 'deny' ? word : undefined));
}

function parseServiceSelector(words: WordCursor): AsaServiceSelector {
  if (words.accept('object')) return { kind: 'object', name: words.take() };
  if (words.accept('object-group')) return { kind: 'object-group', name: words.take() };
  return { kind: 'protocol', protocol: words.require(asaProtocol) };
}

function portProtocolOf(
  selector: AsaServiceSelector, kindOfGroup: (name: string) => GroupKind | undefined,
): string | undefined {
  if (selector.kind === 'protocol') return carriesPorts(selector.protocol) ? selector.protocol : undefined;
  return selector.kind === 'object-group' && kindOfGroup(selector.name) === 'protocol' ? 'tcp-udp' : undefined;
}

function parsePortSelector(
  words: WordCursor, selector: AsaServiceSelector, kindOfGroup: (name: string) => GroupKind | undefined,
): AsaPortSelector | undefined {
  const protocol = portProtocolOf(selector, kindOfGroup);
  if (protocol === undefined) return undefined;
  const direct = parsePortMatch(words, protocol);
  if (direct !== undefined) return direct;
  if (words.peek() !== 'object-group' || kindOfGroup(words.after(1) ?? '') !== 'service') return undefined;
  words.take();
  return { group: words.take() };
}

export function parseLog(words: WordCursor): AsaLogSetting | undefined {
  if (!words.accept('log')) return undefined;
  if (words.accept('disable')) return { mode: 'disable' };
  if (words.accept('default')) return { mode: 'default' };
  let severity = ASA_DEFAULT_LOG_SEVERITY;
  let intervalSec = ASA_DEFAULT_LOG_INTERVAL_SEC;
  const level = words.peek() === undefined ? -1 : severityOf(words.peek()!);
  if (level >= 0) { words.take(); severity = level; }
  if (words.accept('interval')) {
    intervalSec = words.require((word) => (/^\d+$/.test(word) && Number(word) >= 1 && Number(word) <= 600 ? Number(word) : undefined));
  }
  return { mode: 'flow', severity, intervalSec };
}

function severityOf(word: string): number {
  return /^[0-7]$/.test(word) ? Number(word) : (LOGGING_SEVERITIES as readonly string[]).indexOf(word.toLowerCase());
}

export function parseExtendedEntry(
  words: WordCursor, named: AsaNameResolver, kindOfGroup: (name: string) => GroupKind | undefined,
): AsaExtendedEntry {
  const action = parseAclAction(words);
  const service = parseServiceSelector(words);
  const source = words.demand(() => parseAclAddress(words, named));
  const sourcePort = parsePortSelector(words, service, kindOfGroup);
  const destination = words.demand(() => parseAclAddress(words, named));
  const destinationPort = parsePortSelector(words, service, kindOfGroup);
  let icmp: Pick<AsaExtendedEntry, 'icmpType' | 'icmpCode' | 'icmpGroup'> = {};
  if (service.kind === 'protocol' && carriesIcmpTypes(service.protocol)) {
    icmp = words.accept('object-group') ? { icmpGroup: words.take() } : parseIcmpArgument(words);
  }
  const log = parseLog(words);
  const timeRange = words.accept('time-range') ? words.take() : undefined;
  const inactive = words.accept('inactive');
  words.finish();
  return { kind: 'extended', action, service, source, sourcePort, destination, destinationPort, ...icmp, log, timeRange, inactive };
}

export function parseStandardEntry(words: WordCursor, named: AsaNameResolver): AsaStandardEntry {
  const action = parseAclAction(words);
  const destination = words.demand(() => parseAclAddress(words, named));
  if (!['any', 'any4', 'host', 'subnet'].includes(destination.kind)) words.refuse();
  words.finish();
  return { kind: 'standard', action, destination: destination.kind === 'any' ? { kind: 'any4' } : destination };
}

export function parseRemark(words: WordCursor): AsaRemark {
  words.demand(() => true);
  return { kind: 'remark', text: words.rest().slice(0, REMARK_LIMIT) };
}

function renderSelector(selector: AsaServiceSelector): string {
  return selector.kind === 'protocol' ? selector.protocol : `${selector.kind} ${selector.name}`;
}

function renderPorts(selector: AsaPortSelector | undefined, service: AsaServiceSelector): string {
  if (selector === undefined) return '';
  if ('group' in selector) return ` object-group ${selector.group}`;
  return ` ${renderPortMatch(selector, service.kind === 'protocol' ? service.protocol : 'tcp-udp')}`;
}

export type LogRendering = 'configuration' | 'counters';

export function renderLog(log: AsaLogSetting | undefined, rendering: LogRendering): string {
  if (log === undefined) return '';
  if (log.mode !== 'flow') return ` log ${log.mode}`;
  if (rendering === 'counters') return ` log ${LOGGING_SEVERITIES[log.severity]} interval ${log.intervalSec}`;
  const level = log.severity === ASA_DEFAULT_LOG_SEVERITY ? '' : ` ${LOGGING_SEVERITIES[log.severity]}`;
  const interval = log.intervalSec === ASA_DEFAULT_LOG_INTERVAL_SEC ? '' : ` interval ${log.intervalSec}`;
  return ` log${level}${interval}`;
}

export function renderOptions(entry: AsaExtendedEntry, rendering: LogRendering): string {
  return renderLog(entry.log, rendering)
    + (entry.timeRange === undefined ? '' : ` time-range ${entry.timeRange}`)
    + (entry.inactive ? ' inactive' : '');
}

export function renderEntry(entry: AsaAclEntry, rendering: LogRendering = 'configuration'): string {
  if (entry.kind === 'remark') return `remark ${entry.text}`;
  if (entry.kind === 'webtype') return renderWebtypeEntry(entry);
  if (entry.kind === 'ethertype') return renderEtherTypeEntry(entry);
  if (entry.kind === 'standard') return `standard ${entry.action} ${renderAddress(entry.destination)}`;
  const icmp = entry.icmpGroup === undefined
    ? renderIcmp({ protocol: 'icmp', icmpType: entry.icmpType, icmpCode: entry.icmpCode }) : ` object-group ${entry.icmpGroup}`;
  return `extended ${entry.action} ${renderSelector(entry.service)} ${renderAddress(entry.source)}${renderPorts(entry.sourcePort, entry.service)}`
    + ` ${renderAddress(entry.destination)}${renderPorts(entry.destinationPort, entry.service)}${icmp}${renderOptions(entry, rendering)}`;
}

export function digestedEntry(entry: AsaAclEntry): string {
  if (entry.kind !== 'extended') return renderEntry(entry);
  const service = entry.service.kind === 'protocol' ? String(asaProtocolNumber(entry.service.protocol)) : renderSelector(entry.service);
  const ports = (choice: AsaPortSelector | undefined): string => {
    if (choice === undefined) return '';
    return 'group' in choice ? ` object-group ${choice.group}` : ` ${numericPortMatch(choice)}`;
  };
  const icmp = entry.icmpGroup === undefined ? numericIcmp(entry) : ` object-group ${entry.icmpGroup}`;
  return `extended ${entry.action} ${service} ${renderAddress(entry.source)}${ports(entry.sourcePort)}`
    + ` ${renderAddress(entry.destination)}${ports(entry.destinationPort)}${icmp}`;
}
