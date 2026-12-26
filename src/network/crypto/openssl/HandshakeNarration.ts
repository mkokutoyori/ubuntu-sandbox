import { HANDSHAKE_MESSAGE, type TraceEvent } from '@/network/tls/handshakeTrace';
import { concatBytes } from '@/crypto/encoding';
import { alertText, drainedLines, extensionLines, messageLines, READ_STATES, transferLines, WRITE_STATES } from './HandshakeTraceText';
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

const FIRST_STATE = 'before SSL initialization';
const LAST_STATE = 'SSL negotiation finished successfully';
const WARNING_LEVEL = 1;
const TLS_1_3 = 0x0304;

const joined = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');

export const keyExchangeName = (suite: string | null): KeyExchangeName => (/ECDH/.test(suite ?? '') ? 'ECDHE' : /_DH/.test(suite ?? '') ? 'DHE' : 'rsa');

export class HandshakeNarration {
  private state = FIRST_STATE;
  private version = TLS_1_3;
  private readonly unread: Uint8Array[] = [];

  constructor(
    private readonly settings: NarrationSettings, private readonly sink: NarrationSink, private readonly latest: number,
    private readonly negotiated: number, private readonly exchange: KeyExchangeName,
  ) {}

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

  private tell(events: readonly TraceEvent[], after: (message: number) => void): void {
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
        if (event.kind === 'wire' && event.sent && stepped) this.announce();
        if (event.kind === 'wire' && event.sent) stepped = false;
        return;
      }
      if (carried.sent && changesState) stepped = true;
      if (carried.content === 'alert') this.alerted(carried.sent, carried.bytes);
      else this.advance(carried.sent, carried.content === 'change_cipher_spec' ? null : carried.bytes[0]);
      if (carried.content === 'handshake') this.processed(carried.sent, carried.bytes[0], after);
    });
  }

  private carriesStep(events: readonly TraceEvent[], header: number): boolean {
    const message = events.slice(header + 1).find(({ kind }) => kind !== 'inner');
    return message?.kind === 'message' && message.content !== 'alert';
  }

  private processed(sent: boolean, message: number, after: (message: number) => void): void {
    if (sent) return;
    if (message === HANDSHAKE_MESSAGE.serverHello) this.version = this.negotiated;
    after(message);
    if (message !== HANDSHAKE_MESSAGE.newSessionTicket || this.version !== TLS_1_3) return;
    this.announce();
    this.state = LAST_STATE;
  }

  private advance(sent: boolean, message: number | null): void {
    if (message === null) this.state = `SSLv3/TLS ${sent ? 'write' : 'read'} change cipher spec`;
    else this.state = (sent ? WRITE_STATES : READ_STATES)[message] ?? this.state;
  }

  private announce(): void {
    if (this.settings.states) this.sink.notice(`SSL_connect:${this.state}`);
  }

  private alerted(sent: boolean, [level, description]: Uint8Array): void {
    if (!this.settings.states) return;
    this.sink.notice(`SSL3 alert ${sent ? 'write' : 'read'}:${level === WARNING_LEVEL ? 'warning' : 'fatal'}:${alertText(description)}`);
    if (level !== WARNING_LEVEL) this.sink.notice('SSL_connect:error in error');
  }

  private show(event: TraceEvent): void {
    const { settings, sink } = this;
    if (settings.transfers) sink.output(joined(transferLines(event)));
    if (settings.messages === 'bytes') sink.messages(joined(messageLines(event, this.version)));
    if (settings.messages === 'decoded' && !(event.kind === 'message' && event.content === 'change_cipher_spec' && !event.sent)) {
      sink.messages(sslTraceText(event, this.version, this.exchange));
    }
    if (settings.extensions) sink.output(joined(extensionLines(event, this.version)));
  }
}
