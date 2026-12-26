
import type { EndHost } from '../../EndHost';
import { DhcpBulkLeasequeryService } from '@/network/dhcp/DhcpBulkLeasequery';
import type { DHCPPacket } from '../../../dhcp/DHCPPacket';
import { clientHostName, clientKeyOf } from '../../../dhcp/DhcpServerExchange';
import { LinuxDhcpResponder, networkOf, poolNameFor, type ServedInterface } from './LinuxDhcpResponder';
import { ISC_DHCP_EMISSION } from '../../../dhcp/DhcpIpEmission';
import { SubnetMask } from '../../../core/types';
import {
  parseDhcpdConf, parseDhcpdInterfaces, type DhcpdConfig,
} from './DhcpdConfig';
import type { SyslogFacilityName } from '@/network/syslog/types';
import { dhcpdLogLines, type DhcpdExchangeFacts } from './DhcpdLogLines';
import {
  DHCPD_BANNER, DHCPD_CONF_PATH, DHCPD_DEFAULTS_PATH, DHCPD_LEASES_PATH,
  DHCPD_LEASES_HEADER, DHCPD_PID_PATH, DHCPD_VERSION,
} from './DhcpdFiles';

const PROCESS_NAME = 'dhcpd';

export interface DhcpdOperationResult {
  readonly ok: boolean;
  readonly output: string;
}

export interface DhcpdFsPort {
  read(path: string): string | null;
  write(path: string, content: string): void;
  log?(message: string, priority: 'info' | 'err', facility: SyslogFacilityName): void;
}

const DHCPD_DEFAULT_FACILITY: SyslogFacilityName = 'daemon';

const WEEKDAY_UTC = ['0', '1', '2', '3', '4', '5', '6'];

