import type { PcapFileHeader, PcapRead, PcapRecord } from './PcapFile';

export const PCAPNG_BLOCK_SECTION_HEADER = 0x0a0d0d0a;

const BLOCK_INTERFACE_DESCRIPTION = 0x00000001;
const BLOCK_PACKET = 0x00000002;
const BLOCK_SIMPLE_PACKET = 0x00000003;
const BLOCK_ENHANCED_PACKET = 0x00000006;
const BYTE_ORDER_MAGIC = 0x1a2b3c4d;
const SECTION_HEADER_INSANE_MAXIMUM = 1024 * 1024;
const BLOCK_HEADER_BYTES = 8;
const BLOCK_TRAILER_BYTES = 4;
const SECTION_HEADER_BYTES = 16;
const INITIAL_MAXIMUM_BLOCK_SIZE = 16 * 1024 * 1024;
const MAXIMUM_SNAPLEN = 262144;
const INT32_MAX = 0x7fffffff;
const OPTION_END = 0;
const OPTION_TIMESTAMP_RESOLUTION = 9;
const OPTION_TIMESTAMP_OFFSET = 14;
const USER_RESOLUTION = 1_000_000n;
const LINK_TYPE_MAXIMUM_SNAPLEN: ReadonlyMap<number, number> = new Map([[231, 128 * 1024 * 1024], [279, 8 * 1024 * 1024], [249, 1024 * 1024]]);

class Failure extends Error {}

interface Interface {
  readonly resolution: bigint;
  readonly offset: bigint;
}

interface Block {
  readonly type: number;
  readonly body: Uint8Array;
}

function maximumSnaplen(linkType: number): number {
  return LINK_TYPE_MAXIMUM_SNAPLEN.get(linkType) ?? MAXIMUM_SNAPLEN;
}

function adjustedSnapshot(linkType: number, snaplen: number): number {
  return snaplen === 0 || snaplen > INT32_MAX ? maximumSnaplen(linkType) : snaplen;
}

class Cursor {
  constructor(private readonly view: DataView, private readonly little: boolean, private at: number, private readonly end: number, readonly blockType: number) {}

  get remaining(): number {
    return this.end - this.at;
  }

  take(count: number): number {
    if (this.remaining < count) throw new Failure(`block of type ${this.blockType} in pcapng dump file is too short`);
    const start = this.at;
    this.at += count;
    return start;
  }

  u8(at: number): number {
    return this.view.getUint8(at);
  }

  u16(at: number): number {
    return this.view.getUint16(at, this.little);
  }

  u32(at: number): number {
    return this.view.getUint32(at, this.little);
  }

  u64(at: number): bigint {
    return this.view.getBigUint64(at, this.little);
  }
}

function processInterfaceOptions(cursor: Cursor): Interface {
  let resolution = 1_000_000n;
  let offset = 0n;
  let sawResolution = false;
  let sawOffset = false;
  while (cursor.remaining !== 0) {
    const header = cursor.take(4);
    const code = cursor.u16(header);
    const length = cursor.u16(header + 2);
    const value = cursor.take(Math.floor((length + 3) / 4) * 4);
    if (code === OPTION_END) {
      if (length !== 0) throw new Failure(`Interface Description Block has opt_endofopt option with length ${length} != 0`);
      break;
    }
    if (code === OPTION_TIMESTAMP_RESOLUTION) {
      if (length !== 1) throw new Failure(`Interface Description Block has if_tsresol option with length ${length} != 1`);
      if (sawResolution) throw new Failure('Interface Description Block has more than one if_tsresol option');
      sawResolution = true;
      const option = cursor.u8(value);
      if ((option & 0x80) !== 0) {
        const shift = option & 0x7f;
        if (shift > 63) throw new Failure(`Interface Description Block if_tsresol option resolution 2^-${shift} is too high`);
        resolution = 1n << BigInt(shift);
      } else {
        if (option > 19) throw new Failure(`Interface Description Block if_tsresol option resolution 10^-${option} is too high`);
        resolution = 10n ** BigInt(option);
      }
    } else if (code === OPTION_TIMESTAMP_OFFSET) {
      if (length !== 8) throw new Failure(`Interface Description Block has if_tsoffset option with length ${length} != 8`);
      if (sawOffset) throw new Failure('Interface Description Block has more than one if_tsoffset option');
      sawOffset = true;
      offset = cursor.u64(value);
    }
  }
  return { resolution, offset };
}

class Reader {
  at = 0;

  constructor(private readonly bytes: Uint8Array, private readonly view: DataView, readonly little: boolean, private readonly maximumBlock: { value: number }) {}

