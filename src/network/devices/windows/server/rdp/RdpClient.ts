import type { TcpSocket, TcpStack } from '@/network/tcp/TcpStack';
import { TlsClientSession, type TlsClientConfig } from '@/network/tls/TlsClientSession';
import { encodeRecords } from '@/network/http/https/TlsRecordWire';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { rsaEncryptPkcs1 } from '@/crypto/rsa';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import type { WindowsLogonFailureCause } from '../../events';
import {
  PROTOCOL_HYBRID, PROTOCOL_RDP, PROTOCOL_SSL, SSL_NOT_ALLOWED_BY_SERVER, decodeTpkt, decodeX224ConnectionConfirm, encodeTpkt,
  encodeX224ConnectionRequest, wireBytes,
  type RdpNegotiationAnswer,
} from './RdpNegotiation';
import { StandardSecurityChannel, TlsRecordInbox, decodePlainPdu, encodePlainPdu, tlsClientChannel, type RdpChannel } from './RdpChannel';
import { RANDOM_LENGTH, deriveSessionKeys } from './RdpStandardSecurity';
import type { CredSspRequest, CredSspResponse, RdpCredentials } from './CredSsp';
import type { RdpClientInfo, RdpDesktop, RdpDesktopRequest, RdpDesktopScreen, RdpLogonAnswer, RdpServerSecurityData } from './RdpMessages';
import { RDP_PORT } from './RdpSession';

export interface RdpDialResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly failure?: WindowsLogonFailureCause;
  readonly sessionId?: number;
}

export type RdpConnection =
  | { readonly ok: true; readonly sessionId: number; readonly desktop: RdpRemoteDesktop }
  | { readonly ok: false; readonly stage: 'transport' | 'negotiation' | 'tls' | 'credssp' | 'session'; readonly failure?: WindowsLogonFailureCause };

export class RdpClientConnection {
  private channel: RdpChannel | null = null;
  private serverSecurity: RdpServerSecurityData | null = null;

  private constructor(private readonly socket: TcpSocket) {}

  static dial(tcpStack: TcpStack, targetIp: string, port: number): RdpClientConnection | null {
    const socket = tcpStack.connect(targetIp, port);
    return socket?.state === 'established' ? new RdpClientConnection(socket) : null;
  }

  close(): void {
    if (this.socket.state === 'established' || this.socket.state === 'close-wait') this.socket.close();
  }

  negotiate(requestedProtocols: number, userName?: string): RdpNegotiationAnswer | null {
    const packets: Uint8Array[] = [];
    const received = this.exchange(encodeTpkt(encodeX224ConnectionRequest(requestedProtocols, userName)));
    for (const data of received) {
      let bytes = wireBytes(data);
      for (let packet = decodeTpkt(bytes); packet !== null; packet = decodeTpkt(bytes)) {
        packets.push(bytes.slice(0, packet.consumed));
        bytes = bytes.subarray(packet.consumed);
      }
    }
    const confirm = packets[0] === undefined ? null : decodeX224ConnectionConfirm(decodeTpkt(packets[0])!.payload);
    if (packets[1] !== undefined) this.serverSecurity = decodePlainPdu<RdpServerSecurityData>(packets[1]);
    return confirm;
  }

  startTls(config: TlsClientConfig): X509Certificate | null {
    const tls = new TlsClientSession(config);
    const inbox = new TlsRecordInbox();
    const unsubscribe = this.socket.onData((data) => {
      if (tls.result !== null) return;
      const incoming = inbox.push(data);
      if (incoming.length === 0) return;
      const flight = tls.handle(incoming);
      if (flight && flight.length > 0) this.socket.send(encodeRecords(flight));
    });
    this.socket.send(encodeRecords(tls.start()));
    unsubscribe();
    if (tls.result !== 'success') return null;
    this.channel = tlsClientChannel(tls);
    return tls.peerCertificate;
  }

  startStandardSecurity(): boolean {
    const offer = this.serverSecurity;
    if (offer?.kind !== 'server-security-data') return false;
    const clientRandom = systemRandom(RANDOM_LENGTH);
    const encrypted = rsaEncryptPkcs1({ n: BigInt(`0x${offer.modulus}`), e: BigInt(`0x${offer.exponent}`) }, clientRandom);
    this.socket.send(encodePlainPdu({ kind: 'security-exchange', encryptedClientRandom: bytesToHex(encrypted) }));
    this.channel = new StandardSecurityChannel(deriveSessionKeys(clientRandom, hexToBytes(offer.serverRandom)), 'client');
    return true;
  }

  authenticate(credentials: RdpCredentials, workstation?: string): CredSspResponse | null {
    const request: CredSspRequest = { kind: 'credssp-request', ...credentials, ...(workstation === undefined ? {} : { workstation }) };
    const answer = this.ask(request) as CredSspResponse | undefined;
    return answer?.kind === 'credssp-response' ? answer : null;
  }

  logon(offered: Partial<RdpCredentials>, clientName?: string): RdpLogonAnswer | null {
    const info: RdpClientInfo = { kind: 'client-info', ...offered, ...(clientName === undefined ? {} : { clientName }) };
    const answer = this.ask(info) as RdpLogonAnswer | undefined;
    return answer?.kind === 'session' || answer?.kind === 'error-info' ? answer : null;
  }

  remoteDesktop(): RdpRemoteDesktop {
    return new RdpRemoteDesktop(this.socket, this.channel!);
  }

