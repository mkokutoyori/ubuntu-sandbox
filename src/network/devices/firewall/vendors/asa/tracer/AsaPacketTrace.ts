import { IP_PROTO_ICMP } from '../../../../../core/types';
import type { SimulationResult } from '../../../pipeline/Simulation';
import { buildSimulatedPacket, protocolNumber, type SimulatedFlow } from '../../../pipeline/SimulatedPacket';
import type { TreatedFlow } from '../../../session/FlowTreatment';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_NAT_SECTIONS } from '../AsaProfile';
import { ASA_NO_ADJACENCY, asaDropReason, type AsaDropReason } from '../asp/AsaDropReasons';
import { IDENTITY_INTERFACE } from '../connections/AsaConnections';
import { configuredNatRule, type AsaNatRule } from '../nat/AsaNatRules';

interface TracePhase {
  readonly type: string;
  readonly subtype?: string;
  readonly refused?: boolean;
  readonly config?: readonly string[];
  readonly information?: readonly string[];
}

interface NextHop { readonly address: string; readonly port: string; readonly connected: boolean }

const IMPLICIT_RULE = ['Implicit Rule'];
const PER_SESSION: TracePhase = { type: 'NAT', subtype: 'per-session' };
const IP_OPTIONS: TracePhase = { type: 'IP-OPTIONS' };
const ADMITTED_STAGE = 'policy-lookup';
const ACCESS_STAGES: ReadonlySet<string> = new Set([ADMITTED_STAGE, 'egress-policy']);

export class AsaPacketTrace {
  private readonly phases: TracePhase[] = [];
  private refusal: AsaDropReason | undefined;
  private egress: string | undefined;
  private located = false;

  constructor(private readonly fw: AsaFirewall, private readonly ingressPort: string, private readonly flow: SimulatedFlow) {}

  run(): string {
    if (this.fw.getInterfaceTable().owningInterface(this.flow.destinationIP) !== undefined) this.toTheBox();
    else this.through(this.fw.simulate({ ingressPort: this.ingressPort, ...this.flow }));
    return this.render();
  }

  private toTheBox(): void {
    this.phases.push({ type: 'ROUTE-LOOKUP', subtype: 'Resolve Egress Interface', information: [`Found next-hop ${this.flow.destinationIP} using egress ifc  identity(vrfid:0)`] });
    const admitted = this.fw.admitsToTheBox(this.ingressPort, buildSimulatedPacket(this.flow));
    this.phases.push({ type: 'ACCESS-LIST', refused: !admitted, config: IMPLICIT_RULE });
    if (admitted) this.phases.push(PER_SESSION, IP_OPTIONS, PER_SESSION, IP_OPTIONS, this.creation());
    else this.refusal = asaDropReason({ verdict: { action: 'deny', reason: 'implicit-deny', stage: ADMITTED_STAGE } });
  }

  private through(result: SimulationResult): void {
    const known = result.trace.find((entry) => entry.stage === 'session-lookup' && entry.verdict === 'fastpath');
    this.refusal = asaDropReason(result);
    if (known !== undefined) {
      this.phases.push({ type: 'FLOW-LOOKUP', information: [`Found flow with id ${known.detail}, using existing flow`] });
      this.locate(result);
      this.adjacency(result);
      return;
    }
    const stage = result.verdict !== undefined && !result.allowed ? result.verdict.stage : undefined;
    const reached = (name: string): boolean => result.trace.some((entry) => entry.stage === name);
    const untranslated = this.ruleAt(result, 'nat-destination');
    const translated = this.ruleAt(result, 'nat-source');
    if (stage === 'tcp-state-check' || !reached('nat-destination')) return;

    const steered = this.steering(result);
    if (untranslated !== undefined) this.phases.push(this.untranslation(result, untranslated));
    if (steered !== undefined) this.phases.push(steered);
    if (stage === 'policy-route') return;
    if (untranslated === undefined && steered === undefined && reached('route-lookup')) this.phases.push(this.routing(result, stage === 'route-lookup'));
    if (stage === 'route-lookup') return;
    if (reached(ADMITTED_STAGE)) this.access(result, stage);
    if (stage !== undefined && !['nat-source', 'session-install'].includes(stage)) return;
    this.locate(result);
    if (translated !== undefined || stage === 'nat-source') this.phases.push(this.translation(result, translated, stage === 'nat-source'));
    if (stage === 'nat-source') return;

    this.phases.push(PER_SESSION, IP_OPTIONS, ...this.inspections(result));
    for (const rule of new Set([untranslated, translated].flatMap((each) => each ?? []))) this.phases.push({ type: 'NAT', subtype: 'rpf-check', config: natLines(rule) });
    this.phases.push(PER_SESSION, IP_OPTIONS);
    if (stage !== undefined) return;
    this.phases.push(this.creation());
    this.adjacency(result);
  }

