import type { IScheduler } from '@/events/Scheduler';
import type { UdpListener } from '../devices/EndHost';
import { PORT_ANY, PortNumber } from '../core/ports/PortNumber';
import { IPv6Address } from '../core/types';
import type { UdpSendRequest } from '../layers/transport/UdpEgress';
import type { DialAddress } from '../tcp/dial';
import type { IpFamily } from '../tcp/TcpStack';
import { SnmpManager, type SnmpExchange, type SnmpQuery, type SnmpRetransmission } from './SnmpManager';
import { snmpDatagramBytes } from './SnmpDatagram';
import type { SnmpMessage } from './types';
import { UsmClient, type UsmSessionSecurity } from './v3/UsmClient';
import type { SnmpV3Message } from './v3/SnmpV3Message';

export interface SnmpClientSocket {
  readonly family: IpFamily;
  readonly iface: string | null;
}

export interface SnmpClientHost {
  udpBind(port: number, listener: UdpListener, processName: string, socket: SnmpClientSocket): number | false;
  udpClose(port: number): void;
  hasInterface(name: string): boolean;
  sendUdpDatagram(request: UdpSendRequest): boolean;
  sendUdpDatagram6(
    destination: IPv6Address, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes: number, options: { iface?: string },
  ): boolean;
  getScheduler(): IScheduler;
}

export class SnmpClientSession {
  private readonly manager: SnmpManager;
  private readonly usm: UsmClient;
  private security: UsmSessionSecurity | null = null;
  private closed = false;

  private constructor(private readonly host: SnmpClientHost, private readonly socket: SnmpClientSocket, readonly localPort: number) {
    this.usm = new UsmClient(() => this.manager, () => host.getScheduler().now());
    this.manager = new SnmpManager(
      (query, packet) => {
        const payload = query.security === undefined ? packet : this.usm.wrap(query, packet);
        return payload !== null && this.send(query.server, query.port, payload, snmpDatagramBytes(payload));
      },
      () => host.getScheduler(),
      'request-id',
    );
  }

  static open(host: SnmpClientHost, processName: string, socket: SnmpClientSocket): SnmpClientSession | null {
    if (socket.iface !== null && !host.hasInterface(socket.iface)) return null;
    let session: SnmpClientSession | null = null;
    const bound = host.udpBind(PORT_ANY, ({ sourceIP, udp }) => {
      const packet = udp.payload as SnmpMessage | SnmpV3Message | undefined;
      if (packet?.type === 'snmp-v3') {
        session?.acceptSecured(sourceIP, PortNumber.of(udp.sourcePort), packet);
        return;
      }
      if (packet?.type !== 'snmp' || packet.pduType === 'trap-v1') return;
      session?.manager.accept(sourceIP, PortNumber.of(udp.sourcePort), packet);
    }, processName, socket);
    if (bound === false) return null;
    session = new SnmpClientSession(host, socket, bound);
    return session;
  }

  exchange(query: SnmpQuery, retransmission: SnmpRetransmission): Promise<SnmpExchange> {
    if (query.security === undefined) return this.manager.exchange(query, retransmission);
    this.security = query.security;
    return this.usm.exchange(query, retransmission);
  }

  private acceptSecured(sender: DialAddress, senderPort: PortNumber, message: SnmpV3Message): void {
    if (this.security === null) return;
    const packet = this.usm.unwrap(sender, senderPort, message, this.security);
    if (packet !== null) this.manager.accept(sender, senderPort, packet);
  }

  notify(destination: DialAddress, port: PortNumber, message: SnmpMessage): boolean {
    return this.send(destination, port, message, 48 + message.varBindings.length * 16);
  }

  private send(destination: DialAddress, port: PortNumber, payload: SnmpMessage | SnmpV3Message, payloadBytes: number): boolean {
    const iface = this.socket.iface === null ? {} : { iface: this.socket.iface };
    return destination instanceof IPv6Address
      ? this.host.sendUdpDatagram6(destination, port.value, this.localPort, payload, payloadBytes, iface)
      : this.host.sendUdpDatagram({ destination, destinationPort: port.value, sourcePort: this.localPort, payload, payloadBytes, ...iface });
  }

  now(): number {
    return this.host.getScheduler().now();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.manager.abandonAll();
    this.host.udpClose(this.localPort);
  }
}
