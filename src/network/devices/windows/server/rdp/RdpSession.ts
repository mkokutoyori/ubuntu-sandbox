import type { TcpStack, TcpSocket } from '@/network/tcp/TcpStack';
import { TlsServerSession, type TlsServerConfig } from '@/network/tls/TlsServerSession';
import { TlsClientSession, type TlsClientConfig } from '@/network/tls/TlsClientSession';
import { encodeRecords, decodeCompleteRecords } from '@/network/http/https/TlsRecordWire';
import type { TlsRecord } from '@/network/tls/recordLayer';
import type { WindowsLogonFailureCause } from '../../events';
import { encryptApplicationData, decryptApplicationData } from '@/network/http/https/ApplicationDataCipher';
import {
  encodeCredSspRequest, decodeCredSspRequest, encodeCredSspResponse, decodeCredSspResponse,
  verifyCredSsp, type CredSspAuthContext,
} from './CredSsp';
import { type IEventBus } from '@/events/EventBus';
import { detachedBus } from '@/events/BusHolder';
import { simulationNowMs } from '@/network/core/SystemClock';

export const RDP_PORT = 3389;

/** MS-RDPBCGR §2.2.1.1.1 `RDP_NEG_REQ`/`RDP_NEG_RSP` `requestedProtocols`/`selectedProtocol` flag — this simulator always negotiates CredSSP (Hybrid/NLA), the modern default. */
const PROTOCOL_HYBRID = 0x00000002;

function toBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  const text = String(data);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

// ─── TPKT (RFC 905-descendant, MS-RDPBCGR §2.2.1) ──────────────────────────

function encodeTpkt(payload: Uint8Array): Uint8Array {
  const length = payload.length + 4;
  const out = new Uint8Array(length);
  out[0] = 3; // version
  out[1] = 0; // reserved
  out[2] = (length >> 8) & 0xff;
  out[3] = length & 0xff;
  out.set(payload, 4);
  return out;
}

function decodeTpkt(data: Uint8Array): { payload: Uint8Array } | null {
  if (data.length < 4 || data[0] !== 3) return null;
  const length = (data[2] << 8) | data[3];
  if (data.length < length) return null;
  return { payload: data.subarray(4, length) };
}

// ─── X.224 Connection Request/Confirm + embedded RDP Negotiation ───────────

const X224_CR = 0xe0;
const X224_CC = 0xd0;
const RDP_NEG_REQ = 0x01;
const RDP_NEG_RSP = 0x02;
const RDP_NEG_FAILURE = 0x03;

function encodeX224Header(code: number): Uint8Array {
  // length-indicator, code, dst-ref(2), src-ref(2), class-option — RFC 905 §13.3/§13.4, minimal fields.
  return new Uint8Array([6, code, 0, 0, 0, 0, 0]);
}

function encodeNegBlock(type: number, value: number): Uint8Array {
  return new Uint8Array([
    type, 0,
    8, 0, // length = 8, little-endian
    value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff,
  ]);
}

export function encodeX224ConnectionRequest(): Uint8Array {
  const header = encodeX224Header(X224_CR);
  const neg = encodeNegBlock(RDP_NEG_REQ, PROTOCOL_HYBRID);
  const out = new Uint8Array(header.length + neg.length);
  out.set(header, 0);
  out.set(neg, header.length);
  out[0] = header.length + neg.length - 1; // length-indicator excludes itself
  return out;
}

export function decodeX224ConnectionRequest(payload: Uint8Array): boolean {
  return payload.length >= 2 && payload[1] === X224_CR;
}

export function encodeX224ConnectionConfirm(selectedProtocol: number): Uint8Array {
  const header = encodeX224Header(X224_CC);
  const neg = encodeNegBlock(RDP_NEG_RSP, selectedProtocol);
  const out = new Uint8Array(header.length + neg.length);
  out.set(header, 0);
  out.set(neg, header.length);
  out[0] = header.length + neg.length - 1;
  return out;
}

