import type { AsaFlowEvent } from '../netflow/AsaNetflow';
import type { DnsInspectionSettings } from '../../../inspection/DnsInspection';
import type { PortRange } from '../../../model/ServiceObject';
import { embryonicAndComplete, type FlowTreatment, type InspectionCounters, type TreatedFlow } from '../../../session/FlowTreatment';
import type { StreamInspection } from '../../../session/StreamInspection';
import type { DeadDetectionTally } from '../../../session/DeadConnectionDetection';
import type { FirewallSession } from '../../../session/SessionTable';
import { portRangesOf, renderPortMatch, type PortMatch } from '../acl/AsaService';
import { asaClock } from '../AsaClock';
import { ASA_INSPECTIONS, defaultTrafficOf, inspectedProtocol, type AsaInspection } from './AsaInspections';
import { POLICE_DIRECTIONS, PoliceBucket, renderPolice, type AsaPoliceRate } from './AsaPolicing';
import { AsaTimeouts } from './AsaTimeouts';
import { AsaInspectPolicies, INSPECTED_APPLICATIONS } from './inspection/AsaInspectPolicies';
import { InspectTally } from './inspection/InspectPolicy';
import type { InspectedEnds } from './inspection/InspectorContext';
import type { CarDirection } from '@/network/qos/CarPolicer';
import type { IPv4Packet } from '@/network/core/types';
import { IsnGenerator } from '@/network/tcp/IsnGenerator';
import type { TcpSegment } from '@/network/tcp/types';

const TCP = 6;
const UDP = 17;
const ICMP = 1;
export const CLASS_DEFAULT = 'class-default';
const DEFAULT_TRAFFIC_CLASS = 'inspection_default';
const DEFAULT_POLICY = 'global_policy';
export const DEFAULT_DNS_MAP = 'preset_dns_map';
const EMBRYONIC_SECONDS = 30;
const STATELESS_IDLE_SECONDS = 120;

export type AsaClassMatch =
  | { readonly kind: 'any' }
  | { readonly kind: 'access-list'; readonly acl: string }
  | { readonly kind: 'port'; readonly protocol: 'tcp' | 'udp'; readonly match: PortMatch }
  | { readonly kind: 'default-inspection-traffic'; readonly acl?: string }
  | { readonly kind: 'dscp' | 'precedence'; readonly values: readonly number[]; readonly words: readonly string[] }
  | { readonly kind: 'rtp'; readonly start: number; readonly span: number };

export interface AsaClassMap { readonly name: string; description?: string; match?: AsaClassMatch }

export const CONNECTION_COUNTS = ['conn-max', 'embryonic-conn-max', 'per-client-embryonic-max', 'per-client-max', 'syn-cookie-mss'] as const;
export type ConnectionCount = typeof CONNECTION_COUNTS[number];

export interface AsaConnectionTimeouts { embryonic?: number; idle?: number; resets?: boolean; halfClosed?: number; deadDetection?: { readonly interval: number; readonly retries: number } }

export type AsaFlowSelection = AsaFlowEvent | 'all';

export interface ConfiguredInspection { readonly inspection: AsaInspection; readonly map?: string; readonly strict?: boolean }

interface AppliedInspection extends ConfiguredInspection { readonly counters: InspectionCounters; readonly tally: InspectTally }

export interface InspectionJournal {
  endsOf(session: FirewallSession): InspectedEnds;
  log(id: string, text: string): void;
}

export interface AsaClassActions {
  readonly inspections: ConfiguredInspection[];
  readonly counts: Map<ConnectionCount, number>;
  randomizesSequence?: boolean;
  timeouts: AsaConnectionTimeouts;
  bypassesTcpState: boolean;
  decrementsTtl: boolean;
  readonly deadConnections: DeadDetectionTally;
  readonly flowExports: Map<AsaFlowSelection, string[]>;
  readonly counters: Map<string, InspectionCounters>;
  readonly tallies: Map<string, InspectTally>;
  readonly police: Map<CarDirection, AsaPoliceRate>;
  readonly buckets: Map<string, PoliceBucket>;
}

