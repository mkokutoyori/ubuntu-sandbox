import type { IScheduler } from '@/events/Scheduler';
import type { UdpListener } from '../devices/EndHost';
import { PORT_ANY, PortNumber } from '../core/ports/PortNumber';
import { IPAddress } from '../core/types';
import type { UdpSendRequest } from '../layers/transport/UdpEgress';
import { SnmpManager, type SnmpExchange, type SnmpQuery, type SnmpRetransmission } from './SnmpManager';
import { snmpDatagramBytes } from './SnmpDatagram';
import type { SnmpMessage } from './types';
import { UsmClient, type UsmSessionSecurity } from './v3/UsmClient';
import type { SnmpV3Message } from './v3/SnmpV3Message';

export interface SnmpClientHost {
  udpBind(port: number, listener: UdpListener, processName?: string): number | false;
  udpClose(port: number): void;
  sendUdpDatagram(request: UdpSendRequest): boolean;
  getScheduler(): IScheduler;
}

export class SnmpClientSession {
  private readonly manager: SnmpManager;
  private readonly usm: UsmClient;
  private security: UsmSessionSecurity | null = null;
  private closed = false;

  private constructor(private readonly host: SnmpClientHost, readonly localPort: number) {
    this.usm = new UsmClient(() => this.manager, () => host.getScheduler().now());
    this.manager = new SnmpManager(
      (query, packet) => {
        const payload = query.security === undefined ? packet : this.usm.wrap(query, packet);
        return payload !== null && host.sendUdpDatagram({
          destination: query.server,
          destinationPort: query.port.value,
          sourcePort: localPort,
          payload,
          payloadBytes: snmpDatagramBytes(payload),
        });
      },
      () => host.getScheduler(),
      'request-id',
    );
  }

  static open(host: SnmpClientHost, processName: string): SnmpClientSession | null {
    let session: SnmpClientSession | null = null;
    const bound = host.udpBind(PORT_ANY, ({ sourceIP, udp }) => {
      const packet = udp.payload as SnmpMessage | SnmpV3Message | undefined;
      if (packet?.type === 'snmp-v3' && sourceIP instanceof IPAddress) {
        session?.acceptSecured(sourceIP, PortNumber.of(udp.sourcePort), packet);
        return;
      }
      if (packet?.type !== 'snmp' || packet.pduType === 'trap-v1' || !(sourceIP instanceof IPAddress)) return;
      session?.manager.accept(sourceIP, PortNumber.of(udp.sourcePort), packet);
    }, processName);
    if (bound === false) return null;
    session = new SnmpClientSession(host, bound);
    return session;
  }

  exchange(query: SnmpQuery, retransmission: SnmpRetransmission): Promise<SnmpExchange> {
    if (query.security === undefined) return this.manager.exchange(query, retransmission);
    this.security = query.security;
    return this.usm.exchange(query, retransmission);
  }

  private acceptSecured(sender: IPAddress, senderPort: PortNumber, message: SnmpV3Message): void {
    if (this.security === null) return;
    const packet = this.usm.unwrap(sender, senderPort, message, this.security);
    if (packet !== null) this.manager.accept(sender, senderPort, packet);
  }

  notify(destination: IPAddress, port: PortNumber, message: SnmpMessage): boolean {
    return this.host.sendUdpDatagram({
      destination, destinationPort: port.value, sourcePort: this.localPort,
      payload: message, payloadBytes: 48 + message.varBindings.length * 16,
    });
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
