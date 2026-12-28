/**
 * PRD-HTTP.md §2.1.K — server side of the HTTPS adapter: accepts TCP
 * connections on 443 (default), drives `TlsServerSession` (`PRD-TLS.md`)
 * record-by-record over the wire, then — once the handshake completes —
 * decrypts/parses HTTP/1.1 requests and encrypts/writes back responses,
 * mirroring `Http1ServerSession.ts`'s per-connection request loop.
 */
import type { TcpStack, TcpSocket, TcpListener } from '@/network/tcp/TcpStack';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import { createResponse, type HttpMessage } from '../semantics/types';
import type { Http1RequestHandler, Http1Peer } from '../http1/Http1ServerSession';
import { Http2Connection, type Http2ConnectionOptions, type Http2Transport } from '../http2/Http2Connection';
import { http2RequestHandler } from '../http2/Http2ServerSession';
import type { ConnectionQuota } from '@/network/tcp/ConnectionQuota';
import { parseRequest, encodeResponse, HttpRequestAssembler } from '../http1/Http1Wire';
import { TlsServerSession, type TlsServerConfig } from '@/network/tls/TlsServerSession';
import { TlsServerChannel } from '@/network/tls/TlsServerChannel';
import type { ClientCertPolicy } from '@/network/tls/clientAuthPolicy';
import type { IEventBus } from '@/events/EventBus';
import { randomRequestId } from '../events';
import { bytesToBinaryString, binaryStringToBytes } from '@/crypto/encoding';


export interface PathTransportRequirement {
  readonly clientCertPolicy?: ClientCertPolicy;
  readonly cipherList?: string;
}

export interface HttpsHttp2Support {
  readonly only: boolean;
  readonly connection?: Http2ConnectionOptions;
}

export interface HttpsByteStream {
  write(bytes: Uint8Array): void;
  close(): void;
  onClose(handler: () => void): void;
}

export type HttpsTakeover = (request: HttpMessage, peer: Http1Peer, stream: HttpsByteStream) => ((bytes: Uint8Array) => void) | null;

export type HttpsServerConfig = Omit<TlsServerConfig, 'alpnProtocols'> & {
  readonly requirePathTransport?: (request: HttpMessage) => PathTransportRequirement | null;
  readonly alpnProtocols?: readonly string[];
  readonly http2?: HttpsHttp2Support;
  readonly quota?: ConnectionQuota;
  readonly silentRejection?: boolean;
  readonly takeover?: HttpsTakeover;
  readonly onConnection?: (peer: Http1Peer) => void;
  /** RFC 6797 — if set, every response carries `Strict-Transport-Security: max-age=<n>`. */
  readonly hstsMaxAgeSeconds?: number;
  readonly hstsIncludeSubDomains?: boolean;
};

export class HttpsServerSession {
  private listener: TcpListener | null = null;
  private listenAddress = '0.0.0.0';

  constructor(
    private readonly tcpStack: TcpStack,
    private readonly port: number,
    private readonly tlsConfigSource: HttpsServerConfig | ((localAddress?: string) => HttpsServerConfig),
    private readonly handler: Http1RequestHandler,
    private readonly eventBus?: IEventBus,
  ) {}

  /**
   * `identity` is the same one `Http1ServerSession.start` takes: the
   * listener sink (`ListenerSocketSink`) is what names the process in
   * `ss -ltnp`/`netstat`, and without it a TLS port would appear with no
   * owner while the cleartext port next to it has one — the two views of
   * the same machine disagreeing about the same server.
   */
  start(identity?: ListenerIdentity, backlog?: number, address = '0.0.0.0'): void {
    this.listenAddress = address;
    this.listener = this.tcpStack.listen(this.port, {
      onAccept: (socket) => this.admit(socket),
      identity,
      backlog,
    }, address);
  }

  stop(): void {
    if (!this.listener) return;
    this.tcpStack.closeListener(this.port, this.listenAddress);
    this.listener = null;
  }

  private tlsConfig(localAddress?: string): HttpsServerConfig {
    return typeof this.tlsConfigSource === 'function' ? this.tlsConfigSource(localAddress) : this.tlsConfigSource;
  }

  private applyHsts(response: HttpMessage): void {
    const config = this.tlsConfig();
    if (config.hstsMaxAgeSeconds === undefined) return;
    const suffix = config.hstsIncludeSubDomains ? '; includeSubDomains' : '';
    response.headers.set('Strict-Transport-Security', `max-age=${config.hstsMaxAgeSeconds}${suffix}`);
  }

  adopt(socket: TcpSocket): void {
    this.admit(socket);
  }

