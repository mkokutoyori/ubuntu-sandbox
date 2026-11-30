import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import { IPAddress, SubnetMask } from '../../core/types';
import type { TcpStack } from '../../tcp/TcpStack';
import { BGPEngine } from '../../bgp/BGPEngine';
import { BgpTcpAttachment, type PortAddressing } from '../../bgp/BgpTcpAttachment';
import type { ConnectedNetwork } from '../../routing/RoutingPeerLocator';
import type { EvpnLocalRoute, EvpnRemoteRoute } from '../../bgp/evpn/EvpnBgpSpeaker';

export interface SwitchBgpHost {
  readonly id: string;
  getBus(): IEventBus;
  getScheduler(): IScheduler;
  getTcpStack(): TcpStack;
  l3AddressPorts(): Array<[string, PortAddressing]>;
}

function networkOf(ip: IPAddress, mask: SubnetMask): IPAddress {
  const octets = ip.toString().split('.').map(Number);
  const maskOctets = mask.getOctets();
  return new IPAddress(octets.map((value, index) => value & maskOctets[index]).join('.'));
}

export class SwitchBgp {
  readonly engine: BGPEngine;
  private readonly tcp: BgpTcpAttachment;
  private retainRouteTargets = false;
  private readonly localEvpnRoutes: EvpnLocalRoute[] = [];

  constructor(private readonly host: SwitchBgpHost) {
    this.engine = new BGPEngine(host.id);
    this.engine.setBus(host.getBus());
    this.engine.setScheduler(host.getScheduler());
    this.engine.setDeviceContext({
      connectedNetworks: () => this.connectedNetworks(),
      ribRoutes: () => [],
    });
    this.tcp = new BgpTcpAttachment(this.engine, {
      ports: () => this.host.l3AddressPorts(),
      tcpStack: () => this.host.getTcpStack(),
    });
    this.engine.setEvpnHost({
      localRoutes: () => this.localEvpnRoutes,
      importRouteTargets: () => [],
      retainAllRouteTargets: () => this.retainRouteTargets,
      changed: () => undefined,
    });
  }

  private connectedNetworks(): ConnectedNetwork[] {
    const out: ConnectedNetwork[] = [];
    for (const [name, port] of this.host.l3AddressPorts()) {
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (!ip || !mask || !port.getIsUp()) continue;
      out.push({ network: networkOf(ip, mask), mask, iface: name, localIp: ip });
    }
    return out;
  }

  start(asn: number): void {
    this.engine.enable({ asn });
    this.tcp.ensureListener();
    this.engine.converge();
  }

  stop(): void {
    this.engine.disable();
  }

  setRetainRouteTargetAll(on: boolean): void {
    this.retainRouteTargets = on;
  }

  retainsAllRouteTargets(): boolean { return this.retainRouteTargets; }

  evpnRoutes(): EvpnRemoteRoute[] {
    return this.engine.evpnBgpSpeaker()?.receivedRoutes() ?? [];
  }

  localEvpn(): readonly EvpnLocalRoute[] { return this.localEvpnRoutes; }
}