  readBlock(): Block | null {
    const remaining = this.bytes.length - this.at;
    if (remaining === 0) return null;
    if (remaining < BLOCK_HEADER_BYTES) throw new Failure(`truncated pcapng dump file; tried to read ${BLOCK_HEADER_BYTES} bytes, only got ${remaining}`);
    const type = this.view.getUint32(this.at, this.little);
    const total = this.view.getUint32(this.at + 4, this.little);
    if (total < BLOCK_HEADER_BYTES + BLOCK_TRAILER_BYTES) {
      throw new Failure(`block in pcapng dump file has a length of ${total} < ${BLOCK_HEADER_BYTES + BLOCK_TRAILER_BYTES}`);
    }
    if (total % 4 !== 0) throw new Failure(`block in pcapng dump file has a length of ${total} that is not a multiple of 4`);
    if (total > this.maximumBlock.value) throw new Failure(`pcapng block size ${total} > maximum ${this.maximumBlock.value}`);
    const available = remaining - BLOCK_HEADER_BYTES;
    const wanted = total - BLOCK_HEADER_BYTES;
    if (available < wanted) throw new Failure(`truncated pcapng dump file; tried to read ${wanted} bytes, only got ${available}`);
    const trailer = this.view.getUint32(this.at + total - BLOCK_TRAILER_BYTES, this.little);
    if (trailer !== total) throw new Failure("block total length in header and trailer don't match");
    const body = this.bytes.subarray(this.at + BLOCK_HEADER_BYTES, this.at + total - BLOCK_TRAILER_BYTES);
    this.at += total;
    return { type, body };
  }
}

function cursorOf(block: Block, view: DataView, bytes: Uint8Array, little: boolean): Cursor {
  const offset = block.body.byteOffset - bytes.byteOffset;
  return new Cursor(view, little, offset, offset + block.body.length, block.type);
}

function scaled(time: bigint, iface: Interface): { seconds: number; subsecond: number } {
  const seconds = time / iface.resolution + iface.offset;
  const fraction = ((time % iface.resolution) * USER_RESOLUTION) / iface.resolution;
  return { seconds: Number(seconds), subsecond: Number(fraction) };
}

