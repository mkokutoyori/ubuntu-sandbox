import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import type { TcpSocket } from '@/network/tcp/TcpStack';
import { HANDSHAKE_MESSAGE, HandshakeTracer } from '@/network/tls/handshakeTrace';
import { PROTOCOL_VERSION_WIRE } from '@/network/tls/legacy/legacyCipherSuites';
import { TlsServerChannel } from '@/network/tls/TlsServerChannel';
import { TlsServerSession, type TlsServerConfig } from '@/network/tls/TlsServerSession';
import { VERIFY_ERROR, verifyErrorText } from '@/network/pki/validation/verificationErrors';
import { HandshakeNarration, type NarrationSettings, type ServerNarration } from './HandshakeNarration';
import { openFailed, printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost, TcpListenerPort } from './OpenSslHost';
import { receivedAlertErrors, sslError } from './OpenSslSClientReport';
import type { AlertDescription } from '@/network/tls/alerts';
import type { ReportingVerifier } from './PeerVerification';
import {
  connectionInformation, connectionSummary, HTTP_REQUEST, serverHandshakeErrors, statisticsLines, statusPage, UNEXPECTED_END, WRONG_VERSION_NUMBER,
  type ServerCounters, type ServerReportSettings, type ServedPeer,
} from './ServerReport';

export type ConnectionMode = 'conversation' | 'status-page' | 'files' | 'raw-files' | 'reversed';

export interface ServingSettings {
  readonly mode: ConnectionMode;
  readonly report: ServerReportSettings;
  readonly argv: readonly string[];
  readonly quiet: boolean;
  readonly silent: boolean;
  readonly brief: boolean;
  readonly convertsLineEnds: boolean;
  readonly ignoresEnd: boolean;
  readonly readsEarlyData: boolean;
  readonly nonBlocking: boolean;
  readonly showsNames: boolean;
  readonly alpn: boolean;
  readonly connections: number | null;
  readonly narration: NarrationSettings | null;
  readonly latest: number;
  readonly cacheSize: number;
  readonly recordMessage: (text: string, otherwise: (text: string) => void) => void;
  readonly suitability: (schemes: readonly string[], tls13: boolean) => readonly string[];
  readonly configuration: (say: (...lines: readonly string[]) => void, sayPsk: (...lines: readonly string[]) => void) => { readonly config: TlsServerConfig; readonly verifier: ReportingVerifier | null };
}

const CLEAR_TEXT = 'Lets print some clear text\n';
const HANDSHAKE_RESULT = 'SSL_do_handshake -> 1';
const FORM_PATHS = /^GET (?=\/)/;

const wrongVersion = (routine: string, line: number): QueuedError => sslError(0x10a, routine, 'wrong ssl version', 'ssl_lib.c', line);
const EXTENSION_NOT_RECEIVED = sslError(0x117, 'SSL_verify_client_post_handshake', 'extension not received', 'ssl_lib.c', 5908);

export interface ConsoleAnswer { readonly lines: readonly string[]; readonly ended: boolean }

interface Active {
  readonly socket: TcpSocket;
  readonly session: TlsServerSession;
  readonly channel: TlsServerChannel;
  readonly verifier: ReportingVerifier | null;
  readonly tracer: HandshakeTracer | null;
  readonly narration: ServerNarration | null;
  readonly verificationLines: string[];
  readonly pskLines: string[];
  received: string;
  firstBytes: string;
  finished: boolean;
  announced: boolean;
}

export class SServerConsole {
  private readonly totals = { accepts: 0, finished: 0, renegotiations: 0, hits: 0, misses: 0 };
  private readonly caches = new Set<TlsServerConfig['legacySessionStore']>();
  private current: Active | null = null;
  private listener: TcpListenerPort | null = null;
  private served = 0;
  private answers: string[] | null = null;
  private readonly waiting: string[] = [];
  private ended: () => void = () => undefined;

  constructor(private readonly host: OpenSslHost, private readonly settings: ServingSettings, private readonly print: (line: string) => void) {}

  attach(listener: TcpListenerPort): void {
    this.listener = listener;
  }

  onEnd(handler: () => void): void {
    this.ended = handler;
  }

  notice(...lines: readonly string[]): void {
    for (const line of lines) this.show(line);
  }

  private show(line: string): void {
    if (this.answers === null) this.print(line);
    else this.answers.push(line);
  }

  private report(...lines: readonly string[]): void {
    if (!this.settings.quiet) this.notice(...lines);
  }

  private raw(text: string): void {
    if (text !== '') this.notice(...text.replace(/\n$/, '').split('\n'));
  }