export interface AsaPolicyMap { readonly name: string; description?: string; readonly classes: Map<string, AsaClassActions> }

export interface AsaDnsMap { readonly name: string; description?: string; settings: DnsInspectionSettings }

export type TrafficClassifier = (acl: string, flow: TreatedFlow, addressesOnly: boolean) => boolean;

export type StatisticFilter = (kind: 'inspect' | 'connection' | 'police', name: string) => boolean;

export interface PolicyAttachment { readonly nameif?: string; readonly policy: string }

const UNTUNED_DNS: DnsInspectionSettings = Object.freeze({ guard: true, enforcesProtocol: true, rewritesNat: true });

function newActions(): AsaClassActions {
  return { inspections: [], counts: new Map(), timeouts: {}, bypassesTcpState: false, decrementsTtl: false, deadConnections: { client: 0, server: 0, expired: 0 }, flowExports: new Map(), counters: new Map(), tallies: new Map(), police: new Map(), buckets: new Map() };
}

function limitsConnections(actions: AsaClassActions): boolean {
  return actions.counts.size > 0 || actions.randomizesSequence !== undefined || actions.bypassesTcpState || actions.decrementsTtl || Object.keys(actions.timeouts).length > 0;
}

function countersOf(actions: AsaClassActions, key: string): InspectionCounters {
  const known = actions.counters.get(key) ?? { packets: 0, drops: 0, resetDrops: 0 };
  actions.counters.set(key, known);
  return known;
}

function tallyOf(actions: AsaClassActions, key: string): InspectTally {
  const known = actions.tallies.get(key) ?? new InspectTally();
  actions.tallies.set(key, known);
  return known;
}

const renderInspection = ({ inspection, map, strict }: ConfiguredInspection): string => [inspection.name, strict === true ? 'strict' : undefined, map].filter(Boolean).join(' ');

function withinRanges(ranges: readonly PortRange[] | undefined, port: number): boolean {
  return ranges?.some((range) => port >= range.from && port <= range.to) ?? true;
}

export function renderClassMatch(match: AsaClassMatch): string[] {
  switch (match.kind) {
    case 'any': return ['match any'];
    case 'access-list': return [`match access-list ${match.acl}`];
    case 'port': return [`match port ${match.protocol} ${renderPortMatch(match.match, match.protocol)}`];
    case 'default-inspection-traffic': return ['match default-inspection-traffic', ...(match.acl === undefined ? [] : [`match access-list ${match.acl}`])];
    case 'rtp': return [`match rtp ${match.start} ${match.span}`];
    default: return [`match ${match.kind} ${match.words.join(' ')}`];
  }
}

export function renderConnectionCounts(actions: AsaClassActions): string {
  const parts = CONNECTION_COUNTS.filter((name) => actions.counts.has(name)).map((name) => `${name} ${actions.counts.get(name)}`);
  if (actions.randomizesSequence !== undefined) parts.push(`random-sequence-number ${actions.randomizesSequence ? 'enable' : 'disable'}`);
  return parts.join(' ');
}

export function renderConnectionTimeouts({ embryonic, halfClosed, idle, resets, deadDetection }: AsaConnectionTimeouts): string {
  return [
    ...(embryonic === undefined ? [] : [`embryonic ${asaClock(embryonic)}`]),
    ...(halfClosed === undefined ? [] : [`half-closed ${asaClock(halfClosed)}`]),
    ...(idle === undefined ? [] : [`idle ${asaClock(idle)}${resets === true ? ' reset' : ''}`]),
    ...(deadDetection === undefined ? [] : [`dcd ${asaClock(deadDetection.interval)} ${deadDetection.retries}`]),
  ].join(' ');
}

