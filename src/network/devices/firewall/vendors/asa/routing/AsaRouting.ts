import { inSameSubnet } from '@/network/core/ip';
import type { AsaFirewall } from '../AsaFirewall';
import { areaKey, ospfConfigurationOf, ospfInterfaceLines, ospfRouterLines, type AsaNamedPort, type AsaOspfProcess } from './AsaOspfState';
import { AsaRoutingState } from './AsaRoutingState';

export class AsaRouting {
  readonly state = new AsaRoutingState();

  constructor(private readonly fw: AsaFirewall) {}

  ports(): readonly AsaNamedPort[] {
    return this.fw.interfaceNames().flatMap((port) => {
      const nameif = this.fw.getZoneTable().zoneOf(port);
      return nameif === undefined ? [] : [{ port, nameif }];
    });
  }

  applyOspf(process: AsaOspfProcess): string {
    const ports = this.ports().map((named) => ({ ...named, area: this.areaOf(process, named.port) }));
    return this.fw.getRouting().applyOspf(ospfConfigurationOf(process, ports, this.state.ospfInterfaces), process.pid) ?? '';
  }

  private areaOf(process: AsaOspfProcess, port: string): string | undefined {
    const ip = this.fw.getInterfaceTable().get(port)?.ip;
    const typed = ip === undefined ? undefined : process.networks.find((entry) => inSameSubnet(ip, entry.network, entry.mask))?.area;
    return typed === undefined ? undefined : areaKey(process, typed);
  }

  removeOspf(pid: number): void {
    this.state.ospf.delete(pid);
    this.fw.getRouting().removeOspf(pid);
  }

  refresh(): void {
    for (const process of this.state.ospf.values()) this.applyOspf(process);
  }

  owns(protocol: string, instance: number | undefined, route: { readonly network: string; readonly mask: string }): boolean {
    if (instance === undefined) return true;
    return protocol === 'ospf' && this.state.ospf.has(instance) && this.fw.getRouting().ospfProcess(instance).learnedRoutes()
      .some((learned) => learned.network === route.network && learned.mask === route.mask);
  }

  routerLines(): string[] {
    return [...this.state.ospf.values()].flatMap(ospfRouterLines);
  }

  interfaceLines(port: string): string[] {
    return ospfInterfaceLines(this.state.ospfInterfaces.get(port));
  }

  forgetInterfaces(): void {
    this.state.ospfInterfaces.clear();
    this.refresh();
  }

  clear(protocol?: string, instance?: string): boolean {
    if (instance !== undefined) {
      if (protocol !== 'ospf' || !this.state.ospf.has(Number(instance))) return false;
      this.removeOspf(Number(instance));
      return true;
    }
    if (protocol !== undefined && protocol !== 'ospf') return false;
    for (const pid of [...this.state.ospf.keys()]) this.removeOspf(pid);
    return true;
  }
}
