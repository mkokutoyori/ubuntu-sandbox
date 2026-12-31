import { IPv6Address, type IPv6Packet, type UDPPacket } from '@/network/core/types';
import { Dhcpv6Client, type Dhcpv6ClientLease, type Dhcpv6ClientStatistics } from '@/network/dhcpv6/Dhcpv6Client';
import { DHCPV6_SERVICE_CODES, DHCPv6Packet, type Dhcpv6ServiceKey } from '@/network/dhcpv6/DHCPv6Packet';
import type { DHCPv6MessageType } from '@/network/dhcpv6/types';
import { Dhcpv6RelayBindings, type Dhcpv6RelayDestination } from '@/network/dhcpv6/Dhcpv6RelayBindings';
import type { AsaFirewall } from '../AsaFirewall';

const HOST_LENGTH = 128;
const PREFIX_BITS = 16;

export type AsaDhcp6Parameter = 'dns-server' | 'domain-name' | Dhcpv6ServiceKey;

export const ASA_DHCP6_PARAMETERS: readonly AsaDhcp6Parameter[] = Object.freeze(['dns-server', 'domain-name', ...Object.keys(DHCPV6_SERVICE_CODES) as Dhcpv6ServiceKey[]]);

export class AsaDhcp6Pool {
  readonly values = new Map<AsaDhcp6Parameter, string[]>();
  readonly imports = new Set<AsaDhcp6Parameter>();
}

export interface AsaPrefixDelegation {
  name?: string;
  readonly hints: Array<{ readonly prefix: string; readonly prefixLength: number }>;
}

export type AsaDhcp6ClientForm = 'dhcp' | 'dhcp default' | 'dhcp setroute default';

export interface AsaRelay6Server { readonly address: string; readonly nameif?: string }

export type AsaDhcp6ClientKind = 'address' | 'prefix';

export function addressWithin(prefix: { readonly prefix: string; readonly prefixLength: number }, suffix: string): IPv6Address {
  const network = new IPv6Address(prefix.prefix).getNetworkPrefix(prefix.prefixLength).getHextets();
  return new IPv6Address(new IPv6Address(suffix).getHextets().map((hextet, at) => {
    const covered = Math.min(PREFIX_BITS, Math.max(0, prefix.prefixLength - at * PREFIX_BITS));
    return network[at] | (hextet & (0xffff >>> covered));
  }));
}

export class AsaDhcp6 {
  readonly pools = new Map<string, AsaDhcp6Pool>();
  readonly servers = new Map<string, string>();
  readonly clients = new Map<string, AsaDhcp6ClientForm>();
  readonly delegations = new Map<string, AsaPrefixDelegation>();
  readonly relayServers: AsaRelay6Server[] = [];
  readonly relayed = new Set<string>();
  readonly defaultRelayTimeout = Dhcpv6RelayBindings.defaultTimeoutSeconds;
  readonly relay: Dhcpv6RelayBindings;
  private readonly known = new Map<string, string>();
  private readonly client: Readonly<Record<AsaDhcp6ClientKind, Dhcpv6Client>>;

  constructor(private readonly fw: AsaFirewall) {
    this.relay = new Dhcpv6RelayBindings(() => fw.now());
    const clientFor = (leaseChanged: () => void): Dhcpv6Client => new Dhcpv6Client({
      duid: () => this.duid(),
      port: (iface) => fw.getPort(iface),
      listen: () => undefined,
      transmit: (iface, message) => { fw.getIpv6().dataPlane().sendDhcpv6ToServers(iface, message); },
      scheduler: () => fw.scheduler(),
      configured: () => undefined,
      leaseChanged,
    }, { assignedPrefixLength: HOST_LENGTH, iaid: (iface) => ((fw.interfaceNames().indexOf(iface) + 1) << PREFIX_BITS) | 1, maintainsLease: true });
    this.client = { address: clientFor(() => undefined), prefix: clientFor(() => { this.followDelegations(); }) };
  }

  duid(): string {
    const first = this.fw.interfaceNames().map((name) => this.fw.getPort(name)).find((port) => port !== undefined);
    return `00:03:00:01:${first?.getMAC().toString() ?? ''}`;
  }

