import { IgmpAgent } from '@/network/igmp/IgmpAgent';
import { IP_PROTO_IGMP, isReservedMulticast } from '@/network/igmp/types';
import { inSameSubnet, isMulticastIpv4 } from '@/network/core/ip';
import { ETHERTYPE_IPV4, SubnetMask, type EthernetFrame, type IPv4Packet } from '@/network/core/types';
import { PimAgent } from '@/network/pim/PimAgent';
import { followMembership } from '@/network/pim/membership';
import { IP_PROTO_PIM } from '@/network/pim/types';
import type { AsaFirewall } from '../AsaFirewall';

export const IGMP_DEFAULTS = Object.freeze({ limit: 500, queryIntervalSec: 125, maxResponseSec: 10, queryTimeoutSec: 255, version: 2 as const });
export const PIM_DEFAULTS = Object.freeze({ drPriority: 1, helloIntervalSec: 30, joinPruneIntervalSec: 60 });
const DECISECONDS = 10;

export class AsaMulticastInterface {
  igmp = true;
  pim = true;
  accessGroup?: string;
  limit: number = IGMP_DEFAULTS.limit;
  queryIntervalSec: number = IGMP_DEFAULTS.queryIntervalSec;
  maxResponseSec: number = IGMP_DEFAULTS.maxResponseSec;
  queryTimeoutSec: number = IGMP_DEFAULTS.queryTimeoutSec;
  version: 1 | 2 = IGMP_DEFAULTS.version;
  readonly joined = new Set<string>();
  readonly fixed = new Set<string>();
  drPriority: number = PIM_DEFAULTS.drPriority;
  helloIntervalSec: number = PIM_DEFAULTS.helloIntervalSec;
  joinPruneIntervalSec: number = PIM_DEFAULTS.joinPruneIntervalSec;
  neighborFilter?: string;
  bsrBorder = false;
  boundary?: string;
}

export interface AsaStaticMroute { readonly source: string; readonly mask: string; readonly nameif?: string; readonly rpf?: string; readonly distance: number }

export interface AsaRendezvousPoint { readonly address: string; readonly acl?: string }

export type AsaRegisterFilter = { readonly kind: 'list' | 'route-map'; readonly name: string };

export interface AsaBsrCandidate { readonly nameif: string; readonly hashLength?: number; readonly priority?: number }

type MessageKind = 'queries' | 'reports' | 'leaves';
export type PimMessageKind = 'hello' | 'join-prune' | 'register' | 'register-stop';
const noPim = (): Record<Direction, Record<PimMessageKind, number>> => ({ received: { hello: 0, 'join-prune': 0, register: 0, 'register-stop': 0 }, sent: { hello: 0, 'join-prune': 0, register: 0, 'register-stop': 0 } });
type Direction = 'received' | 'sent';

const KIND: Readonly<Record<string, MessageKind>> = { 'membership-query': 'queries', 'v1-membership-report': 'reports', 'v2-membership-report': 'reports', 'leave-group': 'leaves' };
const none = (): Record<Direction, Record<MessageKind, number>> => ({ received: { queries: 0, reports: 0, leaves: 0 }, sent: { queries: 0, reports: 0, leaves: 0 } });

interface Agents { readonly igmp: IgmpAgent; readonly pim: PimAgent; readonly release: () => void }

export class AsaMulticast {
  readonly interfaces = new Map<string, AsaMulticastInterface>();
  readonly rendezvousPoints: AsaRendezvousPoint[] = [];
  readonly routes: AsaStaticMroute[] = [];
  bsr?: AsaBsrCandidate;
  sharedTreeOnly?: { readonly acl?: string };
  registerFilter?: AsaRegisterFilter;
  traffic = none();
  trafficSinceMs = 0;
  pimTraffic = noPim();
  pimSinceMs = 0;
  startedMs = 0;
  private agents?: Agents;

  constructor(private readonly fw: AsaFirewall) {}

  get running(): Agents | undefined { return this.agents; }

  on(port: string): AsaMulticastInterface {
    const held = this.interfaces.get(port);
    if (held !== undefined) return held;
    const fresh = new AsaMulticastInterface();
    this.interfaces.set(port, fresh);
    return fresh;
  }

  settingsOf(port: string): AsaMulticastInterface { return this.interfaces.get(port) ?? new AsaMulticastInterface(); }