export class AsaServicePolicies {
  readonly classMaps = new Map<string, AsaClassMap>();
  readonly policyMaps = new Map<string, AsaPolicyMap>();
  readonly dnsMaps = new Map<string, AsaDnsMap>();
  readonly attachments: PolicyAttachment[] = [];
  readonly timeouts = new AsaTimeouts();
  readonly applications = new AsaInspectPolicies();
  private readonly classNames = new Set<string>();
  private readonly sequences = new IsnGenerator();
  private readonly initialSequence = (packet: IPv4Packet, { sourcePort, destinationPort }: TcpSegment): number =>
    this.sequences.next(this.now(), packet.sourceIP.toString(), sourcePort, packet.destinationIP.toString(), destinationPort);

  constructor(
    private readonly classify: TrafficClassifier,
    private readonly nameifOf: (port: string) => string | undefined,
    private readonly now: () => number,
    private readonly journal: InspectionJournal,
  ) {
    this.restoreDefaults();
  }

  forgetEverything(): void {
    this.attachments.length = 0;
    this.policyMaps.clear();
    this.classMaps.clear();
    this.dnsMaps.clear();
    this.classNames.clear();
    this.applications.clear();
    this.timeouts.reset();
  }

  restoreDefaults(): void {
    this.forgetEverything();
    this.applications.restoreDefaults();
    this.addClassMap({ name: DEFAULT_TRAFFIC_CLASS, match: { kind: 'default-inspection-traffic' } });
    this.dnsMaps.set(DEFAULT_DNS_MAP, { name: DEFAULT_DNS_MAP, settings: { ...UNTUNED_DNS, clientMaximum: 'auto', maximum: 512 } });
    const actions = this.actionsFor(this.ensurePolicy(DEFAULT_POLICY), DEFAULT_TRAFFIC_CLASS);
    for (const inspection of ASA_INSPECTIONS.filter((each) => each.enabledByDefault)) {
      actions.inspections.push({ inspection, ...(inspection.name === 'dns' ? { map: DEFAULT_DNS_MAP } : {}) });
    }
    this.attachments.push({ policy: DEFAULT_POLICY });
  }

  knowsName(name: string): boolean { return this.classMaps.has(name) || name === CLASS_DEFAULT; }

  classes(): readonly string[] { return [...this.classNames]; }

  get classCount(): number { return this.classNames.size; }

  nameIsTaken(name: string): boolean { return this.classNames.has(name); }

  policyNameIsTaken(name: string): boolean { return this.policyMaps.has(name) || this.dnsMaps.has(name) || this.applications.maps.has(name); }

  claimClassName(name: string): void { this.classNames.add(name); }

  addClassMap(map: AsaClassMap): void {
    this.classMaps.set(map.name, map);
    this.claimClassName(map.name);
  }

  dropClass(name: string): void {
    this.classMaps.delete(name);
    this.applications.classes.delete(name);
    this.applications.patterns.classes.delete(name);
    this.classNames.delete(name);
  }

  classIsReferenced(name: string): boolean { return this.classIsUsed(name) || this.applications.classIsUsed(name) || this.applications.patternIsUsed(name, true); }

  ensurePolicy(name: string): AsaPolicyMap {
    const policy = this.policyMaps.get(name) ?? { name, classes: new Map<string, AsaClassActions>() };
    this.policyMaps.set(name, policy);
    return policy;
  }

  ensureDnsMap(name: string): AsaDnsMap {
    const map = this.dnsMaps.get(name) ?? { name, settings: UNTUNED_DNS };
    this.dnsMaps.set(name, map);
    return map;
  }

  actionsFor(policy: AsaPolicyMap, className: string): AsaClassActions {
    const actions = policy.classes.get(className) ?? newActions();
    policy.classes.set(className, actions);
    return actions;
  }

  classIsUsed(name: string): boolean { return [...this.policyMaps.values()].some((policy) => policy.classes.has(name)); }

