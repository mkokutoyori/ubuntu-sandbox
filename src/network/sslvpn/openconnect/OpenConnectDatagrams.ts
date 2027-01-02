import { hexToBytes } from '@/crypto/encoding';
import type { IPAddress } from '@/network/core/types';
import { DtlsResumedChannel } from '@/network/tls/dtls/DtlsResumedChannel';
import { legacySuiteByOpensslName } from '@/network/tls/legacy/legacyCipherSuites';
import { CSTP_PACKET, type CstpPacket } from '@/network/sslvpn/CstpFraming';
import { gnutlsSuiteDescription } from './GnutlsSessionDescription';
import { PROGRESS } from './OpenConnectOptions';

const HANDSHAKE_LIMIT_MS = 12_000;
const PROBE_TRIES = 7;
const LOWEST_MTU = 576;
const SESSION_ID = /^[0-9A-Fa-f]{64}$/;

export type DatagramState = 'disabled' | 'in progress' | 'established';

export interface DatagramSocket { send(payload: Uint8Array): string | null; close(): void }

export interface OpenConnectDatagramsHost {
  readonly udpConnect: (gateway: IPAddress, port: number, localPort: number | undefined, received: (payload: Uint8Array) => void) => DatagramSocket | string;
  readonly after: (milliseconds: number, run: () => void) => () => void;
  readonly nowMs: () => number;
  readonly progress: (level: number, line: string) => void;
  readonly handle: (packet: CstpPacket) => void;
  readonly mtuFound: (mtu: number) => void;
}

export interface DatagramParameters {
  readonly gateway: IPAddress;
  readonly localPort: number | undefined;
  readonly master: string;
  readonly mtu: number;
  readonly forcedDpd: number;
  readonly attemptSeconds: number;
  readonly headers: readonly (readonly [string, string])[];
}

export class OpenConnectDatagrams {
  state: DatagramState = 'in progress';
  private channel?: DtlsResumedChannel;
  private socket?: DatagramSocket;
  private stopTimer?: () => void;
  private lastHeardMs = 0;
  private lastSentMs = 0;
  private lastProbeMs = 0;
  private startedMs = 0;
  private probeAnswered = 0;

  constructor(private readonly host: OpenConnectDatagramsHost, private parameters: DatagramParameters) {}

  private valueOf(name: string): string | undefined { return this.parameters.headers.find(([each]) => each === `X-DTLS-${name}` || each === `X-DTLS12-${name}`)?.[1]; }

  get isEstablished(): boolean { return this.channel?.isEstablished === true; }

  get sessionId(): string | undefined { return this.valueOf('Session-ID'); }

  private error(line: string): void { this.host.progress(PROGRESS.error, line); }
  private debug(line: string): void { this.host.progress(PROGRESS.debug, line); }

  setUp(): boolean {
    if (this.valueOf('Port') === undefined) { this.error('No DTLS address'); return this.giveUp(); }
    if (!this.connect()) return this.giveUp();
    this.debug(`DTLS initialised. DPD ${this.dpd}, Keepalive ${this.keepalive}`);
    return true;
  }

  private giveUp(): false { this.state = 'disabled'; return false; }

  renew(parameters: DatagramParameters): void {
    const before = this.sessionId;
    this.parameters = parameters;
    if (this.state !== 'disabled' && before !== this.sessionId) { this.drop(); this.connect(); }
  }

  private get dpd(): number { return this.parameters.forcedDpd || Number(this.valueOf('DPD') ?? 0); }
  private get keepalive(): number { return Number(this.valueOf('Keepalive') ?? 0); }

  private connect(): boolean {
    const named = this.valueOf('CipherSuite');
    if (named === undefined) { this.error('Server offered no DTLS cipher option'); return false; }
    const suite = legacySuiteByOpensslName(named);
    const sessionId = this.sessionId ?? '';
    if (suite === undefined) { this.error(`Unknown DTLS parameters for requested CipherSuite '${named}'`); return false; }
    if (!SESSION_ID.test(sessionId)) { this.error(`X-DTLS-Session-ID not 64 characters; is: "${sessionId}"`); return false; }
    const { gateway, localPort, master } = this.parameters;
    const socket = this.host.udpConnect(gateway, Number(this.valueOf('Port')), localPort, (payload) => { this.channel?.receive(payload); });
    this.startedMs = this.host.nowMs();
    if (typeof socket === 'string') { this.error(`Connect UDP socket: ${socket}`); return false; }
    this.socket = socket;
    let refused: string | null = null;
    const channel: DtlsResumedChannel = new DtlsResumedChannel('client', { sessionId: sessionId.toLowerCase(), master: hexToBytes(master), suite }, {
      send: (datagram) => { refused = socket.send(datagram); }, after: (milliseconds, run) => this.host.after(milliseconds, run),
      established: () => { this.up(suite.name); }, received: (data) => { this.receive(data); }, closed: () => { if (this.channel === channel) this.sleep(); },
    });
    this.channel = channel;
    this.state = 'in progress';
    channel.start();
    if (!channel.isEstablished && refused !== null) { this.failed('Error in the push function.'); this.error('(Is a firewall preventing you from sending UDP packets?)'); } else if (!channel.isEstablished) this.schedule(HANDSHAKE_LIMIT_MS, () => {
      this.debug('DTLS handshake timed out');
      this.failed('Resource temporarily unavailable, try again.');
    });
    return true;
  }

