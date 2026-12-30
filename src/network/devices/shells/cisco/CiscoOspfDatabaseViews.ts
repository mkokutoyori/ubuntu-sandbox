import type { Router } from '../../Router';
import type {
  ASBRSummaryLSA, ExternalLSA, LSA, LSAHeader, NSSAExternalLSA, NetworkLSA, RouterLSA, RouterLSALink, SummaryLSA,
} from '../../../ospf/types';
import { areasEqual } from '../../../ospf/types';
import type { OSPFEngine } from '../../../ospf/OSPFEngine';
import { SubnetMask } from '../../../core/types';
import { isValidIPv4 } from '../../../core/ip';
import { CliInvalidInput } from '../cli/CliDiagnostic';
import { padToWidth } from '../cli/TextTable';

export type OspfDatabaseSection = 'router' | 'network' | 'summary' | 'asbr-summary' | 'nssa-external' | 'external';

interface SectionSpec {
  readonly section: OspfDatabaseSection;
  readonly lsType: number;
  readonly title: string;
  readonly column: string;
  detail(lsa: LSA): readonly string[];
}

interface Selection {
  readonly linkStateId?: string;
  readonly advertisingRouter?: string;
}

const DC_BIT = 0x20;
const NSSA_PROPAGATE_BIT = 0x08;
const ABR_FLAG = 0x01;
const ASBR_FLAG = 0x02;

const hex = (value: number, digits: number): string => (value >>> 0).toString(16).toUpperCase().padStart(digits, '0');
const prefixLengthOf = (mask: string): number => new SubnetMask(mask).toCIDR();

function commonLines(lsa: LSAHeader, optionNotes: readonly string[], kind: string, idNote: string): string[] {
  return [
    `  LS age: ${lsa.lsAge}`,
    `  Options: (${['No TOS-capability', ...optionNotes].join(', ')})`,
    `  LS Type: ${kind}`,
    `  Link State ID: ${lsa.linkStateId}${idNote}`,
    `  Advertising Router: ${lsa.advertisingRouter}`,
    `  LS Seq Number: ${hex(lsa.lsSequenceNumber, 8)}`,
    `  Checksum: 0x${hex(lsa.checksum, 1)}`,
    `  Length: ${lsa.length}`,
  ];
}

const demandCircuit = (lsa: LSAHeader): string => ((lsa.options & DC_BIT) === 0 ? 'No DC' : 'DC');

const LINK_TEXTS: Readonly<Record<number, { kind: string; id: string; data: string }>> = {
  1: { kind: 'another Router (point-to-point)', id: 'Neighboring Router ID', data: 'Router Interface address' },
  2: { kind: 'a Transit Network', id: 'Designated Router address', data: 'Router Interface address' },
  3: { kind: 'a Stub Network', id: 'Network/subnet number', data: 'Network Mask' },
  4: { kind: 'a Virtual Link', id: 'Neighboring Router ID', data: 'Router Interface address' },
};

function linkLines(link: RouterLSALink): string[] {
  const { kind, id, data } = LINK_TEXTS[link.type];
  return [
    `    Link connected to: ${kind}`,
    `     (Link ID) ${id}: ${link.linkId}`,
    `     (Link Data) ${data}: ${link.linkData}`,
    '      Number of MTID metrics: 0',
    `       TOS 0 Metrics: ${link.metric}`,
    '',
  ];
}

function routerDetail(lsa: RouterLSA): string[] {
  return [
    ...commonLines(lsa, [demandCircuit(lsa)], 'Router Links', ''),
    ...((lsa.flags & ABR_FLAG) === 0 ? [] : ['  Area Border Router']),
    ...((lsa.flags & ASBR_FLAG) === 0 ? [] : ['  AS Boundary Router']),
    `  Number of Links: ${lsa.numLinks}`,
    '',
    ...lsa.links.flatMap(linkLines),
  ];
}