  accept(socket: TcpSocket): void {
    this.totals.accepts++;
    const { settings } = this;
    if (settings.nonBlocking && !settings.silent) this.notice('Turned on non blocking io');
    const verificationLines: string[] = [];
    const pskLines: string[] = [];
    const { config, verifier } = settings.configuration((...lines) => {
      if (settings.narration === null) this.notice(...lines);
      else verificationLines.push(...lines);
    }, (...lines) => {
      if (settings.narration === null) this.report(...lines);
      else pskLines.push(...lines);
    });
    this.caches.add(config.legacySessionStore);
    const session = new TlsServerSession(config);
    const tracer = settings.narration === null ? null : new HandshakeTracer(session, 'server');
    const narration = settings.narration === null ? null : this.narrator(settings.narration);
    const followed = this.followed(socket, () => active, tracer);
    const channel = new TlsServerChannel(followed, session, {
      onHandshakeComplete: () => this.established(active), onHandshakeRejected: () => this.rejected(active), onData: (bytes) => this.received(active, bytesToFileText(bytes)),
      onCloseNotify: () => this.closedByPeer(active), onForeignBytes: () => this.foreign(active),
      onRenegotiationHello: () => this.report('Read BLOCK'), onFatalAlert: (description) => this.aborted(active, description),
    });
    const active: Active = { socket, session, channel, verifier, tracer, narration, verificationLines, pskLines, received: '', firstBytes: '', finished: false, announced: false };
    this.current = active;
    this.follow(active);
    socket.onClose(() => this.disconnected(active));
  }

  private narrator(settings: NarrationSettings): ServerNarration {
    return HandshakeNarration.ofServer(settings, {
      output: (text) => { if (!this.settings.quiet) this.raw(text); }, messages: (text) => this.settings.recordMessage(text, (shown) => this.raw(shown)), notice: (line) => this.notice(line),
    }, this.settings.latest);
  }

  private followed(socket: TcpSocket, active: () => Active, tracer: HandshakeTracer | null): TcpSocket {
    const { settings } = this;
    const tapped = {
      write: (data: string): void => {
        this.announceHello(active());
        if (settings.nonBlocking && settings.mode === 'conversation' && active().session.result === null) this.report('DELAY');
        tracer?.record(true, data);
        socket.write(data);
      },
      onData: (handler: (data: unknown) => void): (() => void) => socket.onData((data): void => {
        const connection = active();
        if (connection.firstBytes === '') connection.firstBytes = String(data);
        tracer?.record(false, String(data));
        handler(data);
        this.follow(connection);
      }),
      setNoDelay: (value: boolean): void => { socket.setNoDelay?.(value); },
      close: (): void => { socket.close(); },
    };
    return tapped as unknown as TcpSocket;
  }

  private follow(active: Active): void {
    const { tracer, narration, session, verificationLines, pskLines } = active;
    if (tracer === null || narration === null) return;
    const flush = (): void => this.notice(...verificationLines.splice(0));
    const negotiated = session.negotiatedVersion === null ? null : { version: PROTOCOL_VERSION_WIRE[session.negotiatedVersion], suite: session.negotiatedCipherSuite };
    narration.arrived(tracer.drain(), negotiated, (message) => { if (message === HANDSHAKE_MESSAGE.certificate) flush(); if (message === HANDSHAKE_MESSAGE.clientKeyExchange) this.report(...pskLines.splice(0)); });
    flush();
  }

  private peerOf({ session, verifier }: Active): ServedPeer {
    return { session, verification: verifier?.error ?? VERIFY_ERROR.OK, now: this.host.now() };
  }

  private established(active: Active): void {
    this.totals.finished++;
    if (active.session.sessionReused) this.totals.hits++;
    else if (active.session.resumptionMissed) this.totals.misses++;
    this.follow(active);
    active.narration?.accepted();
    const { settings } = this;
    const peer = this.peerOf(active);
    if (settings.mode === 'reversed') this.notice('CONNECTION ESTABLISHED', ...connectionSummary(peer, settings.report));
    if (settings.mode !== 'conversation') return;
    if (settings.readsEarlyData) this.reportEarlyData(active.session);
    if (settings.brief) this.notice(...connectionSummary(peer, settings.report));
    this.report(...connectionInformation(peer, settings.report));
    for (const line of this.waiting.splice(0)) this.notice(...this.type(line).lines);
  }

  private announceHello(active: Active): void {
    const { session } = active;
    if (active.announced || session.clientHello === null) return;
    active.announced = true;
    this.follow(active);
    const { settings } = this;
    const name = session.negotiatedServerName;
    if (settings.showsNames && name !== null) {
      this.report(`Hostname in TLS extension: "${name}"`, ...(name.toLowerCase() === this.expectedName ? ['Switching server context.'] : []));
    }
    this.notice(...settings.suitability(session.clientHello.extensions.signatureAlgorithms, session.negotiatedVersion === '1.3'));
    const offered = session.clientHello.extensions.alpn;
    if (!settings.alpn || offered === undefined || settings.silent) return;
    this.report(`ALPN protocols advertised by the client: ${offered.join(', ')}`, ...(session.negotiatedAlpnProtocol === null ? [] : [`ALPN protocols selected: ${session.negotiatedAlpnProtocol}`]));
  }