  private failed(reason: string): void {
    this.error(`DTLS handshake failed: ${reason}`);
    this.sleep();
  }

  private schedule(milliseconds: number, run: () => void): void {
    this.stopTimer?.();
    this.stopTimer = this.host.after(Math.max(0, milliseconds), run);
  }

  private sleep(): void {
    this.drop();
    this.state = 'in progress';
    this.schedule(this.startedMs + this.parameters.attemptSeconds * 1000 - this.host.nowMs(), () => { this.debug('Attempt new DTLS connection'); this.connect(); });
  }

  private drop(): void {
    const { channel, socket } = this;
    this.channel = this.socket = undefined;
    this.stopTimer?.();
    channel?.close();
    socket?.close();
  }

  private up(suite: string): void {
    this.state = 'established';
    this.lastHeardMs = this.lastSentMs = this.host.nowMs();
    this.lastProbeMs = 0;
    this.host.progress(PROGRESS.info, `Established DTLS connection (using GnuTLS). Ciphersuite ${gnutlsSuiteDescription('DTLS1.2', suite)}.`);
    this.detectMtu();
    this.arm();
  }

  private detectMtu(): void {
    const { mtu: wanted } = this.parameters;
    if (wanted <= LOWEST_MTU) return;
    this.debug(`Initiating MTU detection (min=${LOWEST_MTU}, max=${wanted})`);
    let [lowest, highest, size] = [LOWEST_MTU, wanted, wanted];
    while (lowest < highest) {
      if (this.answersProbe(size)) lowest = size; else highest = size - 1;
      size = Math.ceil((lowest + highest) / 2);
    }
    if (lowest === wanted) { this.debug(`No change in MTU after detection (was ${wanted})`); return; }
    this.host.progress(PROGRESS.info, `Detected MTU of ${lowest} bytes (was ${wanted})`);
    this.host.mtuFound(lowest);
  }

  private answersProbe(size: number): boolean {
    for (let attempt = 0; attempt < PROBE_TRIES; attempt++) {
      this.probeAnswered = 0;
      this.channel?.write(Uint8Array.from([CSTP_PACKET.dpdRequest, ...new Uint8Array(size)]));
      if (this.probeAnswered === size) return true;
    }
    return false;
  }

  private receive(data: Uint8Array): void {
    const [type] = data;
    const payload = data.slice(1);
    this.lastHeardMs = this.host.nowMs();
    if (type === CSTP_PACKET.data) this.host.handle({ type, payload });
    else if (type === CSTP_PACKET.dpdRequest) { this.debug('Got DTLS DPD request'); this.write(Uint8Array.of(CSTP_PACKET.dpdResponse)); }
    else if (type === CSTP_PACKET.dpdResponse) { this.probeAnswered = payload.length; if (payload.length === 0) this.debug('Got DTLS DPD response'); }
    else if (type === CSTP_PACKET.keepalive) this.debug('Got DTLS Keepalive');
    else this.error(`Unknown DTLS packet type ${type.toString(16).padStart(2, '0')}, len ${data.length}`);
  }

  write(data: Uint8Array): void {
    this.lastSentMs = this.host.nowMs();
    this.channel?.write(data);
  }

  private arm(): void {
    const { dpd, keepalive } = this;
    const probeDue = this.lastProbeMs > this.lastHeardMs ? this.lastProbeMs + dpd * 500 : this.lastHeardMs + dpd * 1000;
    const due = [...(dpd > 0 ? [probeDue, this.lastHeardMs + dpd * 2000 + 1000] : []), ...(keepalive > 0 ? [this.lastSentMs + keepalive * 1000] : [])];
    if (due.length > 0) this.schedule(Math.min(...due) - this.host.nowMs(), () => { this.tick(probeDue); });
  }

  private tick(probeDue: number): void {
    const now = this.host.nowMs();
    const { dpd, keepalive } = this;
    if (dpd > 0 && now > this.lastHeardMs + dpd * 2000) {
      this.error('DTLS Dead Peer Detection detected dead peer!');
      this.drop();
      this.connect();
      return;
    }
    if (dpd > 0 && now >= probeDue && now - this.lastHeardMs >= dpd * 1000) {
      this.debug('Send DTLS DPD');
      this.lastProbeMs = now;
      this.write(Uint8Array.of(CSTP_PACKET.dpdRequest));
    } else if (keepalive > 0 && now >= this.lastSentMs + keepalive * 1000) {
      this.debug('Send DTLS Keepalive');
      this.write(Uint8Array.of(CSTP_PACKET.keepalive));
    }
    this.arm();
  }

  close(): void {
    this.drop();
    this.state = 'disabled';
  }
}
