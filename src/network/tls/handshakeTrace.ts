import { binaryStringToBytes, concatBytes } from '@/crypto/encoding';
import { decodeCompleteRecords, encodeRecord } from '../http/https/TlsRecordWire';
import { nextTrafficSecret } from './keySchedule';
import { LegacyRecordProtection } from './legacy/legacyCrypto';
import { decodeInnerPlaintext, type TlsRecord } from './recordLayer';
import { deriveRecordKeys, openRecord } from './recordProtection';
import { suiteInfo } from './suite13';
import { CONTENT_TYPE_CODE, CONTENT_TYPE_FROM_CODE, type ContentType } from './types';

export type TraceEvent =
  | { readonly kind: 'wire'; readonly sent: boolean; readonly bytes: Uint8Array }
  | { readonly kind: 'unread'; readonly sent: boolean; readonly bytes: Uint8Array }
  | { readonly kind: 'header'; readonly sent: boolean; readonly bytes: Uint8Array }
  | { readonly kind: 'inner'; readonly sent: boolean; readonly type: number }
  | { readonly kind: 'message'; readonly sent: boolean; readonly content: ContentType; readonly bytes: Uint8Array };

export const HANDSHAKE_MESSAGE = {
  clientHello: 1, serverHello: 2, newSessionTicket: 4, endOfEarlyData: 5, encryptedExtensions: 8, certificate: 11, serverKeyExchange: 12,
  certificateRequest: 13, serverHelloDone: 14, certificateVerify: 15, clientKeyExchange: 16, finished: 20, certificateStatus: 22, keyUpdate: 24,
} as const;

const HEADER_LENGTH = 5;
const MESSAGE_HEADER_LENGTH = 4;

interface Direction {
  readonly sent: boolean;
  secret: string | null;
  protection: LegacyRecordProtection | null;
  sequence: number;
  pending: Uint8Array;
  unread: Uint8Array;
}

export interface TracedSession {
  readonly clientHandshakeTrafficSecret: string | null;
  readonly serverHandshakeTrafficSecret: string | null;
  readonly clientApplicationTrafficSecret: string | null;
  readonly serverApplicationTrafficSecret: string | null;
  readonly negotiatedCipherSuite: string | null;
  legacyProtection(sent: boolean): LegacyRecordProtection | null;
}

export class HandshakeTracer {
  private readonly chunks: { readonly sent: boolean; readonly data: string }[] = [];
  private readonly directions: readonly Direction[] = [true, false].map((sent) => ({ sent, secret: null, protection: null, sequence: 0, pending: new Uint8Array(0), unread: new Uint8Array(0) }));

  constructor(private readonly session: TracedSession, private readonly role: 'client' | 'server' = 'client') {}

  private byClient({ sent }: Direction): boolean {
    return sent === (this.role === 'client');
  }

  record(sent: boolean, data: string): void {
    this.chunks.push({ sent, data });
  }

  drain(): readonly TraceEvent[] {
    return this.chunks.splice(0).flatMap(({ sent, data }) => this.eventsOf(this.directions[sent ? 0 : 1], binaryStringToBytes(data)));
  }

  private get usesTls13(): boolean {
    return this.session.serverHandshakeTrafficSecret !== null;
  }

  private eventsOf(direction: Direction, bytes: Uint8Array): readonly TraceEvent[] {
    const { sent } = direction;
    const events: TraceEvent[] = [];
    const unread = concatBytes([direction.unread, bytes]);
    if (unread.length >= HEADER_LENGTH && !(unread[0] in CONTENT_TYPE_FROM_CODE)) {
      const header = unread.subarray(0, HEADER_LENGTH);
      return [{ kind: 'wire', sent, bytes: header }, { kind: 'header', sent, bytes: header }, { kind: 'unread', sent, bytes: unread.subarray(HEADER_LENGTH) }];
    }
    const { records, bytesConsumed } = decodeCompleteRecords(unread);
    direction.unread = unread.subarray(bytesConsumed);
    for (const record of records) {
      const raw = encodeRecord(record);
      const [header, body] = [raw.subarray(0, HEADER_LENGTH), raw.subarray(HEADER_LENGTH)];
      if (!sent) events.push({ kind: 'wire', sent, bytes: header });
      events.push({ kind: 'header', sent, bytes: header });
      if (!sent) events.push({ kind: 'wire', sent, bytes: body });
      events.push(...this.contentsOf(direction, record));
    }
    if (!sent) return events;
    const written: TraceEvent = { kind: 'wire', sent, bytes };
    const last = events[events.length - 1];
    return last?.kind === 'message' && last.content === 'alert' ? [...events.slice(0, -1), written, last] : [...events, written];
  }

