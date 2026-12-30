import { IPAddress, type IPv4Packet } from '../../../core/types';
import { ipToUint32, uint32ToIp } from '../../../core/ip';
import type { HttpsByteStream } from '../../../http/https/HttpsServerSession';
import { PppLink } from '../../../ppp/PppLink';
import { FortinetFrameReader, encodeFortinetFrame } from '../../../sslvpn/FortinetPppFraming';
import { SSL_VPN_TUNNEL_MTU } from './SslVpnInterface';
import type { SslVpnSession, SslVpnSessionTable } from './SslVpnSessionTable';

export type AddressAssignment = 'first-available' | 'round-robin';

export interface SslVpnClient {
  readonly user: string;
  readonly groups: readonly string[];
  readonly group: string;
  readonly sourceIp: string;
  readonly address: string;
  readonly routed: boolean;
}

export interface SslVpnTunnelHost {
  readonly attach: (client: SslVpnClient) => void;
  readonly detach: (client: SslVpnClient) => void;
  readonly receive: (packet: IPv4Packet) => void;
  readonly random: () => number;
}

interface LiveTunnel {
  readonly client: SslVpnClient;
  readonly link: PppLink;
  readonly session: SslVpnSession;
  readonly login: SslVpnSession;
}

export class SslVpnTunnels {
  private readonly leases = new Set<string>();
  private readonly live = new Map<string, LiveTunnel>();
  private lastAssigned = -1;

  constructor(private readonly sessions: SslVpnSessionTable, private readonly host: SslVpnTunnelHost) {
    sessions.onClosed((session) => {
      if (session.mode === 'tunnel') this.live.get(session.tunnelIp)?.link.terminate();
    });
  }

  lease(ranges: readonly string[], method: AddressAssignment): string | null {
    const after = method === 'round-robin' ? this.lastAssigned : -1;
    const free = this.freeAddressIn(ranges, after) ?? this.freeAddressIn(ranges, -1);
    if (free === undefined) return null;
    this.lastAssigned = free;
    this.leases.add(uint32ToIp(free));
    return uint32ToIp(free);
  }

  private freeAddressIn(ranges: readonly string[], after: number): number | undefined {
    for (const range of ranges) {
      const [first, last = first] = range.split('-');
      for (let address = Math.max(ipToUint32(first), after + 1); address <= ipToUint32(last); address++) {
        if (!this.leases.has(uint32ToIp(address))) return address;
      }
    }
    return undefined;
  }

  release(address: string): void {
    this.live.get(address)?.link.terminate();
    this.leases.delete(address);
  }

  open(
    client: SslVpnClient, stream: HttpsByteStream, dnsServers: readonly string[], login: SslVpnSession,
    events: { readonly up: (session: SslVpnSession) => void; readonly down: (session: SslVpnSession) => void },
  ): (bytes: Uint8Array) => void {
    this.live.get(client.address)?.link.terminate();
    const reader = new FortinetFrameReader();
    let session: SslVpnSession | null = null;
    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      if (session !== null) {
        this.live.delete(client.address);
        this.sessions.end(session);
        this.host.detach(client);
        events.down(session);
      }
      stream.close();
    };
    const link: PppLink = new PppLink({
      kind: 'gateway', mru: SSL_VPN_TUNNEL_MTU, assigns: new IPAddress(client.address),
      dnsServers: dnsServers.map((server) => new IPAddress(server)),
    }, {
      transmit: (frame) => stream.write(encodeFortinetFrame(frame)),
      receiveIpv4: (packet) => {
        if (packet.sourceIP.toString() !== client.address || session === null) return;
        this.sessions.noteActivity(session, { received: packet.totalLength });
        this.sessions.noteActivity(login);
        this.host.receive(packet);
      },
      opened: () => {
        session = this.sessions.open({ user: client.user, group: client.group, sourceIp: client.sourceIp, mode: 'tunnel', tunnelIp: client.address });
        this.live.set(client.address, { client, link, session, login });
        this.host.attach(client);
        events.up(session);
      },
      closed: finish,
      magicNumber: this.host.random,
    });
    stream.onClose(finish);
    link.open();
    return (bytes) => {
      try {
        for (const frame of reader.push(bytes)) link.receive(frame);
      } catch {
        finish();
      }
    };
  }

  transmit(packet: IPv4Packet): boolean {
    const tunnel = this.live.get(packet.destinationIP.toString());
    if (tunnel === undefined || !tunnel.link.sendIpv4(packet)) return false;
    this.sessions.noteActivity(tunnel.session, { sent: packet.totalLength });
    this.sessions.noteActivity(tunnel.login);
    return true;
  }

  closeAll(): void {
    for (const { link } of [...this.live.values()]) link.terminate();
    this.leases.clear();
  }
}