  private get expectedName(): string | undefined {
    const { argv } = this.settings;
    return argv[argv.lastIndexOf('-servername') + 1]?.toLowerCase();
  }

  private reportEarlyData({ receivedEarlyData, clientHello }: TlsServerSession): void {
    if (receivedEarlyData !== null && receivedEarlyData.length > 0) {
      this.report('Early data received:');
      this.raw(bytesToFileText(receivedEarlyData));
      this.report('', 'End of early data');
    } else this.report(clientHello?.extensions.earlyData === true ? 'Early data was rejected' : 'No early data received');
  }

  private rejected(active: Active): void {
    this.follow(active);
    this.failed(active, serverHandshakeErrors(active.session, this.peerOf(active).verification));
  }

  private foreign(active: Active): void {
    this.follow(active);
    this.failed(active, [/^(GET|POST|HEAD|PUT) /.test(active.firstBytes) ? HTTP_REQUEST : WRONG_VERSION_NUMBER]);
  }

  private aborted(active: Active, description: AlertDescription): void {
    this.follow(active);
    if (active.finished) return;
    if (this.settings.mode === 'conversation') {
      this.report('ERROR');
      this.notice(printErrors(this.host, receivedAlertErrors(description)));
    }
    this.release(active, this.settings.mode === 'conversation');
  }

  private failed(active: Active, errors: readonly QueuedError[]): void {
    if (active.finished) return;
    const { mode, silent } = this.settings;
    const { verification } = this.peerOf(active);
    const queue = errors.length === 0 ? [] : [printErrors(this.host, errors)];
    if (mode === 'reversed') this.notice('CONNECTION FAILURE', ...queue);
    else if (mode !== 'conversation') { if (!silent) this.notice(...queue); }
    else if (this.settings.readsEarlyData && !(active.session.tooMuchEarlyData && !active.session.acceptsEarlyData) && (active.session.negotiatedVersion === null || active.session.acceptsEarlyData)) this.notice('Error reading early data', ...queue);
    else this.notice(...(active.session.tooMuchEarlyData ? ['Early data was rejected'] : []), 'ERROR', ...(verification === VERIFY_ERROR.OK ? [] : [`verify error:${verifyErrorText(verification)}`]), ...queue);
    this.release(active, mode === 'conversation');
  }

  private release(active: Active, announces: boolean): void {
    if (active.finished) return;
    active.finished = true;
    if (announces) this.report('shutting down SSL');
    active.channel.shutdown();
    this.follow(active);
    if (announces) this.report('CONNECTION CLOSED');
    this.totals.renegotiations += active.session.renegotiations;
    if (this.current === active) this.current = null;
    this.served++;
    if (this.settings.connections !== null && this.served >= this.settings.connections) this.stopServing();
    else this.listener?.acceptNext();
  }

  private stopServing(): void {
    this.listener?.stop();
    this.report(...statisticsLines(this.counters));
    this.ended();
  }

  private closedByPeer(active: Active): void {
    this.follow(active);
    if (this.settings.mode === 'conversation') this.report('DONE');
    if (this.settings.mode === 'reversed') this.notice('CONNECTION CLOSED');
    this.release(active, this.settings.mode === 'conversation');
  }

  private disconnected(active: Active): void {
    if (active.finished) return;
    if (active.session.result !== 'accept') { this.failed(active, [UNEXPECTED_END]); return; }
    if (this.settings.mode === 'conversation') {
      this.report('ERROR');
      this.notice(printErrors(this.host, [UNEXPECTED_END]));
    } else if (this.settings.mode === 'reversed') this.notice('CONNECTION CLOSED');
    this.release(active, this.settings.mode === 'conversation');
  }

  private received(active: Active, text: string): void {
    if (this.settings.mode === 'conversation') {
      this.follow(active);
      this.raw(text);
      return;
    }
    active.received += text;
    for (let end = active.received.indexOf('\n'); end !== -1 && !active.finished; end = active.received.indexOf('\n')) {
      const line = active.received.slice(0, end);
      active.received = active.received.slice(end + 1);
      if (this.settings.mode === 'reversed') this.echo(active, line);
      else this.request(active, line);
    }
  }

  private echo(active: Active, line: string): void {
    const text = line.replace(/\r+$/, '');
    if (text === 'CLOSE' && !this.settings.ignoresEnd) {
      this.notice('CONNECTION CLOSED');
      this.release(active, false);
      return;
    }
    active.channel.write(fileTextToBytes(`${[...text].reverse().join('')}\n`));
  }

