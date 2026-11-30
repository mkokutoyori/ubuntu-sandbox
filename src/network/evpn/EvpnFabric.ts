import type { EvpnLocalRoute } from '../bgp/evpn/EvpnBgpSpeaker';

export interface EvpnInstanceConfig {
  readonly id: number;
  encapsulation: 'vxlan' | null;
}

export interface VlanVniBinding {
  readonly vlan: number;
  readonly evi: number;
  readonly vni: number;
}

export interface NveMember {
  readonly vni: number;
  readonly mode: 'ingress-replication';
}

export interface FabricView {
  readonly asn: number;
  readonly routerId: string;
  readonly vtepAddress: string | null;
  readonly learnedMacs: ReadonlyArray<{ readonly mac: string; readonly vlan: number; readonly ip?: string; readonly timestamp: number }>;
  readonly macSequence: (vni: number, mac: string, timestamp: number) => number | null;
}

const ZERO_ESI = '00:00:00:00:00:00:00:00:00:00';

export class EvpnFabric {
  private readonly instances = new Map<number, EvpnInstanceConfig>();
  private readonly bindings = new Map<number, VlanVniBinding>();
  private readonly members = new Map<number, NveMember>();
  private nveSourceInterface: string | null = null;
  private nveHostReachabilityBgp = false;
  private nveDefined = false;

  ensureInstance(id: number): EvpnInstanceConfig {
    let instance = this.instances.get(id);
    if (instance === undefined) { instance = { id, encapsulation: null }; this.instances.set(id, instance); }
    return instance;
  }

  removeInstance(id: number): void {
    this.instances.delete(id);
    for (const [vlan, binding] of [...this.bindings]) if (binding.evi === id) this.bindings.delete(vlan);
  }

  hasInstance(id: number): boolean { return this.instances.has(id); }
  instanceList(): readonly EvpnInstanceConfig[] { return [...this.instances.values()].sort((a, b) => a.id - b.id); }

  bind(vlan: number, evi: number, vni: number): void { this.bindings.set(vlan, { vlan, evi, vni }); }
  unbind(vlan: number): void { this.bindings.delete(vlan); }
  bindingList(): readonly VlanVniBinding[] { return [...this.bindings.values()].sort((a, b) => a.vlan - b.vlan); }
  bindingOfVlan(vlan: number): VlanVniBinding | undefined { return this.bindings.get(vlan); }

  defineNve(): void { this.nveDefined = true; }
  removeNve(): void {
    this.nveDefined = false; this.nveSourceInterface = null; this.nveHostReachabilityBgp = false; this.members.clear();
  }
  isNveDefined(): boolean { return this.nveDefined; }
  setNveSource(interfaceName: string | null): void { this.nveSourceInterface = interfaceName; }
  nveSource(): string | null { return this.nveSourceInterface; }
  setHostReachabilityBgp(on: boolean): void { this.nveHostReachabilityBgp = on; }
  hostReachabilityBgp(): boolean { return this.nveHostReachabilityBgp; }
  addMember(vni: number): void { this.members.set(vni, { vni, mode: 'ingress-replication' }); }
  removeMember(vni: number): void { this.members.delete(vni); }
  memberList(): readonly NveMember[] { return [...this.members.values()].sort((a, b) => a.vni - b.vni); }

  servedBindings(): readonly VlanVniBinding[] {
    if (!this.nveDefined || !this.nveHostReachabilityBgp) return [];
    return this.bindingList().filter((binding) =>
      this.members.has(binding.vni) && this.instances.get(binding.evi)?.encapsulation === 'vxlan');
  }

  routeTargetOf(asn: number, evi: number): string { return `${asn}:${evi}`; }

  importRouteTargets(asn: number): readonly string[] {
    return this.servedBindings().map((binding) => this.routeTargetOf(asn, binding.evi));
  }

  localRoutes(view: FabricView): readonly EvpnLocalRoute[] {
    if (view.vtepAddress === null) return [];
    const routes: EvpnLocalRoute[] = [];
    for (const binding of this.servedBindings()) {
      const rd = `${view.routerId}:${binding.evi}`;
      const routeTargets = [this.routeTargetOf(view.asn, binding.evi)];
      routes.push({ route: { routeType: 3, rd, ethernetTag: 0, originatorIp: view.vtepAddress }, routeTargets });
      for (const learned of view.learnedMacs) {
        if (learned.vlan !== binding.vlan) continue;
        const sequence = view.macSequence(binding.vni, learned.mac.toLowerCase(), learned.timestamp);
        if (sequence === null) continue;
        const mobility = sequence > 0 ? { macMobilitySequence: sequence } : {};
        routes.push({
          route: { routeType: 2, rd, esi: ZERO_ESI, ethernetTag: 0, mac: learned.mac.toLowerCase(), labels: [binding.vni] },
          routeTargets, ...mobility,
        });
        if (learned.ip !== undefined) {
          routes.push({
            route: { routeType: 2, rd, esi: ZERO_ESI, ethernetTag: 0, mac: learned.mac.toLowerCase(), ip: learned.ip, labels: [binding.vni] },
            routeTargets, ...mobility,
          });
        }
      }
    }
    return routes;
  }
}
