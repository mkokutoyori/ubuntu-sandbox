import { fileTextOfWireString } from '@/crypto/encoding';
import type { TcpStack, TcpSocket, TcpListener } from '@/network/tcp/TcpStack';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import { type IScheduler, type TimerHandle, getDefaultScheduler } from '@/events/Scheduler';
import { SmtpServerSession, type SmtpServerConfig } from './SmtpServerSession';
import { decodeCommand, encodeReply, reply, replyEnhanced, ENHANCED } from './replies';
import { DEFAULT_PROTOCOL_LIMITS, exceedsCommandLineLimit, type SmtpProtocolLimits } from './limits';
import { type TlsServerConfig, TlsServerSession, stepHandshake, encryptText, decryptText } from './starttls';
import type { SmtpSessionAbort } from './events';
import type { SmtpReply } from './types';

const ANY_IPV4 = '0.0.0.0';

export const SMTP_PORT = 25;
export const SMTP_SUBMISSION_PORT = 587;
export const SMTP_SUBMISSION_TLS_PORT = 465;

type ControlWireState = 'plaintext' | 'tls-handshake' | 'tls-established';

export type SmtpAcceptedMessage = NonNullable<SmtpServerSession['lastDelivered']>;

export interface SmtpServerOptions {
  readonly limits?: SmtpProtocolLimits;
  readonly scheduler?: IScheduler;
  readonly tls?: TlsServerConfig | (() => TlsServerConfig);
  /** RFC 8314 — smtps (port 465): the connection is TLS from the very first byte, no STARTTLS negotiation. */
  readonly implicitTls?: boolean;
  /** Called once a message has been fully accepted (DATA terminated with a 2xx), so a consumer can perform real local delivery/relay — the engine itself never writes to a mailbox (§ FTP/HTTP-style separation of protocol from LDA, docs/PRD-Exchange.md § 3). */
  readonly onMessageAccepted?: (delivered: SmtpAcceptedMessage) => void;
  /** Receive Connector source-IP restriction (docs/PRD-Exchange.md §4.4) — a connection from an IP this predicate rejects is closed before any protocol interaction, never gets a banner. */
  readonly remoteIpAllowed?: (ip: string) => boolean;
  /** Transport Rule categorizer stage (docs/PRD-Exchange.md §2.1 P6) — runs before the final DATA reply is written, so a policy rejection replaces the accept reply with a real `550`, never a silent post-accept drop. */
  readonly beforeMessageAccepted?: (delivered: SmtpAcceptedMessage) => { reject?: string } | undefined;
}

const END_OF_DATA = /(?:^|\r\n)\.\r\n/;
const END_OF_DATA_WITH_BARE_LINE_FEEDS = /(?:^|\r?\n)\.\r?\n/;

function endOfData(received: string, bareLineFeeds: boolean): number | null {
  const found = (bareLineFeeds ? END_OF_DATA_WITH_BARE_LINE_FEEDS : END_OF_DATA).exec(received);
  return found === null ? null : found.index + found[0].length;
}

export class SmtpServer {
  private listeners: readonly TcpListener[] = [];
  private readonly limits: SmtpProtocolLimits;
  private readonly scheduler: IScheduler;
  private readonly tlsSource?: TlsServerConfig | (() => TlsServerConfig);
  private resolvedTls?: TlsServerConfig;
  private readonly implicitTls: boolean;
  private readonly onMessageAccepted?: (delivered: SmtpAcceptedMessage) => void;
  private readonly remoteIpAllowed?: (ip: string) => boolean;
  private readonly beforeMessageAccepted?: (delivered: SmtpAcceptedMessage) => { reject?: string } | undefined;

  private serverTlsConfig(): TlsServerConfig {
    if (this.resolvedTls === undefined) {
      this.resolvedTls = typeof this.tlsSource === 'function' ? this.tlsSource() : this.tlsSource!;
    }
    return this.resolvedTls;
  }