  engaged(port: string): boolean { return this.clients.has(port) || this.delegations.get(port)?.name !== undefined || this.servers.has(port); }

  lease(kind: AsaDhcp6ClientKind, port: string): Readonly<Dhcpv6ClientLease> | null { return this.client[kind].getLease(port); }

  renewsIn(kind: AsaDhcp6ClientKind, port: string): number | null { return this.client[kind].renewsIn(port); }

  expiresIn(kind: AsaDhcp6ClientKind, port: string): number | null { return this.client[kind].expiresIn(port); }

  statistics(kind: AsaDhcp6ClientKind, port: string): Dhcpv6ClientStatistics { return this.client[kind].statistics(port); }

  clearStatistics(kind: AsaDhcp6ClientKind | 'server', port?: string): void {
    if (kind === 'server') this.fw.getDhcp6().getServer().clearMessageCounters();
    else this.client[kind].clearStatistics(port);
  }

  serverMessages(type: DHCPv6MessageType): number { return this.fw.getDhcp6().getServer().messageCount(type); }

  delegatedPrefix(name: string): { readonly prefix: string; readonly prefixLength: number; readonly lease: Readonly<Dhcpv6ClientLease>; readonly port: string } | undefined {
    for (const [port, held] of this.delegations) {
      const lease = held.name === name ? this.lease('prefix', port) : null;
      if (lease?.prefix) return { ...lease.prefix, lease, port };
    }
    return undefined;
  }

  attach(port: string): void {
    if (!this.fw.failover().isActive()) return;
    const usable = this.fw.interfaceForwards(port);
    if (this.clients.has(port) && usable) this.client.address.maintain(port, {});
    if (this.delegations.get(port)?.name !== undefined && usable) {
      this.client.prefix.maintain(port, { addressless: true, prefixDelegation: true, hints: this.delegations.get(port)!.hints });
      this.followDelegations();
    }
    if (this.clients.has(port) && this.fw.ipv6Settings().followsRouter(port) && usable) this.fw.getIpv6().dataPlane().solicitRouters(port);
  }

  startClient(port: string, form: AsaDhcp6ClientForm): void {
    this.clients.set(port, form);
    this.fw.ipv6Settings().reviewDefaultRouter(port);
  }

  stopClient(port: string): void {
    this.client.address.abandon(port);
    this.clients.delete(port);
    this.fw.ipv6Settings().reviewDefaultRouter(port);
  }

  delegation(port: string): AsaPrefixDelegation {
    const held = this.delegations.get(port) ?? { hints: [] };
    this.delegations.set(port, held);
    return held;
  }

  stopDelegation(port: string): void {
    this.client.prefix.abandon(port);
    const held = this.delegation(port);
    held.name = undefined;
    if (held.hints.length === 0) this.delegations.delete(port);
    this.followDelegations();
  }

  claims(port: string, packet: IPv6Packet, udp: UDPPacket): boolean {
    const message = udp.payload;
    if (!(message instanceof DHCPv6Packet)) return false;
    const source = packet.sourceIP.withScopeId(null).toString();
    const mine = (['address', 'prefix'] as const).filter((kind) => message.msgType === 'RECONFIGURE'
      ? this.client[kind].getLease(port) !== null : this.client[kind].awaits(port, message.transactionId));
    for (const kind of mine) this.client[kind].receive(port, message, source, packet.destinationIP);
    return mine.length > 0;
  }

  takesDefault(port: string): boolean { return this.clients.get(port)?.endsWith('default') === true; }

  private followDelegations(): void {
    const settings = this.fw.ipv6Settings();
    const names = new Set([...this.known.keys(), ...[...this.delegations.values()].flatMap(({ name }) => (name === undefined ? [] : [name]))]);
    for (const name of names) {
      const delegated = this.delegatedPrefix(name);
      const now = delegated === undefined ? '' : `${delegated.prefix}/${delegated.prefixLength}`;
      if ((this.known.get(name) ?? '') === now) continue;
      this.known.set(name, now);
      for (const [port, { addresses }] of settings.interfaces) if (addresses.some(({ prefixName }) => prefixName === name)) settings.apply(port);
    }
    this.applyServers();
  }

