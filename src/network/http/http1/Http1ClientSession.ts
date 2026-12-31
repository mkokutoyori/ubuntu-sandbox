import type { TcpStack, TcpSocket } from '@/network/tcp/TcpStack';
import { whileUnacknowledged } from '@/network/tcp/OutstandingData';
import type { TcpCloseReason } from '@/network/tcp/types';
import type { HttpMessage } from '../semantics/types';
import { encodeRequest, parseResponse, type Http1EncodeOptions } from './Http1Wire';
import type { IEventBus } from '@/events/EventBus';
import { randomRequestId } from '../events';

export interface Http1SendResult {
  ok: boolean;
  error?: string;
  failure?: 'refused' | 'timeout' | 'unreachable' | 'prohibited' | 'response-timeout' | 'reset';
  elapsedMs?: number;
  response?: HttpMessage;
}

export interface Http1ResponseWait {
  readonly timeoutMs: number;
}

/**
 * RFC 9112 §9.3 — HTTP/1.1 connections are persistent by default: a single
 * TCP connection is reused across `send()` calls until either side sends
 * `Connection: close` (or the caller calls `close()`).
 */
export class Http1ClientSession {
  private socket: TcpSocket | null = null;

  constructor(
    private readonly tcpStack: TcpStack,
    private readonly targetIp: string,
    private readonly port = 80,
    private readonly eventBus?: IEventBus,
  ) {}

  adopt(socket: TcpSocket): void {
    this.socket = socket;
  }

  private connectIfNeeded(): TcpSocket | null {
    if (this.socket && this.socket.state === 'established') return this.socket;
    const opened = this.tcpStack.open(this.targetIp, this.port);
    if (opened.socket === null || opened.socket.state !== 'established') {
      this.connectFailure = opened.outcome === 'open' ? 'refused' : opened.outcome === 'host-unreachable' ? 'unreachable' : opened.outcome;
      return null;
    }
    this.socket = opened.socket;
    return opened.socket;
  }

  private connectFailure: NonNullable<Http1SendResult['failure']> = 'refused';

  private noAnswer(closedBy: TcpCloseReason | null, fail: (error: string) => Http1SendResult): Http1SendResult {
    return closedBy === 'rst' ? { ...fail('Connection reset by peer'), failure: 'reset' } : fail('Empty reply from server');
  }

  private connectError(): string {
    const reason = { refused: 'Connection refused', timeout: 'Connection timed out', unreachable: 'No route to host', prohibited: 'Connection refused' }[this.connectFailure];
    return `Failed to connect to ${this.targetIp} port ${this.port}: ${reason}`;
  }

  send(request: HttpMessage, opts?: Http1EncodeOptions): Http1SendResult {
    const requestId = randomRequestId();
    const method = request.method ?? 'GET';
    const target = request.target ?? '';
    this.eventBus?.publish({ topic: 'http.request.started', payload: { requestId, method, target } });

    const fail = (error: string): Http1SendResult => {
      this.eventBus?.publish({ topic: 'http.request.failed', payload: { requestId, method, target, error } });
      return { ok: false, error };
    };

    const socket = this.connectIfNeeded();
    if (!socket) return { ...fail(this.connectError()), failure: this.connectFailure };

    let raw: string | null = null;
    let closedBy: TcpCloseReason | null = null;
    const unsubscribe = socket.onData((data) => { raw = String(data); });
    const stopClose = socket.onClose((reason) => { closedBy = reason; });
    socket.write(encodeRequest(request, opts));
    unsubscribe();
    stopClose();

    if (raw === null) return this.noAnswer(closedBy, fail);
    const parsed = parseResponse(raw, { suppressBody: request.method === 'HEAD' });
    if (parsed.ok === false) return fail(parsed.reason);

    if (parsed.message.headers.get('Connection')?.toLowerCase() === 'close') {
      this.socket = null;
    }
    this.eventBus?.publish({ topic: 'http.request.completed', payload: { requestId, method, target, statusCode: parsed.message.statusCode ?? 0 } });
    return { ok: true, response: parsed.message };
  }

