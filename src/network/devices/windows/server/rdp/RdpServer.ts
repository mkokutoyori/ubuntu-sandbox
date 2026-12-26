import type { TcpSocket } from '@/network/tcp/TcpStack';
import { TlsServerSession, type TlsServerConfig } from '@/network/tls/TlsServerSession';
import { encodeRecords } from '@/network/http/https/TlsRecordWire';
import { rsaDecryptPkcs1, type RsaKeyPair } from '@/crypto/rsa';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import type { WindowsLogonFailureCause } from '../../events';
import {
  PROTOCOL_HYBRID, PROTOCOL_RDP, decodeTpkt, decodeX224ConnectionRequest, encodeTpkt, encodeX224ConnectionConfirm, selectSecurityProtocol,
  wireBytes, type RdpServerSecurity,
} from './RdpNegotiation';
import { StandardSecurityChannel, TlsRecordInbox, decodePlainPdu, encodePlainPdu, tlsServerChannel, type RdpChannel } from './RdpChannel';
import { RANDOM_LENGTH, deriveSessionKeys } from './RdpStandardSecurity';
import { verifyCredentials, type CredSspRequest, type CredSspResponse, type RdpAuthContext, type RdpCredentials } from './CredSsp';
import {
  ERRINFO_LOGOFF_BY_USER, ERRINFO_RPC_INITIATED_DISCONNECT_BY_USER, ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES, answerRequest,
  type RdpClientInfo, type RdpDesktop, type RdpDesktopRequest, type RdpDesktopScreen, type RdpLogonAnswer, type RdpSecurityExchange, type RdpServerSecurityData,
} from './RdpMessages';
import { RdpLogonScreen } from './RdpLogonScreen';
import type { RdpSessionState, RdpSessionTable } from './RdpSession';

export const NETWORK_LOGON = 3;
export const REMOTE_INTERACTIVE_LOGON = 10;

export interface RdpServerContext {
  readonly security: RdpServerSecurity;
  readonly tlsConfig: Omit<TlsServerConfig, 'alpnProtocols'>;
  readonly standardSecurityKeys: () => RsaKeyPair;
  readonly sessions: RdpSessionTable;
  readonly auth: RdpAuthContext;
  readonly desktopOf?: (sessionId: number, userName: string, credentials: RdpCredentials | null) => RdpDesktop | null;
  reportLogon?: (user: string, logonType: number, clientAddress: string, failure: WindowsLogonFailureCause | null, workstation?: string) => void;
  reportNetworkLogoff?: (user: string) => void;
  reportDisconnect?: (session: RdpSessionState) => void;
  reportReconnect?: (session: RdpSessionState) => void;
}

const CLOSED_SCREEN: RdpDesktopScreen = { output: '', prompt: '', cleared: false, pending: null, closed: true };
const UNAVAILABLE_DESKTOP: RdpDesktop = { open: async () => CLOSED_SCREEN, type: async () => CLOSED_SCREEN, answer: async () => CLOSED_SCREEN };

type Stage = 'negotiation' | 'tls' | 'security-exchange' | 'credssp' | 'client-info' | 'desktop' | 'ended';

class RdpServerConnection {
  private stage: Stage = 'negotiation';
  private protocol = PROTOCOL_RDP;
  private tls: TlsServerSession | null = null;
  private channel: RdpChannel | null = null;
  private serverRandom = new Uint8Array(0);
  private networkIdentity: RdpCredentials | null = null;
  private sessionId: number | null = null;
  private userName: string | null = null;
  private desktop: RdpDesktop | null = null;
  private turn: Promise<void> = Promise.resolve();
  private turnInFlight = false;
  private closeAfterTurn = false;
  private readonly handshake = new TlsRecordInbox();

  constructor(private readonly context: RdpServerContext, private readonly socket: TcpSocket) {
    socket.onEnd(() => this.ended());
    socket.onClose(() => this.ended());
    socket.onData((data) => this.receive(data));
  }

