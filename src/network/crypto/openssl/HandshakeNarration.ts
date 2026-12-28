import { HANDSHAKE_MESSAGE, type TraceEvent } from '@/network/tls/handshakeTrace';
import { concatBytes } from '@/crypto/encoding';
import { cipherByStandardName } from '@/network/tls/legacy/cipherString';
import { alertText, drainedLines, extensionLines, messageLines, READ_STATES, SERVER_READ_STATES, SERVER_WRITE_STATES, transferLines, WRITE_STATES } from './HandshakeTraceText';
import { sslTraceText, type KeyExchangeName } from './SslTraceText';

export interface NarrationSettings {
  readonly messages: 'bytes' | 'decoded' | null;
  readonly states: boolean;
  readonly transfers: boolean;
  readonly extensions: boolean;
}

export interface NarrationSink {
  readonly output: (text: string) => void;
  readonly messages: (text: string) => void;
  readonly notice: (line: string) => void;
}

export interface NarrationRole {
  readonly label: string;
  readonly peer: 'client' | 'server';
  readonly read: Readonly<Record<number, string>>;
  readonly write: Readonly<Record<number, string>>;
}

const CLIENT_ROLE: NarrationRole = { label: 'SSL_connect', peer: 'server', read: READ_STATES, write: WRITE_STATES };
const SERVER_ROLE: NarrationRole = { label: 'SSL_accept', peer: 'client', read: SERVER_READ_STATES, write: SERVER_WRITE_STATES };

const EARLY_DATA_STATE = 'TLSv1.3 early data';
const FIRST_STATE = 'before SSL initialization';
const LAST_STATE = 'SSL negotiation finished successfully';
const WARNING_LEVEL = 1;
const TLS_1_3 = 0x0304;

const joined = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');

export function keyExchangeName(suite: string | null): KeyExchangeName {
  const mkey = cipherByStandardName(suite ?? '')?.entry.mkey;
  return mkey === undefined || mkey === 'RSA' || mkey === 'SRP' ? 'rsa' : mkey;
}

export class HandshakeNarration {
  protected state = FIRST_STATE;
  protected version = TLS_1_3;
  private readonly unread: Uint8Array[] = [];

  constructor(
    protected readonly settings: NarrationSettings, protected readonly sink: NarrationSink, private readonly latest: number,
    protected negotiated: number, protected exchange: KeyExchangeName, private readonly role: NarrationRole = CLIENT_ROLE,
  ) {}

  static ofServer(settings: NarrationSettings, sink: NarrationSink, latest: number): ServerNarration {
    return new ServerNarration(settings, sink, latest, latest, 'rsa', SERVER_ROLE);
  }

  handshake(events: readonly TraceEvent[], completed: boolean, rejectsCertificate: boolean, after: (message: number) => void): readonly TraceEvent[] {
    const last = events.map((event) => event.kind === 'message' && event.content === 'handshake' && event.bytes[0] === HANDSHAKE_MESSAGE.finished).lastIndexOf(true);
    const end = completed ? last + 1 + Number(events[last].sent) : events.length;
    const shown = events.slice(0, end);
    this.tell(rejectsCertificate ? this.untilRejection(shown) : shown, after);
    if (completed && !events[last].sent) this.announce();
    if (completed) this.state = LAST_STATE;
    return events.slice(end);
  }

  private untilRejection(events: readonly TraceEvent[]): readonly TraceEvent[] {
    const certificate = events.findIndex((event) => event.kind === 'message' && !event.sent && event.content === 'handshake' && event.bytes[0] === HANDSHAKE_MESSAGE.certificate);
    this.leave(events.slice(certificate + 1));
    return events.filter(({ sent }, index) => index <= certificate || sent);
  }

  leave(events: readonly TraceEvent[]): void {
    this.unread.push(...events.filter(({ kind, sent }) => kind === 'wire' && !sent).map((event) => (event as Extract<TraceEvent, { kind: 'wire' }>).bytes));
  }

  drained(): void {
    if (this.settings.transfers) this.sink.output(joined(drainedLines(concatBytes(this.unread))));
  }

  continued(events: readonly TraceEvent[]): void {
    this.tell(events, () => undefined);
  }