  private contentsOf(direction: Direction, record: TlsRecord): readonly TraceEvent[] {
    const { sent } = direction;
    if (record.contentType === 'change_cipher_spec') {
      if (!this.usesTls13) this.startProtection(direction);
      return sent || !this.usesTls13 ? [{ kind: 'message', sent, content: 'change_cipher_spec', bytes: record.fragment }] : [];
    }
    if (this.usesTls13 && record.contentType === 'application_data') {
      const opened = this.openedTls13(direction, record);
      if (opened === null) return [];
      const { contentType, content } = decodeInnerPlaintext(opened.fragment);
      return [{ kind: 'inner', sent, type: CONTENT_TYPE_CODE[contentType] }, ...this.messagesOf(direction, contentType, content)];
    }
    if (direction.protection === null) return this.messagesOf(direction, record.contentType, record.fragment);
    const opened = direction.protection.open(direction.sequence++, record);
    return opened === null ? [] : this.messagesOf(direction, opened.contentType, opened.fragment);
  }

  private startProtection(direction: Direction): void {
    const traffic = this.session.legacyProtection(direction.sent);
    direction.protection = traffic?.afresh() ?? null;
    direction.sequence = 0;
  }

  private openedTls13(direction: Direction, record: TlsRecord): TlsRecord | null {
    direction.secret ??= this.byClient(direction) ? this.session.clientHandshakeTrafficSecret : this.session.serverHandshakeTrafficSecret;
    const opened = openRecord(deriveRecordKeys(direction.secret!, this.session.negotiatedCipherSuite ?? undefined), direction.sequence, record);
    if (opened !== null) direction.sequence++;
    return opened;
  }

  private messagesOf(direction: Direction, content: ContentType, bytes: Uint8Array): readonly TraceEvent[] {
    const { sent } = direction;
    if (content === 'application_data') return [];
    if (content !== 'handshake') return [{ kind: 'message', sent, content, bytes }];
    return this.completed(direction, bytes).map((message) => {
      this.follow(direction, message[0]);
      return { kind: 'message', sent, content, bytes: message };
    });
  }

  private completed(direction: Direction, fragment: Uint8Array): readonly Uint8Array[] {
    const joined = concatBytes([direction.pending, fragment]);
    const messages: Uint8Array[] = [];
    let at = 0;
    while (at + MESSAGE_HEADER_LENGTH <= joined.length) {
      const end = at + MESSAGE_HEADER_LENGTH + ((joined[at + 1] << 16) | (joined[at + 2] << 8) | joined[at + 3]);
      if (end > joined.length) break;
      messages.push(joined.slice(at, end));
      at = end;
    }
    direction.pending = joined.slice(at);
    return messages;
  }

  private follow(direction: Direction, message: number): void {
    if (!this.usesTls13) return;
    if (message === HANDSHAKE_MESSAGE.finished) direction.secret = this.byClient(direction) ? this.session.clientApplicationTrafficSecret : this.session.serverApplicationTrafficSecret;
    else if (message === HANDSHAKE_MESSAGE.keyUpdate) direction.secret = nextTrafficSecret(direction.secret!, suiteInfo(this.session.negotiatedCipherSuite ?? undefined).hash);
    else return;
    direction.sequence = 0;
  }
}
