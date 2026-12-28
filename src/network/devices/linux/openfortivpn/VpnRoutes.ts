import { IPAddress, SubnetMask } from '@/network/core/types';
import type { OpenFortiVpnLog } from './OpenFortiVpnLog';

export interface KernelRoute {
  readonly network: IPAddress;
  readonly mask: SubnetMask;
  readonly gateway: IPAddress | null;
  readonly iface: string;
  readonly metric: number;
}

export interface RouteControl {
  readonly list: () => readonly KernelRoute[];
  readonly add: (route: KernelRoute) => boolean;
  readonly remove: (route: KernelRoute) => boolean;
}

export interface SplitRoute {
  readonly network: string;
  readonly mask: string;
}

const ANY = new IPAddress('0.0.0.0');
const HOST_MASK = SubnetMask.fromCIDR(32);
const NOT_FOUND = 'Route not found';

const shown = (route: KernelRoute): string =>
  `to ${route.network}/${route.mask}${route.gateway === null ? '' : ` via ${route.gateway}`} dev ${route.iface}`;

export class VpnRoutes {
  private savedDefault: KernelRoute | null = null;
  private gatewayRoute: KernelRoute | null = null;
  private tunnelDefault: KernelRoute | null = null;
  private readonly splits: KernelRoute[] = [];

  constructor(
    private readonly control: RouteControl, private readonly log: OpenFortiVpnLog,
    private readonly iface: string, private readonly gateway: IPAddress,
  ) {}

  install(splits: readonly SplitRoute[], halfInternet: boolean): boolean {
    const isProtected = this.protectGateway();
    if (splits.length > 0) this.installSplits(splits);
    else if (isProtected) this.installDefault(halfInternet);
    return splits.length > 0 || isProtected;
  }

  restore(): void {
    for (const route of this.splits) this.control.remove(route);
    if (this.gatewayRoute === null) {
      this.log.debug('Route to vpn server was not added');
      return;
    }
    this.remove(this.gatewayRoute, 'Could not delete route to vpn server');
    if (this.tunnelDefault === null) return;
    this.remove(this.tunnelDefault, 'Could not delete route through tunnel');
    if (this.savedDefault !== null) this.add(this.savedDefault, null, 'Could not restore default route');
  }

  private outside(): readonly KernelRoute[] { return this.control.list().filter((route) => route.iface !== this.iface); }

  private protectGateway(): boolean {
    const routes = this.outside();
    this.savedDefault = routes.find((route) => route.mask.toCIDR() === 0) ?? null;
    if (this.savedDefault === null) {
      this.log.warn(`Could not get current default route (${NOT_FOUND}).`);
      this.log.warn('Protecting tunnel route has failed. But this can be working except for some cases.');
      return false;
    }
    const towards = routes.filter((route) => this.gateway.isInSameSubnet(route.network, route.mask))
      .sort((a, b) => b.mask.toCIDR() - a.mask.toCIDR() || a.metric - b.metric)[0];
    const route: KernelRoute = { network: this.gateway, mask: HOST_MASK, gateway: towards.gateway, iface: towards.iface, metric: 0 };
    this.log.debug('Setting route to vpn server...');
    this.log.debug(`ip route show ${shown(route)}`);
    if (towards.mask.toCIDR() === 32) this.log.warn('Route to vpn server exists already.');
    else if (this.add(route, null, 'Could not set route to vpn server')) this.gatewayRoute = route;
    return true;
  }

  private installSplits(splits: readonly SplitRoute[]): void {
    for (const { network, mask } of splits) {
      const route: KernelRoute = { network: new IPAddress(network), mask: new SubnetMask(mask), gateway: null, iface: this.iface, metric: 0 };
      if (route.network.equals(this.gateway)) {
        this.log.debug(`Skipping route to tunnel gateway (${shown(route)}).`);
        continue;
      }
      if (this.add(route, 'Route to gateway exists already.', 'Could not set route to tunnel gateway')) this.splits.push(route);
    }
  }

  private installDefault(halfInternet: boolean): void {
    const through = (network: IPAddress, bits: number): KernelRoute => ({
      network, mask: SubnetMask.fromCIDR(bits), gateway: null, iface: this.iface, metric: 0,
    });
    if (halfInternet) {
      this.log.debug('Setting new half-internet routes...');
      for (const network of [ANY, new IPAddress('128.0.0.0')]) {
        const route = through(network, 1);
        if (this.add(route, `${network}/1 route exists already.`, `Could not set the new ${network}/1 route`)) this.splits.push(route);
      }
      return;
    }
    this.log.debug('Deleting the current default route...');
    if (this.savedDefault !== null) this.remove(this.savedDefault, 'Could not delete the current default route');
    this.log.debug('Setting new default route...');
    const route = through(ANY, 0);
    if (this.add(route, 'Default route exists already.', 'Could not set the new default route')) this.tunnelDefault = route;
  }

  private add(route: KernelRoute, existing: string | null, failure: string): boolean {
    this.log.debug(`ip route add ${shown(route)}`);
    const twin = this.control.list().some((held) => held.network.equals(route.network)
      && held.mask.toCIDR() === route.mask.toCIDR() && held.metric === route.metric);
    if (twin) {
      this.log.warn(existing ?? `${failure} (File exists).`);
      return false;
    }
    if (this.control.add(route)) return true;
    this.log.warn(`${failure} (Network is unreachable).`);
    return false;
  }

  private remove(route: KernelRoute, failure: string): void {
    this.log.debug(`ip route del ${shown(route)}`);
    if (!this.control.remove(route)) this.log.warn(`${failure} (No such process).`);
  }
}