export function decodeX224ConnectionConfirm(payload: Uint8Array): { selectedProtocol: number } | null {
  if (payload.length < 2 || payload[1] !== X224_CC) return null;
  const negOffset = 7;
  if (payload.length < negOffset + 8) return null;
  const type = payload[negOffset];
  if (type === RDP_NEG_FAILURE) return null;
  if (type !== RDP_NEG_RSP) return null;
  const value = payload[negOffset + 4] | (payload[negOffset + 5] << 8) | (payload[negOffset + 6] << 16) | (payload[negOffset + 7] << 24);
  return { selectedProtocol: value };
}

export const SERVICES_SESSION_ID = 0;
export const CONSOLE_SESSION_ID = 1;
export const LISTENER_SESSION_ID = 65536;
const FIRST_REMOTE_SESSION_ID = 2;

export interface RdpSessionState {
  readonly sessionId: number;
  readonly sessionName: string | null;
  readonly userName: string;
  readonly state: 'Active' | 'Disconnected';
  readonly clientAddress: string;
  readonly logonTimeMs: number;
  readonly lastInputMs: number;
}

type RdpSessionRecord = { -readonly [K in keyof RdpSessionState]: RdpSessionState[K] };

export class RdpSessionTable {
  private readonly sessions = new Map<number, RdpSessionRecord>();
  private readonly transports = new Map<number, () => void>();
  private connections = 0;
  private bus: IEventBus = detachedBus();
  private deviceId = '';
  private now: () => number = simulationNowMs;

  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }

  attachClock(now: () => number): void {
    this.now = now;
  }

  create(userName: string, clientAddress: string): { sessionId: number; reconnected: boolean } {
    const sessionName = `rdp-tcp#${this.connections++}`;
    for (const session of this.sessions.values()) {
      if (session.state === 'Disconnected' && session.userName.toLowerCase() === userName.toLowerCase()) {
        Object.assign(session, { state: 'Active', sessionName, clientAddress, lastInputMs: this.now() });
        this.publishEstablished(session);
        return { sessionId: session.sessionId, reconnected: true };
      }
    }
    let sessionId = FIRST_REMOTE_SESSION_ID;
    while (this.sessions.has(sessionId)) sessionId++;
    const session: RdpSessionRecord = {
      sessionId, sessionName, userName, state: 'Active', clientAddress, logonTimeMs: this.now(), lastInputMs: this.now(),
    };
    this.sessions.set(sessionId, session);
    this.publishEstablished(session);
    return { sessionId, reconnected: false };
  }

  list(): RdpSessionState[] {
    return [...this.sessions.values()].sort((a, b) => a.sessionId - b.sessionId).map((session) => ({ ...session }));
  }

  get(sessionId: number): RdpSessionState | null {
    const session = this.sessions.get(sessionId);
    return session ? { ...session } : null;
  }

  touch(sessionId: number): void {
    const session = this.sessions.get(sessionId);
    if (session) session.lastInputMs = this.now();
  }

  bindTransport(sessionId: number, close: () => void): void {
    this.transports.set(sessionId, close);
  }

  disconnect(sessionId: number): boolean {
    const session = this.sessions.get(sessionId);
    this.transports.delete(sessionId);
    if (!session || session.state === 'Disconnected') return false;
    session.state = 'Disconnected';
    session.sessionName = null;
    return true;
  }

  drop(sessionId: number): boolean {
    const session = this.sessions.get(sessionId);
    if (!session || session.state !== 'Active') return false;
    const close = this.transports.get(sessionId);
    if (close === undefined) return this.disconnect(sessionId);
    close();
    return true;
  }

  logoff(sessionId: number): boolean {
    const existed = this.sessions.delete(sessionId);
    const close = this.transports.get(sessionId);
    this.transports.delete(sessionId);
    if (existed) this.bus.publish({ topic: 'rdp.session.closed', payload: { deviceId: this.deviceId, sessionId } });
    close?.();
    return existed;
  }

  private publishEstablished(session: RdpSessionRecord): void {
    this.bus.publish({
      topic: 'rdp.session.established',
      payload: { deviceId: this.deviceId, sessionId: session.sessionId, userName: session.userName, clientAddress: session.clientAddress },
    });
  }
}