/** dhcpd.leases(5): `<weekday> YYYY/MM/DD HH:MM:SS`, always UTC. */
export function leaseStamp(atMs: number): string {
  const date = new Date(atMs);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${WEEKDAY_UTC[date.getUTCDay()]} ${date.getUTCFullYear()}/`
    + `${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())} `
    + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

export class LinuxDhcpdService extends LinuxDhcpResponder {
  private lastConfig: DhcpdConfig | null = null;

  private readonly bulkLeasequery: DhcpBulkLeasequeryService;

  constructor(host: EndHost, private readonly fs: DhcpdFsPort) {
    super(host, ISC_DHCP_EMISSION);
    this.bulkLeasequery = new DhcpBulkLeasequeryService({ tcp: () => host.getTcpStack(), now: () => host.getSystemClockMs() }, this.engine);
  }

  /** `dhcpd -t` — parses the configuration and says so, changing nothing. */
  checkConfig(): DhcpdOperationResult {
    const text = this.fs.read(DHCPD_CONF_PATH);
    if (text === null) {
      return {
        ok: false,
        output: [...DHCPD_BANNER,
          `Can't open ${DHCPD_CONF_PATH}: No such file or directory`].join('\n'),
      };
    }
    const config = parseDhcpdConf(text, DHCPD_CONF_PATH);
    if (config.errors.length > 0) {
      return {
        ok: false,
        output: [...DHCPD_BANNER, ...config.errors.map(error => error.text),
          'Configuration file errors encountered -- exiting'].join('\n'),
      };
    }
    return {
      ok: true,
      output: [...DHCPD_BANNER,
        `Config file: ${DHCPD_CONF_PATH}`,
        `Database file: ${DHCPD_LEASES_PATH}`,
        `PID file: ${DHCPD_PID_PATH}`].join('\n'),
    };
  }

  /**
   * What the daemon decides at STARTUP and `dhcpd -t` never checks: is
   * there a subnet declaration for each interface it would listen on?
   */
  preflight(): DhcpdOperationResult & { config: DhcpdConfig | null; served: ServedInterface[] } {
    const check = this.checkConfig();
    if (!check.ok) return { ...check, config: null, served: [] };

    const text = this.fs.read(DHCPD_CONF_PATH) ?? '';
    const config = parseDhcpdConf(text, DHCPD_CONF_PATH);
    const wanted = parseDhcpdInterfaces(this.fs.read(DHCPD_DEFAULTS_PATH) ?? '');

    const lines: string[] = [...DHCPD_BANNER];
    const candidates = this.host.getPorts()
      .filter(port => !port.isAdminDown() && port.getIPAddress() !== null)
      .filter(port => port.getName() !== 'lo')
      .filter(port => wanted.length === 0 || wanted.includes(port.getName()));

    const served: ServedInterface[] = [];
    for (const port of candidates) {
      const address = port.getIPAddress()!.toString();
      const mask = port.getSubnetMask();
      const subnet = mask
        ? config.subnets.find(entry => entry.network === networkOf(address, mask.toString()))
        : undefined;
      if (!subnet) {
        lines.push(`No subnet declaration for ${port.getName()} (${address}).`);
        lines.push(`** Ignoring requests on ${port.getName()}.  If this is not what`);
        lines.push('   you want, please write a subnet declaration');
        lines.push('   in your dhcpd.conf file for the network segment');
        lines.push(`   to which interface ${port.getName()} is attached. **`);
        lines.push('');
        continue;
      }
      served.push({ name: port.getName(), address, subnet });
    }

    if (served.length === 0) {
      lines.push('');
      lines.push('Not configured to listen on any interfaces!');
      lines.push('');
      lines.push('If you think you have received this message due to a bug rather');
      lines.push('than a configuration issue please read the section on submitting');
      lines.push('bugs on either our web page at www.isc.org or in the README file');
      lines.push('before submitting a bug.  These pages explain the proper');
      lines.push('process and the information we find helpful for debugging.');
      return { ok: false, output: lines.join('\n'), config, served };
    }
    return { ok: true, output: lines.join('\n'), config, served };
  }

  start(): DhcpdOperationResult {
    if (this.running) return { ok: true, output: '' };

    const ready = this.preflight();
    if (!ready.ok || !ready.config) return { ok: ready.ok, output: ready.output };
    const config = ready.config;
    const served = ready.served;
    const lines = ready.output.split('\n');

    this.applyConfig(config);
    this.served = served;
    this.lastConfig = config;
    if (!this.listen(PROCESS_NAME)) return { ok: false, output: [...lines, "Can't bind to dhcp address: Address already in use"].join('\n') };

    for (const entry of served) lines.push(`Listening on LPF/${entry.name}/${this.macOf(entry.name)}/${entry.subnet.network}/${new SubnetMask(entry.subnet.netmask).toCIDR()}`);
    for (const entry of served) lines.push(`Sending on   LPF/${entry.name}/${this.macOf(entry.name)}/${entry.subnet.network}/${new SubnetMask(entry.subnet.netmask).toCIDR()}`);
    return { ok: true, output: lines.join('\n') };
  }

  restart(): DhcpdOperationResult {
    this.stop();
    return this.start();
  }

  protected observe(inPort: string, request: DHCPPacket): (reply: DHCPPacket | null) => void {
    const facts = this.exchangeFactsBefore(inPort, request);
    return (reply) => {
      for (const line of dhcpdLogLines(request, reply, { ...facts, grantedHostname: clientHostName(request) })) {
        this.log(line.message, line.priority);
      }
      if (reply?.getMessageType() === 'DHCPACK') this.recordLease(request, reply);
    };
  }

  protected override addressTaken(ip: string): void {
    this.log(`Abandoning IP address ${ip}: pinged before offer`, 'err');
  }

  private exchangeFactsBefore(inPort: string, pkt: DHCPPacket): DhcpdExchangeFacts {
    const relayed = pkt.giaddr !== '0.0.0.0';
    const via = relayed ? pkt.giaddr : inPort;
    const key = clientKeyOf(pkt);
    const type = pkt.getMessageType();
    const address = type === 'DHCPDISCOVER' ? undefined : String(pkt.getOption(50) ?? pkt.ciaddr);
    const owned = address !== undefined && this.engine.getBindings().get(address)?.clientId === key;
    const subnet = relayed
      ? this.lastConfig?.subnets.find(entry => this.holdsAddress(entry, pkt.giaddr))
      : this.served.find(entry => entry.name === inPort)?.subnet;
    const onNetwork = (ip: string): boolean => subnet !== undefined && this.holdsAddress(subnet, ip);
    return {
      via,
      heldHostname: this.engine.leaseHostnameOf(key, ip => onNetwork(ip) && (address === undefined || ip === address)),
      ...(subnet === undefined ? {} : { sharedNetwork: poolNameFor(subnet) }),
      requestedOnNetwork: address !== undefined && onNetwork(address),
      releaseFound: owned,
      declineFound: owned,
    };
  }

  private log(message: string, priority: 'info' | 'err'): void {
    this.fs.log?.(message, priority, this.lastConfig?.logFacility ?? DHCPD_DEFAULT_FACILITY);
  }

  /** dhcpd.leases(5) — what `dhcp-lease-list` and every lab reads back. */
  private recordLease(request: DHCPPacket, reply: DHCPPacket): void {
    const binding = this.engine.getBindings().get(reply.yiaddr);
    if (!binding) return;
    const existing = this.fs.read(DHCPD_LEASES_PATH) ?? DHCPD_LEASES_HEADER;
    const hostName = request.getOption(12);
    const body = [
      `lease ${reply.yiaddr} {`,
      `  starts ${leaseStamp(binding.leaseStart)};`,
      `  ends ${Number.isFinite(binding.leaseExpiration) ? leaseStamp(binding.leaseExpiration) : 'never'};`,
      '  binding state active;',
      '  next binding state free;',
      `  hardware ethernet ${request.chaddr.toLowerCase()};`,
      ...(typeof hostName === 'string' && hostName.length > 0
        ? [`  client-hostname "${hostName}";`] : []),
      '}',
      '',
    ].join('\n');
    this.fs.write(DHCPD_LEASES_PATH, `${existing}${existing.endsWith('\n') ? '' : '\n'}${body}`);
  }

  version(): string { return DHCPD_VERSION; }

  config(): DhcpdConfig | null { return this.lastConfig; }
}