  inspectMapIsUsed(name: string): boolean {
    return [...this.policyMaps.values()].some((policy) => [...policy.classes.values()].some((actions) => actions.inspections.some((each) => each.map === name)));
  }

  accessListsUsed(): readonly string[] {
    return [...this.classMaps.values()].flatMap(({ match }) => (match !== undefined && 'acl' in match && match.acl !== undefined ? [match.acl] : []));
  }

  treat(flow: TreatedFlow): FlowTreatment {
    const governing = this.governing(flow, limitsConnections);
    const connection = governing && this.firstClass(governing, limitsConnections, (_, name) => this.classMatches(name, flow));
    const bypass = connection?.bypassesTcpState === true && flow.protocol === TCP;
    const inspected = bypass ? [] : this.inspectionsOf(flow);
    const timeouts = connection?.timeouts ?? {};
    const dns = inspected.find((each) => each.inspection.name === 'dns');
    return {
      inspections: new Map(inspected.map((each) => [each.inspection.name, each.counters])),
      streams: inspected.flatMap((each) => this.streamOf(each)),
      dns: dns === undefined ? undefined : this.dnsMaps.get(dns.map ?? '')?.settings ?? UNTUNED_DNS,
      idleSec: timeouts.idle === undefined ? (bypass ? STATELESS_IDLE_SECONDS : this.timeouts.idle(this.idleTimerOf(flow.protocol))) : timeouts.idle || Number.POSITIVE_INFINITY,
      handshakeSec: (timeouts.embryonic ?? EMBRYONIC_SECONDS) || Number.POSITIVE_INFINITY,
      halfClosedSec: timeouts.halfClosed === undefined ? this.timeouts.idle('half-closed') : timeouts.halfClosed || Number.POSITIVE_INFINITY,
      lingerSec: this.timeouts.get('icmp-error'),
      resetsIdle: timeouts.resets === true,
      deadDetection: connection === undefined || timeouts.deadDetection === undefined ? undefined
        : { intervalSec: timeouts.deadDetection.interval, retries: timeouts.deadDetection.retries, tally: connection.deadConnections },
      admits: this.policeOf(flow),
      ignoresTcpState: bypass,
      decrementsTtl: connection?.decrementsTtl === true,
      initialSequence: bypass || flow.protocol !== TCP || connection?.randomizesSequence === false ? undefined : this.initialSequence,
      limits: connection === undefined || connection.counts.size === 0 ? undefined : {
        owner: connection, counters: countersOf(connection, 'connection'),
        sessions: connection.counts.get('conn-max') ?? 0,
        sessionsPerClient: connection.counts.get('per-client-max') ?? 0,
        embryonic: bypass ? 0 : connection.counts.get('embryonic-conn-max') ?? 0,
        embryonicPerClient: bypass ? 0 : connection.counts.get('per-client-embryonic-max') ?? 0,
        interceptMss: connection.counts.get('syn-cookie-mss') ?? 1380,
      },
    };
  }

  private streamOf({ inspection, map, strict, counters, tally }: AppliedInspection): StreamInspection[] {
    const application = INSPECTED_APPLICATIONS.find((each) => each === inspection.name);
    if (application === undefined) return [];
    const open = this.applications.inspector(application, map, strict === true);
    return [{
      counters,
      open: (session) => open({ ends: this.journal.endsOf(session), tally, log: (id, text) => this.journal.log(id, text), now: this.now }),
    }];
  }

  private policeOf(flow: TreatedFlow): FlowTreatment['admits'] {
    if (![...this.policyMaps.values()].some((policy) => [...policy.classes.values()].some(({ police }) => police.size > 0))) return undefined;
    const { ingressInterface, egressInterface, sourceIP, sourcePort, destIP, destPort } = flow;
    const answer: TreatedFlow = { ...flow, ingressInterface: egressInterface, egressInterface: ingressInterface, sourceIP: destIP, sourcePort: destPort, destIP: sourceIP, destPort: sourcePort };
    const crossed = (way: TreatedFlow): readonly PoliceBucket[] => [this.bucketAt(way, way.ingressInterface, 'input'), this.bucketAt(way, way.egressInterface, 'output')].filter((bucket) => bucket !== undefined);
    const buckets = { c2s: crossed(flow), s2c: crossed(answer) };
    return buckets.c2s.length + buckets.s2c.length === 0 ? undefined : (direction, bytes) => buckets[direction].every((bucket) => bucket.admits(bytes, this.now()));
  }

