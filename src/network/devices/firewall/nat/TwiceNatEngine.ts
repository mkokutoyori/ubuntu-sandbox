import { IP_PROTO_ICMP, type IPv4Packet } from '../../../core/types';
import { getPacketDstPort, getPacketSrcPort, rewriteDestIP, rewriteSrcIP } from '../../../nat/rewrite';
import type { SessionTranslation } from '../session/SessionTable';
import { AddressSet } from './AddressSpan';
import { FirewallNatEngine, type FirewallNatEngineDeps, type NatContext, type NatOutcome, type PortRange } from './FirewallNatEngine';
import type { NatRule } from './NatPolicyStore';
import { TranslationSlots, type SlotRequest, type SlotWatcher, type TranslationSlot } from './TranslationSlots';

export type AddressTerm = () => AddressSet;

export interface ServiceTerm { readonly protocol: number; readonly source?: PortRange; readonly destination?: PortRange }

export interface DynamicSource {
  readonly addresses?: AddressTerm;
  readonly overloaded?: AddressTerm;
  readonly portPool?: { readonly addresses: AddressTerm; readonly roundRobin: boolean; readonly extended: boolean; readonly lowest: number };
}

export interface TwiceNatTerms {
  readonly real: AddressTerm;
  readonly mapped?: AddressTerm;
  readonly dynamic?: DynamicSource;
  readonly usesInterface: boolean;
  readonly destination?: { readonly mapped?: AddressTerm; readonly real: AddressTerm };
  readonly service?: { readonly first: ServiceTerm; readonly second: ServiceTerm };
  readonly unidirectional: boolean;
  readonly routeLookup: boolean;
  readonly rewritesDns: boolean;
  readonly standalone: boolean;
  readonly proxiesArp: boolean;
}

export interface TwiceNatTimers { readonly addressIdleSec: () => number; readonly portIdleSec: () => number }

export interface TwiceNatDeps extends FirewallNatEngineDeps {
  readonly portOf: (zone: string) => string | undefined;
  readonly escapesAny?: (zone: string) => boolean;
  readonly now: () => number;
  readonly timers: TwiceNatTimers;
  readonly watcher?: SlotWatcher;
}

interface Tuple { readonly source: string; readonly destination: string; readonly sourcePort: number; readonly destinationPort: number; readonly protocol: number }
interface Candidate { readonly rule: NatRule; readonly terms: TwiceNatTerms }
type Side = 'forward' | 'reverse';

const ANY = 'any';
const LOWEST_PORT = 1024;

function tupleOf(packet: IPv4Packet): Tuple {
  return {
    source: packet.sourceIP.toString(), destination: packet.destinationIP.toString(),
    sourcePort: getPacketSrcPort(packet), destinationPort: getPacketDstPort(packet), protocol: packet.protocol,
  };
}

function within(range: PortRange | undefined, port: number): boolean { return range === undefined || (port >= range.from && port <= range.to); }

function shifted(port: number, from: PortRange | undefined, to: PortRange | undefined): number {
  if (from === undefined || to === undefined) return port;
  return to.from + ((port - from.from) % (to.to - to.from + 1));
}

function translationOf(rule: NatRule, before: Tuple, after: Tuple, slotKey?: string): SessionTranslation {
  return Object.freeze({
    natRuleId: rule.id, ...(slotKey === undefined ? {} : { slotKey }),
    originalSource: before.source, originalSourcePort: before.sourcePort, translatedSource: after.source, translatedSourcePort: after.sourcePort,
    originalDest: before.destination, originalDestPort: before.destinationPort, translatedDest: after.destination, translatedDestPort: after.destinationPort,
  });
}

export class TwiceNatEngine extends FirewallNatEngine {
  readonly slots: TranslationSlots;

  constructor(private readonly twice: TwiceNatDeps) {
    super(twice);
    this.slots = new TranslationSlots(twice.now, twice.watcher);
  }

  private names(zones: readonly string[], zone: string): boolean {
    return zones.includes(zone) || (zones.includes(ANY) && this.twice.escapesAny?.(zone) !== true);
  }