  private admit(socket: TcpSocket): void {
    const quota = this.tlsConfig().quota;
    if (quota === undefined) this.handleConnection(socket);
    else quota.admit(socket, () => this.handleConnection(socket));
  }

  private defaultAlpn(config: HttpsServerConfig): readonly string[] {
    if (config.http2 === undefined) return ['http/1.1'];
    return config.http2.only ? ['h2'] : ['h2', 'http/1.1'];
  }

  private handleConnection(socket: TcpSocket): void {
    const config = this.tlsConfig(socket.localIp);
    const alpnProtocols = config.alpnProtocols ?? this.defaultAlpn(config);
    const http2: HttpsHttp2Support | undefined = config.http2 ?? (alpnProtocols.includes('h2') ? { only: false } : undefined);
    const tls = new TlsServerSession({ ...config, alpnProtocols });
    let deliverHttp2: ((data: unknown) => void) | null = null;
    let deliverRaw: ((bytes: Uint8Array) => void) | null = null;
    const peerOf = (): Http1Peer => ({
      ip: socket.remoteIp, port: socket.remotePort, localIp: socket.localIp,
      tls: {
        protocolVersion: tls.negotiatedVersion, cipherSuite: tls.negotiatedCipherSuite,
        clientCertificate: tls.peerCertificate, clientCertificateChain: tls.peerCertificateChain,
        serverName: tls.negotiatedServerName, sessionReused: tls.sessionReused, clientVerified: tls.peerVerified,
        clientVerifyReason: tls.peerVerificationReason,
      },
    });
    const startHttp2 = (http2: HttpsHttp2Support): void => {
      const transport: Http2Transport = {
        write: (data) => channel.write(binaryStringToBytes(data)),
        onData: (handler) => { deliverHttp2 = handler; },
        close: () => socket.close(),
      };
      const respondWithHsts: Http1RequestHandler = (request, peer) => {
        const produced = this.handler(request, peer);
        const finish = (response: HttpMessage): HttpMessage => { this.applyHsts(response); return response; };
        return produced instanceof Promise ? produced.then(finish) : finish(produced);
      };
      new Http2Connection(transport, 'server', http2RequestHandler(respondWithHsts, peerOf), this.eventBus, http2.connection);
    };
    /*
     * File des réponses de CETTE connexion. Un gestionnaire asynchrone ne
     * doit pas pouvoir doubler le précédent : `serverSeq` est le compteur
     * de séquence des enregistrements TLS, et deux réponses chiffrées
     * dans le désordre seraient rejetées par le pair — la protection est
     * authentifiée, donc l'ordre en fait partie.
     *
     * `pending` reste NUL tant que rien n'attend, et une réponse
     * synchrone part alors immédiatement : la faire passer par une
     * micro-tâche « pour l'uniformité » briserait tous les clients
     * synchrones de ce moteur, qui lisent la réponse pendant leur propre
     * `socket.write()` — mesuré, six cas de `https.test.ts` et
     * `iis-https-binding.test.ts` sont tombés sur cette seule nuance.
     */
    let pending: Promise<void> | null = null;
    const enqueue = (travail: () => void | Promise<void>): void => {
      const suite = pending === null ? travail() : pending.then(travail);
      if (!(suite instanceof Promise)) return;
      // Seule la QUEUE de la file a le droit de la vider : sans ce
      // contrôle, une réponse qui se termine effacerait la référence
      // d'une réponse arrivée entre-temps, et la suivante partirait sans
      // attendre son tour.
      const maillon: Promise<void> = suite.then(() => {
        if (pending === maillon) pending = null;
      });
      pending = maillon;
    };

    const assembler = new HttpRequestAssembler();
    let deferred: ReturnType<typeof parseRequest> | null = null;
    let unsubscribe: () => void = () => undefined;

    const emit = (response: HttpMessage, shouldClose: boolean, withoutBody = false): void => {
      this.applyHsts(response);
      const chunked = response.headers.get('Transfer-Encoding')?.toLowerCase() === 'chunked';
      const responseBytes = binaryStringToBytes(encodeResponse(response, { chunked, withoutBody }));
      channel.write(responseBytes);
      if (shouldClose) {
        unsubscribe();
        socket.close();
      }
    };

    const takenOver = (request: HttpMessage): boolean => {
      deliverRaw = config.takeover?.(request, peerOf(), {
        write: (bytes) => channel.write(bytes),
        close: () => channel.shutdown(),
        onClose: (handler) => { socket.onClose(() => handler()); socket.onEnd(() => handler()); },
      }) ?? null;
      return deliverRaw !== null;
    };

    const runRequest = (parsed: ReturnType<typeof parseRequest>): void => {
      if (parsed.ok && takenOver(parsed.message)) return;
      const requestId = randomRequestId();
      if (parsed.ok === false) {
        this.eventBus?.publish({ topic: 'http.request.started', payload: { requestId, method: 'GET', target: '' } });
        this.eventBus?.publish({ topic: 'http.request.failed', payload: { requestId, method: 'GET', target: '', error: parsed.reason } });
        const response = createResponse(400, 'Bad Request');
        response.headers.set('Connection', 'close');
        // Une réponse d'erreur passe par la MÊME file que les autres,
        // sans quoi elle doublerait une réponse encore en attente et
        // les deux chiffrements se disputeraient le compteur de séquence.
        enqueue(() => emit(response, true));
        return;
      }

      const method = parsed.message.method ?? 'GET';
      const target = parsed.message.target ?? '';
      this.eventBus?.publish({ topic: 'http.request.started', payload: { requestId, method, target } });
      const produced = this.handler(parsed.message, peerOf());
      /*
       * Un gestionnaire asynchrone ne doit pas pouvoir doubler le
       * précédent : `serverSeq` est le compteur de séquence des
       * enregistrements TLS, et deux réponses chiffrées dans le
       * désordre seraient rejetées par le pair — la protection est
       * authentifiée, donc l'ordre en fait partie. La file par connexion
       * est ce qui garantit qu'une réponse lente ne décale pas la suite.
       */
      const settle = (response: HttpMessage): void => {
        this.eventBus?.publish({ topic: 'http.request.completed', payload: { requestId, method, target, statusCode: response.statusCode ?? 0 } });
        const shouldClose =
          parsed.message.headers.get('Connection')?.toLowerCase() === 'close' ||
          response.headers.get('Connection')?.toLowerCase() === 'close';
        emit(response, shouldClose, method === 'HEAD');
      };
      if (produced instanceof Promise) enqueue(() => produced.then(settle));
      else enqueue(() => { settle(produced); });
    };

    const handleBytes = (requestBytes: Uint8Array, early: boolean): void => {
        const completeRequest = assembler.push(bytesToBinaryString(requestBytes));
        if (completeRequest === null) return;
        const parsed = parseRequest(completeRequest);
        if (early && parsed.ok) parsed.message.headers.set('Early-Data', '1');
        const gate = this.tlsConfig().requirePathTransport;
        const need = parsed.ok && gate !== undefined ? gate(parsed.message) : null;
        if (need !== null) {
          const policy = need.clientCertPolicy;
          const presented = tls.peerCertificate !== null;
          const certificateMet = policy === undefined || (presented ? tls.peerVerified || policy !== 'strict' : false);
          const suiteMet = need.cipherList === undefined || tls.suiteAllowedBy(need.cipherList);
          if (!certificateMet || !suiteMet) {
            const options = {
              ...(policy !== undefined && !presented ? { requestClientCertificate: true, clientCertPolicy: policy } : {}),
              ...(!suiteMet ? { cipherList: need.cipherList } : {}),
            };
            const renegotiable = (policy === undefined || !presented) && tls.canRenegotiate(options);
            if (renegotiable && channel.requestRenegotiation(options)) {
              deferred = parsed;
              return;
            }
            if (!suiteMet || policy === 'strict' || presented) {
              const refusal = createResponse(403, 'Forbidden');
              refusal.headers.set('Connection', 'close');
              enqueue(() => emit(refusal, true));
              return;
            }
          }
        }
        runRequest(parsed);
    };

    const channel: TlsServerChannel = new TlsServerChannel(socket, tls, {
      silentRejection: config.silentRejection === true,
      onHandshakeRejected: () => { if (config.silentRejection === true) socket.close(); },
      onHandshakeComplete: () => {
        config.onConnection?.(peerOf());
        if (http2 === undefined) return;
        if (tls.negotiatedAlpnProtocol === 'h2') startHttp2(http2);
        else if (http2.only) socket.close();
      },
      onRenegotiated: () => {
        const waiting = deferred;
        deferred = null;
        if (waiting !== null) runRequest(waiting);
      },
      onEarlyData: (requestBytes) => handleBytes(requestBytes, true),
      onData: (requestBytes) => {
        if (deliverRaw !== null) deliverRaw(requestBytes);
        else if (deliverHttp2 !== null) deliverHttp2(bytesToBinaryString(requestBytes));
        else handleBytes(requestBytes, false);
      },
    });
    unsubscribe = () => channel.detachOnly();
  }
}