export function decodePcapng(bytes: Uint8Array): PcapRead {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const unreadable = (message: string): PcapRead => ({ kind: 'unreadable', message });
  if (bytes.length < 12) return unreadable('unknown file format');
  let little = true;
  let total = view.getUint32(4, true);
  const byteOrder = view.getUint32(8, true);
  if (byteOrder !== BYTE_ORDER_MAGIC) {
    if (view.getUint32(8, false) !== BYTE_ORDER_MAGIC) return unreadable('unknown file format');
    little = false;
    total = view.getUint32(4, false);
  }
  const minimum = BLOCK_HEADER_BYTES + SECTION_HEADER_BYTES + BLOCK_TRAILER_BYTES;
  if (total < minimum || total > SECTION_HEADER_INSANE_MAXIMUM) {
    return unreadable(`Section Header Block in pcapng dump file has invalid length ${minimum} < _${total}_ < ${SECTION_HEADER_INSANE_MAXIMUM} (BT_SHB_INSANE_MAX)`);
  }
  const maximumBlock = { value: INITIAL_MAXIMUM_BLOCK_SIZE };
  const reader = new Reader(bytes, view, little, maximumBlock);
  const interfaces: Interface[] = [];
  let first: { linkType: number; snaplen: number; snapshot: number } | null = null;
  const records: PcapRecord[] = [];
  let sectionMinor = 0;
  let sectionMajor = 1;
  let failure: string | null = null;
  try {
    const shb = reader.readBlock();
    if (shb === null || shb.type !== PCAPNG_BLOCK_SECTION_HEADER) return unreadable('unknown file format');
    const shbCursor = cursorOf(shb, view, bytes, little);
    const shbAt = shbCursor.take(SECTION_HEADER_BYTES);
    sectionMajor = shbCursor.u16(shbAt + 4);
    sectionMinor = shbCursor.u16(shbAt + 6);
    if (!(sectionMajor === 1 && (sectionMinor === 0 || sectionMinor === 2))) {
      return unreadable(`unsupported pcapng savefile version ${sectionMajor}.${sectionMinor}`);
    }
    for (;;) {
      const block = reader.readBlock();
      if (block === null) return unreadable('the capture file has no Interface Description Blocks');
      if (block.type === BLOCK_INTERFACE_DESCRIPTION) {
        const cursor = cursorOf(block, view, bytes, little);
        const at = cursor.take(8);
        const linkType = cursor.u16(at);
        const snaplen = cursor.u32(at + 4);
        interfaces.push(processInterfaceOptions(cursor));
        first = { linkType, snaplen, snapshot: adjustedSnapshot(linkType, snaplen) };
        break;
      }
      if (block.type === BLOCK_ENHANCED_PACKET || block.type === BLOCK_SIMPLE_PACKET || block.type === BLOCK_PACKET) {
        return unreadable('the capture file has a packet block before any Interface Description Blocks');
      }
    }
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    return unreadable(error.message);
  }
  if (first === null) return unreadable('the capture file has no Interface Description Blocks');
  const opening = first;
  const bigger = 8 + 20 + adjustedMaximum(opening.linkType) + 131072 + 4;
  if (bigger > maximumBlock.value) maximumBlock.value = bigger;
  try {
    for (;;) {
      const block = reader.readBlock();
      if (block === null) break;
      const cursor = cursorOf(block, view, bytes, little);
      let interfaceId = 0xffffffff;
      let capturedLength = 0;
      let originalLength = 0;
      let time = 0n;
      if (block.type === BLOCK_ENHANCED_PACKET) {
        const at = cursor.take(20);
        interfaceId = cursor.u32(at);
        time = (BigInt(cursor.u32(at + 4)) << 32n) | BigInt(cursor.u32(at + 8));
        capturedLength = cursor.u32(at + 12);
        originalLength = cursor.u32(at + 16);
      } else if (block.type === BLOCK_SIMPLE_PACKET) {
        const at = cursor.take(4);
        interfaceId = 0;
        originalLength = cursor.u32(at);
        capturedLength = Math.min(originalLength, opening.snapshot);
      } else if (block.type === BLOCK_PACKET) {
        const at = cursor.take(20);
        interfaceId = cursor.u16(at);
        time = (BigInt(cursor.u32(at + 4)) << 32n) | BigInt(cursor.u32(at + 8));
        capturedLength = cursor.u32(at + 12);
        originalLength = cursor.u32(at + 16);
      } else if (block.type === BLOCK_INTERFACE_DESCRIPTION) {
        const at = cursor.take(8);
        const linkType = cursor.u16(at);
        const snaplen = cursor.u32(at + 4);
        if (linkType !== opening.linkType) throw new Failure(`an interface has a type ${linkType} different from the type of the first interface`);
        if (opening.snapshot !== adjustedSnapshot(opening.linkType, snaplen)) {
          throw new Failure(`an interface has a snapshot length ${snaplen} different from the snapshot length of the first interface`);
        }
        interfaces.push(processInterfaceOptions(cursor));
        continue;
      } else if (block.type === PCAPNG_BLOCK_SECTION_HEADER) {
        const at = cursor.take(SECTION_HEADER_BYTES);
        const magic = cursor.u32(at);
        if (magic !== BYTE_ORDER_MAGIC) {
          throw new Failure(swap32(magic) === BYTE_ORDER_MAGIC ? 'the file has sections with different byte orders' : 'the file has a section with a bad byte order magic field');
        }
        const major = cursor.u16(at + 4);
        if (major !== 1) throw new Failure(`unknown pcapng savefile major version number ${major}`);
        interfaces.length = 0;
        continue;
      } else {
        continue;
      }
      if (interfaceId >= interfaces.length) {
        throw new Failure(`a packet arrived on interface ${interfaceId}, but there's no Interface Description Block for that interface`);
      }
      if (capturedLength > opening.snapshot) {
        throw new Failure(`invalid packet capture length ${capturedLength}, bigger than snaplen of ${opening.snapshot}`);
      }
      const stamp = block.type === BLOCK_SIMPLE_PACKET ? { seconds: Number(interfaces[0].offset), subsecond: 0 } : scaled(time, interfaces[interfaceId]);
      const at = cursor.take(capturedLength);
      records.push({ seconds: stamp.seconds, subsecond: stamp.subsecond, capturedLength, originalLength, data: bytes.subarray(at, at + capturedLength) });
    }
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    failure = error.message;
  }
  const header: PcapFileHeader = {
    bigEndian: !little, nanosecond: false, patched: false, versionMajor: sectionMajor, versionMinor: sectionMinor, thisZone: 0, sigfigs: 0,
    snaplen: opening.snaplen, linkType: opening.linkType, linkTypeExtension: 0,
  };
  return { kind: 'file', header, snapshot: opening.snapshot, records, failure };
}

function swap32(value: number): number {
  return (((value & 0xff) << 24) | ((value & 0xff00) << 8) | ((value >>> 8) & 0xff00) | (value >>> 24)) >>> 0;
}

function adjustedMaximum(linkType: number): number {
  return maximumSnaplen(linkType);
}
