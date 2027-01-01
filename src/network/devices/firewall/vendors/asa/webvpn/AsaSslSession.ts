import type { HttpsByteStream } from '@/network/http/https/HttpsServerSession';
import { decodeIpPacket, encodePacket, type IpPacket } from '@/network/ipsec/packetCodec';
import { CSTP_PACKET, CstpPacketReader, encodeCstpPacket, type CstpPacket } from '@/network/sslvpn/CstpFraming';
import { DtlsResumedChannel, type DtlsSessionSecrets } from '@/network/tls/dtls/DtlsResumedChannel';
import type { RemoteClient } from '../vpn/AsaRemoteAccess';

const DPD_ATTEMPTS = 3;

export interface AsaSslSessionPorts {
  now(): number;
  every(milliseconds: number, run: () => void): () => void;
  after(milliseconds: number, run: () => void): () => void;
  datagramsUp(session: AsaSslSession, first: boolean): void;
  datagramsDown(session: AsaSslSession): void;
  received(session: AsaSslSession, packet: IpPacket): void;
  lost(session: AsaSslSession): void;
  left(session: AsaSslSession): void;
}

export class ChannelTraffic {
  bytesSent = 0;
  bytesReceived = 0;
  packetsSent = 0;
  packetsReceived = 0;

  sent(bytes: number): void { this.bytesSent += bytes; this.packetsSent++; }

  received(bytes: number): void { this.bytesReceived += bytes; this.packetsReceived++; }
}

export class AsaSslSession {
  startedMs: number;
  lastActivityMs: number;
  readonly overTls = new ChannelTraffic();
  readonly overDtls = new ChannelTraffic();
  datagramSecrets?: DtlsSessionSecrets;
  datagramPort = 0;
  private datagrams?: DtlsResumedChannel;
  private helloRandom = '';
  cipherSuite = '';
  mtu = 0;
  private stream?: HttpsByteStream;
  private lastHeardMs = 0;
  private unansweredProbes = 0;
  private stopProbing?: () => void;

  constructor(
    readonly index: number, readonly cookie: string, readonly client: RemoteClient, readonly publicAddress: string, readonly agent: string, private readonly ports: AsaSslSessionPorts,
  ) { this.startedMs = this.lastActivityMs = ports.now(); }

  get bytesSent(): number { return this.overTls.bytesSent + this.overDtls.bytesSent; }
  get bytesReceived(): number { return this.overTls.bytesReceived + this.overDtls.bytesReceived; }
  get packetsSent(): number { return this.overTls.packetsSent + this.overDtls.packetsSent; }
  get packetsReceived(): number { return this.overTls.packetsReceived + this.overDtls.packetsReceived; }

  get hasDatagrams(): boolean { return this.datagrams?.isEstablished === true; }

  holds(address: string): boolean { return this.client.address === address || this.client.ipv6?.address === address; }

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

  openDatagrams(helloRandom: string, sourcePort: number, send: (bytes: Uint8Array) => void): void {
    if (this.datagramSecrets === undefined || this.helloRandom === helloRandom) return;
    this.closeDatagrams();
    this.helloRandom = helloRandom;
    const first = this.datagramPort === 0;
    this.datagramPort = sourcePort;
    const channel: DtlsResumedChannel = new DtlsResumedChannel('server', this.datagramSecrets, {
      send, after: (milliseconds, run) => this.ports.after(milliseconds, run), established: () => { this.ports.datagramsUp(this, first); },
      received: (data) => { this.receive({ type: data[0], payload: data.slice(1) }, true); }, closed: () => { if (this.datagrams === channel) this.closeDatagrams(); },
    });
    this.datagrams = channel;
  }

  receiveDatagram(datagram: Uint8Array): void { this.datagrams?.receive(datagram); }

  private closeDatagrams(): void {
    const { datagrams } = this;
    this.datagrams = undefined;
    this.helloRandom = '';
    if (datagrams?.isEstablished !== true) { datagrams?.abandon(); return; }
    datagrams.close();
    this.ports.datagramsDown(this);
  }

  private receive({ type, payload }: CstpPacket, asDatagram = false): void {
    this.lastHeardMs = this.ports.now();
    this.unansweredProbes = 0;
    if (type === CSTP_PACKET.dpdRequest) this.write(CSTP_PACKET.dpdResponse, payload, asDatagram);
    if (type === CSTP_PACKET.disconnect) { this.detach(); this.ports.left(this); }
    if (type !== CSTP_PACKET.data) return;
    const packet = decodeIpPacket(payload);
    if (!this.holds(packet.sourceIP.toString())) return;
    this.lastActivityMs = this.ports.now();
    (asDatagram ? this.overDtls : this.overTls).received(payload.length);
    this.ports.received(this, packet);
  }

  private write(type: number, payload: Uint8Array = new Uint8Array(0), asDatagram = this.hasDatagrams): void {
    if (asDatagram) this.datagrams?.write(Uint8Array.from([type, ...payload])); else this.stream?.write(encodeCstpPacket(type, payload));
  }

  transmit(packet: IpPacket): void {
    if (this.stream === undefined) return;
    const payload = encodePacket(packet);
    this.lastActivityMs = this.ports.now();
    (this.hasDatagrams ? this.overDtls : this.overTls).sent(payload.length);
    this.write(CSTP_PACKET.data, payload);
    this.probeWhenSilent();
  }

  private probeWhenSilent(): void {
    const { gatewayDpd } = this.client.policy;
    if (gatewayDpd === 'none' || this.stopProbing !== undefined) return;
    this.stopProbing = this.ports.every(gatewayDpd * 1000, () => {
      if (this.ports.now() - this.lastHeardMs < gatewayDpd * 1000) { this.stopProbing?.(); this.stopProbing = undefined; return; }
      if (this.unansweredProbes >= DPD_ATTEMPTS && this.hasDatagrams) { this.closeDatagrams(); this.unansweredProbes = 0; return; }
      if (this.unansweredProbes >= DPD_ATTEMPTS) { const { stream } = this; this.detach(); stream?.close(); this.ports.lost(this); return; }
      this.unansweredProbes++;
      this.write(CSTP_PACKET.dpdRequest);
    });
  }

  private detach(): void {
    this.stopProbing?.();
    this.stopProbing = undefined;
    this.unansweredProbes = 0;
    this.stream = undefined;
  }

  abandon(): void {
    this.datagrams?.abandon();
    this.datagrams = undefined;
    this.detach();
  }

  end(): void {
    const { stream } = this;
    this.closeDatagrams();
    this.detach();
    stream?.write(encodeCstpPacket(CSTP_PACKET.terminate));
    stream?.close();
  }
}