function networkDetail(lsa: NetworkLSA): string[] {
  return [
    ...commonLines(lsa, [demandCircuit(lsa)], 'Network Links', ' (address of Designated Router)'),
    `  Network Mask: /${prefixLengthOf(lsa.networkMask)}`,
    ...lsa.attachedRouters.map((routerId) => `        Attached Router: ${routerId}`),
  ];
}

function summaryDetail(lsa: SummaryLSA | ASBRSummaryLSA, kind: string, idNote: string): string[] {
  return [
    ...commonLines(lsa, [demandCircuit(lsa), 'Upward'], kind, idNote),
    `  Network Mask: /${prefixLengthOf(lsa.networkMask)}`,
    `        MTID: 0         Metric: ${lsa.metric}`,
  ];
}

function externalDetail(lsa: ExternalLSA | NSSAExternalLSA, optionNotes: readonly string[]): string[] {
  return [
    ...commonLines(lsa, optionNotes, 'AS External Link', ' (External Network Number )'),
    `  Network Mask: /${prefixLengthOf(lsa.networkMask)}`,
    `        Metric Type: ${lsa.metricType === 1 ? '1 (Comparable directly to link state metric)' : '2 (Larger than any link state path)'}`,
    '        MTID: 0',
    `        Metric: ${lsa.metric}`,
    `        Forward Address: ${lsa.forwardingAddress}`,
    `        External Route Tag: ${lsa.externalRouteTag}`,
  ];
}

const translation = (lsa: LSAHeader): string => ((lsa.options & NSSA_PROPAGATE_BIT) === 0 ? 'No Type 7/5 translation' : 'Type 7/5 translation');

const SECTIONS: readonly SectionSpec[] = [
  { section: 'router', lsType: 1, title: 'Router Link States', column: ' Link count', detail: (lsa) => routerDetail(lsa as RouterLSA) },
  { section: 'network', lsType: 2, title: 'Net Link States', column: '', detail: (lsa) => networkDetail(lsa as NetworkLSA) },
  { section: 'summary', lsType: 3, title: 'Summary Net Link States', column: '',
    detail: (lsa) => summaryDetail(lsa as SummaryLSA, 'Summary Links(Network)', ' (summary Network Number)') },
  { section: 'asbr-summary', lsType: 4, title: 'Summary ASB Link States', column: '',
    detail: (lsa) => summaryDetail(lsa as ASBRSummaryLSA, 'Summary Links(AS Boundary Router)', ' (AS Boundary Router address)') },
  { section: 'nssa-external', lsType: 7, title: 'Type-7 AS External Link States', column: ' Tag',
    detail: (lsa) => externalDetail(lsa as NSSAExternalLSA, [translation(lsa), demandCircuit(lsa)]) },
  { section: 'external', lsType: 5, title: 'Type-5 AS External Link States', column: ' Tag',
    detail: (lsa) => externalDetail(lsa as ExternalLSA, [demandCircuit(lsa), 'Upward']) },
];

function lastColumnOf(lsa: LSA): string {
  if (lsa.lsType === 1) return ` ${lsa.numLinks}`;
  return lsa.lsType === 5 || lsa.lsType === 7 ? ` ${lsa.externalRouteTag}` : '';
}

const listRow = (lsa: LSA): string => `${padToWidth(lsa.linkStateId, 16)}${padToWidth(lsa.advertisingRouter, 16)}${padToWidth(String(lsa.lsAge), 12)}`
  + `0x${hex(lsa.lsSequenceNumber, 8)} 0x${hex(lsa.checksum, 6)}${lastColumnOf(lsa)}`;

