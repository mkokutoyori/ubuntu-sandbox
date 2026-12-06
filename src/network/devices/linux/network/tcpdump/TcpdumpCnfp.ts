const V1_HEADER_BYTES = 16;
import { Truncated } from './TcpdumpTruncated';
const V5_HEADER_BYTES = 24;
const V6_HEADER_BYTES = 24;
const V1_RECORD_BYTES = 48;
const V5_RECORD_BYTES = 48;
const V6_RECORD_BYTES = 52;
const TRUNCATED = ' [|cnfp]';
const TCP_PROTOCOL = 6;

export type ProtocolName = (protocol: number) => string | null;

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  u8(at: number): number {
    if (at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  check(at: number, length: number): void {
    this.u8(at + length - 1);
  }

  address(at: number): string {
    this.check(at, 4);
    return [0, 1, 2, 3].map((i) => this.bytes[at + i]).join('.');
  }
}

function seconds(milliseconds: number): string {
  return `${Math.floor(milliseconds / 1000)}.${String(milliseconds % 1000).padStart(3, '0')}`;
}

function tcpFlags(flags: number): string {
  return `${flags & 0x01 ? 'F' : ''}${flags & 0x02 ? 'S' : ''}${flags & 0x04 ? 'R' : ''}${flags & 0x08 ? 'P' : ''}${flags & 0x10 ? 'A' : ''}${flags & 0x20 ? 'U' : ''}${flags ? ' ' : ''}`;
}

interface Layout {
  readonly headerBytes: number;
  readonly recordBytes: number;
  readonly sequenced: boolean;
  readonly flagsOffset: number;
  readonly protocolOffset: number;
  readonly tosOffset: number;
  readonly hasAs: boolean;
  readonly encapsulation: boolean;
}

const V1: Layout = { headerBytes: V1_HEADER_BYTES, recordBytes: V1_RECORD_BYTES, sequenced: false, flagsOffset: 40, protocolOffset: 38, tosOffset: 39, hasAs: false, encapsulation: false };
const V5: Layout = { headerBytes: V5_HEADER_BYTES, recordBytes: V5_RECORD_BYTES, sequenced: true, flagsOffset: 37, protocolOffset: 38, tosOffset: 39, hasAs: true, encapsulation: false };
const V6: Layout = { headerBytes: V6_HEADER_BYTES, recordBytes: V6_RECORD_BYTES, sequenced: true, flagsOffset: 37, protocolOffset: 38, tosOffset: 39, hasAs: true, encapsulation: true };

function printFlows(r: Reader, layout: Layout, version: number, protocolName: ProtocolName, emit: (text: string) => void): void {
  r.check(0, layout.headerBytes);
  let records = r.u32(2);
  const uptime = r.u32(4);
  emit(`NetFlow v${version.toString(16)}, ${seconds(uptime)} uptime, ${r.u32(8)}.${String(r.u32(12)).padStart(9, '0')}, `);
  if (layout.sequenced) emit(`#${r.u32(16)}, `);
  emit(`${String(records).padStart(2, ' ')} recs`);
  let at = layout.headerBytes;
  for (; records !== 0; records--, at += layout.recordBytes) {
    r.check(at, layout.recordBytes);
    emit(`\n  started ${seconds(r.u32(at + 24))}, last ${seconds(r.u32(at + 28))}`);
    const sourceTag = layout.hasAs ? `/${r.u8(at + 44)}:${r.u16(at + 40)}` : '';
    const destinationTag = layout.hasAs ? `/${r.u8(at + 45)}:${r.u16(at + 42)}` : '';
    emit(`\n    ${r.address(at)}${sourceTag}:${r.u16(at + 32)} `);
    emit(`> ${r.address(at + 4)}${destinationTag}:${r.u16(at + 34)} `);
    emit(`>> ${r.address(at + 8)}\n    `);
    const protocol = r.u8(at + layout.protocolOffset);
    const name = protocolName(protocol);
    emit(name !== null ? `${name} ` : `${protocol} `);
    if (protocol === TCP_PROTOCOL) emit(tcpFlags(r.u8(at + layout.flagsOffset)));
    const encapsulation = layout.encapsulation ? `(${(r.u16(at + 46) >> 8) & 0xff}<>${r.u16(at + 46) & 0xff} encaps)` : '';
    emit(`tos ${r.u8(at + layout.tosOffset)}, ${r.u32(at + 16)} (${r.u32(at + 20)} octets) ${encapsulation}`);
  }
}

export function cnfpText(bytes: readonly number[], protocolName: ProtocolName): string {
  let text = '';
  const emit = (piece: string): void => { text += piece; };
  try {
    const r = new Reader(bytes);
    const version = r.u16(0);
    if (version === 1) printFlows(r, V1, version, protocolName, emit);
    else if (version === 5) printFlows(r, V5, version, protocolName, emit);
    else if (version === 6) printFlows(r, V6, version, protocolName, emit);
    else emit(`NetFlow v${version.toString(16)}`);
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}
