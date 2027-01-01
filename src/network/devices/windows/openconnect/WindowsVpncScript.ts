import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import type { TunnelAddressing, TunnelScript } from '@/network/sslvpn/openconnect/TunnelScript';

export interface WindowsScriptHost {
  interfaceIndex(device: string): number;
  interfaceAlias(device: string): string;
  defaultGateway(): { readonly gateway: IPAddress; readonly iface: string } | null;
  defaultGateway6(): string;
  setAddress(device: string, address: IPAddress, mask: SubnetMask): void;
  setWinsServers(device: string, servers: readonly string[]): void;
  setNameServers(device: string, servers: readonly string[]): void;
  addRoute(network: IPAddress, mask: SubnetMask, iface: string, nextHop: IPAddress | null): void;
  removeRoute(network: IPAddress, mask: SubnetMask, iface: string): void;
  addRoute6(prefix: IPv6Address, prefixLength: number, iface: string, nextHop: IPv6Address | null): void;
  echo(line: string): void;
}

interface PlacedRoute { readonly network: IPAddress; readonly mask: SubnetMask; readonly iface: string }

const HOST_MASK = '255.255.255.255';
const TUNNEL_ROUTER = 'fe80::8';
const EVERYWHERE = new IPAddress('0.0.0.0');

const counted = (kind: string, servers: readonly string[]): string => `Configured ${servers.length} ${kind} servers: ${servers.join(' ')}`;

function subnetOf(text: string): { readonly network: IPAddress; readonly mask: SubnetMask; readonly shown: string } {
  const [address, typed = HOST_MASK] = text.split('/');
  const mask = /^\d+$/.test(typed) ? SubnetMask.fromCIDR(Number(typed)) : new SubnetMask(typed);
  return { network: new IPAddress(address), mask, shown: `${address}/${mask.toCIDR()}` };
}

export class WindowsVpncScript implements TunnelScript {
  private readonly placed: PlacedRoute[] = [];
  private readonly outside: { readonly gateway: IPAddress; readonly iface: string } | null;

  constructor(private readonly host: WindowsScriptHost, private readonly device: string, private readonly tunnel: TunnelAddressing, private readonly mtu: number) {
    this.outside = host.defaultGateway();
  }

  protectGateway(): void {
    const { banner, gateway, address, netmask } = this.tunnel;
    if (banner !== null) for (const line of ['--------------------- BANNER ---------------------', ...banner.split('\n'), '------------------- BANNER end -------------------']) this.say(line);
    this.say(`Legacy IP Internet gateway: ${this.outside?.gateway ?? ''}`);
    this.say(`IPv6 Internet gateway     : ${this.host.defaultGateway6()}`);
    this.say(`VPN Interface Identifiers : ${this.identifiers()}`);
    this.say(`Public VPN Gateway Address: ${gateway}`);
    this.say(`Internal Legacy IP Address: ${address ?? ''}`);
    this.say(`Internal Legacy IP Netmask: ${netmask ?? HOST_MASK}`);
    this.say(`MTU: ${this.mtu}`);
    this.say(`Configuring explicit route to IPv4 VPN gateway ${gateway}`);
    this.outsideRoute(gateway, new SubnetMask(HOST_MASK));
    this.say('done.');
  }

  connect(): void {
    const { address, netmask, nameServers, winsServers, includes, excludes, ipv6, ipv6Address } = this.tunnel;
    this.say(`Configuring ${this.identifiers()} interface for Legacy IP...`);
    if (address !== null) this.host.setAddress(this.device, new IPAddress(address), new SubnetMask(netmask ?? HOST_MASK));
    if (address !== null && includes.length === 0) this.tunnelRoute(EVERYWHERE, SubnetMask.fromCIDR(0));
    this.host.setWinsServers(this.device, winsServers);
    if (winsServers.length > 0) this.say(counted('WINS', winsServers));
    this.host.setNameServers(this.device, nameServers);
    if (nameServers.length > 0) this.say(counted('DNS', nameServers));
    this.say('done.');
    this.say('Configuring Legacy IP networks:');
    for (const { network, mask, shown } of includes.map(subnetOf)) {
      this.tunnelRoute(network, mask);
      this.say(`Configured Legacy IP split-include route: ${shown}`);
    }
    for (const { network, mask, shown } of excludes.map(subnetOf)) {
      this.outsideRoute(network, mask);
      this.say(`Configured Legacy IP split-exclude route: ${shown}`);
    }
    this.say('Legacy IP route configuration done.');
    if (ipv6 !== null && ipv6Address !== null) this.connectIpv6(ipv6.includes);
  }

  disconnect(): void {
    const { gateway, ipv6Address, excludes, ipv6 } = this.tunnel;
    this.say(`Deconfiguring ${this.identifiers()} interface...`);
    this.say(`Removing explicit route to IPv4 VPN gateway ${gateway}`);
    this.say(`Removing${ipv6Address === null ? '' : ' IPv6 and'} Legacy IP addresses`);
    if (ipv6Address !== null && ipv6?.includes.length === 0) this.say('Removing default IPv6 route through VPN.');
    if (excludes.length > 0) this.say('Removing Legacy IP split-exclude routes');
    for (const { network, mask, iface } of this.placed.splice(0)) this.host.removeRoute(network, mask, iface);
    this.say('done.');
  }

  private connectIpv6(includes: readonly string[]): void {
    this.say(`Configuring ${this.identifiers()} interface for IPv6...`);
    this.say('done.');
    this.say('Configuring IPv6 networks:');
    for (const include of includes) {
      const [prefix, length = '128'] = include.split('/');
      this.host.addRoute6(new IPv6Address(prefix), Number(length), this.device, null);
      this.say(`Configured IPv6 split-include route: ${prefix}/${length}`);
    }
    if (includes.length === 0) {
      this.say('Setting default IPv6 route through VPN.');
      this.host.addRoute6(new IPv6Address('2000::'), 3, this.device, new IPv6Address(TUNNEL_ROUTER));
    }
    this.say('IPv6 route configuration done.');
  }

  private identifiers(): string { return `"${this.host.interfaceAlias(this.device)}" / ${this.host.interfaceIndex(this.device)}`; }

  private tunnelRoute(network: IPAddress, mask: SubnetMask): void { this.place(network, mask, this.device, null); }

  private outsideRoute(network: IPAddress, mask: SubnetMask): void { if (this.outside !== null) this.place(network, mask, this.outside.iface, this.outside.gateway); }

  private place(network: IPAddress, mask: SubnetMask, iface: string, nextHop: IPAddress | null): void {
    this.host.addRoute(network, mask, iface, nextHop);
    this.placed.push({ network, mask, iface });
  }

  private say(line: string): void { this.host.echo(line); }
}
