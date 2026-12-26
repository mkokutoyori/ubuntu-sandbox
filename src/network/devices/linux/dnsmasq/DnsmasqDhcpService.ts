import type { EndHost } from '../../EndHost';
import { DHCP_OPTION, type DHCPPacket } from '@/network/dhcp/DHCPPacket';
import { clientHostName } from '@/network/dhcp/DhcpServerExchange';
import type { DhcpIpEmission } from '@/network/dhcp/types';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { emptyOptions, type DhcpdConfig, type DhcpdSubnet } from '../dhcp/DhcpdConfig';
import { LinuxDhcpResponder, networkOf, poolNameFor, type ServedInterface } from '../dhcp/LinuxDhcpResponder';
import type { DnsmasqConfig, DnsmasqOption, DnsmasqRange } from './DnsmasqConfig';

export const DNSMASQ_DHCP_EMISSION: DhcpIpEmission = { ttl: 64, tos: 0xc0 };
const POOL_OPTIONS: ReadonlySet<number> = new Set([DHCP_OPTION.ROUTER, DHCP_OPTION.DNS, DHCP_OPTION.DOMAIN_NAME]);

export interface DnsmasqDhcpPort {
  write(path: string, content: string): void;
  log(message: string, priority: 'info' | 'warning'): void;
  leased(name: string, address: string): void;
}

interface HeldLease { readonly hardware: string; readonly name: string | null; readonly clientId: string | null }

interface Context extends ServedInterface {
  readonly ranges: readonly DnsmasqRange[];
  readonly options: readonly DnsmasqOption[];
}

export function sdbmHash(hardware: string): number {
  let hash = 0;
  for (const octet of hardware.split(/[:-]/)) {
    hash = (parseInt(octet, 16) + (hash << 6) + (hash << 16) - hash) >>> 0;
  }
  return hash === 0 ? 1 : hash;
}

export function prettyLeaseTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return 'infinite';
  const parts: readonly (readonly [number, string])[] = [
    [Math.floor(seconds / 86_400), 'd'], [Math.floor(seconds / 3600) % 24, 'h'], [Math.floor(seconds / 60) % 60, 'm'], [seconds % 60, 's'],
  ];
  return parts.filter(([amount]) => amount > 0).map(([amount, unit]) => `${amount}${unit}`).join('');
}

export class DnsmasqDhcpService extends LinuxDhcpResponder {
  private config: DnsmasqConfig | null = null;
  private contexts: readonly Context[] = [];
  private installed = '';
  private readonly leases = new Map<string, HeldLease>();

  constructor(host: EndHost, private readonly port: DnsmasqDhcpPort) {
    super(host, DNSMASQ_DHCP_EMISSION);
    this.engine.setAllocationStart((pool, client) => this.allocationStart(pool, client));
  }

  start(config: DnsmasqConfig, pid: number): boolean {
    this.config = config;
    this.leases.clear();
    this.installed = '';
    this.refreshContexts();
    return this.listen('dnsmasq', pid);
  }

  protected override beforeDatagram(inPort: string): void {
    this.refreshContexts();
    if (this.allows(inPort) && !this.served.some((entry) => entry.name === inPort)) {
      this.port.log(`no address range available for DHCP request via ${inPort}`, 'warning');
    }
  }

  private allows(name: string): boolean {
    const { interfaces, excluded } = this.config!;
    return name !== 'lo' && !excluded.includes(name) && (interfaces.length === 0 || interfaces.includes(name));
  }

  private refreshContexts(): void {
    const contexts = this.host.getPorts().flatMap((port) => this.contextOf(port.getName(), port.getIPAddress(), port.getSubnetMask()));
    const signature = contexts.map((entry) => `${entry.name}=${entry.address}/${entry.subnet.netmask}`).join(' ');
    if (signature === this.installed && this.contexts.length > 0) return;
    this.installed = signature;
    this.contexts = contexts;
    this.served = contexts;
    this.applyConfig(this.asPools(contexts));
  }

  private contextOf(name: string, address: IPAddress | null, mask: SubnetMask | null): Context[] {
    if (address === null || mask === null || !this.allows(name)) return [];
    const network = networkOf(address.toString(), mask.toString());
    const ranges = this.config!.ranges.filter((range) => range.requires.every((tag) => tag === name)
      && [range.start, range.end].every((bound) => networkOf(bound.toString(), mask.toString()) === network));
    if (ranges.length === 0) return [];
    const tags = new Set([name, ...ranges.flatMap((range) => (range.label === null ? [] : [range.label]))]);
    const options = this.config!.options.filter((option) => option.requires.every((tag) => tags.has(tag)));
    return [{ name, address: address.toString(), subnet: this.subnetOf(network, mask, address.toString(), ranges, options), ranges, options }];
  }

  private subnetOf(
    network: string, mask: SubnetMask, own: string, ranges: readonly DnsmasqRange[], options: readonly DnsmasqOption[],
  ): DhcpdSubnet {
    const chosen = (code: number): readonly string[] | undefined => options.filter((option) => option.code === code).pop()?.values;
    const addresses = (code: number, implied: readonly string[]): string[] =>
      [...(chosen(code) ?? implied)].map((value) => (value === '0.0.0.0' ? own : value));
    return {
      network, netmask: mask.toString(), line: 0,
      ranges: ranges.filter((range) => !range.staticOnly).map((range) => ({ start: range.start.toString(), end: range.end.toString() })),
      options: {
        ...emptyOptions(),
        routers: addresses(DHCP_OPTION.ROUTER, [own]),
        domainNameServers: addresses(DHCP_OPTION.DNS, this.config!.dnsPort === 53 ? [own] : []),
        domainName: chosen(DHCP_OPTION.DOMAIN_NAME)?.[0] ?? this.config!.domain,
        defaultLeaseTime: ranges[0].leaseSeconds,
      },
    };
  }