export interface RdpDesktopScreen {
  readonly output: string;
  readonly prompt: string;
  readonly cleared: boolean;
  readonly pending: { readonly kind: 'password' | 'text'; readonly promptText: string } | null;
  readonly closed: boolean;
}

export interface RdpDesktop {
  open(): Promise<RdpDesktopScreen>;
  type(line: string): Promise<RdpDesktopScreen>;
  answer(value: string): Promise<RdpDesktopScreen>;
}

export interface RdpServerContext {
  readonly tlsConfig: Omit<TlsServerConfig, 'alpnProtocols'>;
  readonly sessions: RdpSessionTable;
  readonly auth: CredSspAuthContext;
  readonly desktopOf?: (sessionId: number, userName: string) => RdpDesktop | null;
  reportLogon?: (user: string, success: boolean, clientAddress: string, failure?: WindowsLogonFailureCause) => void;
  reportDisconnect?: (user: string) => void;
  reportReconnect?: (user: string) => void;
}

type DesktopRequest =
  | { readonly kind: 'desktop-open' }
  | { readonly kind: 'type'; readonly line: string }
  | { readonly kind: 'answer'; readonly value: string };

class RecordInbox {
  private pending = new Uint8Array(0);

  push(data: unknown): TlsRecord[] {
    const arriving = toBytes(data);
    const joined = new Uint8Array(this.pending.length + arriving.length);
    joined.set(this.pending, 0);
    joined.set(arriving, this.pending.length);
    const { records, bytesConsumed } = decodeCompleteRecords(joined);
    this.pending = joined.slice(bytesConsumed);
    return records;
  }
}

function encodePdu(pdu: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(pdu));
}

function decodePdu<T>(bytes: Uint8Array): T | null {
  try { return JSON.parse(new TextDecoder().decode(bytes)) as T; } catch { return null; }
}

export class RdpServerHandler {
  constructor(private readonly ctx: RdpServerContext) {}

