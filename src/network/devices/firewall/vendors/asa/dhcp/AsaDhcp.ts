import { inSameSubnet, ipToUint32 } from '@/network/core/ip';
import type { MACAddress } from '../../../../../core/types';
import type { DHCPClientLease } from '../../../../../dhcp/types';
import type { AsaFirewall } from '../AsaFirewall';

export const DEFAULT_LEASE_SECONDS = 3600;
export const DEFAULT_PING_TIMEOUT_MS = 50;
export const DEFAULT_RELAY_TIMEOUT_SECONDS = 60;
const LARGEST_POOL = 256;
const MOST_INTERFACE_RELAY_SERVERS = 4;
const CLIENT_ROUTE_DISTANCE = 1;
const SHORTEST_NAME_TTL = 600;
const NAME_TTL_SHARE = 3;

export function nameLifetime(leaseSeconds = 0): number { return Math.max(SHORTEST_NAME_TTL, Math.floor(leaseSeconds / NAME_TTL_SHARE)); }

export interface AsaDhcpOption {
  readonly code: number;
  readonly form: 'ascii' | 'ip' | 'hex';
  readonly values: readonly string[];
}

export interface AsaDhcpAutoConfig { readonly client: string; readonly vpnClientWins: boolean }

export interface AsaDhcpSettings {
  dns?: readonly string[];
  wins?: readonly string[];
  domain?: string;
  lease?: number;
  pingTimeout?: number;
  autoConfig?: AsaDhcpAutoConfig;
  updateDns?: { readonly both: boolean; readonly override: boolean };
  readonly options: Map<number, AsaDhcpOption>;
}

export interface AsaDhcpPool {
  range?: { readonly first: string; readonly last: string };
  enabled: boolean;
  readonly reservations: Map<string, MACAddress>;
}

export interface AsaRelayServer {
  readonly address: string;
  readonly nameif: string;
}

export type AsaDhcpRole = 'server' | 'client' | 'relay' | 'relay-server';

const settings = (): AsaDhcpSettings => ({ options: new Map() });

const addressesIn = ({ first, last }: { first: string; last: string }): number => ipToUint32(last) - ipToUint32(first) + 1;

function optionLine({ code, form, values }: AsaDhcpOption): string {
  return `option ${code} ${form} ${values.join(' ')}`;
}

function settingLines(of: AsaDhcpSettings): string[] {
  return [
    ...(of.dns === undefined ? [] : [`dns ${of.dns.join(' ')}`]),
    ...(of.wins === undefined ? [] : [`wins ${of.wins.join(' ')}`]),
    ...(of.lease === undefined ? [] : [`lease ${of.lease}`]),
    ...(of.pingTimeout === undefined ? [] : [`ping_timeout ${of.pingTimeout}`]),
    ...(of.domain === undefined ? [] : [`domain ${of.domain}`]),
    ...(of.autoConfig === undefined ? [] : [`auto_config ${of.autoConfig.client}${of.autoConfig.vpnClientWins ? ' vpnclient-wins-override' : ''}`]),
    ...(of.updateDns === undefined ? [] : [`update dns${of.updateDns.both ? ' both' : ''}${of.updateDns.override ? ' override' : ''}`]),
    ...[...of.options.values()].map(optionLine),
  ];
}

export class AsaDhcp {
  readonly everywhere: AsaDhcpSettings = settings();
  private readonly specific = new Map<string, AsaDhcpSettings>();
  readonly pools = new Map<string, AsaDhcpPool>();
  readonly relayServers: AsaRelayServer[] = [];
  readonly relayed = new Set<string>();
  readonly relayGateways = new Set<string>();
  readonly interfaceRelayServers = new Map<string, string[]>();
  readonly trustedInterfaces = new Set<string>();
  trustsEveryInterface = false;
  private relayTimeout = DEFAULT_RELAY_TIMEOUT_SECONDS;
  private readonly clients = new Map<string, boolean>();
  private expired = 0;

  constructor(private readonly fw: AsaFirewall) {}

