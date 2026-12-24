import type { ByteRange } from '@/network/devices/linux/VirtualFileSystem';
import { crc32 } from '@/network/rsyslog/Zlib';
import type { DamagedBlock } from '../storage/DamagedBlocks';
import type { DatafileBlockKind } from '../storage/DatafileBlocks';

const TAIL_BYTES = 4;
const HEADER_BYTES = 20;
const RDBA_FILE_SHIFT = 2 ** 22;
const SCN_BASE = 2 ** 32;
const BLOCK_TYPES: Readonly<Record<DatafileBlockKind, number>> = { data: 6, index: 6, 'segment-header': 35, other: 30, empty: 0 };

type Fault = 'zeroed' | 'header' | 'fractured' | 'checksum';

interface BlockHeader {
  readonly type: number;
  readonly format: number;
  readonly rdba: number;
  readonly scn: number;
  readonly sequence: number;
  readonly flags: number;
  readonly spare: number;
  readonly tail: number;
  readonly checkValue: number;
}

export interface BadBlockReport {
  readonly lines: readonly string[];
  readonly influx: boolean;
}

const hex = (value: number, width = 0): string => `0x${(value >>> 0).toString(16).padStart(width, '0')}`;
const word = (seed: string): number => crc32(new TextEncoder().encode(seed)) >>> 0;

function faultOf(ranges: readonly ByteRange[], damaged: DamagedBlock, blockSize: number): Fault {
  if (damaged.type === 'ALL ZERO') return 'zeroed';
  const start = damaged.block * blockSize;
  const end = start + blockSize;
  const touches = (from: number, to: number): boolean => ranges.some((range) => range.offset < to && range.offset + range.length > from);
  const headerZeroed = ranges.some((range) => range.zeros === true && range.offset <= start && range.offset + range.length >= start + HEADER_BYTES);
  const [header, tail] = [touches(start, start + HEADER_BYTES), touches(end - TAIL_BYTES, end)];
  if (header && !headerZeroed) return 'header';
  return header !== tail ? 'fractured' : header ? 'header' : 'checksum';
}

function soundHeader(fileNo: number, block: number, kind: DatafileBlockKind, scn: number): BlockHeader {
  const type = BLOCK_TYPES[kind];
  const changed = kind === 'empty' ? 0 : scn;
  const sequence = 1;
  return {
    type, format: 2, rdba: fileNo * RDBA_FILE_SHIFT + block, scn: changed, sequence, flags: kind === 'empty' ? 5 : 4, spare: 0,
    tail: ((changed & 0xffff) << 16) | (type << 8) | sequence, checkValue: word(`${fileNo}.${block}.${changed}`) & 0xffff,
  };
}

function headerRead(sound: BlockHeader, fault: Fault, ranges: readonly ByteRange[], start: number, blockSize: number): BlockHeader {
  const over = (from: number, to: number): ByteRange | undefined => ranges.find((range) => range.offset < to && range.offset + range.length > from);
  const tailRange = over(start + blockSize - TAIL_BYTES, start + blockSize);
  const tail = tailRange === undefined ? sound.tail : tailRange.zeros === true ? 0 : word(`tail.${start}`);
  const headRange = over(start, start + HEADER_BYTES);
  if (headRange === undefined) return { ...sound, tail };
  if (headRange.zeros === true && fault !== 'header') {
    return { type: 0, format: 0, rdba: 0, scn: 0, sequence: 0, flags: 0, spare: 0, tail, checkValue: 0 };
  }
  const [first, second, third] = [word(`header.${start}`), word(`scn.${start}`), word(`check.${start}`)];
  return {
    type: first & 0xff, format: (first >>> 8) & 7, rdba: word(`rdba.${start}`), scn: second, sequence: (first >>> 16) & 0xff, flags: ((first >>> 24) & 0xff) | 4,
    spare: third >>> 16, tail, checkValue: third & 0xffff,
  };
}

export function badBlockReport(
  damaged: DamagedBlock, ranges: readonly ByteRange[], file: { readonly fileNo: number; readonly blockSize: number; readonly scn: number }, kind: DatafileBlockKind,
): BadBlockReport {
  const { block } = damaged;
  const start = block * file.blockSize;
  const fault = faultOf(ranges, damaged, file.blockSize);
  const address = `Corrupt block relative dba: ${hex(file.fileNo * RDBA_FILE_SHIFT + block, 8)} (file ${file.fileNo}, block ${block})`;
  const influx = fault === 'fractured';
  const opening = [influx ? `Page ${block} is influx - most likely media corrupt` : `Page ${block} is marked corrupt`, address];
  if (fault === 'zeroed') return { lines: [...opening, 'Completely zero block found during dbv: ', ''], influx };
  const header = headerRead(soundHeader(file.fileNo, block, kind, file.scn), fault, ranges, start, file.blockSize);
  const reason = { header: 'Bad header', fractured: 'Fractured block', checksum: 'Bad check value' }[fault];
  const base = header.scn % SCN_BASE;
  return {
    influx,
    lines: [
      ...opening, `${reason} found during dbv: `, 'Data in bad block:',
      ` type: ${header.type} format: ${header.format} rdba: ${hex(header.rdba, 8)}`,
      ` last change scn: 0x0000.${Math.floor(header.scn / SCN_BASE).toString(16).padStart(4, '0')}.${base.toString(16).padStart(8, '0')} seq: ${hex(header.sequence)} flg: ${hex(header.flags, 2)}`,
      ` spare3: ${hex(header.spare)}`, ` consistency value in tail: ${hex(header.tail, 8)}`, ` check value in block header: ${hex(header.checkValue)}`,
      header.flags === 0 ? ' block checksum disabled' : ` computed block checksum: ${hex((word(`computed.${start}`) & 0xffff) || 1)}`, '',
    ],
  };
}