  register(socket: TcpSocket): void {
    let stage: 'negotiating' | 'tls' | 'credssp' | 'desktop' = 'negotiating';
    let tls: TlsServerSession | null = null;
    let clientSeq = 0;
    let serverSeq = 0;
    let boundSessionId: number | null = null;
    let boundUserName: string | null = null;
    let turn: Promise<void> = Promise.resolve();
    let turnInFlight = false;
    let closeAfterTurn = false;
    const inbox = new RecordInbox();

    const seal = (payload: Uint8Array): void => {
      const { records, nextSeq } = encryptApplicationData(tls!.serverTraffic(), serverSeq, payload);
      serverSeq = nextSeq;
      socket.send(encodeRecords(records));
    };

    let ended = false;
    const connectionEnded = (): void => {
      if (ended) return;
      ended = true;
      if (boundSessionId === null || boundUserName === null) return;
      if (this.ctx.sessions.disconnect(boundSessionId)) this.ctx.reportDisconnect?.(boundUserName);
    };
    const hangUp = (): void => {
      connectionEnded();
      socket.close();
    };
    socket.onEnd(connectionEnded);
    socket.onClose(connectionEnded);

    const unsubscribe = socket.onData((data) => {
      if (stage === 'negotiating') {
        const decoded = decodeTpkt(toBytes(data));
        if (!decoded || !decodeX224ConnectionRequest(decoded.payload)) return;
        socket.send(encodeTpkt(encodeX224ConnectionConfirm(PROTOCOL_HYBRID)));
        stage = 'tls';
        tls = new TlsServerSession(this.ctx.tlsConfig);
        return;
      }

      const records = inbox.push(data);
      if (records.length === 0) return;

      if (stage === 'tls') {
        const reply = tls!.handle(records);
        if (reply && reply.length > 0) socket.send(encodeRecords(reply));
        if (tls!.result === 'accept') stage = 'credssp';
        return;
      }

      const { plaintext, nextSeq } = decryptApplicationData(tls!.clientTraffic(), clientSeq, records);
      clientSeq = nextSeq;

      if (stage === 'credssp') {
        const req = decodeCredSspRequest(plaintext);
        if (!req) return;
        const clientAddress = socket.remoteIp ?? '0.0.0.0';
        const failure = verifyCredSsp(this.ctx.auth, req);
        if (failure !== null) {
          this.ctx.reportLogon?.(req.username, false, clientAddress, failure);
          seal(encodeCredSspResponse(false, undefined, failure));
          unsubscribe();
          socket.close();
          return;
        }
        const result = this.ctx.sessions.create(req.username, clientAddress);
        boundSessionId = result.sessionId;
        boundUserName = req.username;
        this.ctx.sessions.bindTransport(result.sessionId, () => {
          if (turnInFlight) closeAfterTurn = true;
          else hangUp();
        });
        if (result.reconnected) this.ctx.reportReconnect?.(req.username);
        else this.ctx.reportLogon?.(req.username, true, clientAddress);
        seal(encodeCredSspResponse(true, result.sessionId));
        stage = 'desktop';
        return;
      }

      const request = decodePdu<DesktopRequest>(plaintext);
      if (request === null || boundSessionId === null || boundUserName === null) return;
      const sessionId = boundSessionId;
      const userName = boundUserName;
      turn = turn.then(async () => {
        const desktop = this.ctx.desktopOf?.(sessionId, userName) ?? null;
        if (desktop === null) {
          seal(encodePdu({ kind: 'screen', output: '', prompt: '', cleared: false, pending: null, closed: true }));
          hangUp();
          return;
        }
        this.ctx.sessions.touch(sessionId);
        turnInFlight = true;
        let screen: RdpDesktopScreen;
        try {
          screen = request.kind === 'desktop-open' ? await desktop.open()
            : request.kind === 'type' ? await desktop.type(request.line) : await desktop.answer(request.value);
        } finally {
          turnInFlight = false;
        }
        if (socket.state !== 'established') {
          connectionEnded();
          return;
        }
        const closed = screen.closed || closeAfterTurn;
        seal(encodePdu({ kind: 'screen', ...screen, closed }));
        if (closed) hangUp();
      });
    });
  }
}

export interface RdpDialResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly failure?: WindowsLogonFailureCause;
  readonly sessionId?: number;
}

export type RdpConnection =
  | { readonly ok: true; readonly sessionId: number; readonly desktop: RdpRemoteDesktop }
  | { readonly ok: false; readonly stage: 'transport' | 'negotiation' | 'tls' | 'credssp'; readonly failure?: WindowsLogonFailureCause };

export class RdpRemoteDesktop {
  private readonly inbox = new RecordInbox();
  private waiting: { resolve(screen: RdpDesktopScreen): void; reject(error: Error): void } | null = null;
  private tail: Promise<unknown> = Promise.resolve();
  private currentPrompt = '';