  watch(): void {
    this.fw.getBus().subscribe('dhcp.pool.lease-released', (event) => {
      if (event.payload.deviceId === this.fw.id && event.payload.reason === 'expired') this.expired++;
    });
  }

  servesSomewhere(): boolean { return [...this.pools.values()].some(({ enabled }) => enabled); }

  settingsFor(nameif: string | undefined): AsaDhcpSettings {
    if (nameif === undefined) return this.everywhere;
    const known = this.specific.get(nameif) ?? settings();
    this.specific.set(nameif, known);
    return known;
  }

  setPool(nameif: string, first: string, last: string): boolean {
    const local = this.localAddress(nameif);
    if (local === undefined || !this.fw.leadsOut(nameif) || ipToUint32(last) < ipToUint32(first) || addressesIn({ first, last }) > LARGEST_POOL) return false;
    if (![first, last].every((address) => inSameSubnet(address, local.ip, local.mask))) return false;
    this.pool(nameif).range = { first, last };
    this.apply();
    return true;
  }

  removePool(nameif: string): boolean {
    if (!this.pools.delete(nameif)) return false;
    this.apply();
    return true;
  }

  enable(nameif: string, on: boolean): boolean {
    const known = this.pools.get(nameif);
    if (on && (known?.range === undefined || this.relayed.size > 0 || this.isRelayServerSide(nameif))) return false;
    if (known === undefined) return false;
    known.enabled = on;
    this.apply();
    return true;
  }

  reserve(nameif: string, address: string, mac: MACAddress): boolean {
    const range = this.pools.get(nameif)?.range;
    if (range === undefined || ipToUint32(address) < ipToUint32(range.first) || ipToUint32(address) > ipToUint32(range.last)) return false;
    this.pools.get(nameif)!.reservations.set(address, mac);
    this.apply();
    return true;
  }

  release(nameif: string, address: string): boolean {
    const removed = this.pools.get(nameif)?.reservations.delete(address) ?? false;
    if (removed) this.apply();
    return removed;
  }

  relay(nameif: string, on: boolean): boolean {
    if (on && ([...this.pools.values()].some(({ enabled }) => enabled) || this.isRelayServerSide(nameif))) return false;
    if (on) this.relayed.add(nameif);
    else if (!this.relayed.delete(nameif)) return false;
    this.apply();
    return true;
  }

  setRelayTimeout(seconds = DEFAULT_RELAY_TIMEOUT_SECONDS): void { this.relayTimeout = seconds; }

  hasRelayServer(): boolean { return this.relayServers.length > 0 || this.interfaceRelayServers.size > 0; }

  addInterfaceRelayServer(port: string, address: string): boolean {
    const held = this.interfaceRelayServers.get(port) ?? [];
    if (held.includes(address)) return true;
    if (this.clients.has(port) || held.length >= MOST_INTERFACE_RELAY_SERVERS) return false;
    this.interfaceRelayServers.set(port, [...held, address]);
    this.apply();
    return true;
  }

  removeInterfaceRelayServer(port: string, address: string): boolean {
    const held = this.interfaceRelayServers.get(port) ?? [];
    if (!held.includes(address)) return false;
    const left = held.filter((each) => each !== address);
    if (left.length > 0) this.interfaceRelayServers.set(port, left);
    else this.interfaceRelayServers.delete(port);
    this.apply();
    return true;
  }

  trust(port: string | undefined, on: boolean): boolean {
    if (port === undefined) this.trustsEveryInterface = on;
    else if (on) this.trustedInterfaces.add(port);
    else if (!this.trustedInterfaces.delete(port)) return false;
    this.apply();
    return true;
  }

  isRelayServerSide(nameif: string): boolean { return this.relayServers.some((server) => server.nameif === nameif); }

  startClient(port: string, takesRoute: boolean): void {
    this.fw.configureInterface(port, { ip: '0.0.0.0', mask: '0.0.0.0' });
    this.stopClient(port);
    this.clients.set(port, takesRoute);
    this.fw.getDhcp().setClientMode(port, { gateway: takesRoute, distance: CLIENT_ROUTE_DISTANCE, dnsServerOverride: false });
    this.askForLease(port);
  }

