/**
 * PRD-HTTP.md §2.1.K — HTTPS is HTTP/1.1 (RFC 9112) carried over a real
 * TLS 1.3 handshake (`TlsClientSession`, `PRD-TLS.md`) instead of the
 * plaintext `TcpSocket` that `Http1ClientSession` writes to directly.
 * Drives the handshake record-by-record over the wire (`TlsRecordWire.ts`),
 * then reuses `Http1Wire.ts`'s `encodeRequest`/`parseResponse` for the
 * application data, encrypted via `ApplicationDataCipher.ts`. Mirrors
 * `Http1ClientSession.ts`'s synchronous connect/send/parse shape.
 */
import { simulationNowMs } from '@/network/core/SystemClock';

import type { TcpStack, TcpSocket } from '@/network/tcp/TcpStack';
import type { HttpMessage } from '../semantics/types';
import { encodeRequest, parseResponse, type Http1EncodeOptions } from '../http1/Http1Wire';
import { TlsClientSession, type TlsClientConfig } from '@/network/tls/TlsClientSession';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { runTlsHandshakeOverSocket } from './TlsRecordWire';
import { HandshakeTracer, type TraceEvent } from '@/network/tls/handshakeTrace';
import { tracedSocket } from '@/network/tls/tracedSocket';
import { TlsClientChannel } from '@/network/tls/TlsClientChannel';
import { synchronousDialFailure } from '@/network/tcp/dial';
import { Http2Connection, type Http2Transport } from '../http2/Http2Connection';
import { requestToHttp2, http2ToResponse } from '../http2/Http2Messages';
import { HstsStore } from './HstsStore';
import type { TlsRecord } from '@/network/tls/recordLayer';
import type { HttpsByteStream } from './HttpsServerSession';
import type { IEventBus } from '@/events/EventBus';
import { randomRequestId } from '../events';
import { bytesToBinaryString, binaryStringToBytes } from '@/crypto/encoding';


export interface HttpsSendResult {
  ok: boolean;
  error?: string;
  response?: HttpMessage;
  alpnProtocol?: string | null;
}

export type HttpsClientConfig = Omit<TlsClientConfig, 'alpn' | 'earlyData'> & {
  readonly alpn?: readonly string[];
  readonly earlyData?: boolean | Uint8Array;
  readonly requireAlpn?: string;
  readonly recordsHandshake?: boolean;
};

export type HttpsConnectFailure = 'refused' | 'timeout' | 'unreachable' | 'tls' | 'alpn';

/**
 * RFC 9112 §9.3 — persistent by default, exactly like `Http1ClientSession`;
 * a single TCP connection (and single TLS session atop it) is reused
 * across `send()` calls until either side sends `Connection: close`.
 */
export class HttpsClientSession {
  private socket: TcpSocket | null = null;
  private tls: TlsClientSession | null = null;
  private lastTls: TlsClientSession | null = null;
  private handshakeCompletedMs: number | null = null;
  private resetDuringHandshake = false;
  private channel: TlsClientChannel | null = null;
  private http2: Http2Connection | null = null;
  private failure: HttpsConnectFailure | null = null;
  private recordedHandshake: readonly TraceEvent[] = [];
  readonly hstsStore: HstsStore;

  constructor(
    private readonly tcpStack: TcpStack,
    private readonly targetIp: string,
    private readonly port = 443,
    private readonly tlsConfig: HttpsClientConfig,
    hstsStore?: HstsStore,
    private readonly eventBus?: IEventBus,
  ) {
    this.hstsStore = hstsStore ?? new HstsStore();
  }


  private earlyPending = false;

  adopt(socket: TcpSocket): void {
    this.socket = socket;
    this.tls = null;
  }