  constructor(
    private readonly socket: TcpSocket,
    private readonly tls: TlsClientSession,
    private clientSeq: number,
    private serverSeq: number,
  ) {
    socket.onData((data) => {
      const records = this.inbox.push(data);
      if (records.length === 0) return;
      const { plaintext, nextSeq } = decryptApplicationData(this.tls.serverTraffic(), this.serverSeq, records);
      this.serverSeq = nextSeq;
      const screen = decodePdu<RdpDesktopScreen & { kind: string }>(plaintext);
      const pending = this.waiting;
      this.waiting = null;
      if (screen !== null && screen.kind === 'screen') pending?.resolve(screen);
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

  private request(pdu: DesktopRequest): Promise<RdpDesktopScreen> {
    const exchange = this.tail.then(() => new Promise<RdpDesktopScreen>((resolve, reject) => {
      if (!this.isOpen) {
        reject(new Error('connection lost'));
        return;
      }
      this.waiting = { resolve, reject };
      const { records, nextSeq } = encryptApplicationData(this.tls.clientTraffic(), this.clientSeq, encodePdu(pdu));
      this.clientSeq = nextSeq;
      this.socket.send(encodeRecords(records));
    })).then((screen) => {
      if (screen.prompt !== '') this.currentPrompt = screen.prompt;
      return screen;
    });
    this.tail = exchange.catch(() => undefined);
    return exchange;
  }
}

export function connectRdp(
  tcpStack: TcpStack, targetIp: string, port: number, username: string, password: string, tlsConfig: TlsClientConfig,
): RdpConnection {
  const socket = tcpStack.connect(targetIp, port);
  if (!socket || socket.state !== 'established') return { ok: false, stage: 'transport' };

  let cc: { selectedProtocol: number } | null = null;
  const unsubNeg = socket.onData((data) => {
    const decoded = decodeTpkt(toBytes(data));
    if (decoded) cc = decodeX224ConnectionConfirm(decoded.payload);
  });
  socket.send(encodeTpkt(encodeX224ConnectionRequest()));
  unsubNeg();
  if (!cc) {
    socket.close();
    return { ok: false, stage: 'negotiation' };
  }

  const tls = new TlsClientSession(tlsConfig);
  const handshakeInbox = new RecordInbox();
  const unsubTls = socket.onData((data) => {
    if (tls.result !== null) return;
    const incoming = handshakeInbox.push(data);
    if (incoming.length === 0) return;
    const nextFlight = tls.handle(incoming);
    if (nextFlight && nextFlight.length > 0) socket.send(encodeRecords(nextFlight));
  });
  socket.send(encodeRecords(tls.start()));
  unsubTls();
  if (tls.result !== 'success') {
    socket.close();
    return { ok: false, stage: 'tls' };
  }

  const { records, nextSeq: clientSeq } = encryptApplicationData(tls.clientTraffic(), 0, encodeCredSspRequest(username, password));
  const credSspInbox = new RecordInbox();
  let responseRecords: TlsRecord[] = [];
  const unsubCredSsp = socket.onData((data) => { responseRecords = [...responseRecords, ...credSspInbox.push(data)]; });
  socket.send(encodeRecords(records));
  unsubCredSsp();
  if (responseRecords.length === 0) return { ok: false, stage: 'credssp' };

  const { plaintext, nextSeq: serverSeq } = decryptApplicationData(tls.serverTraffic(), 0, responseRecords);
  const resp = decodeCredSspResponse(plaintext);
  if (!resp || !resp.ok || resp.sessionId === undefined) {
    return { ok: false, stage: 'credssp', ...(resp?.failure === undefined ? {} : { failure: resp.failure }) };
  }
  return { ok: true, sessionId: resp.sessionId, desktop: new RdpRemoteDesktop(socket, tls, clientSeq, serverSeq) };
}

export function dialRdp(
  tcpStack: TcpStack, targetIp: string, username: string, password: string, tlsConfig: TlsClientConfig,
): RdpDialResult {
  const connection = connectRdp(tcpStack, targetIp, RDP_PORT, username, password, tlsConfig);
  if (!('stage' in connection)) return { ok: true, sessionId: connection.sessionId };
  switch (connection.stage) {
    case 'transport': return { ok: false, error: `RDP: could not connect to ${targetIp}:${RDP_PORT}` };
    case 'negotiation': return { ok: false, error: 'RDP Negotiation Failure' };
    case 'tls': return { ok: false, error: `TLS handshake with ${targetIp} port ${RDP_PORT} failed` };
    case 'credssp': return { ok: false, error: 'Logon failure: unknown user name or bad password.', ...(connection.failure === undefined ? {} : { failure: connection.failure }) };
  }
}
