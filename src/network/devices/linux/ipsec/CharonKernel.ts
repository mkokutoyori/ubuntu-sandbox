import type { IPAddress, IPv4Packet } from '../../../core/types';
import { UDP_PORT_IKE_NAT_T } from '../../../core/types';
import type { IPSecEngine } from '../../../ipsec/IPSecEngine';
import type { CryptoMapEntry, IPSec_SA } from '../../../ipsec/IPSecTypes';
import { algorithmsOfKeys } from '../xfrm/XfrmAlgorithms';
import { countersOfSa } from '../xfrm/StaticSaCarrier';
import type { XfrmDatabase } from '../xfrm/XfrmDatabase';
import {
  ANY_ADDRESS, ANY_SELECTOR, NO_LIMITS,
  type XfrmCarrier, type XfrmDirection, type XfrmMode, type XfrmPolicy, type XfrmSealed, type XfrmState, type XfrmStateFlag,
} from '../xfrm/XfrmTypes';
import { pairsBetween, xfrmSelectorOf, type SelectorList, type TrafficSelector } from './TrafficSelector';

const PRIORITY_BASE = 200000;
const PREFIX_BIT_WEIGHT = 512;
const REPLAY_WINDOW = 32;

export interface ChildEndpoints {
  readonly local: SelectorList;
  readonly remote: SelectorList;
  readonly localHost: IPAddress;
  readonly peer: IPAddress;
  readonly mode: XfrmMode;
  readonly reqid: number;
}

export interface InstalledPolicies {
  readonly endpoints: ChildEndpoints;
  readonly trap: boolean;
  readonly spiOut: number;
}

export interface ChildLifetime {
  readonly rekeySeconds: number;
  readonly lifeSeconds: number;
}

export interface SourceRouting {
  addRoute(remote: TrafficSelector, peer: IPAddress, source: IPAddress): void;
  removeRoute(remote: TrafficSelector): void;
  sourceFor(endpoints: ChildEndpoints): IPAddress | null;
}

function priorityOf(local: TrafficSelector, remote: TrafficSelector, trap: boolean): number {
  return 2 * PRIORITY_BASE - (local.prefix + remote.prefix) * PREFIX_BIT_WEIGHT - (trap ? 0 : 1);
}

export class ReqidAllocator {
  private counter = 0;
  private readonly released: number[] = [];
  private readonly entries = new Map<string, { readonly reqid: number; references: number }>();

  acquire(local: SelectorList, remote: SelectorList): number {
    const key = `${local}|${remote}`;
    let entry = this.entries.get(key);
    if (entry === undefined) {
      entry = { reqid: this.released.shift() ?? ++this.counter, references: 0 };
      this.entries.set(key, entry);
    }
    entry.references++;
    return entry.reqid;
  }

  release(reqid: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.reqid !== reqid) continue;
      entry.references--;
      if (entry.references > 0) return;
      this.entries.delete(key);
      this.released.push(reqid);
      return;
    }
  }
}

export class IkeSaCarrier implements XfrmCarrier {
  constructor(
    private readonly engine: IPSecEngine, private readonly sa: IPSec_SA, private readonly direction: 'in' | 'out',
    private readonly entry: CryptoMapEntry, private readonly egress: string,
  ) {}

  seal(packet: IPv4Packet): XfrmSealed {
    this.engine.lastEncapICMP = null;
    const packets = this.engine.processOutbound(packet, this.egress, this.entry) ?? [];
    return { packets, pathMtu: packets.length > 0 ? null : this.engine.lastEncapICMP?.mtu ?? null };
  }

  open(outer: IPv4Packet): IPv4Packet | null {
    return this.engine.processInboundESP(outer);
  }

  innerMtu(): number {
    return this.sa.ipMTU;
  }

  counters() {
    return countersOfSa(this.sa, this.direction);
  }
}

export class CharonKernel {
  readonly reqids = new ReqidAllocator();
  private readonly mappings = new Map<string, InstalledPolicies[]>();

  constructor(private readonly xfrm: XfrmDatabase, private readonly routing: SourceRouting) {}

  installPolicies(endpoints: ChildEndpoints, trap: boolean, spiOut: number): InstalledPolicies {
    const installed: InstalledPolicies = { endpoints, trap, spiOut };
    const key = this.keyOf(endpoints);
    const mapped = this.mappings.get(key) ?? [];
    const position = mapped.findIndex(other => other.trap || !trap);
    mapped.splice(position === -1 ? mapped.length : position, 0, installed);
    this.mappings.set(key, mapped);
    if (mapped[0] === installed) this.program(installed);
    return installed;
  }