  private connectIfNeeded(earlyRequest?: Uint8Array): boolean {
    if (this.socket && this.socket.state === 'established' && this.tls?.result === 'success') return true;

    const adopted = this.socket?.state === 'established' && this.tls === null ? this.socket : null;
    const socket = adopted ?? this.tcpStack.connect(this.targetIp, this.port);
    if (!socket || socket.state !== 'established') {
      this.failure = synchronousDialFailure(this.tcpStack, this.targetIp, socket);
      return false;
    }

    const { earlyData: sendEarly, ...tlsConfig } = this.tlsConfig;
    const tls = new TlsClientSession({
      ...tlsConfig, alpn: tlsConfig.alpn ?? ['http/1.1'],
      ...(sendEarly instanceof Uint8Array ? { earlyData: sendEarly } : sendEarly === true && earlyRequest !== undefined && tlsConfig.resumptionTicket ? { earlyData: earlyRequest } : {}),
    });
    this.lastTls = tls;
    const trailing: TlsRecord[] = [];
    const tracer = this.tlsConfig.recordsHandshake === true ? new HandshakeTracer(tls) : null;
    runTlsHandshakeOverSocket(tracer === null ? socket : tracedSocket(socket, tracer), tls, (records) => { trailing.push(...records); });
    this.recordedHandshake = tracer?.drain() ?? [];
    this.handshakeCompletedMs = simulationNowMs();

    if (tls.result === 'success' && trailing[0]?.contentType === 'alert') tls.refusedByPeer(trailing[0]);
    this.resetDuringHandshake = tls.result === null && socket.closeReason === 'rst';
    if (tls.result !== 'success') {
      this.failure = 'tls';
      socket.close();
      this.socket = null;
      this.tls = null;
      return false;
    }
    if (this.tlsConfig.requireAlpn !== undefined && tls.negotiatedAlpnProtocol !== this.tlsConfig.requireAlpn) {
      this.failure = 'alpn';
      socket.close();
      this.socket = null;
      this.tls = null;
      return false;
    }

    this.failure = null;
    this.socket = socket;
    this.tls = tls;
    this.channel = new TlsClientChannel(socket, tls);
    this.http2 = null;
    if (tls.negotiatedAlpnProtocol === 'h2') {
      const channel = this.channel;
      const transport: Http2Transport = {
        write: (data) => channel.send(binaryStringToBytes(data)),
        onData: (handler) => channel.onPushBytes((bytes) => handler(bytesToBinaryString(bytes))),
        close: () => socket.close(),
      };
      this.http2 = new Http2Connection(transport, 'client', undefined, this.eventBus);
    }
    this.earlyPending = tls.earlyDataAccepted === true;
    if (trailing.length > 0) this.channel.receiveRecords(trailing);
    return true;
  }

  send(request: HttpMessage, opts?: Http1EncodeOptions): HttpsSendResult {
    const requestId = randomRequestId();
    const method = request.method ?? 'GET';
    const target = request.target ?? '';
    this.eventBus?.publish({ topic: 'http.request.started', payload: { requestId, method, target } });

    const fail = (error: string): HttpsSendResult => {
      this.eventBus?.publish({ topic: 'http.request.failed', payload: { requestId, method, target, error } });
      return { ok: false, error };
    };

    const requestBytes = binaryStringToBytes(encodeRequest(request, opts));
    if (!this.connectIfNeeded(requestBytes) || !this.socket || !this.tls) {
      return fail(`TLS handshake with ${this.targetIp} port ${this.port} failed`);
    }
    const tls = this.tls;

    let parsed: ReturnType<typeof parseResponse>;
    if (this.http2 !== null) {
      const answer = this.http2.request(requestToHttp2(request, 'https'), request.body ?? new Uint8Array(0));
      if (answer === null) return fail('Empty reply from server');
      parsed = { ok: true, message: http2ToResponse(answer) };
    } else {
      const answeredEarly = this.earlyPending;
      this.earlyPending = false;
      const plaintext = answeredEarly ? this.channel!.takeBuffered() : this.channel!.exchange(requestBytes);
      if (plaintext.length === 0) return fail('Empty reply from server');
      parsed = parseResponse(bytesToBinaryString(plaintext), { suppressBody: request.method === 'HEAD' });
    }
    if (parsed.ok === false) return fail(parsed.reason);

    const hsts = parsed.message.headers.get('Strict-Transport-Security');
    if (hsts) this.hstsStore.record(this.targetIp, hsts, simulationNowMs());

    if (parsed.message.headers.get('Connection')?.toLowerCase() === 'close') {
      this.socket.close();
      this.socket = null;
      this.tls = null;
    }
    this.eventBus?.publish({ topic: 'http.request.completed', payload: { requestId, method, target, statusCode: parsed.message.statusCode ?? 0 } });
    return { ok: true, response: parsed.message, alpnProtocol: tls.negotiatedAlpnProtocol };
  }

