import { IPAddress } from '@/network/core/types';
import { DSCP_CODEPOINTS } from '@/network/core/IpHeaderFields';
import { PolicyRouteTable, type PolicyRouteDecision, type PolicyRouteProbe, type SteeredMark } from '../../../l3/PolicyRouteTable';
import type { AsaFirewall } from '../AsaFirewall';
import { matchesOnlyPackets, type AsaRouteMapClause, type AsaRouteMapSet } from './AsaRouteMaps';

const DEFAULT_MASK = '0.0.0.0';

interface Exit { readonly port: string; readonly gateway?: string }

export class AsaPolicyRoutes extends PolicyRouteTable {
  readonly bindings = new Map<string, string>();
  readonly costs = new Map<string, number>();
  private turn = 0;

  constructor(private readonly fw: AsaFirewall) { super(); }

  override size(): number { return this.bindings.size; }

  override evaluate(probe: PolicyRouteProbe): PolicyRouteDecision | undefined {
    const name = this.bindings.get(probe.ingressInterface);
    const clause = name === undefined ? undefined : this.fw.dynamicRouting().routeMaps.clauses(name)?.find((each) => this.selects(each, probe));
    if (name === undefined || clause === undefined || clause.action === 'deny') return undefined;
    const route = { id: `${name}:${clause.sequence}` };
    const exit = this.exitOf(clause.set, probe.destinationIP);
    if (exit === 'discard') return { route, action: 'discard' };
    return { route, action: exit === undefined ? 'deny' : 'permit', outputDevice: exit?.port, gateway: exit?.gateway, mark: markOf(clause.set) };
  }

  private selects(clause: AsaRouteMapClause, probe: PolicyRouteProbe): boolean {
    if (!matchesOnlyPackets(clause)) return false;
    const { accessLists } = clause.match;
    const flow = {
      ingressInterface: probe.ingressInterface, egressInterface: '', protocol: probe.protocol, tos: probe.tos, sourceIP: probe.sourceIP, destIP: probe.destinationIP,
      sourcePort: probe.sourcePort, destPort: probe.destinationPort, icmpType: probe.icmpType, icmpCode: probe.icmpCode,
    };
    return accessLists.length === 0 || accessLists.some((acl) => this.fw.accessPolicy().classifies(acl, flow, false));
  }

  private exitOf(set: AsaRouteMapSet, destination: string): Exit | 'discard' | undefined {
    const verified = [...set.verified].sort((left, right) => left.sequence - right.sequence)
      .filter(({ track }) => this.fw.reachability().tracks.isUp(track)).map(({ address }) => address);
    const direct = this.adjacent([...set.nextHops, ...verified]) ?? this.recursive(set.recursive) ?? this.through(set, destination);
    if (direct !== undefined) return direct;
    const held = this.fw.getRouteTable().lookup(destination);
    if (held !== undefined && held.mask !== DEFAULT_MASK) return undefined;
    return this.adjacent(set.defaultHops) ?? (set.discardsUnrouted ? 'discard' : undefined);
  }

  private adjacent(hops: readonly string[]): Exit | undefined {
    for (const hop of hops) {
      const route = this.fw.getRouteTable().lookup(hop);
      if (route?.kind === 'connected' && this.fw.getInterfaceTable().isUp(route.iface)) return { port: route.iface, gateway: hop };
    }
    return undefined;
  }

  private recursive(hop: string | undefined): Exit | undefined {
    const resolved = hop === undefined ? undefined : this.fw.getRouteTable().resolveNextHop(hop);
    return resolved === undefined ? undefined : { port: resolved.iface, gateway: resolved.nextHop };
  }

  private through(set: AsaRouteMapSet, destination: string): Exit | 'discard' | undefined {
    const exitBy = (port: string): Exit | undefined => {
      const hop = this.fw.getInterfaceTable().isUp(port) ? this.fw.reachability().nextHopThrough(port, new IPAddress(destination)) : undefined;
      return hop === undefined ? undefined : { port, gateway: hop };
    };
    for (const port of set.ports) {
      const exit = exitBy(port);
      if (exit !== undefined) return exit;
    }
    if (set.discards) return 'discard';
    const usable = set.adaptive.flatMap((port) => { const exit = exitBy(port); return exit === undefined ? [] : [{ exit, cost: this.costs.get(port) ?? 0 }]; });
    const cheapest = Math.min(...usable.map(({ cost }) => cost));
    const sharing = usable.filter(({ cost }) => cost === cheapest);
    return sharing.length === 0 ? undefined : sharing[this.turn++ % sharing.length].exit;
  }
}

function markOf({ dscp, dontFragment }: AsaRouteMapSet): SteeredMark | undefined {
  if (dscp === undefined && dontFragment === undefined) return undefined;
  const named = dscp === undefined ? undefined : (DSCP_CODEPOINTS as Readonly<Record<string, number>>)[dscp] ?? Number(dscp);
  return { ...(named === undefined ? {} : { dscp: named }), ...(dontFragment === undefined ? {} : { dontFragment }) };
}