  private steering(result: SimulationResult): TracePhase | undefined {
    const [name, sequence] = (result.trace.find((entry) => entry.stage === 'policy-route')?.detail ?? '').split(':');
    const { routeMaps } = this.fw.dynamicRouting();
    const clause = routeMaps.clauses(name)?.find((each) => each.sequence === Number(sequence));
    if (clause === undefined || (result.steeredGateway === undefined && result.verdict?.stage !== 'policy-route')) return undefined;
    return {
      type: 'PBR-LOOKUP', subtype: 'policy-route', refused: result.steeredGateway === undefined,
      config: [`route-map ${name} ${clause.action} ${sequence}`, ...routeMaps.matchLines(clause).map((line) => ` match ${line}`), ...routeMaps.setLines(clause).map((line) => ` set ${line}`)],
      information: [`Matched route-map ${name}, sequence ${sequence}, ${clause.action}`, ...(result.steeredGateway === undefined || result.egressPort === undefined ? [] : [this.foundHop({ address: result.steeredGateway, port: result.egressPort, connected: false })])],
    };
  }

  private ruleAt(result: SimulationResult, stage: string): AsaNatRule | undefined {
    const entry = result.trace.find((each) => each.stage === stage);
    return this.fw.natRules().get(entry?.matchedRuleId ?? entry?.detail ?? '');
  }

  private access(result: SimulationResult, stage: string | undefined): void {
    for (const entry of result.trace.filter((each) => ACCESS_STAGES.has(each.stage))) {
      const refused = entry.stage === stage;
      const lines = this.fw.accessPolicy().linesBehind(entry.matchedRuleId);
      if (entry.stage !== ADMITTED_STAGE && lines === undefined && !refused) continue;
      this.phases.push({ type: 'ACCESS-LIST', subtype: lines === undefined ? undefined : 'log', refused, config: lines ?? IMPLICIT_RULE });
    }
  }

  private nextHop(result: SimulationResult): NextHop | undefined {
    if (result.steeredGateway !== undefined && result.egressPort !== undefined) return { address: result.steeredGateway, port: result.egressPort, connected: false };
    const resolved = this.fw.getRouteTable().resolveNextHop(result.translatedDestinationIP);
    if (result.egressPort === undefined) return resolved === undefined ? undefined : { address: resolved.nextHop, port: resolved.iface, connected: resolved.route.nextHop === undefined };
    if (resolved?.iface === result.egressPort) return { address: resolved.nextHop, port: result.egressPort, connected: resolved.route.nextHop === undefined };
    return { address: result.translatedDestinationIP, port: result.egressPort, connected: false };
  }

  private routing(result: SimulationResult, refused: boolean): TracePhase {
    const hop = refused ? undefined : this.nextHop(result);
    return {
      type: 'ROUTE-LOOKUP', subtype: hop?.connected === true ? 'No ECMP load balancing' : 'Resolve Egress Interface', refused,
      information: hop === undefined ? [] : [
        ...(hop.connected ? ['Destination is locally connected. No ECMP load balancing.'] : []), this.foundHop(hop),
      ],
    };
  }

  private foundHop({ address, port }: NextHop): string { return `Found next-hop ${address} using egress ifc  ${this.tagged(port)}`; }

  private untranslation(result: SimulationResult, rule: AsaNatRule): TracePhase {
    return {
      type: 'UN-NAT', subtype: 'static', config: natLines(rule), information: [
        ...(result.egressPort === undefined ? [] : [`NAT divert to egress interface ${this.tagged(result.egressPort)}`]),
        `Untranslate ${result.originalDestinationIP}/${result.originalDestinationPort} to ${result.translatedDestinationIP}/${result.translatedDestinationPort}`,
      ],
    };
  }

  private translation(result: SimulationResult, rule: AsaNatRule | undefined, refused: boolean): TracePhase {
    if (refused || rule === undefined) return { type: 'NAT', refused, config: rule === undefined ? [] : natLines(rule) };
    return {
      type: 'NAT', config: natLines(rule), information: [
        `${rule.isStatic ? 'Static' : 'Dynamic'} translate ${result.originalSourceIP}/${result.originalSourcePort} to ${result.translatedSourceIP}/${result.translatedSourcePort}`,
      ],
    };
  }

