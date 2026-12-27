import type { IPAddress, IPv4Packet } from '@/network/core/types';
import { PppLink } from '@/network/ppp/PppLink';

export const PPPD_PATH = '/usr/sbin/pppd';
export const PPPD_VERSION = '2.4.9';
export const PPPD_MRU = 1354;
export const PPPD_REMOTE_ADDRESS = '169.254.2.1';

export const PPPD_EXIT = { success: 0, userRequest: 5, hangup: 16 } as const;

export interface PppInterface {
  readonly name: string;
  configure(local: IPAddress, peer: IPAddress, mtu: number): void;
  onTransmit(handler: (packet: IPv4Packet) => boolean): void;
  receive(packet: IPv4Packet): void;
  remove(): void;
}

export interface PppdHost {
  readonly createInterface: (wanted: string | null) => PppInterface;
  readonly spawn: (command: string) => { readonly pid: number; readonly exit: (status: number) => void };
  readonly terminal: string;
  readonly syslog: (message: string, priority: string, pid: number) => void;
  readonly write: (line: string) => void;
  readonly nowMs: () => number;
  readonly remoteAddress: IPAddress;
}

export interface PppdOptions {
  readonly arguments: readonly string[];
  readonly interfaceName: string | null;
  readonly asksPeerDns: boolean;
}

export class PppdProcess {
  readonly pid: number;
  private readonly iface: PppInterface;
  private readonly link: PppLink;
  private readonly exit: (status: number) => void;
  private openedAt: number | null = null;
  private bytesOut = 0;
  private bytesIn = 0;
  private finished = false;

  constructor(
    private readonly host: PppdHost, options: PppdOptions, transmit: (frame: Uint8Array) => void,
    private readonly events: { readonly up: (address: IPAddress) => void; readonly peerClosed: () => void },
  ) {
    const process = host.spawn([PPPD_PATH, ...options.arguments].join(' '));
    this.pid = process.pid;
    this.exit = process.exit;
    this.host.syslog(`pppd ${PPPD_VERSION} started by root, uid 0`, 'notice', this.pid);
    this.iface = host.createInterface(options.interfaceName);
    this.say(`Using interface ${this.iface.name}`, 'info');
    this.say(`Connect: ${this.iface.name} <--> ${host.terminal}`, 'notice');
    this.link = new PppLink({
      kind: 'client', mru: PPPD_MRU, asksPeerDns: options.asksPeerDns,
      learntDns: (servers) => { this.nameServers = servers; },
    }, {
      transmit,
      receiveIpv4: (packet) => {
        this.bytesIn += packet.totalLength;
        this.iface.receive(packet);
      },
      opened: (address) => this.linkUp(address),
      closed: () => { if (!this.finished) this.events.peerClosed(); },
      magicNumber: () => Math.floor(Math.random() * 2 ** 32),
    });
    this.iface.onTransmit((packet) => {
      if (!this.link.sendIpv4(packet)) return false;
      this.bytesOut += packet.totalLength;
      return true;
    });
  }

  private nameServers: readonly IPAddress[] = [];

  get interfaceName(): string { return this.iface.name; }

  start(): void { this.link.open(); }

  receive(frame: Uint8Array): void { this.link.receive(frame); }

  hangUp(): number {
    if (this.finished) return PPPD_EXIT.success;
    this.finished = true;
    this.say('Hangup (SIGHUP)', 'info');
    this.say('Modem hangup', 'notice');
    if (this.openedAt !== null) {
      const tenths = Math.floor((Math.floor((this.host.nowMs() - this.openedAt) / 1000) + 5) / 6);
      this.say(`Connect time ${Math.floor(tenths / 10)}.${tenths % 10} minutes.`, 'info');
      this.say(`Sent ${this.bytesOut} bytes, received ${this.bytesIn} bytes.`, 'info');
    }
    this.say('Connection terminated.', 'notice');
    this.host.syslog('Exit.', 'info', this.pid);
    this.iface.remove();
    this.exit(PPPD_EXIT.hangup);
    return PPPD_EXIT.hangup;
  }

  private linkUp(address: IPAddress): void {
    this.openedAt = this.host.nowMs();
    this.iface.configure(address, this.host.remoteAddress, PPPD_MRU);
    this.say(`local  IP address ${address}`, 'notice');
    this.say(`remote IP address ${this.host.remoteAddress}`, 'notice');
    this.nameServers.forEach((server, index) => this.say(`${index === 0 ? 'primary  ' : 'secondary'} DNS address ${server}`, 'notice'));
    this.events.up(address);
  }

  private say(message: string, priority: string): void {
    this.host.write(message);
    this.host.syslog(message, priority, this.pid);
  }
}