  private bucketAt(flow: TreatedFlow, port: string, direction: CarDirection): PoliceBucket | undefined {
    const nameif = this.nameifOf(port);
    if (nameif === undefined) return undefined;
    const polices = ({ police }: AsaClassActions): boolean => police.has(direction);
    const attached = (wanted: string | undefined): AsaPolicyMap[] => this.attachments.filter((each) => each.nameif === wanted).flatMap(({ policy }) => this.policyMaps.get(policy) ?? [])
      .filter((policy) => [...policy.classes.values()].some(polices));
    const local = attached(nameif);
    const chosen = this.firstClass(local.length > 0 ? local : attached(undefined), polices, (_, name) => this.classMatches(name, flow));
    if (chosen === undefined) return undefined;
    const key = `${nameif} ${direction}`;
    const held = chosen.buckets.get(key) ?? new PoliceBucket(direction, chosen.police.get(direction)!, this.now());
    chosen.buckets.set(key, held);
    return held;
  }

  private policeRows({ police, buckets }: AsaClassActions, attachedTo: string | undefined): string[] {
    return POLICE_DIRECTIONS.filter((direction) => police.has(direction)).flatMap((direction) => {
      const measured = [...buckets].filter(([key]) => key.endsWith(` ${direction}`)).map(([key, bucket]) => [key.split(' ')[0], bucket] as const);
      const shown = measured.length > 0 || attachedTo === undefined ? measured : [[attachedTo, new PoliceBucket(direction, police.get(direction)!, this.now())] as const];
      return shown.flatMap(([nameif, bucket]) => bucket.lines(nameif, this.now()));
    });
  }

  private idleTimerOf(protocol: number): 'conn' | 'icmp' | 'udp' {
    if (protocol === TCP) return 'conn';
    return protocol === ICMP ? 'icmp' : 'udp';
  }

  private governing(flow: TreatedFlow, concerned: (actions: AsaClassActions) => boolean): readonly AsaPolicyMap[] | undefined {
    const nameifs = [flow.ingressInterface, flow.egressInterface].map((port) => this.nameifOf(port));
    const holds = (policy: AsaPolicyMap | undefined): policy is AsaPolicyMap => policy !== undefined && [...policy.classes.values()].some(concerned);
    const attached = (wanted: (attachment: PolicyAttachment) => boolean): AsaPolicyMap[] => this.attachments.filter(wanted)
      .map((attachment) => this.policyMaps.get(attachment.policy)).filter(holds);
    const local = attached(({ nameif }) => nameif !== undefined && nameifs.includes(nameif));
    if (local.length > 0) return local;
    const everywhere = attached(({ nameif }) => nameif === undefined);
    return everywhere.length > 0 ? everywhere : undefined;
  }

  flowExportsFor(flow: TreatedFlow, event: AsaFlowEvent): readonly string[] {
    for (const { policy, nameif } of this.attachments) {
      if (nameif !== undefined) continue;
      for (const [name, actions] of this.orderedClasses(this.policyMaps.get(policy) ?? { name: policy, classes: new Map() })) {
        if (actions.flowExports.size > 0 && this.classMatches(name, flow)) return [...(actions.flowExports.get('all') ?? []), ...(actions.flowExports.get(event) ?? [])];
      }
    }
    return [];
  }