  /**
   * La même requête, mais en laissant au serveur le droit de RÉFLÉCHIR.
   *
   * `send()` ci-dessus écrit puis se désabonne dans la foulée : il tient
   * pour acquis que la réponse arrive pendant `socket.write()`, ce qui
   * est vrai tant que le gestionnaire du serveur est synchrone — c'est le
   * cas de nginx, d'Apache et d'IIS. Le serveur web d'IOS, lui, peut
   * devoir authentifier par AAA/TACACS+, c'est-à-dire faire un aller-
   * retour TCP avant de pouvoir répondre. Avec le contrat synchrone,
   * cette réponse-là arrivait APRÈS le désabonnement et le client
   * concluait « Empty reply from server » : la fonction paraissait
   * cassée alors que le serveur avait répondu.
   *
   * L'attente est bornée par un nombre de tours de micro-tâches plutôt
   * que par une horloge, et c'est délibéré : dans ce simulateur la
   * livraison des trames est synchrone, donc une chaîne de promesses ne
   * dépend que du nombre de `then` qu'elle traverse, jamais du temps qui
   * passe. Un délai en millisecondes ne se déclencherait pas du tout
   * sous une horloge virtuelle qu'aucun test n'avance.
   */
  async sendAsync(request: HttpMessage, opts?: Http1EncodeOptions, wait?: Http1ResponseWait): Promise<Http1SendResult> {
    const requestId = randomRequestId();
    const method = request.method ?? 'GET';
    const target = request.target ?? '';
    this.eventBus?.publish({ topic: 'http.request.started', payload: { requestId, method, target } });

    const fail = (error: string): Http1SendResult => {
      this.eventBus?.publish({ topic: 'http.request.failed', payload: { requestId, method, target, error } });
      return { ok: false, error };
    };

    const socket = this.connectIfNeeded();
    if (!socket) return { ...fail(this.connectError()), failure: this.connectFailure };

    let raw: string | null = null;
    let closedBy: TcpCloseReason | null = null;
    let wake = (): void => undefined;
    const unsubscribe = socket.onData((data) => { raw = String(data); wake(); });
    const stopEnd = socket.onEnd(() => { closedBy ??= 'fin'; wake(); });
    const stopClose = socket.onClose((reason) => { closedBy ??= reason; wake(); });
    const stopListening = (): void => { unsubscribe(); stopEnd(); stopClose(); };
    const settled = (): boolean => raw !== null || closedBy !== null;
    socket.write(encodeRequest(request, opts));
    for (let tour = 0; !settled() && tour < MICROTASK_BUDGET; tour++) {
      await Promise.resolve();
    }
    if (wait === undefined) await whileUnacknowledged(socket, this.tcpStack.clock(), settled);
    let waitedMs = 0;
    if (!settled() && wait !== undefined) {
      const clock = this.tcpStack.clock();
      const startedAt = clock.now();
      await new Promise<void>((resolve) => {
        const timer = clock.setTimeout(resolve, wait.timeoutMs);
        wake = () => { clock.clear(timer); resolve(); };
      });
      waitedMs = Math.round(clock.now() - startedAt);
      if (!settled()) {
        stopListening();
        return { ...fail('Operation timed out'), failure: 'response-timeout', elapsedMs: waitedMs };
      }
    }
    stopListening();

    if (raw === null) return this.noAnswer(closedBy, fail);
    const parsed = parseResponse(raw, { suppressBody: request.method === 'HEAD' });
    if (parsed.ok === false) return fail(parsed.reason);

    if (parsed.message.headers.get('Connection')?.toLowerCase() === 'close') {
      this.socket = null;
    }
    this.eventBus?.publish({ topic: 'http.request.completed', payload: { requestId, method, target, statusCode: parsed.message.statusCode ?? 0 } });
    return { ok: true, response: parsed.message };
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
  }
}

/**
 * Assez de tours pour la plus longue chaîne qu'un serveur d'ici puisse
 * traverser (authentification AAA, exécution d'une commande, rendu), et
 * assez peu pour qu'un serveur muet rende la main tout de suite.
 */
const MICROTASK_BUDGET = 64;