  private inspections(result: SimulationResult): readonly TracePhase[] {
    if (result.egressPort === undefined) return [];
    const { protocol, sourcePort, destinationPort, icmpCode } = this.flow;
    const icmp = protocol === 'icmp';
    const seen: TreatedFlow = {
      ingressInterface: this.ingressPort, egressInterface: result.egressPort, protocol: protocolNumber(this.flow), tos: 0,
      sourceIP: result.originalSourceIP, destIP: result.translatedDestinationIP, sourcePort: icmp ? 0 : sourcePort,
      destPort: icmp ? 0 : result.translatedDestinationPort, ...(icmp ? { icmpType: destinationPort, icmpCode } : {}),
    };
    const applied = this.fw.servicePolicies().inspectionsApplied(seen);
    const phases = applied.map(({ engine, lines }): TracePhase => (engine === 'icmp'
      ? { type: 'INSPECT', subtype: 'np-inspect', config: lines } : { type: 'INSPECT', subtype: `inspect-${engine.replace(/ /g, '-')}`, config: lines }));
    return protocolNumber(this.flow) === IP_PROTO_ICMP ? [...phases, { type: 'INSPECT', subtype: 'np-inspect' }] : phases;
  }

  private creation(): TracePhase {
    return { type: 'FLOW-CREATION', information: [`New flow created with id ${this.fw.getSessionTable().nextSessionId}, packet dispatched to next module`] };
  }

  private adjacency(result: SimulationResult): void {
    const hop = this.nextHop(result);
    if (hop === undefined) return;
    this.phases.push({ type: 'INPUT-ROUTE-LOOKUP-FROM-OUTPUT-ROUTE-LOOKUP', subtype: 'Resolve Preferred Egress interface', information: [this.foundHop(hop)] });
    const mac = this.fw.getArpService().resolved(hop.address, hop.port);
    if (mac === undefined) { this.refusal = ASA_NO_ADJACENCY; return; }
    const users = this.fw.getSessionTable().view().find((session) => session.egressInterface === hop.port
      && (session.steeredGateway ?? this.fw.getRouteTable().resolveNextHop(session.s2c.sourceIP)?.nextHop) === hop.address);
    const hits = users.reduce((total, { counters }) => total + counters.packetsC2S, 0);
    this.phases.push({
      type: 'ADJACENCY-LOOKUP', subtype: 'Resolve Nexthop IP address to MAC', information: [
        `found adjacency entry for Next-hop ${hop.address} on interface  ${this.nameOf(hop.port)}`, 'Adjacency :Active',
        `mac address ${mac.toCiscoString()} hits ${hits} reference ${users.length + 1}`,
      ],
    });
  }

  private locate(result: SimulationResult): void { this.egress = result.egressPort; this.located = result.egressPort !== undefined; }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  private tagged(port: string): string { return `${this.nameOf(port)}(vrfid:0)`; }

  private render(): string {
    const phases = this.phases.flatMap(({ type, subtype, refused, config = [], information = [] }, at) => [
      `Phase: ${at + 1}`, `Type: ${type}`, `Subtype:${subtype === undefined ? '' : ` ${subtype}`}`, `Result: ${refused === true ? 'DROP' : 'ALLOW'}`,
      'Config:', ...config, 'Additional Information:', ...information, '',
    ]);
    return [
      ...phases, 'Result:', ...this.interfaceLines('input', this.ingressPort),
      ...(this.located ? this.interfaceLines('output', this.egress!) : [`output-interface: ${IDENTITY_INTERFACE}`, 'output-status: up', 'output-line-status: up']),
      `Action: ${this.refusal === undefined ? 'allow' : 'drop'}`,
      ...(this.refusal === undefined ? [] : [`Drop-reason: (${this.refusal.code}) ${this.refusal.text}${this.refusal === ASA_NO_ADJACENCY ? ', Drop-location: frame snp_fp_adj_process_cb:200 flow (NA)/NA' : ''}`]),
    ].join('\n');
  }

  private interfaceLines(side: 'input' | 'output', port: string): string[] {
    const state = (up: boolean): string => (up ? 'up' : 'down');
    return [
      `${side}-interface: ${this.tagged(port)}`,
      `${side}-status: ${state(this.fw.getInterfaceTable().get(port)?.up === true)}`,
      `${side}-line-status: ${state(this.fw.interfaceForwards(port))}`,
    ];
  }
}

function natLines(rule: AsaNatRule): readonly string[] {
  const line = configuredNatRule(rule);
  return rule.section === ASA_NAT_SECTIONS.auto ? [`object network ${rule.real}`, ` ${line}`] : [line];
}
