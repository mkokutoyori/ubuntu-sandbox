import type { EndHost } from '../../EndHost';
import type { DnsService } from '../LinuxDnsService';
import { DnsmasqDhcpService, prettyLeaseTime } from './DnsmasqDhcpService';
import { parseDnsmasqConfig } from './DnsmasqConfig';

export const DNSMASQ_VERSION = '2.86';
const CACHE_SIZE = 150;
const BAD_CONFIGURATION = 1;
const BAD_NETWORK = 2;
const BAD_FILE = 3;

export interface DnsmasqMachine {
  read(path: string): string | null;
  absenceOf(path: string): string;
  write(path: string, content: string): void;
  log(tag: 'dnsmasq' | 'dnsmasq-dhcp', message: string, pid: number, priority: string): void;
  spawn(command: string): number;
  isAlive(pid: number): boolean;
}

export interface DnsmasqOutcome { readonly output: string; readonly exitCode: number }

const STARTED: DnsmasqOutcome = { output: '', exitCode: 0 };

export class DnsmasqDaemon {
  readonly dhcp: DnsmasqDhcpService;
  private pid: number | null = null;

  constructor(private readonly host: EndHost, private readonly dns: DnsService, private readonly machine: DnsmasqMachine) {
    this.dhcp = new DnsmasqDhcpService(host, {
      write: (path, content) => machine.write(path, content),
      log: (message, priority) => machine.log('dnsmasq-dhcp', message, this.pid ?? 0, priority),
      leased: (name, address) => dns.updateRecord({ name, type: 'A', value: address, ttl: 0 }),
    });
  }

  run(configFile: string, command: string): DnsmasqOutcome {
    const text = this.machine.read(configFile);
    if (text === null) return this.die(`cannot read ${configFile}: ${this.machine.absenceOf(configFile)}`, BAD_FILE);
    const config = parseDnsmasqConfig(text, configFile);
    if (config.error !== null) return this.die(config.error, BAD_CONFIGURATION);
    const missing = config.interfaces.find((name) => !this.host.getPorts().some((port) => port.getName() === name) && name !== 'lo');
    if (missing !== undefined && config.bindsInterfaces) return this.die(`unknown interface ${missing}`, BAD_NETWORK);
    if (this.pid !== null && this.machine.isAlive(this.pid)) {
      return this.die('failed to create listening socket for port 53: Address already in use', BAD_NETWORK);
    }

    this.pid = this.machine.spawn(command);
    if (config.ranges.length > 0 && !this.dhcp.start(config, this.pid)) {
      return this.die('failed to bind DHCP server socket: Address already in use', BAD_NETWORK);
    }
    if (config.dnsPort !== 0) this.startDns(text);
    if (missing !== undefined) this.machine.log('dnsmasq', `warning: interface ${missing} does not currently exist`, this.pid, 'warning');
    this.announce(config.dnsPort === 0 ? 'DNS disabled' : `cachesize ${CACHE_SIZE}`);
    for (const range of config.ranges) {
      const lease = `lease time ${prettyLeaseTime(range.leaseSeconds)}`;
      this.dhcpLog(range.staticOnly
        ? `DHCP, static leases only on ${range.start}, ${lease}`
        : `DHCP, IP range ${range.start} -- ${range.end}, ${lease}`);
    }
    return STARTED;
  }

  exited(pid: number): void {
    if (pid !== this.pid) return;
    this.pid = null;
    this.dhcp.stop();
    this.dns.stop();
  }

  private startDns(text: string): void {
    const hosts = /^addn-hosts=(\S+)/m.exec(text);
    const extra = hosts === null ? null : this.machine.read(hosts[1]);
    if (extra !== null) this.dns.parseHostsFile(extra);
    this.dns.parseConfig(text);
    this.dns.start();
  }

  private announce(detail: string): void {
    this.machine.log('dnsmasq', `started, version ${DNSMASQ_VERSION} ${detail}`, this.pid!, 'info');
  }

  private dhcpLog(message: string): void {
    this.machine.log('dnsmasq-dhcp', message, this.pid!, 'info');
  }

  private die(message: string, exitCode: number): DnsmasqOutcome {
    return { output: `\ndnsmasq: ${message}`, exitCode };
  }
}