  private request(active: Active, line: string): void {
    const { mode, report, argv } = this.settings;
    const statistics = mode === 'files' && line.startsWith('GET /stats ');
    if ((mode === 'status-page' && line.startsWith('GET ')) || statistics) {
      this.reply(active, statusPage(this.peerOf(active), report, argv, this.counters));
    } else if (mode !== 'status-page' && FORM_PATHS.test(line)) this.reply(active, this.fileAnswer(`${line}\n`.slice('GET /'.length)));
  }

  private reply(active: Active, text: string): void {
    active.channel.write(fileTextToBytes(text));
    this.release(active, false);
  }

  private fileAnswer(target: string): string {
    const plain = 'HTTP/1.0 200 ok\r\nContent-type: text/plain\r\n\r\n';
    const space = target.search(/[ :]/);
    const path = space === -1 ? target : target.slice(0, space);
    if (space === -1) return `${plain}'${target}' is an invalid file name\r\n`;
    if (target[space] === ':' || path.split(/[/\\]/).includes('..')) return `${plain}'${path}' contains '..' or ':'\r\n`;
    if (/^[/\\]/.test(path)) return `${plain}'${path}' is an invalid path\r\n`;
    const errno = this.host.readErrno(path);
    if (errno === 'EISDIR') return `${plain}'${path}' is a directory\r\n`;
    if (errno !== null) return `${plain}Error opening '${path}' mode='${this.settings.argv.includes('-http_server_binmode') ? 'rb' : 'r'}'\r\n${printErrors(this.host, openFailed(path, this.settings.argv.includes('-http_server_binmode') ? 'rb' : 'r', errno))}\n`;
    if (!this.settings.silent) this.notice(`FILE:${path}`);
    const content = this.host.readFile(path) ?? '';
    if (this.settings.mode === 'raw-files') return content;
    return `${/.\.(html|php|htm)$/.test(path) ? 'HTTP/1.0 200 ok\r\nContent-type: text/html\r\n\r\n' : plain}${content}`;
  }

  get counters(): ServerCounters {
    const { accepts, finished, renegotiations, hits, misses } = this.totals;
    const cached = [...this.caches].reduce((total, cache) => total + (cache?.size ?? 0), 0);
    return {
      cached, accepts, finished, hits, misses, renegotiations: renegotiations + (this.current?.session.renegotiations ?? 0), callbackHits: 0, cacheSize: this.settings.cacheSize,
    };
  }

  type(line: string): ConsoleAnswer {
    const lines: string[] = [];
    const outer = this.answers;
    this.answers = lines;
    try {
      return { lines, ended: this.settings.mode === 'conversation' && this.obey(line) };
    } finally {
      this.answers = outer;
    }
  }

  private obey(line: string): boolean {
    const active = this.current;
    if (active === null || active.session.result !== 'accept') {
      if (line === 'P' && active !== null) active.channel.writeClear(fileTextToBytes(CLEAR_TEXT));
      else this.waiting.push(line);
      return false;
    }
    const { session, channel } = active;
    const modern = session.negotiatedVersion === '1.3';
    const errors = (...queue: readonly QueuedError[]): void => this.notice(printErrors(this.host, queue));
    if (!this.settings.silent) {
      if (line.startsWith('Q')) {
        this.report('DONE');
        this.notice('shutdown accept socket');
        this.release(active, true);
        this.listener?.stop();
        this.report(...statisticsLines(this.counters));
        return true;
      }
      if (line.startsWith('q')) {
        this.report('DONE');
        this.release(active, true);
        return false;
      }
      if (line === 'r' || line === 'R') {
        if (!modern) channel.requestRenegotiation({ requestClientCertificate: line === 'R' });
        this.notice(HANDSHAKE_RESULT);
        return false;
      }
      if (line === 'k' || line === 'K') {
        if (modern) channel.keyUpdate(line === 'K');
        this.notice(HANDSHAKE_RESULT);
        return false;
      }
      if (line === 'c') {
        this.notice('Failed to initiate request');
        errors(modern ? EXTENSION_NOT_RECEIVED : wrongVersion('SSL_verify_client_post_handshake', 5893));
        return false;
      }
      if (line.startsWith('P')) channel.writeClear(fileTextToBytes(CLEAR_TEXT));
      if (line.startsWith('S')) this.report(...statisticsLines(this.counters));
    }
    channel.write(fileTextToBytes(`${line}${this.settings.convertsLineEnds ? '\r\n' : '\n'}`));
    this.follow(active);
    return false;
  }

  dispose(): void {
    if (this.current !== null) {
      this.current.finished = true;
      this.current.channel.close();
      this.current = null;
    }
    this.listener?.stop();
  }
}