  enable(on: boolean): void {
    if (on === (this.agents !== undefined)) return;
    if (on) { this.agents = this.start(); this.startedMs = this.clock(); this.clearTraffic(); this.clearPimTraffic(); this.apply(); return; }
    this.agents!.release();
    this.agents = undefined;
  }

  clearTraffic(): void { this.traffic = none(); this.trafficSinceMs = this.clock(); }

  clearPimTraffic(): void { this.pimTraffic = noPim(); this.pimSinceMs = this.clock(); }

  clock(): number { return this.fw.scheduler().now(); }

  private start(): Agents {
    const { fw } = this;
    const host = {
      id: fw.id, name: fw.name, getHostname: () => fw.getHostname(), getPort: (name: string) => fw.getPort(name), getPorts: () => [...fw.getPorts()],
      sendFrame: (port: string, frame: EthernetFrame) => { fw.sendFrame(port, frame); }, sendIpv4Packet: fw.sendRouted.bind(fw), nextHopTowards: (address: string) => this.reverseRoute(address),
      emitMulticast: (port: string, packet: IPv4Packet, ingress: string) => { if (this.crosses(port, packet.destinationIP.toString())) fw.releaseMulticast(ingress, port, packet); },
    };
    const igmp = new IgmpAgent(host, () => fw.getBus(), () => fw.scheduler());
    const pim = new PimAgent(host, () => fw.getBus(), () => fw.scheduler());
    const bus = fw.getBus();
    const count = (direction: Direction, messageType: string): void => { const kind = KIND[messageType]; if (kind !== undefined) this.traffic[direction][kind]++; };
    const countPim = (direction: Direction, messageType: string): void => { if (messageType in this.pimTraffic[direction]) this.pimTraffic[direction][messageType as PimMessageKind]++; };
    const followed = [
      ...followMembership(bus, fw.id, pim),
      bus.subscribe('igmp.packet.received', ({ payload }) => { if (payload.deviceId === fw.id) count('received', payload.messageType); }),
      bus.subscribe('igmp.packet.sent', ({ payload }) => { if (payload.deviceId === fw.id) count('sent', payload.messageType); }),
      bus.subscribe('pim.packet.received', ({ payload }) => { if (payload.deviceId === fw.id) countPim('received', payload.messageType); }),
      bus.subscribe('pim.packet.sent', ({ payload }) => { if (payload.deviceId === fw.id) countPim('sent', payload.messageType); }),
    ];
    igmp.start();
    pim.start();
    return { igmp, pim, release: () => { for (const stop of followed) stop(); igmp.stop(); pim.stop(); } };
  }

  apply(): void {
    if (this.agents === undefined) return;
    for (const port of this.fw.interfaceNames()) {
      const served = this.fw.getZoneTable().zoneOf(port) !== undefined && this.fw.getPort(port)?.getIPAddress() != null;
      this.applyIgmp(this.agents.igmp, port, this.settingsOf(port), served);
      this.applyPim(this.agents.pim, port, this.settingsOf(port), served);
    }
    this.applyRendezvousPoints(this.agents.pim);
  }

  private applyIgmp(agent: IgmpAgent, port: string, settings: AsaMulticastInterface, served: boolean): void {
    if (!served || !settings.igmp) { agent.disableInterface(port); return; }
    if (agent.getInterfaceRuntime(port)?.enabled !== true) agent.enableInterface(port, settings.version);
    Object.assign(agent.getInterfaceRuntime(port)!, {
      version: settings.version, queryIntervalSec: settings.queryIntervalSec, queryResponseIntervalDs: settings.maxResponseSec * DECISECONDS, otherQuerierPresentSec: settings.queryTimeoutSec,
      groupLimit: settings.limit, admitsGroup: this.criterion(settings.accessGroup),
    });
    const wanted = new Map([...[...settings.fixed].map((group) => [group, 'static-group'] as const), ...[...settings.joined].map((group) => [group, 'join-group'] as const)]);
    for (const { group, origin } of agent.listConfiguredGroups(port)) if (wanted.get(group) !== origin) agent.configuredLeave(port, group, origin);
    const held = new Set(agent.listConfiguredGroups(port).map(({ group }) => group));
    for (const [group, origin] of wanted) if (!held.has(group)) agent.configuredJoin(port, group, origin);
  }

