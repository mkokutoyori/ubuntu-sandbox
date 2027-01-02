import { concatBytes, equalBytes, hexToBytes } from '@/crypto/encoding';
import { alertToRecord } from '../alerts';
import { deriveKeyBlock, finishedVerifyData, LegacyRecordProtection, type DirectionKeys } from '../legacy/legacyCrypto';
import type { LegacySuiteDefinition } from '../legacy/legacyCipherSuites';
import { newHelloRandom } from '../legacy/LegacyHandshake';
import type { ContentType } from '../types';
import { TlsDecodeError } from '../wire/TlsBytes';
import { decodeDtlsRecords, DTLS_1_2, encodeDtlsRecord, recordNumber, ReplayWindow, type DtlsRecord } from './DtlsRecords';
import {
  clientHelloBody, decodeDtlsHandshake, encodeDtlsHandshake, HANDSHAKE_TYPE, HELLO_VERIFY_REQUEST, readClientHello, readHelloVerify, readServerHello, serverHelloBody, type DtlsHandshakeMessage,
} from './DtlsHandshakeMessages';

const FIRST_RETRANSMISSION_MS = 1000;
const LONGEST_RETRANSMISSION_MS = 60_000;
const CHANGE_CIPHER_SPEC = Uint8Array.of(1);

export interface DtlsSessionSecrets { readonly sessionId: string; readonly master: Uint8Array; readonly suite: LegacySuiteDefinition }

export interface DtlsChannelPorts {
  send(datagram: Uint8Array): void;
  after(milliseconds: number, run: () => void): () => void;
  established(): void;
  received(data: Uint8Array): void;
  closed(): void;
}

type Role = 'client' | 'server';
type Outgoing = { readonly contentType: ContentType; readonly epoch: 0 | 1; readonly fragment: Uint8Array };

export class DtlsResumedChannel {
  isEstablished = false;
  private readonly transcript: Uint8Array[] = [];
  private readonly sequences = [0, 0];
  private readonly window = new ReplayWindow();
  private readonly random = newHelloRandom();
  private clientRandom = '';
  private cookie = '';
  private messageSequence = 0;
  private sealing?: LegacyRecordProtection;
  private opening?: LegacyRecordProtection;
  private flight: readonly Outgoing[] = [];
  private stopTimer?: () => void;
  private isClosed = false;

  constructor(private readonly role: Role, private readonly secrets: DtlsSessionSecrets, private readonly ports: DtlsChannelPorts) {}

  get suiteName(): string { return this.secrets.suite.name; }

  start(): void { this.sendHello(); }

  private sendHello(): void {
    const { sessionId, suite } = this.secrets;
    const hello = this.message(HANDSHAKE_TYPE.clientHello, clientHelloBody({ version: DTLS_1_2, random: this.random, sessionId, cookie: this.cookie, suites: [suite.code] }));
    this.clientRandom = this.random;
    this.transcript.splice(0, this.transcript.length, hello);
    this.launch([{ contentType: 'handshake', epoch: 0, fragment: hello }]);
  }

  private message(type: number, body: Uint8Array): Uint8Array { return encodeDtlsHandshake({ type, sequence: this.messageSequence++, body }); }

  private launch(flight: readonly Outgoing[]): void {
    this.flight = flight;
    this.stopTimer?.();
    this.armRetransmission(FIRST_RETRANSMISSION_MS);
    this.sendFlight();
  }

  private sendFlight(): void { this.ports.send(concatBytes(this.flight.map((each) => this.encoded(each)))); }

  private armRetransmission(delay: number): void {
    this.stopTimer = this.ports.after(delay, () => {
      if (this.isEstablished || this.isClosed) return;
      this.armRetransmission(Math.min(delay * 2, LONGEST_RETRANSMISSION_MS));
      this.sendFlight();
    });
  }

  private encoded({ contentType, epoch, fragment }: Outgoing): Uint8Array {
    const record = { contentType, version: DTLS_1_2, epoch, sequence: this.sequences[epoch]++, fragment };
    if (epoch === 0) return encodeDtlsRecord(record);
    return encodeDtlsRecord({ ...record, fragment: this.sealing!.seal(recordNumber(record), { contentType, legacyVersion: DTLS_1_2, fragment }).fragment });
  }

  receive(datagram: Uint8Array): void {
    for (const record of decodeDtlsRecords(datagram)) {
      if (this.isClosed) return;
      const opened = this.opened(record);
      if (opened !== null) this.accept(record, opened);
    }
  }

  private opened(record: DtlsRecord): Uint8Array | null {
    if (record.epoch === 0) return record.fragment;
    if (record.epoch !== 1 || this.opening === undefined || !this.window.accepts(record.sequence)) return null;
    const plain = this.opening.open(recordNumber(record), { contentType: record.contentType, legacyVersion: DTLS_1_2, fragment: record.fragment });
    if (plain === null) return null;
    this.window.note(record.sequence);
    return plain.fragment;
  }