  private get clientAddress(): string {
    return this.socket.remoteIp ?? '0.0.0.0';
  }

  private receive(data: unknown): void {
    switch (this.stage) {
      case 'negotiation': return this.negotiate(data);
      case 'tls': return this.handshakeTls(data);
      case 'security-exchange': return this.exchangeSecurity(data);
      case 'ended': return;
      default:
        for (const pdu of this.channel?.open(data) ?? []) this.handle(pdu);
    }
  }

  private handle(pdu: unknown): void {
    if (pdu === null || typeof pdu !== 'object') return;
    if (this.stage === 'credssp') this.authenticate(pdu as CredSspRequest);
    else if (this.stage === 'client-info') this.enter(pdu as RdpClientInfo);
    else if (this.stage === 'desktop') this.serve(pdu as RdpDesktopRequest);
  }

  private negotiate(data: unknown): void {
    const packet = decodeTpkt(wireBytes(data));
    const request = packet === null ? null : decodeX224ConnectionRequest(packet.payload);
    if (request === null) return;
    const answer = selectSecurityProtocol(this.context.security, request.requestedProtocols);
    this.socket.send(encodeTpkt(encodeX224ConnectionConfirm(answer)));
    if (answer.kind === 'failure') {
      this.hangUp();
      return;
    }
    this.protocol = answer.protocol;
    if (answer.protocol === PROTOCOL_RDP) {
      this.offerStandardSecurity();
      return;
    }
    this.tls = new TlsServerSession(this.context.tlsConfig);
    this.stage = 'tls';
  }

  private handshakeTls(data: unknown): void {
    const records = this.handshake.push(data);
    if (records.length === 0) return;
    const reply = this.tls!.handle(records);
    if (reply && reply.length > 0) this.socket.send(encodeRecords(reply));
    if (this.tls!.result !== 'accept') return;
    this.channel = tlsServerChannel(this.tls!);
    this.stage = this.protocol === PROTOCOL_HYBRID ? 'credssp' : 'client-info';
  }

  private offerStandardSecurity(): void {
    this.serverRandom = systemRandom(RANDOM_LENGTH) as Uint8Array<ArrayBuffer>;
    const { publicKey } = this.context.standardSecurityKeys();
    const offer: RdpServerSecurityData = {
      kind: 'server-security-data', serverRandom: bytesToHex(this.serverRandom), modulus: publicKey.n.toString(16), exponent: publicKey.e.toString(16),
    };
    this.stage = 'security-exchange';
    this.socket.send(encodePlainPdu(offer));
  }

  private exchangeSecurity(data: unknown): void {
    const exchange = decodePlainPdu<RdpSecurityExchange>(data);
    if (exchange?.kind !== 'security-exchange') return;
    const clientRandom = rsaDecryptPkcs1(this.context.standardSecurityKeys().privateKey, hexToBytes(exchange.encryptedClientRandom));
    if (clientRandom === null || clientRandom.length !== RANDOM_LENGTH) {
      this.hangUp();
      return;
    }
    this.channel = new StandardSecurityChannel(deriveSessionKeys(clientRandom, this.serverRandom), 'server');
    this.stage = 'client-info';
  }

  private authenticate(request: CredSspRequest): void {
    if (request.kind !== 'credssp-request') return;
    const failure = verifyCredentials(this.context.auth, request, NETWORK_LOGON, request.workstation);
    const username = this.accountName(request.username);
    this.context.reportLogon?.(username, NETWORK_LOGON, this.clientAddress, failure, request.workstation);
    const verdict: CredSspResponse = { kind: 'credssp-response', ok: failure === null, ...(failure === null ? {} : { failure }) };
    this.send(verdict);
    if (failure !== null) {
      this.hangUp();
      return;
    }
    this.networkIdentity = { username, password: request.password };
    this.stage = 'client-info';
  }