  private ask(pdu: unknown): unknown {
    const channel = this.channel;
    if (channel === null) return undefined;
    return this.exchange(channel.seal(pdu)).flatMap((data) => channel.open(data))[0];
  }

  private exchange(bytes: Uint8Array): unknown[] {
    const received: unknown[] = [];
    const unsubscribe = this.socket.onData((data) => { received.push(data); });
    this.socket.send(bytes);
    unsubscribe();
    return received;
  }
}

export class RdpRemoteDesktop implements RdpDesktop {
  private waiting: { resolve(screen: RdpDesktopScreen): void; reject(error: Error): void } | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private currentPrompt = '';

  constructor(private readonly socket: TcpSocket, private readonly channel: RdpChannel) {
    socket.onData((data) => {
      for (const pdu of this.channel.open(data)) {
        const screen = pdu as (RdpDesktopScreen & { kind: string }) | null;
        if (screen?.kind !== 'screen') continue;
        const pending = this.waiting;
        this.waiting = null;
        pending?.resolve(screen);
      }
    });
    const lost = (): void => {
      const pending = this.waiting;
      this.waiting = null;
      pending?.reject(new Error('connection lost'));
    };
    socket.onEnd(() => {
      lost();
      this.close();
    });
    socket.onClose(lost);
  }

  get prompt(): string {
    return this.currentPrompt;
  }

  get isOpen(): boolean {
    return this.socket.state === 'established';
  }

  open(): Promise<RdpDesktopScreen> {
    return this.request({ kind: 'desktop-open' });
  }

  type(line: string): Promise<RdpDesktopScreen> {
    return this.request({ kind: 'type', line });
  }

  answer(value: string): Promise<RdpDesktopScreen> {
    return this.request({ kind: 'answer', value });
  }

  close(): void {
    if (this.socket.state === 'established' || this.socket.state === 'close-wait') this.socket.close();
  }

  private request(pdu: RdpDesktopRequest): Promise<RdpDesktopScreen> {
    const exchange = this.tail.then(() => new Promise<RdpDesktopScreen>((resolve, reject) => {
      if (!this.isOpen) {
        reject(new Error('connection lost'));
        return;
      }
      this.waiting = { resolve, reject };
      this.socket.send(this.channel.seal(pdu));
    })).then((screen) => {
      if (screen.prompt !== '') this.currentPrompt = screen.prompt;
      return screen;
    });
    this.tail = exchange.catch(() => undefined);
    return exchange;
  }
}

function entered(connection: RdpClientConnection, answer: RdpLogonAnswer | null): RdpConnection {
  if (answer?.kind === 'session') return { ok: true, sessionId: answer.sessionId, desktop: connection.remoteDesktop() };
  connection.close();
  return { ok: false, stage: 'session', ...(answer?.failure === undefined ? {} : { failure: answer.failure }) };
}

export function connectRdp(
  tcpStack: TcpStack, targetIp: string, port: number, username: string, password: string, tlsConfig: TlsClientConfig,
  requestedProtocols = PROTOCOL_HYBRID | PROTOCOL_SSL, workstation?: string,
): RdpConnection {
  const connection = RdpClientConnection.dial(tcpStack, targetIp, port);
  if (connection === null) return { ok: false, stage: 'transport' };
  const refuse = (stage: 'negotiation' | 'tls' | 'credssp', failure?: WindowsLogonFailureCause): RdpConnection => {
    connection.close();
    return { ok: false, stage, ...(failure === undefined ? {} : { failure }) };
  };
  const answer = connection.negotiate(requestedProtocols, username);
  if (answer?.kind === 'failure' && answer.code === SSL_NOT_ALLOWED_BY_SERVER && requestedProtocols !== PROTOCOL_RDP) {
    connection.close();
    return connectRdp(tcpStack, targetIp, port, username, password, tlsConfig, PROTOCOL_RDP, workstation);
  }
  if (answer?.kind !== 'selected') return refuse('negotiation');
  if (answer.protocol === PROTOCOL_RDP) {
    if (!connection.startStandardSecurity()) return refuse('negotiation');
  } else if (connection.startTls(tlsConfig) === null) {
    return refuse('tls');
  }
  if (answer.protocol === PROTOCOL_HYBRID) {
    const verdict = connection.authenticate({ username, password }, workstation);
    if (verdict?.ok !== true) return refuse('credssp', verdict?.failure);
  }
  return entered(connection, connection.logon({ username, password }, workstation));
}

export function dialRdp(
  tcpStack: TcpStack, targetIp: string, username: string, password: string, tlsConfig: TlsClientConfig, workstation?: string,
): RdpDialResult {
  const connection = connectRdp(tcpStack, targetIp, RDP_PORT, username, password, tlsConfig, undefined, workstation);
  if (!('stage' in connection)) return { ok: true, sessionId: connection.sessionId };
  const failure = connection.failure === undefined ? {} : { failure: connection.failure };
  switch (connection.stage) {
    case 'transport': return { ok: false, error: `RDP: could not connect to ${targetIp}:${RDP_PORT}` };
    case 'negotiation': return { ok: false, error: 'RDP Negotiation Failure' };
    case 'tls': return { ok: false, error: `TLS handshake with ${targetIp} port ${RDP_PORT} failed` };
    case 'credssp':
    case 'session': return { ok: false, error: 'Logon failure: unknown user name or bad password.', ...failure };
  }
}
