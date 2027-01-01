import type { HttpsByteStream } from '@/network/http/https/HttpsServerSession';
import { decodePacket, encodePacket } from '@/network/ipsec/packetCodec';
import type { IPv4Packet } from '@/network/core/types';
import { CSTP_PACKET, CstpPacketReader, encodeCstpPacket, type CstpPacket } from '@/network/sslvpn/CstpFraming';
import type { RemoteClient } from '../vpn/AsaRemoteAccess';

const DPD_ATTEMPTS = 3;

export interface AsaSslSessionPorts {
  now(): number;
  every(milliseconds: number, run: () => void): () => void;
  received(session: AsaSslSession, packet: IPv4Packet): void;
  lost(session: AsaSslSession): void;
  left(session: AsaSslSession): void;
}

export class AsaSslSession {
  readonly startedMs: number;
  lastActivityMs: number;
  bytesSent = 0;
  bytesReceived = 0;
  packetsSent = 0;
  packetsReceived = 0;
  cipherSuite = '';
  mtu = 0;
  private stream?: HttpsByteStream;
  private lastHeardMs = 0;
  private unansweredProbes = 0;
  private stopProbing?: () => void;

  constructor(
    readonly index: number, readonly cookie: string, readonly client: RemoteClient, readonly publicAddress: string, readonly agent: string, private readonly ports: AsaSslSessionPorts,
  ) { this.startedMs = this.lastActivityMs = ports.now(); }

  get isConnected(): boolean { return this.stream !== undefined; }

  connect(stream: HttpsByteStream, cipherSuite: string, mtu: number): (bytes: Uint8Array) => void {
    this.detach();
    const reader = new CstpPacketReader();
    this.stream = stream;
    this.cipherSuite = cipherSuite;
    this.mtu = mtu;
    this.lastHeardMs = this.ports.now();
    stream.onClose(() => { if (this.stream === stream) { this.detach(); this.ports.lost(this); } });
    return (bytes) => {
      if (this.stream !== stream) return;
      try { for (const packet of reader.push(bytes)) this.receive(packet); } catch { stream.close(); }
    };
  }

  private receive({ type, payload }: CstpPacket): void {
    this.lastHeardMs = this.ports.now();
    this.unansweredProbes = 0;
    if (type === CSTP_PACKET.dpdRequest) this.write(encodeCstpPacket(CSTP_PACKET.dpdResponse));
    if (type === CSTP_PACKET.disconnect) { this.detach(); this.ports.left(this); }
    if (type !== CSTP_PACKET.data) return;
    const packet = decodePacket(payload);
    if (packet.sourceIP.toString() !== this.client.address) return;
    this.lastActivityMs = this.ports.now();
    this.bytesReceived += payload.length;
    this.packetsReceived++;
    this.ports.received(this, packet);
  }

  private write(bytes: Uint8Array): void { this.stream?.write(bytes); }

  transmit(packet: IPv4Packet): void {
    if (this.stream === undefined) return;
    const payload = encodePacket(packet);
    this.lastActivityMs = this.ports.now();
    this.bytesSent += payload.length;
    this.packetsSent++;
    this.write(encodeCstpPacket(CSTP_PACKET.data, payload));
    this.probeWhenSilent();
  }

  private probeWhenSilent(): void {
    const { gatewayDpd } = this.client.policy;
    if (gatewayDpd === 'none' || this.stopProbing !== undefined) return;
    this.stopProbing = this.ports.every(gatewayDpd * 1000, () => {
      if (this.ports.now() - this.lastHeardMs < gatewayDpd * 1000) { this.stopProbing?.(); this.stopProbing = undefined; return; }
      if (this.unansweredProbes >= DPD_ATTEMPTS) { const { stream } = this; this.detach(); stream?.close(); this.ports.lost(this); return; }
      this.unansweredProbes++;
      this.write(encodeCstpPacket(CSTP_PACKET.dpdRequest));
    });
  }

  private detach(): void {
    this.stopProbing?.();
    this.stopProbing = undefined;
    this.unansweredProbes = 0;
    this.stream = undefined;
  }

  end(): void {
    const { stream } = this;
    this.detach();
    stream?.write(encodeCstpPacket(CSTP_PACKET.terminate));
    stream?.close();
  }
}