  private enter(info: RdpClientInfo): void {
    if (info.kind !== 'client-info') return;
    this.sessionId = this.context.sessions.accept(this.clientAddress, info.clientName ?? null);
    this.context.sessions.bindTransport(this.sessionId, () => {
      if (this.turnInFlight) this.closeAfterTurn = true;
      else this.hangUp();
    });
    if (this.networkIdentity === null) {
      this.desktop = new RdpLogonScreen(info, (credentials) => this.signIn(credentials));
    } else {
      const outcome = this.signIn(this.networkIdentity);
      if (typeof outcome === 'string') {
        this.answer({ kind: 'error-info', code: ERRINFO_SERVER_INSUFFICIENT_PRIVILEGES, failure: outcome });
        this.hangUp();
        return;
      }
    }
    this.stage = 'desktop';
    this.answer({ kind: 'session', sessionId: this.sessionId });
  }

  private credentials: RdpCredentials | null = null;

  private signIn(credentials: RdpCredentials): WindowsLogonFailureCause | RdpDesktop {
    const failure = verifyCredentials(this.context.auth, credentials, REMOTE_INTERACTIVE_LOGON);
    this.credentials = failure === null ? credentials : null;
    const username = this.accountName(credentials.username);
    this.context.reportLogon?.(username, REMOTE_INTERACTIVE_LOGON, this.clientAddress, failure);
    if (failure !== null) return failure;
    const entered = this.sessionId === null ? null : this.context.sessions.logon(this.sessionId, username);
    if (entered === null) return UNAVAILABLE_DESKTOP;
    this.sessionId = entered.sessionId;
    this.userName = username;
    const resumed = entered.reconnected ? this.context.sessions.get(entered.sessionId) : null;
    if (resumed !== null) this.context.reportReconnect?.(resumed);
    this.desktop = null;
    return this.userDesktop();
  }

  private accountName(typed: string): string {
    return this.context.auth.localName?.(typed) ?? typed;
  }

  private userDesktop(): RdpDesktop {
    this.desktop ??= this.context.desktopOf?.(this.sessionId!, this.userName!, this.credentials) ?? UNAVAILABLE_DESKTOP;
    return this.desktop;
  }

  private serve(request: RdpDesktopRequest): void {
    this.turn = this.turn.then(async () => {
      const desktop = this.desktop ?? this.userDesktop();
      if (this.sessionId !== null) this.context.sessions.touch(this.sessionId);
      this.turnInFlight = true;
      let screen: RdpDesktopScreen;
      try {
        screen = await answerRequest(desktop, request);
      } finally {
        this.turnInFlight = false;
      }
      if (this.socket.state !== 'established') {
        this.ended();
        return;
      }
      const closed = screen.closed || this.closeAfterTurn;
      this.send({ kind: 'screen', ...screen, closed, ...(closed ? { errorInfo: this.closingReason() } : {}) });
      if (closed) this.hangUp();
    });
  }

  private closingReason(): number {
    const stillExists = this.sessionId !== null && this.context.sessions.get(this.sessionId) !== null;
    return stillExists ? ERRINFO_RPC_INITIATED_DISCONNECT_BY_USER : ERRINFO_LOGOFF_BY_USER;
  }

  private answer(pdu: RdpLogonAnswer): void {
    this.send(pdu);
  }

  private send(pdu: unknown): void {
    this.socket.send(this.channel!.seal(pdu));
  }

  private hangUp(): void {
    this.ended();
    this.socket.close();
  }

  private ended(): void {
    if (this.stage === 'ended') return;
    this.stage = 'ended';
    const session = this.sessionId === null ? null : this.context.sessions.get(this.sessionId);
    if (session !== null && this.context.sessions.disconnect(session.sessionId)) this.context.reportDisconnect?.(session);
    if (this.networkIdentity !== null) this.context.reportNetworkLogoff?.(this.networkIdentity.username);
  }
}

export class RdpServerHandler {
  constructor(private readonly context: RdpServerContext) {}

  register(socket: TcpSocket): void {
    new RdpServerConnection(this.context, socket);
  }
}
