import { concatBytes } from '@/crypto/encoding';
import { NdrError, NdrReader, NdrWriter } from './NdrStream';

export interface RpcSyntaxId {
  readonly uuid: string;
  readonly major: number;
  readonly minor: number;
}

export const NDR_TRANSFER_SYNTAX: RpcSyntaxId = { uuid: '8a885d04-1ceb-11c9-9fe8-08002b104860', major: 2, minor: 0 };

export enum RpcPduType {
  REQUEST = 0,
  RESPONSE = 2,
  FAULT = 3,
  BIND = 11,
  BIND_ACK = 12,
}

export enum RpcContextResult {
  ACCEPTANCE = 0,
  USER_REJECTION = 1,
  PROVIDER_REJECTION = 2,
}

const RPC_VERSION_MAJOR = 5;
const FIRST_AND_LAST_FRAGMENT = 0x03;
const LITTLE_ENDIAN_ASCII_IEEE = Uint8Array.of(0x10, 0, 0, 0);
const COMMON_HEADER_LENGTH = 16;
const FRAGMENT_LENGTH_OFFSET = 8;
const FRAGMENT_SIZE = 5840;
const ABSTRACT_SYNTAX_NOT_SUPPORTED = 1;
const NO_SYNTAX: RpcSyntaxId = { uuid: '00000000-0000-0000-0000-000000000000', major: 0, minor: 0 };

export type RpcPdu =
  | { readonly type: RpcPduType.BIND; readonly callId: number; readonly abstractSyntax: RpcSyntaxId; readonly transferSyntax: RpcSyntaxId }
  | { readonly type: RpcPduType.BIND_ACK; readonly callId: number; readonly secondaryAddress: string; readonly result: RpcContextResult }
  | { readonly type: RpcPduType.REQUEST; readonly callId: number; readonly operation: number; readonly stub: Uint8Array }
  | { readonly type: RpcPduType.RESPONSE; readonly callId: number; readonly stub: Uint8Array }
  | { readonly type: RpcPduType.FAULT; readonly callId: number; readonly status: number };

export function sameSyntax(one: RpcSyntaxId, other: RpcSyntaxId): boolean {
  return one.uuid.toLowerCase() === other.uuid.toLowerCase() && one.major === other.major && one.minor === other.minor;
}

function writeSyntax(writer: NdrWriter, syntax: RpcSyntaxId): void {
  writer.uuid(syntax.uuid).u16(syntax.major).u16(syntax.minor);
}

function readSyntax(reader: NdrReader): RpcSyntaxId {
  return { uuid: reader.uuid(), major: reader.u16(), minor: reader.u16() };
}

function writeBody(writer: NdrWriter, pdu: RpcPdu): void {
  switch (pdu.type) {
    case RpcPduType.BIND:
      writer.u16(FRAGMENT_SIZE).u16(FRAGMENT_SIZE).u32(0);
      writer.u8(1).u8(0).u16(0);
      writer.u16(0).u8(1).u8(0);
      writeSyntax(writer, pdu.abstractSyntax);
      writeSyntax(writer, pdu.transferSyntax);
      return;
    case RpcPduType.BIND_ACK: {
      const address = new TextEncoder().encode(`${pdu.secondaryAddress}\0`);
      const accepted = pdu.result === RpcContextResult.ACCEPTANCE;
      writer.u16(FRAGMENT_SIZE).u16(FRAGMENT_SIZE).u32(1);
      writer.u16(address.length).bytes(address).align(4);
      writer.u8(1).u8(0).u16(0);
      writer.u16(pdu.result).u16(accepted ? 0 : ABSTRACT_SYNTAX_NOT_SUPPORTED);
      writeSyntax(writer, accepted ? NDR_TRANSFER_SYNTAX : NO_SYNTAX);
      return;
    }
    case RpcPduType.REQUEST:
      writer.u32(pdu.stub.length).u16(0).u16(pdu.operation).bytes(pdu.stub);
      return;
    case RpcPduType.RESPONSE:
      writer.u32(pdu.stub.length).u16(0).u8(0).u8(0).bytes(pdu.stub);
      return;
    case RpcPduType.FAULT:
      writer.u32(0).u16(0).u8(0).u8(0).u32(pdu.status).u32(0);
  }
}

export function encodeRpcPdu(pdu: RpcPdu): Uint8Array {
  const header = (length: number): NdrWriter => new NdrWriter()
    .u8(RPC_VERSION_MAJOR).u8(0).u8(pdu.type).u8(FIRST_AND_LAST_FRAGMENT)
    .bytes(LITTLE_ENDIAN_ASCII_IEEE).u16(length).u16(0).u32(pdu.callId);
  const measured = header(0);
  writeBody(measured, pdu);
  const written = header(measured.finish().length);
  writeBody(written, pdu);
  return written.finish();
}

function readBind(reader: NdrReader, callId: number): RpcPdu {
  reader.bytes(8);
  reader.bytes(4);
  reader.bytes(4);
  return { type: RpcPduType.BIND, callId, abstractSyntax: readSyntax(reader), transferSyntax: readSyntax(reader) };
}

function readBindAck(reader: NdrReader, callId: number): RpcPdu {
  reader.bytes(8);
  const address = new TextDecoder().decode(reader.bytes(reader.u16())).replace(/\0$/, '');
  reader.align(4);
  reader.bytes(4);
  return { type: RpcPduType.BIND_ACK, callId, secondaryAddress: address, result: reader.u16() };
}

export function decodeRpcPdu(data: Uint8Array): RpcPdu {
  const reader = new NdrReader(data);
  if (reader.u8() !== RPC_VERSION_MAJOR) throw new NdrError('not a connection-oriented RPC PDU');
  reader.u8();
  const type = reader.u8();
  reader.bytes(5);
  reader.u16();
  reader.u16();
  const callId = reader.u32();
  switch (type) {
    case RpcPduType.BIND: return readBind(reader, callId);
    case RpcPduType.BIND_ACK: return readBindAck(reader, callId);
    case RpcPduType.REQUEST: {
      reader.bytes(6);
      return { type: RpcPduType.REQUEST, callId, operation: reader.u16(), stub: reader.rest() };
    }
    case RpcPduType.RESPONSE:
      reader.bytes(8);
      return { type: RpcPduType.RESPONSE, callId, stub: reader.rest() };
    case RpcPduType.FAULT:
      reader.bytes(8);
      return { type: RpcPduType.FAULT, callId, status: reader.u32() };
    default: throw new NdrError(`unsupported PDU type ${type}`);
  }
}

export class RpcPduStream {
  private pending = new Uint8Array(0);

  push(chunk: Uint8Array): RpcPdu[] {
    let data = concatBytes([this.pending, chunk]);
    const pdus: RpcPdu[] = [];
    while (data.length >= COMMON_HEADER_LENGTH) {
      const length = new NdrReader(data.slice(FRAGMENT_LENGTH_OFFSET)).u16();
      if (length < COMMON_HEADER_LENGTH) throw new NdrError('impossible fragment length');
      if (data.length < length) break;
      pdus.push(decodeRpcPdu(data.slice(0, length)));
      data = data.slice(length);
    }
    if (data.length > 0 && data[0] !== RPC_VERSION_MAJOR) throw new NdrError('not a connection-oriented RPC PDU');
    this.pending = new Uint8Array(data);
    return pdus;
  }
}