  private firstClass(
    policies: readonly AsaPolicyMap[], concerned: (actions: AsaClassActions) => boolean, matches: (actions: AsaClassActions, name: string) => boolean,
  ): AsaClassActions | undefined {
    for (const policy of policies) {
      for (const [name, actions] of this.orderedClasses(policy)) if (concerned(actions) && matches(actions, name)) return actions;
    }
    return undefined;
  }

  orderedClasses(policy: AsaPolicyMap): readonly (readonly [string, AsaClassActions])[] {
    return [...policy.classes].sort(([left], [right]) => Number(left === CLASS_DEFAULT) - Number(right === CLASS_DEFAULT));
  }

  inspectionsApplied(flow: TreatedFlow): readonly { readonly engine: string; readonly lines: readonly string[] }[] {
    const policies = this.governing(flow, (actions) => actions.inspections.length > 0) ?? [];
    return ASA_INSPECTIONS.flatMap((inspection) => policies.flatMap((policy) => {
      const held = this.orderedClasses(policy).find(([name, actions]) =>
        actions.inspections.some((each) => each.inspection === inspection) && this.inspectionCovers(name, inspection, flow));
      if (held === undefined) return [];
      const [className, actions] = held;
      const configured = actions.inspections.find((each) => each.inspection === inspection)!;
      const match = this.classMaps.get(className)?.match;
      const attachment = this.attachments.find((each) => each.policy === policy.name);
      return [{ engine: inspection.name, lines: [
        ...(className === CLASS_DEFAULT || match === undefined ? [] : [`class-map ${className}`, ...renderClassMatch(match).map((line) => ` ${line}`)]),
        `policy-map ${policy.name}`, ` class ${className}`, `  inspect ${renderInspection(configured)}`,
        `service-policy ${policy.name} ${attachment?.nameif === undefined ? 'global' : `interface ${attachment.nameif}`}`,
      ] }];
    }).slice(0, 1));
  }

  private inspectionsOf(flow: TreatedFlow): readonly AppliedInspection[] {
    const policies = this.governing(flow, (actions) => actions.inspections.length > 0) ?? [];
    return ASA_INSPECTIONS.flatMap((inspection) => {
      const holds = (actions: AsaClassActions): boolean => actions.inspections.some((each) => each.inspection === inspection);
      const chosen = this.firstClass(policies, holds, (_, name) => this.inspectionCovers(name, inspection, flow));
      const configured = chosen?.inspections.find((each) => each.inspection === inspection);
      return chosen === undefined || configured === undefined ? [] : [{ ...configured, counters: countersOf(chosen, inspection.name), tally: tallyOf(chosen, inspection.name) }];
    });
  }

  private inspectionCovers(className: string, inspection: AsaInspection, flow: TreatedFlow): boolean {
    const match = this.classMaps.get(className)?.match;
    if (match?.kind !== 'default-inspection-traffic') return inspectedProtocol(inspection, flow.protocol) && this.classMatches(className, flow);
    return defaultTrafficOf(inspection, flow) && (match.acl === undefined || this.classify(match.acl, flow, true));
  }

  private classMatches(className: string, flow: TreatedFlow): boolean {
    if (className === CLASS_DEFAULT) return true;
    const match = this.classMaps.get(className)?.match;
    switch (match?.kind) {
      case undefined: return false;
      case 'any': return true;
      case 'access-list': return this.classify(match.acl, flow, false);
      case 'port': return flow.protocol === (match.protocol === 'tcp' ? TCP : UDP) && withinRanges(portRangesOf(match.match), flow.destPort);
      case 'default-inspection-traffic':
        return ASA_INSPECTIONS.some((each) => defaultTrafficOf(each, flow)) && (match.acl === undefined || this.classify(match.acl, flow, true));
      case 'dscp': return match.values.includes(flow.tos >> 2);
      case 'precedence': return match.values.includes(flow.tos >> 5);
      case 'rtp': return flow.protocol === UDP && flow.destPort % 2 === 0 && flow.destPort >= match.start && flow.destPort <= match.start + match.span;
    }
  }

