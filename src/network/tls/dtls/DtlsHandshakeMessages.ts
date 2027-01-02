import { bytesToHex, concatBytes } from '@/crypto/encoding';
import { HANDSHAKE_TYPE } from '../wire/TlsRegistry';
import { TlsDecodeError, TlsReader, TlsWriter } from '../wire/TlsBytes';
import { DTLS_1_0, DTLS_1_2 } from './DtlsRecords';

export const HELLO_VERIFY_REQUEST = 3;
const NO_COMPRESSION = 0;

export interface DtlsHandshakeMessage { readonly type: number; readonly sequence: number; readonly body: Uint8Array }

export interface DtlsClientHello { readonly version: number; readonly random: string; readonly sessionId: string; readonly cookie: string; readonly suites: readonly number[] }

export interface DtlsServerHello { readonly version: number; readonly random: string; readonly sessionId: string; readonly suite: number }

export function encodeDtlsHandshake({ type, sequence, body }: DtlsHandshakeMessage): Uint8Array {
  return concatBytes([new TlsWriter().u8(type).u24(body.length).u16(sequence).u24(0).u24(body.length).toBytes(), body]);
}

export function decodeDtlsHandshake(bytes: Uint8Array): readonly DtlsHandshakeMessage[] {
  const reader = new TlsReader(bytes);
  const messages: DtlsHandshakeMessage[] = [];
  while (!reader.done) {
    const type = reader.u8();
    const length = reader.u24();
    const sequence = reader.u16();
    const offset = reader.u24();
    const carried = reader.u24();
    if (offset !== 0 || carried !== length) throw new TlsDecodeError('fragmented handshake message');
    messages.push({ type, sequence, body: reader.bytes(length) });
  }
  return messages;
}

export const clientHelloBody = ({ version, random, sessionId, cookie, suites }: DtlsClientHello): Uint8Array => new TlsWriter().u16(version).hex(random)
  .vector(1, (id) => id.hex(sessionId)).vector(1, (held) => held.hex(cookie)).vector(2, (list) => { for (const suite of suites) list.u16(suite); }).vector(1, (methods) => methods.u8(NO_COMPRESSION)).toBytes();

export function readClientHello(body: Uint8Array): DtlsClientHello {
  const reader = new TlsReader(body);
  const version = reader.u16();
  const random = reader.hex(32);
  const sessionId = bytesToHex(reader.vector(1).rest());
  const cookie = bytesToHex(reader.vector(1).rest());
  const offered = reader.vector(2);
  const suites: number[] = [];
  while (!offered.done) suites.push(offered.u16());
  return { version, random, sessionId, cookie, suites };
}

export const serverHelloBody = ({ version, random, sessionId, suite }: DtlsServerHello): Uint8Array => new TlsWriter().u16(version).hex(random).vector(1, (id) => id.hex(sessionId)).u16(suite).u8(NO_COMPRESSION).toBytes();

export function readServerHello(body: Uint8Array): DtlsServerHello {
  const reader = new TlsReader(body);
  return { version: reader.u16(), random: reader.hex(32), sessionId: bytesToHex(reader.vector(1).rest()), suite: reader.u16() };
}

export const helloVerifyBody = (cookie: string): Uint8Array => new TlsWriter().u16(DTLS_1_0).vector(1, (held) => held.hex(cookie)).toBytes();

export function readHelloVerify(body: Uint8Array): string {
  const reader = new TlsReader(body);
  reader.u16();
  return bytesToHex(reader.vector(1).rest());
}

export const offersDtls12 = ({ version }: DtlsClientHello): boolean => version <= DTLS_1_2;

export { HANDSHAKE_TYPE };