  private asPools(contexts: readonly Context[]): DhcpdConfig {
    const config = this.config!;
    return {
      globals: emptyOptions(), pingCheck: config.pings, pingTimeoutSeconds: 3, subnets: contexts.map((entry) => entry.subnet), subnets6: [],
      hosts: config.hosts.filter((entry) => entry.hardware !== null && entry.address !== null).map((entry) => ({
        name: entry.name ?? '', hardwareEthernet: entry.hardware, fixedAddress: entry.address!.toString(), clientDuid: null,
        fixedAddress6: null, fixedPrefix6: null, options: emptyOptions(), line: 0,
      })),
      authoritative: config.authoritative, leasequery: false, logFacility: null, errors: [],
    };
  }

  protected override configurePool(name: string, subnet: DhcpdSubnet): void {
    const context = this.contextFor(name);
    if (subnet.options.defaultLeaseTime === Number.POSITIVE_INFINITY) this.engine.configurePoolLeaseInfinite(name);
    for (const option of context?.options ?? []) {
      if (POOL_OPTIONS.has(option.code) || option.values.length === 0) continue;
      const areAddresses = option.values.every((value) => IPAddress.isValid(value));
      const values = areAddresses ? option.values.map((value) => (value === '0.0.0.0' ? context!.address : value)) : option.values;
      this.engine.configurePoolOption(name, option.code, areAddresses ? 'ip' : 'ascii', values.join(areAddresses ? ' ' : ','));
    }
  }

  private contextFor(pool: string): Context | undefined {
    return this.contexts.find((entry) => poolNameFor(entry.subnet) === pool);
  }

  private allocationStart(pool: string, client: string | undefined): string | null {
    const range = this.contextFor(pool)?.ranges.find((entry) => !entry.staticOnly);
    if (range === undefined || client === undefined || this.config!.sequential) return null;
    const first = range.start.toUint32();
    return IPAddress.fromUint32(first + (sdbmHash(client) % (1 + range.end.toUint32() - first))).toString();
  }

  protected observe(inPort: string, request: DHCPPacket): (reply: DHCPPacket | null) => void {
    const hardware = request.chaddr.toLowerCase();
    const requested = request.getOption(DHCP_OPTION.REQUESTED_IP);
    const asked = typeof requested === 'string' ? requested : request.ciaddr;
    const log = (type: string, address: string | null, tail = ''): void => {
      if (!this.config!.quiet) this.port.log(`${type}(${inPort}) ${address === null ? '' : `${address} `}${hardware} ${tail}`, 'info');
    };
    return (reply) => {
      const type = request.getMessageType();
      const answer = reply?.getMessageType();
      if (type === 'DHCPDISCOVER') {
        log('DHCPDISCOVER', typeof requested === 'string' ? requested : null, reply === null ? 'no address available' : '');
        if (reply !== null) log('DHCPOFFER', reply.yiaddr);
      } else if (type === 'DHCPREQUEST' && reply !== null) {
        log('DHCPREQUEST', asked);
        if (answer === 'DHCPNAK') log('DHCPNAK', asked, String(reply.getOption(DHCP_OPTION.MESSAGE) ?? 'address not available'));
        else this.grant(request, reply, hardware, log);
      } else if (type === 'DHCPRELEASE') {
        log('DHCPRELEASE', request.ciaddr, this.leases.has(request.ciaddr) ? '' : 'unknown lease');
        this.leases.delete(request.ciaddr);
        this.writeLeases();
      }
    };
  }

  private grant(request: DHCPPacket, reply: DHCPPacket, hardware: string, log: (type: string, address: string, tail?: string) => void): void {
    const reserved = this.config!.hosts.find((entry) => entry.hardware?.toLowerCase() === hardware)?.name ?? null;
    const name = reserved ?? clientHostName(request) ?? null;
    const clientId = request.getOption(DHCP_OPTION.CLIENT_IDENTIFIER);
    this.leases.set(reply.yiaddr, { hardware, name, clientId: typeof clientId === 'string' ? clientId : null });
    log('DHCPACK', reply.yiaddr, name ?? '');
    if (name !== null) this.port.leased(name, reply.yiaddr);
    this.writeLeases();
  }

  private writeLeases(): void {
    const bindings = this.engine.getBindings();
    const lines = [...this.leases].flatMap(([address, lease]) => {
      const binding = bindings.get(address);
      if (binding === undefined) return [];
      const expires = Number.isFinite(binding.leaseExpiration) ? Math.floor(binding.leaseExpiration / 1000) : 0;
      const clientId = lease.clientId === null ? '*' : (lease.clientId.match(/../g) ?? []).join(':').toLowerCase();
      return [`${expires} ${lease.hardware} ${address} ${lease.name ?? '*'} ${clientId}\n`];
    });
    this.port.write(this.config!.leaseFile, lines.join(''));
  }
}