  private accept({ contentType, epoch }: DtlsRecord, fragment: Uint8Array): void {
    if (contentType === 'application_data' && epoch === 1 && this.isEstablished) this.ports.received(fragment);
    if (contentType === 'alert' && epoch === 1) this.shut();
    if (contentType !== 'handshake') return;
    try { for (const message of decodeDtlsHandshake(fragment)) this.handle(message, epoch); } catch (failure) {
      if (!(failure instanceof TlsDecodeError)) throw failure;
    }
  }

  private handle(message: DtlsHandshakeMessage, epoch: number): void {
    if (message.type === HANDSHAKE_TYPE.finished && epoch === 1) { this.handleFinished(message); return; }
    if (epoch !== 0) return;
    if (this.role === 'server') { if (message.type === HANDSHAKE_TYPE.clientHello) this.answerHello(message); return; }
    if (message.type === HELLO_VERIFY_REQUEST && this.cookie === '') { this.cookie = readHelloVerify(message.body); this.sendHello(); }
    if (message.type === HANDSHAKE_TYPE.serverHello && this.opening === undefined) this.handleServerHello(message);
  }

  private answerHello(message: DtlsHandshakeMessage): void {
    if (this.transcript.length > 0) { if (!this.isEstablished) this.sendFlight(); return; }
    const { sessionId, suite } = this.secrets;
    const { random } = readClientHello(message.body);
    this.clientRandom = random;
    this.messageSequence = message.sequence;
    const hello = this.message(HANDSHAKE_TYPE.serverHello, serverHelloBody({ version: DTLS_1_2, random: this.random, sessionId, suite: suite.code }));
    this.transcript.push(encodeDtlsHandshake(message), hello);
    this.protect(this.random);
    const finished = this.finished('server');
    this.transcript.push(finished);
    this.launch([{ contentType: 'handshake', epoch: 0, fragment: hello }, { contentType: 'change_cipher_spec', epoch: 0, fragment: CHANGE_CIPHER_SPEC }, { contentType: 'handshake', epoch: 1, fragment: finished }]);
  }

  private handleServerHello(message: DtlsHandshakeMessage): void {
    const { random, sessionId, suite } = readServerHello(message.body);
    if (sessionId !== this.secrets.sessionId || suite !== this.secrets.suite.code) { this.shut(); return; }
    this.transcript.push(encodeDtlsHandshake(message));
    this.protect(random);
  }

  private protect(serverRandom: string): void {
    const { suite, master } = this.secrets;
    const keys = deriveKeyBlock('1.2', suite, master, hexToBytes(this.clientRandom), hexToBytes(serverRandom));
    const protection = (direction: DirectionKeys): LegacyRecordProtection => new LegacyRecordProtection('1.2', suite, direction, false, DTLS_1_2);
    this.sealing = protection(this.role === 'client' ? keys.client : keys.server);
    this.opening = protection(this.role === 'client' ? keys.server : keys.client);
  }

  private finished(from: Role): Uint8Array { return this.message(HANDSHAKE_TYPE.finished, this.verifyData(from)); }

  private verifyData(from: Role): Uint8Array { return finishedVerifyData('1.2', this.secrets.suite.prf, this.secrets.master, from, this.transcript); }

  private handleFinished(message: DtlsHandshakeMessage): void {
    if (this.isEstablished) { if (this.role === 'client') this.sendFlight(); return; }
    const other: Role = this.role === 'client' ? 'server' : 'client';
    if (!equalBytes(message.body, this.verifyData(other))) { this.shut(); return; }
    this.stopTimer?.();
    if (this.role === 'client') {
      this.transcript.push(encodeDtlsHandshake(message));
      this.flight = [{ contentType: 'change_cipher_spec', epoch: 0, fragment: CHANGE_CIPHER_SPEC }, { contentType: 'handshake', epoch: 1, fragment: this.finished('client') }];
      this.sendFlight();
    }
    this.isEstablished = true;
    this.ports.established();
  }

  write(data: Uint8Array): void { if (this.isEstablished && !this.isClosed) this.ports.send(this.encoded({ contentType: 'application_data', epoch: 1, fragment: data })); }

  close(): void {
    if (this.isClosed) return;
    if (this.isEstablished) this.ports.send(this.encoded({ contentType: 'alert', epoch: 1, fragment: alertToRecord({ level: 'warning', description: 'close_notify' }).fragment }));
    this.abandon();
  }

  abandon(): void {
    this.isClosed = true;
    this.stopTimer?.();
  }

  private shut(): void {
    if (this.isClosed) return;
    this.abandon();
    this.ports.closed();
  }
}