  private applyPim(agent: PimAgent, port: string, settings: AsaMulticastInterface, served: boolean): void {
    if (!served || !settings.pim) { agent.disableInterface(port); return; }
    if (agent.getInterfaceRuntime(port)?.enabled !== true) agent.enableInterface(port);
    const runtime = agent.getInterfaceRuntime(port)!;
    if (runtime.drPriority !== settings.drPriority) agent.setDrPriority(port, settings.drPriority);
    if (runtime.helloIntervalSec !== settings.helloIntervalSec) agent.setHelloInterval(port, settings.helloIntervalSec);
    Object.assign(runtime, { joinPruneIntervalSec: settings.joinPruneIntervalSec, bsrBorder: settings.bsrBorder, admitsNeighbor: this.criterion(settings.neighborFilter) });
  }

  private applyRendezvousPoints(agent: PimAgent): void {
    for (const { rpAddress } of agent.listRps().filter(({ isStatic }) => isStatic)) agent.removeStaticRp(rpAddress);
    for (const { address, acl } of this.rendezvousPoints) agent.addStaticRp(address, undefined, undefined, this.criterion(acl));
    agent.setSptThreshold(this.sharedTreeOnly === undefined ? null : 'infinity');
    agent.sourceTrees.infinityFor = this.criterion(this.sharedTreeOnly?.acl);
    agent.sourceTrees.admitsRegister = this.registerFilter === undefined ? undefined : (source, group) => this.fw.admitsRegister(this.registerFilter!, source, group);
    const port = this.bsr === undefined ? undefined : this.fw.portNamed(this.bsr.nameif);
    const address = port === undefined ? undefined : this.fw.getPort(port)?.getIPAddress()?.toString();
    if (address === undefined) agent.clearBsrCandidate();
    else if (agent.getConfig().bsrCandidate?.address !== address || agent.getConfig().bsrCandidate?.priority !== (this.bsr!.priority ?? 0)) agent.setBsrCandidate(address, this.bsr!.priority ?? 0);
  }

  private criterion(list: string | undefined): ((address: string) => boolean) | undefined {
    return list === undefined ? undefined : (address) => this.fw.accessPolicy().admitsAddress(list, address);
  }

  accessListsUsed(): readonly string[] {
    return [...[...this.interfaces.values()].flatMap(({ accessGroup, neighborFilter, boundary }) => [accessGroup, neighborFilter, boundary]), ...this.rendezvousPoints.map(({ acl }) => acl), this.sharedTreeOnly?.acl, this.registerFilter?.kind === 'list' ? this.registerFilter.name : undefined].flatMap((name) => name ?? []);
  }

  takes(port: string, frame: EthernetFrame): boolean {
    const packet = frame.payload as IPv4Packet;
    if (this.agents === undefined || frame.etherType !== ETHERTYPE_IPV4 || (packet.protocol !== IP_PROTO_IGMP && packet.protocol !== IP_PROTO_PIM)) return false;
    const destination = packet.destinationIP.toString();
    if (!isMulticastIpv4(destination) && this.fw.getPort(port)?.getIPAddress()?.toString() !== destination) return false;
    const agent = packet.protocol === IP_PROTO_IGMP ? this.agents.igmp : this.agents.pim;
    agent.handleIp(port, packet.sourceIP, packet);
    return true;
  }

  forward(port: string, packet: IPv4Packet): void {
    const group = packet.destinationIP.toString();
    if (this.agents !== undefined && !isReservedMulticast(group) && this.crosses(port, group)) this.agents.pim.forwardData(port, packet);
  }

  private crosses(port: string, group: string): boolean { return this.criterion(this.settingsOf(port).boundary)?.(group) ?? true; }

  private reverseRoute(address: string): { readonly iface: string; readonly nextHop?: string } | undefined {
    const typed = this.routes.filter((route) => inSameSubnet(route.source, address, route.mask))
      .sort((left, right) => left.distance - right.distance || new SubnetMask(right.mask).toCIDR() - new SubnetMask(left.mask).toCIDR())[0];
    const unicast = this.fw.nextHopTowards(address);
    if (typed === undefined || (unicast !== undefined && unicast.distance < typed.distance)) return unicast;
    if (typed.rpf !== undefined) { const via = this.fw.nextHopTowards(typed.rpf); return via && { iface: via.iface, nextHop: typed.rpf }; }
    const iface = this.fw.portNamed(typed.nameif ?? '');
    return iface === undefined ? undefined : { iface };
  }
}