  clearCounters(chosen: readonly PolicyAttachment[]): void {
    for (const { policy } of chosen) for (const actions of this.policyMaps.get(policy)?.classes.values() ?? []) {
      for (const counters of actions.counters.values()) { counters.packets = 0; counters.drops = 0; counters.resetDrops = 0; }
      for (const tally of actions.tallies.values()) tally.clear();
      for (const bucket of actions.buckets.values()) bucket.resetCounters();
      Object.assign(actions.deadConnections, { client: 0, server: 0, expired: 0 });
    }
  }

  configurationLines(everything = false): string[] {
    return [...this.classMapLines(), ...this.policyMapLines(everything), ...this.attachmentLines()];
  }

  private classMapLines(): string[] {
    const lines = [...this.classNames].flatMap((name) => {
      const map = this.classMaps.get(name);
      return map === undefined ? this.applications.classLines(name) : [
        `class-map ${map.name}`,
        ...(map.description === undefined ? [] : [` description ${map.description}`]),
        ...(map.match === undefined ? [] : renderClassMatch(map.match).map((line) => ` ${line}`)),
      ];
    });
    return lines.length === 0 ? [] : [...lines, '!'];
  }

  private policyMapLines(everything: boolean): string[] {
    const described = (text: string | undefined): string[] => (text === undefined ? [] : [` description ${text}`]);
    return [
      ...[...this.dnsMaps.values()].flatMap((map) => [
        `policy-map type inspect dns ${map.name}`, ...described(map.description), ' parameters', ...this.dnsLines(map.settings).map((line) => `  ${line}`),
      ]),
      ...this.applications.mapLines(everything),
      ...[...this.policyMaps.values()].flatMap((policy) => [
        `policy-map ${policy.name}`, ...described(policy.description),
        ...this.orderedClasses(policy).flatMap(([name, actions]) => [` class ${name}`, ...this.actionLines(actions).map((line) => `  ${line}`)]),
      ]),
      '!',
    ];
  }

  private dnsLines(settings: DnsInspectionSettings): string[] {
    const { maximum, clientMaximum, serverMaximum, guard, enforcesProtocol, rewritesNat } = settings;
    return [
      ...(clientMaximum === undefined ? [] : [`message-length maximum client ${clientMaximum}`]),
      ...(serverMaximum === undefined ? [] : [`message-length maximum server ${serverMaximum}`]),
      ...(maximum === undefined ? [] : [`message-length maximum ${maximum}`]),
      ...(guard ? [] : ['no dns-guard']), ...(enforcesProtocol ? [] : ['no protocol-enforcement']), ...(rewritesNat ? [] : ['no nat-rewrite']),
    ];
  }

  actionLines(actions: AsaClassActions): string[] {
    const counts = renderConnectionCounts(actions);
    const timeouts = renderConnectionTimeouts(actions.timeouts);
    return [
      ...actions.inspections.map((each) => `inspect ${renderInspection(each)} `),
      ...(counts === '' ? [] : [`set connection ${counts}`]),
      ...(timeouts === '' ? [] : [`set connection timeout ${timeouts}`]),
      ...(actions.decrementsTtl ? ['set connection decrement-ttl'] : []),
      ...[...actions.flowExports].map(([event, destinations]) => `flow-export event-type ${event} destination ${destinations.join(' ')}`),
      ...(actions.bypassesTcpState ? ['set connection advanced-options tcp-state-bypass'] : []),
      ...POLICE_DIRECTIONS.flatMap((direction) => { const rate = actions.police.get(direction); return rate === undefined ? [] : [renderPolice(direction, rate)]; }),
    ].map((line) => line.trimEnd());
  }

  private attachmentLines(): string[] {
    return this.attachments.map(({ policy, nameif }) => `service-policy ${policy} ${nameif === undefined ? 'global' : `interface ${nameif}`}`);
  }