  private candidates(): readonly Candidate[] {
    return this.twice.policy.ordered().flatMap((rule) => (rule.enabled && rule.twice !== undefined ? [{ rule, terms: rule.twice }] : []));
  }

  override hasInboundRule(packet: IPv4Packet, context: NatContext): boolean {
    const tuple = tupleOf(packet);
    const found = this.inboundMatch(tuple, context);
    return found !== undefined && (found.destination !== tuple.destination || found.destinationPort !== tuple.destinationPort);
  }

  override translateInbound(packet: IPv4Packet, context: NatContext): NatOutcome {
    const before = tupleOf(packet);
    const found = this.inboundMatch(before, context);
    if (found === undefined) return this.returnToPool(packet, before, context);
    const { candidate: { rule, terms }, side, destination, destinationPort } = found;
    if (context.simulated !== true) this.count(rule, side, packet);
    return {
      packet: destination === before.destination && destinationPort === before.destinationPort ? packet : rewriteDestIP(packet, destination, destinationPort),
      matchedRuleId: rule.id,
      egressInterface: this.egressChosenBy(rule, terms, side),
      translation: translationOf(rule, before, { ...before, destination, destinationPort }),
    };
  }

  private returnToPool(packet: IPv4Packet, before: Tuple, context: NatContext): NatOutcome {
    const slot = this.slots.boundTo(before.destination, context.ingressInterface);
    const rule = slot && this.twice.policy.byId(slot.ruleId);
    if (slot === undefined || rule === undefined) return { packet };
    if (context.simulated !== true) this.count(rule, 'reverse', packet);
    return {
      packet: rewriteDestIP(packet, slot.realAddress, before.destinationPort), matchedRuleId: rule.id, egressInterface: slot.realInterface,
      translation: translationOf(rule, before, { ...before, destination: slot.realAddress }, slot.key),
    };
  }

  private inboundMatch(
    tuple: Tuple, context: NatContext,
  ): { readonly candidate: Candidate; readonly side: Side; readonly destination: string; readonly destinationPort: number } | undefined {
    for (const candidate of this.candidates()) {
      const { rule, terms } = candidate;
      if (terms.destination !== undefined && this.names(rule.fromZone, context.ingressZone)) {
        const destination = this.mappedDestination(terms, context.ingressInterface).counterpart(tuple.destination, terms.destination.real());
        if (destination !== undefined && terms.real().has(tuple.source) && this.serviceMatches(terms.service?.first, tuple, 'forward')) {
          return { candidate, side: 'forward', destination, destinationPort: shifted(tuple.destinationPort, terms.service?.first.destination, terms.service?.second.destination) };
        }
      }
      if (terms.dynamic !== undefined || terms.unidirectional || !this.names(rule.toZone, context.ingressZone)) continue;
      const destination = this.mappedSource(terms, context.ingressInterface).counterpart(tuple.destination, terms.real());
      if (destination === undefined || (terms.destination !== undefined && !terms.destination.real().has(tuple.source))) continue;
      if (!this.serviceMatches(terms.service?.second, tuple, 'reverse')) continue;
      return { candidate, side: 'reverse', destination, destinationPort: shifted(tuple.destinationPort, terms.service?.second.source, terms.service?.first.source) };
    }
    return undefined;
  }

  private serviceMatches(term: ServiceTerm | undefined, tuple: Tuple, side: Side): boolean {
    if (term === undefined) return true;
    if (term.protocol !== tuple.protocol) return false;
    const [atSource, atDestination] = side === 'forward' ? [term.source, term.destination] : [term.destination, term.source];
    return within(atSource, tuple.sourcePort) && within(atDestination, tuple.destinationPort);
  }

  private mappedSource(terms: TwiceNatTerms, mappedInterface: string): AddressSet {
    return terms.mapped?.() ?? this.interfaceSet(terms.usesInterface ? mappedInterface : undefined);
  }

  private mappedDestination(terms: TwiceNatTerms, ingress: string): AddressSet {
    return terms.destination?.mapped?.() ?? this.interfaceSet(ingress);
  }