  /**
   * Le pendant chiffré de `Http1ClientSession.sendAsync` : même raison,
   * même borne. Un serveur qui doit authentifier par AAA avant de
   * répondre chiffre sa réponse un tour de micro-tâches plus tard, et le
   * contrat synchrone la manquait — le client rendait alors « wrong
   * version number », c'est-à-dire un diagnostic de TLS pour un problème
   * qui n'en était pas un.
   */
  async sendAsync(request: HttpMessage, opts?: Http1EncodeOptions): Promise<HttpsSendResult> {
    const requestId = randomRequestId();
    const method = request.method ?? 'GET';
    const target = request.target ?? '';
    this.eventBus?.publish({ topic: 'http.request.started', payload: { requestId, method, target } });

    const fail = (error: string): HttpsSendResult => {
      this.eventBus?.publish({ topic: 'http.request.failed', payload: { requestId, method, target, error } });
      return { ok: false, error };
    };

    const requestBytes = binaryStringToBytes(encodeRequest(request, opts));
    if (!this.connectIfNeeded(requestBytes) || !this.socket || !this.tls) {
      return fail(`TLS handshake with ${this.targetIp} port ${this.port} failed`);
    }
    const tls = this.tls;

    let parsed: ReturnType<typeof parseResponse>;
    if (this.http2 !== null) {
      const answer = await this.http2.requestAsync(requestToHttp2(request, 'https'), request.body ?? new Uint8Array(0), TLS_MICROTASK_BUDGET);
      if (answer === null) return fail('Empty reply from server');
      parsed = { ok: true, message: http2ToResponse(answer) };
    } else {
      const answeredEarly = this.earlyPending;
      this.earlyPending = false;
      const plaintext = answeredEarly ? this.channel!.takeBuffered() : await this.channel!.exchangeAsync(requestBytes, TLS_MICROTASK_BUDGET);
      if (plaintext.length === 0) return fail('Empty reply from server');
      parsed = parseResponse(bytesToBinaryString(plaintext), { suppressBody: request.method === 'HEAD' });
    }
    if (parsed.ok === false) return fail(parsed.reason);

    const hsts = parsed.message.headers.get('Strict-Transport-Security');
    if (hsts) this.hstsStore.record(this.targetIp, hsts, simulationNowMs());

    if (parsed.message.headers.get('Connection')?.toLowerCase() === 'close') {
      this.socket.close();
      this.socket = null;
      this.tls = null;
    }
    this.eventBus?.publish({ topic: 'http.request.completed', payload: { requestId, method, target, statusCode: parsed.message.statusCode ?? 0 } });
    return { ok: true, response: parsed.message, alpnProtocol: tls.negotiatedAlpnProtocol };
  }

  connect(): boolean { return this.connectIfNeeded(); }

  takeOver(request: HttpMessage, onBytes: (bytes: Uint8Array) => void): HttpsByteStream | null {
    if (!this.connectIfNeeded() || this.socket === null || this.channel === null || this.http2 !== null) return null;
    const { socket, channel } = this;
    channel.onPushBytes(onBytes);
    channel.send(binaryStringToBytes(encodeRequest(request)));
    return {
      write: (bytes) => channel.send(bytes),
      close: () => channel.shutdown(),
      onClose: (handler) => { socket.onClose(() => handler()); socket.onEnd(() => handler()); },
    };
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
    this.tls = null;
    this.http2 = null;
  }

  get connectFailure(): HttpsConnectFailure | null {
    return this.failure;
  }

  get peerCertificate(): X509Certificate | null {
    return this.tls?.peerCertificate ?? null;
  }

  get connectionIsOpen(): boolean {
    return this.socket !== null && this.socket.state === 'established';
  }

  get handshakeWasReset(): boolean {
    return this.resetDuringHandshake;
  }

  get handshakeCompletedAtMs(): number | null {
    return this.handshakeCompletedMs;
  }

  get handshakeRecord(): readonly TraceEvent[] {
    return this.recordedHandshake;
  }

  get handshake(): TlsClientSession | null {
    return this.lastTls;
  }
}

/** Même budget que le chemin en clair — voir `Http1ClientSession`. */
const TLS_MICROTASK_BUDGET = 64;