  stopClient(port: string): void {
    if (this.clients.delete(port)) this.fw.getDhcp().setClientMode(port, null);
  }

  askForLease(port: string): void {
    if (this.clients.has(port) && this.fw.interfaceForwards(port)) this.fw.getDhcp().startClient(port);
  }

  clientTakesRoute(port: string): boolean | undefined { return this.clients.get(port); }

  lease(port: string): DHCPClientLease | null { return this.fw.getDhcp().clientLease(port); }

  apply(): void {
    const dhcp = this.fw.getDhcp();
    const server = dhcp.getServer();
    server.setPingTimeoutMs(this.everywhere.pingTimeout ?? DEFAULT_PING_TIMEOUT_MS);
    dhcp.setRelayInformationTrust(this.trustsEveryInterface ? new Set(this.fw.interfaceNames()) : this.trustedInterfaces);
    for (const port of this.fw.interfaceNames()) {
      const nameif = this.fw.getZoneTable().zoneOf(port);
      const relaying = nameif !== undefined && this.relayed.has(nameif) && this.fw.failover().isActive();
      dhcp.setRelay(port, relaying ? this.interfaceRelayServers.get(port) ?? this.relayServers.map(({ address }) => address) : null);
      dhcp.setRelayGateway(port, relaying && this.relayGateways.has(nameif));
      const pool = nameif === undefined ? undefined : this.pools.get(nameif);
      if (nameif === undefined || pool?.range === undefined) dhcp.removeScope(port);
      else this.applyPool(port, nameif, pool, pool.range);
    }
  }

  private applyPool(port: string, nameif: string, pool: AsaDhcpPool, range: { first: string; last: string }): void {
    const own = this.specific.get(nameif);
    const pick = <K extends 'dns' | 'wins' | 'domain' | 'lease'>(key: K): AsaDhcpSettings[K] => own?.[key] ?? this.everywhere[key];
    const learned = this.learnedFrom((own?.autoConfig ?? this.everywhere.autoConfig)?.client);
    const domain = pick('domain') ?? learned?.domainName ?? '';
    const leaseTimeSec = pick('lease') ?? DEFAULT_LEASE_SECONDS;
    const updates = own?.updateDns ?? this.everywhere.updateDns;
    const local = this.localAddress(nameif);
    this.fw.getDhcp().upsertScope({
      id: port, enabled: pool.enabled && this.fw.failover().isActive(), iface: port, defaultGateway: local?.ip ?? '0.0.0.0', netmask: local?.mask ?? '0.0.0.0',
      dnsServers: pick('dns') ?? learned?.dnsServers ?? [], winsServers: pick('wins') ?? learned?.netbiosServers ?? [],
      domain, leaseTimeSec,
      ddns: updates === undefined ? undefined : {
        enabled: true, override: updates.override, ttl: nameLifetime(leaseTimeSec), auth: 'disable', keyName: '', key: '',
        records: updates.both ? ['A', 'PTR'] : ['PTR'], domain: () => domain || this.fw.dnsDomain(), nameServer: () => this.fw.reachableDnsServers()[0],
      },
      ranges: [{ startIp: range.first, endIp: range.last }],
      options: [...new Map([...this.everywhere.options, ...own?.options ?? []]).values()].map(({ code, form, values }) => ({
        id: String(code), code, type: form === 'ascii' ? 'string' : form, value: form === 'ip' ? '' : values[0], ips: form === 'ip' ? values : [],
      })),
      reservations: [...pool.reservations].map(([ip, mac], at) => ({ id: String(at + 1), ip, mac: mac.toString(), description: '' })),
    });
  }

  private learnedFrom(nameif: string | undefined): DHCPClientLease | null {
    const port = nameif === undefined ? undefined : this.fw.nameifHolder(nameif);
    return port === undefined ? null : this.lease(port);
  }

  private localAddress(nameif: string): { ip: string; mask: string } | undefined {
    const port = this.fw.nameifHolder(nameif);
    const shared = port === undefined ? undefined : this.fw.failover().addressOf(port);
    if (shared !== undefined) return { ip: shared.active, mask: shared.mask };
    const info = port === undefined ? undefined : this.fw.getInterfaceTable().get(port);
    return info?.ip === undefined || info.mask === undefined || info.ip === '0.0.0.0' ? undefined : { ip: info.ip, mask: info.mask };
  }