  imported(parameter: AsaDhcp6Parameter): readonly string[] {
    for (const port of this.delegations.keys()) {
      const configuration = this.lease('prefix', port)?.configuration;
      if (configuration === undefined) continue;
      const received = parameter === 'dns-server' ? configuration.dnsServers : parameter === 'domain-name' ? configuration.domainList : configuration.services[parameter] ?? [];
      if (received.length > 0) return received;
    }
    return [];
  }

  applyServers(): void {
    const service = this.fw.getDhcp6();
    const server = service.getServer();
    server.setServerDuid(this.duid());
    for (const name of [...server.getAllPools().keys()]) if (!this.pools.has(name)) server.deletePool(name);
    for (const [name, pool] of this.pools) {
      const offered = (parameter: AsaDhcp6Parameter): string[] => [...(pool.imports.has(parameter) ? this.imported(parameter) : pool.values.get(parameter) ?? [])];
      Object.assign(server.getPool(name) ?? server.createPool(name), {
        informationOnly: true, dnsServers: offered('dns-server'), domainNames: offered('domain-name'),
        services: Object.fromEntries((Object.keys(DHCPV6_SERVICE_CODES) as Dhcpv6ServiceKey[]).map((key) => [key, offered(key)])),
      });
    }
    for (const port of this.fw.interfaceNames()) {
      const pool = this.servers.get(port);
      service.servePool(port, pool !== undefined && this.fw.failover().isActive() ? pool : undefined);
    }
    if (this.servers.size > 0) server.enable();
    else server.disable();
  }

  relayDestinations(port: string): readonly Dhcpv6RelayDestination[] {
    const nameif = this.fw.getZoneTable().zoneOf(port);
    if (nameif === undefined || !this.relayed.has(nameif) || !this.fw.failover().isActive()) return [];
    return this.relayServers.flatMap((server) => {
      const iface = server.nameif === undefined ? undefined : this.fw.portNamed(server.nameif);
      return server.nameif !== undefined && iface === undefined ? [] : [{ address: server.address, iface }];
    });
  }

  clearRelay(): void {
    this.relayServers.length = 0;
    this.relayed.clear();
    this.relay.timeoutSeconds = this.defaultRelayTimeout;
    this.relay.clearBindings();
  }

  clearPools(): void {
    this.pools.clear();
    this.servers.clear();
    this.applyServers();
  }

  clear(): void {
    for (const port of [...this.clients.keys()]) this.stopClient(port);
    for (const port of [...this.delegations.keys()]) { this.delegation(port).hints.length = 0; this.stopDelegation(port); }
    this.clearRelay();
    this.clearPools();
  }

  interfaceLines(port: string): string[] {
    const delegation = this.delegations.get(port);
    const pool = this.servers.get(port);
    return [
      ...(delegation?.name === undefined ? [] : [` ipv6 dhcp client pd ${delegation.name}`]),
      ...(delegation?.hints ?? []).map(({ prefix, prefixLength }) => ` ipv6 dhcp client pd hint ${prefix}/${prefixLength}`),
      ...(pool === undefined ? [] : [` ipv6 dhcp server ${pool}`]),
    ];
  }

  poolLines(): string[] {
    return [...this.pools].flatMap(([name, pool]) => [
      `ipv6 dhcp pool ${name}`,
      ...ASA_DHCP6_PARAMETERS.flatMap((parameter) => (pool.values.get(parameter) ?? []).map((value) => ` ${parameter} ${value}`)),
      ...(pool.imports.size === 0 ? [] : [` import ${ASA_DHCP6_PARAMETERS.filter((parameter) => pool.imports.has(parameter)).join(' ')}`]),
    ]);
  }

  relayLines(): string[] {
    const { timeoutSeconds } = this.relay;
    return [
      ...this.relayServers.map(({ address, nameif }) => `ipv6 dhcprelay server ${address}${nameif === undefined ? '' : ` ${nameif}`}`),
      ...[...this.relayed].map((nameif) => `ipv6 dhcprelay enable ${nameif}`),
      ...(timeoutSeconds === this.defaultRelayTimeout ? [] : [`ipv6 dhcprelay timeout ${timeoutSeconds}`]),
    ];
  }
}