  private interfaceSet(iface: string | undefined): AddressSet {
    const address = iface === undefined ? undefined : this.twice.interfaceAddress(iface);
    return address === undefined ? new AddressSet([]) : AddressSet.of(address);
  }

  private egressChosenBy(rule: NatRule, terms: TwiceNatTerms, side: Side): string | undefined {
    const zone = side === 'forward' ? rule.toZone[0] : rule.fromZone[0];
    return zone === undefined || zone === ANY || terms.routeLookup ? undefined : this.twice.portOf(zone);
  }

  private count(rule: NatRule, side: Side, packet: IPv4Packet): void {
    if (side === 'forward') rule.hitCount++; else rule.reverseHitCount++;
    rule.byteCount += packet.totalLength;
    rule.lastUsedAt = this.twice.now();
  }

  override translateOutbound(packet: IPv4Packet, context: NatContext): NatOutcome {
    const settled = context.destinationRuleId === undefined ? undefined : this.candidates().find(({ rule }) => rule.id === context.destinationRuleId);
    const arrived = context.arrived === undefined ? undefined : tupleOf(context.arrived);
    const before = tupleOf(packet);
    if (settled !== undefined && arrived !== undefined && !settled.terms.standalone) return this.completeRule(packet, before, arrived, settled, context);
    for (const candidate of this.candidates()) {
      const { rule, terms } = candidate;
      if (terms.destination !== undefined || !this.names(rule.fromZone, context.ingressZone) || !this.names(rule.toZone, context.egressZone)) continue;
      if (!terms.real().has(before.source) || !this.serviceMatches(terms.service?.first, before, 'forward')) continue;
      return this.translateSource(packet, before, candidate, context, true);
    }
    return this.reversePathDiffers(before, arrived ?? before, context) ? { packet, failure: 'nat-reverse-path' } : { packet };
  }

  private completeRule(packet: IPv4Packet, before: Tuple, arrived: Tuple, candidate: Candidate, context: NatContext): NatOutcome {
    const { rule, terms } = candidate;
    if (this.inboundMatch(arrived, context)?.side === 'forward') return this.translateSource(packet, before, candidate, context, false);
    if (terms.destination === undefined) return { packet, matchedRuleId: rule.id };
    const source = terms.destination.real().counterpart(before.source, this.mappedDestination(terms, context.egressInterface)) ?? before.source;
    const sourcePort = shifted(before.sourcePort, terms.service?.second.destination, terms.service?.first.destination);
    return this.rewritten(packet, before, rule, source, sourcePort);
  }

  private translateSource(packet: IPv4Packet, before: Tuple, { rule, terms }: Candidate, context: NatContext, counted: boolean): NatOutcome {
    if (terms.dynamic !== undefined) return this.translateDynamically(packet, before, { rule, terms }, context, counted);
    const source = terms.real().counterpart(before.source, this.mappedSource(terms, context.egressInterface));
    if (source === undefined) return { packet, matchedRuleId: rule.id, failure: 'nat-no-rule' };
    if (counted && context.simulated !== true) this.count(rule, 'forward', packet);
    return this.rewritten(packet, before, rule, source, shifted(before.sourcePort, terms.service?.first.source, terms.service?.second.source));
  }

  private translateDynamically(packet: IPv4Packet, before: Tuple, { rule, terms }: Candidate, context: NatContext, counted: boolean): NatOutcome {
    const simulated = context.simulated === true;
    const slot = this.claim(before, rule, terms, context, simulated);
    if (slot === undefined) return { packet, matchedRuleId: rule.id, failure: 'nat-port-exhausted' };
    if (counted && !simulated) this.count(rule, 'forward', packet);
    return this.rewritten(packet, before, rule, slot.mappedAddress, slot.kind === 'port' ? slot.mappedPort : before.sourcePort, slot.key);
  }