  protected tell(events: readonly TraceEvent[], after: (message: number) => void): void {
    let announced = false;
    let stepped = false;
    events.forEach((event, index) => {
      const carried = event.kind === 'message' ? event : null;
      const changesState = carried !== null && carried.content !== 'alert';
      if (event.kind === 'header' && event.sent && this.carriesStep(events, index)) { this.announce(); announced = true; }
      if (changesState && !announced) this.announce();
      if (changesState && !event.sent && this.state === LAST_STATE) this.announce();
      if (changesState) announced = false;
      if (carried?.sent && carried.content === 'handshake' && carried.bytes[0] === HANDSHAKE_MESSAGE.clientHello) this.version = this.latest;
      this.show(event);
      if (carried === null) {
        if (event.kind === 'unread') this.unread.push(event.bytes);
        if (event.kind === 'wire' && event.sent && stepped) this.flushed();
        if (event.kind === 'wire' && event.sent) stepped = false;
        return;
      }
      if (carried.sent && changesState) stepped = true;
      if (carried.content === 'alert') this.alerted(carried.sent, carried.bytes);
      else this.advance(carried.sent, carried.content === 'change_cipher_spec' ? null : carried.bytes[0]);
      if (carried.content === 'handshake') this.processed(carried.sent, carried.bytes[0], after);
    });
  }

  protected flushed(): void {
    this.announce();
  }

  private carriesStep(events: readonly TraceEvent[], header: number): boolean {
    const message = events.slice(header + 1).find(({ kind }) => kind !== 'inner');
    return message?.kind === 'message' && message.content !== 'alert';
  }

  protected processed(sent: boolean, message: number, after: (message: number) => void): void {
    if (sent) return;
    if (message === HANDSHAKE_MESSAGE.serverHello) this.version = this.negotiated;
    after(message);
    if (message !== HANDSHAKE_MESSAGE.newSessionTicket || this.version !== TLS_1_3) return;
    this.announce();
    this.state = LAST_STATE;
  }

  private advance(sent: boolean, message: number | null): void {
    if (message === null) this.state = `SSLv3/TLS ${sent ? 'write' : 'read'} change cipher spec`;
    else this.state = (sent ? this.role.write : this.role.read)[message] ?? this.state;
  }

  protected announce(): void {
    if (this.settings.states) this.sink.notice(`${this.role.label}:${this.state}`);
  }

  private alerted(sent: boolean, [level, description]: Uint8Array): void {
    if (!this.settings.states) return;
    this.sink.notice(`SSL3 alert ${sent ? 'write' : 'read'}:${level === WARNING_LEVEL ? 'warning' : 'fatal'}:${alertText(description)}`);
    if (level !== WARNING_LEVEL) this.sink.notice(`${this.role.label}:error in error`);
  }

  private show(event: TraceEvent): void {
    const { settings, sink } = this;
    if (settings.transfers) sink.output(joined(transferLines(event)));
    if (settings.messages === 'bytes') sink.messages(joined(messageLines(event, this.version)));
    if (settings.messages === 'decoded' && !(event.kind === 'message' && event.content === 'change_cipher_spec' && !event.sent)) {
      sink.messages(sslTraceText(event, this.version, this.exchange));
    }
    if (settings.extensions) sink.output(joined(extensionLines(event, this.version, this.role.peer)));
  }
}

export class ServerNarration extends HandshakeNarration {
  private begun = false;

  arrived(events: readonly TraceEvent[], negotiated: { readonly version: number; readonly suite: string | null } | null, after: (message: number) => void): void {
    if (negotiated !== null) {
      this.negotiated = negotiated.version;
      this.exchange = keyExchangeName(negotiated.suite);
    }
    if (!this.begun) this.announce();
    this.begun = true;
    this.tell(events, after);
  }

  accepted(): void {
    if (this.lastWasRead) this.announce();
    this.state = LAST_STATE;
  }

  private lastWasRead = false;

  protected override processed(sent: boolean, message: number, after: (message: number) => void): void {
    this.lastWasRead = !sent;
    if (sent) return;
    if (message === HANDSHAKE_MESSAGE.clientHello) this.version = this.negotiated;
    after(message);
  }

  protected override flushed(): void {
    this.announce();
    if (this.version !== TLS_1_3 || this.state !== this.finishedState) return;
    this.state = EARLY_DATA_STATE;
    this.announce();
  }

  private readonly finishedState = SERVER_ROLE.write[HANDSHAKE_MESSAGE.finished];
}