  removePolicies(installed: InstalledPolicies): void {
    const key = this.keyOf(installed.endpoints);
    const mapped = this.mappings.get(key) ?? [];
    const wasEffective = mapped[0] === installed;
    const remaining = mapped.filter(other => other !== installed);
    if (remaining.length === mapped.length) return;
    if (remaining.length > 0) {
      this.mappings.set(key, remaining);
      if (wasEffective) this.program(remaining[0]);
      return;
    }
    this.mappings.delete(key);
    const { local, remote, mode } = installed.endpoints;
    for (const pair of pairsBetween(local, remote)) {
      for (const direction of this.directions(mode)) {
        const selector = direction === 'out' ? xfrmSelectorOf(pair.local, pair.remote) : xfrmSelectorOf(pair.remote, pair.local);
        const policy = this.xfrm.findPolicy(direction, selector);
        if (policy !== undefined) this.xfrm.deletePolicy(policy);
      }
    }
    if (mode !== 'tunnel') return;
    for (const selector of remote.selectors) {
      this.routing.removeRoute(selector);
      const heir = [...this.mappings.values()].map(others => others[0]).find(({ endpoints }) =>
        endpoints.remote.selectors.some(other => other.toString() === selector.toString()));
      if (heir !== undefined) this.routeFor(selector, heir.endpoints);
    }
  }

  installStates(
    engine: IPSecEngine, sa: IPSec_SA, endpoints: ChildEndpoints, entry: CryptoMapEntry, egress: string, lifetime: ChildLifetime,
  ): XfrmState[] {
    const flags: ReadonlySet<XfrmStateFlag> = new Set(endpoints.mode === 'tunnel' ? ['af-unspec'] : []);
    const stateFor = (direction: 'in' | 'out'): XfrmState => ({
      source: direction === 'in' ? endpoints.peer : endpoints.localHost,
      destination: direction === 'in' ? endpoints.localHost : endpoints.peer,
      spi: (direction === 'in' ? sa.spiIn : sa.spiOut) >>> 0,
      mode: endpoints.mode, reqid: endpoints.reqid, replayWindow: direction === 'in' ? REPLAY_WINDOW : 0, flags,
      algorithms: algorithmsOfKeys(direction === 'in' ? sa.inboundKeys : sa.cryptoKeys),
      selector: endpoints.mode === 'tunnel' ? { ...ANY_SELECTOR, specified: false }
        : direction === 'in' ? xfrmSelectorOf(endpoints.remote.first, endpoints.local.first)
          : xfrmSelectorOf(endpoints.local.first, endpoints.remote.first),
      encapsulation: sa.natT
        ? { sourcePort: UDP_PORT_IKE_NAT_T, destinationPort: engine.peerPortOf(sa.peerIP) ?? UDP_PORT_IKE_NAT_T, originalAddress: ANY_ADDRESS } : null,
      limits: { ...NO_LIMITS, softAddSeconds: lifetime.rekeySeconds, hardAddSeconds: lifetime.lifeSeconds },
      sequence: 0,
      carrier: new IkeSaCarrier(engine, sa, direction, entry, egress),
    });
    const states = [stateFor('in'), stateFor('out')];
    for (const state of states) this.xfrm.addState(state);
    return states;
  }

  removeStates(states: readonly XfrmState[]): void {
    for (const state of states) this.xfrm.deleteState(state);
  }

  private keyOf(endpoints: ChildEndpoints): string {
    return `${endpoints.local}|${endpoints.remote}`;
  }

  private directions(mode: XfrmMode): XfrmDirection[] {
    return mode === 'tunnel' ? ['in', 'fwd', 'out'] : ['in', 'out'];
  }

  private program(installed: InstalledPolicies): void {
    const { local, remote, mode } = installed.endpoints;
    for (const pair of pairsBetween(local, remote)) this.programPair(installed, pair.local, pair.remote);
    if (mode !== 'tunnel') return;
    for (const selector of remote.selectors) this.routeFor(selector, installed.endpoints);
  }

  private programPair(installed: InstalledPolicies, local: TrafficSelector, remote: TrafficSelector): void {
    const { localHost, peer, mode, reqid } = installed.endpoints;
    const tunnelled = mode === 'tunnel';
    for (const direction of this.directions(mode)) {
      const outbound = direction === 'out';
      const policy: Omit<XfrmPolicy, 'index'> = {
        direction, socket: false, selectorFamily: 'inet', action: 'allow', flags: { localOk: false, icmp: false }, limits: NO_LIMITS,
        selector: outbound ? xfrmSelectorOf(local, remote) : xfrmSelectorOf(remote, local),
        priority: priorityOf(local, remote, installed.trap),
        templates: [{
          source: !tunnelled ? ANY_ADDRESS : outbound ? localHost : peer,
          destination: !tunnelled ? ANY_ADDRESS : outbound ? peer : localHost,
          spi: outbound ? installed.spiOut >>> 0 : 0, reqid, mode, optional: false,
        }],
      };
      this.xfrm.addPolicy(policy, true);
    }
  }

  private routeFor(remote: TrafficSelector, endpoints: ChildEndpoints): void {
    this.routing.removeRoute(remote);
    const source = this.routing.sourceFor(endpoints);
    if (source !== null) this.routing.addRoute(remote, endpoints.peer, source);
  }
}