  pool(nameif: string): AsaDhcpPool {
    const known = this.pools.get(nameif) ?? { enabled: false, reservations: new Map<string, MACAddress>() };
    this.pools.set(nameif, known);
    return known;
  }

  roleOf(port: string): AsaDhcpRole | undefined {
    const nameif = this.fw.getZoneTable().zoneOf(port);
    if (this.clients.has(port)) return 'client';
    if (nameif === undefined) return undefined;
    if (this.pools.get(nameif)?.enabled === true) return 'server';
    if (this.relayed.has(nameif)) return 'relay';
    return this.isRelayServerSide(nameif) && this.relayed.size > 0 ? 'relay-server' : undefined;
  }

  expiredBindings(): number { return this.expired; }

  clearStatistics(): void {
    this.expired = 0;
    this.fw.getDhcp().getServer().clearStats();
  }

  clearServer(): void {
    this.pools.clear();
    this.specific.clear();
    Object.assign(this.everywhere, { dns: undefined, wins: undefined, domain: undefined, lease: undefined, pingTimeout: undefined, autoConfig: undefined, updateDns: undefined });
    this.everywhere.options.clear();
    this.apply();
  }

  clearRelay(): void {
    this.relayed.clear();
    this.relayGateways.clear();
    this.relayServers.length = 0;
    this.interfaceRelayServers.clear();
    this.trustedInterfaces.clear();
    this.trustsEveryInterface = false;
    this.relayTimeout = DEFAULT_RELAY_TIMEOUT_SECONDS;
    this.apply();
  }

  serverLines(): string[] {
    const general = settingLines(this.everywhere).map((line) => `dhcpd ${line}`);
    const names = [...new Set([...this.pools.keys(), ...this.specific.keys()])];
    const each = names.flatMap((nameif) => {
      const pool = this.pools.get(nameif);
      const lines = [
        ...(pool?.range === undefined ? [] : [`dhcpd address ${pool.range.first}-${pool.range.last} ${nameif}`]),
        ...settingLines(this.specific.get(nameif) ?? settings()).map((line) => `dhcpd ${line} interface ${nameif}`),
        ...[...pool?.reservations ?? []].map(([address, mac]) => `dhcpd reserve-address ${address} ${mac.toCiscoString()} ${nameif}`),
        ...(pool?.enabled === true ? [`dhcpd enable ${nameif}`] : []),
      ];
      return lines.length === 0 ? [] : [...lines, '!'];
    });
    return [...general, ...(general.length > 0 ? ['!'] : []), ...each];
  }

  relayLines(): string[] {
    return [
      ...this.relayServers.map(({ address, nameif }) => `dhcprelay server ${address} ${nameif}`),
      ...[...this.relayed].map((nameif) => `dhcprelay enable ${nameif}`),
      ...[...this.relayGateways].map((nameif) => `dhcprelay setroute ${nameif}`),
      ...(this.relayTimeout === DEFAULT_RELAY_TIMEOUT_SECONDS ? [] : [`dhcprelay timeout ${this.relayTimeout}`]),
      ...(this.trustsEveryInterface ? ['dhcprelay information trust-all'] : []),
    ];
  }

  interfaceLines(port: string): string[] {
    return [
      ...(this.interfaceRelayServers.get(port) ?? []).map((address) => ` dhcprelay server ${address}`),
      ...(this.trustedInterfaces.has(port) ? [' dhcprelay information trusted'] : []),
    ];
  }

  relayInterfaceLines(only?: string): string[] {
    return this.fw.interfaceNames().filter((port) => only === undefined || port === only).flatMap((port) => {
      const lines = this.interfaceLines(port);
      const nameif = this.fw.getZoneTable().zoneOf(port);
      return lines.length === 0 ? [] : [`interface ${port}`, ...(nameif === undefined ? [] : [` nameif ${nameif}`]), ...lines];
    });
  }
}