function selectionOf(words: readonly string[], ownRouterId: string): Selection {
  const [first, ...rest] = words;
  if (first === undefined) return {};
  const keyword = first.toLowerCase();
  if (keyword.length > 0 && 'self-originate'.startsWith(keyword)) {
    const [linkStateId, extra] = rest;
    if (linkStateId !== undefined && !isValidIPv4(linkStateId)) throw new CliInvalidInput({ token: linkStateId });
    if (extra !== undefined) throw new CliInvalidInput({ token: extra });
    return { advertisingRouter: ownRouterId, ...(linkStateId === undefined ? {} : { linkStateId }) };
  }
  if (keyword.length > 0 && 'adv-router'.startsWith(keyword)) {
    const [advertisingRouter, extra] = rest;
    if (advertisingRouter !== undefined && !isValidIPv4(advertisingRouter)) throw new CliInvalidInput({ token: advertisingRouter });
    if (extra !== undefined) throw new CliInvalidInput({ token: extra });
    return { advertisingRouter: advertisingRouter ?? ownRouterId };
  }
  if (!isValidIPv4(first)) throw new CliInvalidInput({ token: first });
  const narrowed = selectionOf(rest, ownRouterId);
  if (narrowed.linkStateId !== undefined) throw new CliInvalidInput({ token: narrowed.linkStateId });
  return { ...narrowed, linkStateId: first };
}

const selects = ({ linkStateId, advertisingRouter }: Selection) => (lsa: LSA): boolean =>
  (linkStateId === undefined || lsa.linkStateId === linkStateId)
  && (advertisingRouter === undefined || lsa.advertisingRouter === advertisingRouter);

export interface OspfDatabaseHeadings {
  readonly process: (routerId: string, processId: number) => string;
  readonly area: (title: string, areaId: string) => string;
}

const IOS_HEADINGS: OspfDatabaseHeadings = {
  process: (routerId, processId) => `            OSPF Router with ID (${routerId}) (Process ID ${processId})`,
  area: (title, areaId) => `                ${title} (Area ${areaId})`,
};

export function showIpOspfDatabase(router: Router, section: OspfDatabaseSection | null, words: readonly string[] = []): string {
  const engine = router._getOSPFEngineInternal();
  const selection = selectionOf(words, engine?.getRouterId() ?? '');
  return engine ? renderDatabase(engine, section, selection, IOS_HEADINGS) : '';
}

export function renderOspfDatabase(
  engine: OSPFEngine, section: OspfDatabaseSection | null, words: readonly string[], headings: OspfDatabaseHeadings, onlyArea?: string,
): string {
  return renderDatabase(engine, section, selectionOf(words, engine.getRouterId()), headings, onlyArea);
}

function renderDatabase(
  engine: OSPFEngine, section: OspfDatabaseSection | null, selection: Selection, headings: OspfDatabaseHeadings, onlyArea?: string,
): string {
  const { areas, external } = engine.getLSDB();
  const wanted = selects(selection);
  const lines = ['', headings.process(engine.getRouterId(), engine.getProcessId()), ''];

  const print = (spec: SectionSpec, heading: string, lsas: readonly LSA[]): void => {
    if (lsas.length === 0) return;
    lines.push(heading, '');
    if (section === null) lines.push(`Link ID         ADV Router      Age         Seq#       Checksum${spec.column}`, ...lsas.map(listRow), '');
    else lines.push(...lsas.flatMap((lsa) => [...spec.detail(lsa), '']));
  };

  const shown = SECTIONS.filter((spec) => section === null || spec.section === section);
  for (const [areaId, database] of areas) {
    if (onlyArea !== undefined && !areasEqual(onlyArea, areaId)) continue;
    const lsas = [...database.values()].filter(wanted);
    for (const spec of shown) print(spec, headings.area(spec.title, areaId), lsas.filter((lsa) => lsa.lsType === spec.lsType));
  }
  if (onlyArea !== undefined) return lines.join('\n').trimEnd();
  for (const spec of shown) if (spec.section === 'external') print(spec, `                ${spec.title}`, [...external.values()].filter(wanted));
  return lines.join('\n').trimEnd();
}