  show(chosen: readonly PolicyAttachment[], sessions: readonly FirewallSession[], only: StatisticFilter): string {
    return chosen.flatMap(({ policy: name, nameif }) => {
      const classes = this.orderedClasses(this.policyMaps.get(name)!).flatMap(([className, actions]) => {
        const rows = [...this.statisticRows(actions, sessions, only), ...(only('police', '') ? this.policeRows(actions, nameif) : [])];
        return rows.length === 0 ? [] : [`    Class-map: ${className}`, ...rows];
      });
      return [nameif === undefined ? 'Global policy: ' : `Interface ${nameif}:`, `  Service-policy: ${name}`, ...classes];
    }).join('\n');
  }

  private statisticRows(
    actions: AsaClassActions, sessions: readonly FirewallSession[], only: StatisticFilter,
  ): string[] {
    const rows = actions.inspections.filter(({ inspection }) => only('inspect', inspection.name)).flatMap(({ inspection, map, strict }) => {
      const { packets, drops, resetDrops } = countersOf(actions, inspection.name);
      const application = INSPECTED_APPLICATIONS.find((each) => each === inspection.name);
      return [
        `      Inspect: ${renderInspection({ inspection, strict, map: map ?? inspection.defaultMap })}, packet ${packets}, drop ${drops}, reset-drop ${resetDrops}`,
        ...(application === undefined ? [] : this.applications.statisticLines(application, map, tallyOf(actions, inspection.name))),
      ];
    });
    if (!only('connection', '')) return rows;
    const counts = renderConnectionCounts(actions);
    if (counts !== '') {
      const { embryonic, complete } = embryonicAndComplete(sessions, actions);
      rows.push(`      Set connection policy: ${counts}`, `        current embryonic conns ${embryonic}, current conns ${complete}, drop ${actions.counters.get('connection')?.drops ?? 0}`);
    }
    const { deadDetection, ...idle } = actions.timeouts;
    const timeouts = renderConnectionTimeouts(idle);
    if (timeouts !== '' || deadDetection !== undefined) rows.push(`      Set connection timeout policy: ${timeouts}`.trimEnd());
    if (deadDetection !== undefined) {
      const { client, server, expired } = actions.deadConnections;
      rows.push(`        DCD: enabled, retry-interval ${asaClock(deadDetection.interval)}, max-retries ${deadDetection.retries}`, `        DCD: client-probe ${client}, server-probe ${server}, conn-expiration ${expired}`);
    }
    if (actions.bypassesTcpState) rows.push('      Set connection advanced-options: tcp-state-bypass');
    return rows;
  }

  explain(flow: TreatedFlow, accessRule: (acl: string) => string | undefined): string {
    return [...this.attachments].sort((left, right) => Number(left.nameif !== undefined) - Number(right.nameif !== undefined))
      .flatMap(({ policy: name, nameif }) => {
        const classes = this.orderedClasses(this.policyMaps.get(name)!).flatMap(([className, actions]) => {
          const applied = [
            ...actions.inspections.filter(({ inspection }) => this.inspectionCovers(className, inspection, flow)).map((each) => `inspect ${renderInspection(each)}`),
            ...(this.classMatches(className, flow) ? this.actionLines(actions).filter((line) => line.startsWith('set ') || line.startsWith('police ')) : []),
          ];
          if (applied.length === 0) return [];
          const match = this.classMaps.get(className)?.match ?? { kind: 'any' as const };
          const rule = match.kind === 'access-list' ? accessRule(match.acl) : undefined;
          return [
            `    Class-map: ${className}`, ...renderClassMatch(match).map((line) => `      Match: ${line.replace(/^match /, '')}`),
            ...(rule === undefined ? [] : [`        Access rule: ${rule}`]),
            '      Action:', ...applied.map((action) => `        Input flow: ${action}`),
          ];
        });
        return [nameif === undefined ? 'Global policy: ' : `Interface ${nameif}:`, `  Service-policy: ${name}`, ...classes];
      }).join('\n');
  }
}