  constructor(
    private readonly tcpStack: TcpStack,
    private readonly config: SmtpServerConfig,
    private readonly port: number = SMTP_PORT,
    opts: SmtpServerOptions = {},
  ) {
    this.limits = opts.limits ?? DEFAULT_PROTOCOL_LIMITS;
    this.scheduler = opts.scheduler ?? getDefaultScheduler();
    this.tlsSource = opts.tls;
    this.implicitTls = opts.implicitTls ?? false;
    this.onMessageAccepted = opts.onMessageAccepted;
    this.remoteIpAllowed = opts.remoteIpAllowed;
    this.beforeMessageAccepted = opts.beforeMessageAccepted;
  }

  start(identity?: ListenerIdentity, backlog?: number, addresses: readonly string[] = [ANY_IPV4]): void {
    if (this.listeners.length > 0) return;
    this.listeners = addresses.map((address) => this.tcpStack.listen(this.port, { onAccept: (socket) => this.handleConnection(socket), identity, backlog }, address));
  }

  stop(): void {
    for (const { localIp } of this.listeners) this.tcpStack.closeListener(this.port, localIp);
    this.listeners = [];
  }

  private handleConnection(socket: TcpSocket): void {
    if (this.remoteIpAllowed && !this.remoteIpAllowed(socket.remoteIp)) {
      socket.close();
      return;
    }
    const sessionConfig: SmtpServerConfig = {
      ...this.config,
      tlsSupported: this.config.tlsSupported ?? this.tlsSource !== undefined,
      submissionMode: this.config.submissionMode ?? this.port === SMTP_SUBMISSION_PORT,
    };
    const session = new SmtpServerSession(sessionConfig, socket.remoteIp);
    this.config.eventBus?.publish({ topic: 'smtp.session.opened', payload: { connectionId: session.connectionId, remoteIp: session.getRemoteIp(), syslogName: this.config.syslogName } });
    let awaitingDataBody = false;
    let input = '';
    let finished = false;
    const finish = (reason?: SmtpSessionAbort['reason']): void => {
      if (finished) return;
      finished = true;
      this.config.eventBus?.publish({
        topic: 'smtp.session.closed',
        payload: {
          connectionId: session.connectionId, remoteIp: session.getRemoteIp(), commandStats: session.commandStats.format(),
          ...(reason === undefined ? {} : { abort: { reason, ...session.abortContext() } }),
        },
      });
    };
    socket.onClose(() => finish('lost connection'));
    let idleTimer: TimerHandle | null = null;
    let unsubscribe: () => void = () => {};

    let wireState: ControlWireState = 'plaintext';
    let tls: TlsServerSession | null = null;
    let clientSeq = 0;
    let serverSeq = 0;

    const writeReply = (r: SmtpReply): void => {
      const text = encodeReply(r);
      if (wireState === 'tls-established' && tls) {
        const { wire, nextSeq } = encryptText(tls.serverTraffic(), serverSeq, text);
        serverSeq = nextSeq;
        socket.write(wire);
      } else {
        socket.write(text);
      }
    };

    const clearIdle = (): void => {
      if (idleTimer !== null) {
        this.scheduler.clear(idleTimer);
        idleTimer = null;
      }
    };
    const armIdle = (): void => {
      clearIdle();
      const timeoutMs = awaitingDataBody ? this.limits.idleTimeoutMs.dataInit : this.limits.idleTimeoutMs.initial;
      idleTimer = this.scheduler.setTimeout(() => {
        writeReply(replyEnhanced(421, ENHANCED.SERVICE_NOT_AVAILABLE, 'Idle timeout; closing connection.'));
        finish('timeout');
        unsubscribe();
        socket.close();
      }, timeoutMs);
    };

    let greetingSent = false;
    const sendGreeting = (): void => {
      if (greetingSent) return;
      greetingSent = true;
      writeReply(session.greeting());
    };

    if (this.implicitTls && this.tlsSource !== undefined) {
      tls = new TlsServerSession(this.serverTlsConfig());
      wireState = 'tls-handshake';
    } else {
      sendGreeting();
    }
    armIdle();

    unsubscribe = socket.onData((data) => {
      clearIdle();

      if (wireState === 'tls-handshake' && tls) {
        const flight = stepHandshake(tls, String(data));
        if (flight) socket.write(flight);
        if (tls.result === 'accept') {
          wireState = 'tls-established';
          session.markTlsActive();
          this.config.eventBus?.publish({
            topic: 'smtp.starttls.established',
            payload: { connectionId: session.connectionId, negotiatedCipherSuite: tls.negotiatedCipherSuite },
          });
          sendGreeting();
        } else if (tls.result === 'reject') {
          unsubscribe();
          socket.close();
          return;
        }
        armIdle();
        return;
      }

      let text: string;
      if (wireState === 'tls-established' && tls) {
        const { text: decrypted, nextSeq } = decryptText(tls.clientTraffic(), clientSeq, String(data));
        clientSeq = nextSeq;
        text = decrypted;
      } else {
        text = String(data);
      }
      receive(text);
    });

    const close = (reason?: SmtpSessionAbort['reason']): void => {
      clearIdle();
      finish(reason);
      unsubscribe();
      socket.close();
    };

    const receiveMessage = (): boolean => {
      const end = endOfData(input, session.acceptsBareLineFeed);
      if (end === null) return false;
      const blob = input.slice(0, end);
      input = input.slice(end);
      awaitingDataBody = false;
      answerMessage(session.handleDataBody(fileTextOfWireString(session.acceptsBareLineFeed ? blob.replace(/\r?\n/g, '\r\n') : blob)));
      return true;
    };

    const answerMessage = (dataReply: SmtpReply): void => {
      const delivered = dataReply.code < 400 ? session.lastDelivered : null;
      const verdict = delivered === null ? undefined : this.beforeMessageAccepted?.(delivered);
      if (verdict?.reject) {
        writeReply(reply(550, verdict.reject));
        return;
      }
      writeReply(dataReply);
      if (delivered !== null) this.onMessageAccepted?.(delivered);
    };

    const receiveChunk = (size: number): boolean => {
      if (input.length < size) return false;
      const chunk = input.slice(0, size);
      input = input.slice(size);
      writeReply(session.handleChunk(fileTextOfWireString(chunk)));
      return true;
    };

    const receiveLine = (isFirst: boolean): boolean => {
      const end = session.acceptsBareLineFeed ? input.indexOf('\n') : input.indexOf('\r\n');
      if (end < 0) return false;
      const line = input.slice(0, end).replace(/\r$/, '');
      input = input.slice(end + (session.acceptsBareLineFeed ? 1 : 2));
      if (session.isAwaitingAuthContinuation()) writeReply(session.handleAuthContinuation(line));
      else if (!isFirst && !session.pipeliningNegotiated()) writeReply(session.pipeliningRefused());
      else if (exceedsCommandLineLimit(line, this.limits)) writeReply(session.lineTooLong());
      else {
        const command = decodeCommand(line);
        for (const answer of command === null ? session.badSyntax() : session.handle(command)) {
          writeReply(answer);
          if (answer.code === 354) awaitingDataBody = true;
        }
      }
      return true;
    };

    const receive = (text: string): void => {
      input += text;
      for (let isFirst = true; session.result !== 'closed'; isFirst = false) {
        const chunkSize = session.awaitedChunk;
        const progressed = awaitingDataBody ? receiveMessage() : chunkSize !== null ? receiveChunk(chunkSize) : receiveLine(isFirst);
        if (!progressed) break;
        if (this.tlsSource !== undefined && session.consumeTlsUpgradeSignal()) {
          tls = new TlsServerSession(this.serverTlsConfig());
          wireState = 'tls-handshake';
          input = '';
          break;
        }
      }
      if (session.result === 'closed') close(session.limitReached ? 'too many errors' : undefined);
      else armIdle();
    };
  }
}