  private claim(before: Tuple, rule: NatRule, terms: TwiceNatTerms, context: NatContext, simulated: boolean): TranslationSlot | undefined {
    const { addresses, overloaded, portPool } = terms.dynamic!;
    const request: SlotRequest = {
      ruleId: rule.id, protocol: before.protocol, realAddress: before.source, realPort: before.sourcePort,
      realInterface: context.ingressInterface, mappedInterface: context.egressInterface, idleSec: this.twice.timers.portIdleSec(),
    };
    const byAddress = addresses === undefined ? undefined : this.slots.claimAddress({ ...request, idleSec: this.twice.timers.addressIdleSec() }, addresses(), simulated);
    if (byAddress !== undefined) return byAddress;
    const identifiers = before.protocol === IP_PROTO_ICMP;
    const lowest = identifiers ? 1 : LOWEST_PORT;
    const plans = [
      ...(portPool === undefined ? [] : [{
        pool: portPool.addresses(), roundRobin: portPool.roundRobin, lowest: identifiers ? 1 : portPool.lowest,
        extendedTo: portPool.extended ? `${before.destination}/${before.destinationPort}` : undefined,
      }]),
      ...(overloaded === undefined ? [] : [{ pool: overloaded(), roundRobin: false, lowest }]),
      ...(terms.usesInterface ? [{ pool: this.interfaceSet(context.egressInterface), roundRobin: false, lowest }] : []),
    ];
    for (const plan of plans) {
      const slot = this.slots.claimPort(request, plan, simulated);
      if (slot !== undefined) return slot;
    }
    return undefined;
  }

  private rewritten(packet: IPv4Packet, before: Tuple, rule: NatRule, source: string, sourcePort: number, slotKey?: string): NatOutcome {
    return {
      packet: source === before.source && sourcePort === before.sourcePort ? packet : rewriteSrcIP(packet, source, sourcePort),
      matchedRuleId: rule.id, translation: translationOf(rule, before, { ...before, source, sourcePort }, slotKey),
    };
  }

  private reversePathDiffers(after: Tuple, arrived: Tuple, context: NatContext): boolean {
    const answer: Tuple = { source: after.destination, sourcePort: after.destinationPort, destination: after.source, destinationPort: after.sourcePort, protocol: after.protocol };
    for (const { rule, terms } of this.candidates()) {
      if (!this.names(rule.fromZone, context.egressZone) || !this.names(rule.toZone, context.ingressZone) || !terms.real().has(answer.source)) continue;
      if (terms.destination !== undefined && !this.mappedDestination(terms, context.egressInterface).has(answer.destination)) continue;
      if (!this.serviceMatches(terms.service?.first, answer, 'forward')) continue;
      if (terms.unidirectional) return false;
      if (terms.dynamic !== undefined) return this.slots.boundTo(arrived.destination, context.ingressInterface)?.realAddress !== answer.source;
      return terms.real().counterpart(answer.source, this.mappedSource(terms, context.ingressInterface)) !== arrived.destination;
    }
    return false;
  }

  override dnsAnswer(address: string, clientZone: string): string | undefined {
    for (const { rule, terms } of this.candidates()) {
      if (!terms.rewritesDns || terms.mapped === undefined) continue;
      const clientSeesMapped = this.names(rule.toZone, clientZone);
      if ((this.names(rule.fromZone, clientZone) || !clientSeesMapped) && terms.mapped().has(address)) return terms.mapped().counterpart(address, terms.real());
      if (clientSeesMapped && terms.real().has(address)) return terms.real().counterpart(address, terms.mapped());
    }
    return undefined;
  }

  override publishes(address: string, zone: string): boolean {
    const announces = (set: AddressSet | undefined): boolean => set !== undefined && !set.everything && set.has(address);
    return this.candidates().some(({ rule, terms }) => terms.proxiesArp && (
      (rule.toZone.includes(zone) && (announces(terms.mapped?.()) || announces(terms.dynamic?.addresses?.()) || announces(terms.dynamic?.overloaded?.())
        || announces(terms.dynamic?.portPool?.addresses())))
      || (rule.fromZone.includes(zone) && announces(terms.destination?.mapped?.()))));
  }

  override sessionOpened(translation: SessionTranslation): void {
    if (translation.slotKey !== undefined) this.slots.hold(translation.slotKey);
  }

  override sessionEnded(translation: SessionTranslation): void {
    if (translation.slotKey !== undefined) this.slots.letGo(translation.slotKey);
  }

  override release(_translation: SessionTranslation): void { return; }
}
