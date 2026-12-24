import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const WB_PORT = 4567;

const HEADER_BYTES = 12;
const ID_BYTES = 28;
const REQUEST_BYTES = 20;
const PAGE_REQUEST_BYTES = 16;
const REPLY_BYTES = 20;
const DRAW_OPERATION_BYTES = 16;
const PAGE_STATE_BYTES = 16;
const PAGE_VECTOR_BYTES = 4;
const ID_OFFSET_BYTES = 8;
const DOP_HEADER_BYTES = 8;
const TRUNCATED = ' [|wb]';
const INVALID = ' (invalid)';

const TYPE_DRAW_OPERATION = 0;
const TYPE_ID = 1;
const TYPE_REPAIR_REQUEST = 2;
const TYPE_REPAIR_REPLY = 3;
const TYPE_KILL = 4;
const TYPE_PAGE_REQUEST = 5;
const TYPE_PAGE_REPLY = 7;
const OPERATION_SKIP = 14;
const OPERATION_HOLE = 15;

const OPERATIONS: Readonly<Record<number, string>> = {
  2: 'RECT', 3: 'LINE', 4: 'ML', 5: 'DEL', 6: 'XFORM', 7: 'ELL', 8: 'CHAR', 9: 'STR', 10: 'NOP', 11: 'PSCODE', 12: 'PSCOMP', 13: 'REF', 14: 'SKIP', 15: 'HOLE',
};

class Invalid extends Error {}

export function wbText(bytes: readonly number[], length: number, verbose: number, host: (address: string) => string): string {
  let text = '';
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const u16 = (index: number): number => (byteAt(index) << 8) | byteAt(index + 1);
  const u32 = (index: number): number => ((byteAt(index) << 24) | (byteAt(index + 1) << 16) | (byteAt(index + 2) << 8) | byteAt(index + 3)) >>> 0;
  const address = (index: number): string => host(`${byteAt(index)}.${byteAt(index + 1)}.${byteAt(index + 2)}.${byteAt(index + 3)}`);
  const need = (index: number, count: number): void => {
    if (index + count > bytes.length) throw new LongjmpTruncated();
  };
  const idOffsets = (start: number, count: number): number => {
    let separator = '<';
    let cursor = start;
    for (let i = 0; i < count; i++) {
      text += `${separator}${address(cursor)}:${u32(cursor + 4)}`;
      separator = ',';
      cursor += ID_OFFSET_BYTES;
    }
    return cursor;
  };
  const operations = (start: number, firstSequence: number, lastSequence: number): void => {
    let header = start + DRAW_OPERATION_BYTES;
    text += ' <';
    for (let sequence = firstSequence; sequence <= lastSequence; sequence = (sequence + 1) >>> 0) {
      const type = byteAt(header + 7);
      text += ` ${OPERATIONS[type] ?? `dop-${type}!`}`;
      if (type === OPERATION_SKIP || type === OPERATION_HOLE) {
        const timestamp = u32(header);
        text += `${(timestamp - sequence + 1) >>> 0}`;
        if (sequence > timestamp || timestamp > lastSequence) {
          text += '[|]';
          if (timestamp < sequence) return;
        }
        sequence = timestamp;
      }
      const bodyLength = u16(header + 4);
      header += Math.ceil((bodyLength + DOP_HEADER_BYTES) / 4) * 4;
    }
    text += ' >';
  };
  const identification = (start: number, remaining: number): void => {
    text += ' wb-id:';
    if (remaining < ID_BYTES) throw new Invalid();
    let left = remaining - ID_BYTES;
    text += ` ${u32(start + 12)}/${address(start + 16)}:${u32(start + 20)} (max ${u32(start)}/${address(start + 4)}:${u32(start + 8)}) `;
    need(start, ID_BYTES);
    const count = u16(start + 24);
    if (left < ID_OFFSET_BYTES * count) throw new Invalid();
    left -= ID_OFFSET_BYTES * count;
    const sitename = idOffsets(start + ID_BYTES, count);
    text += '> "';
    for (let i = 0; i < left; i++) {
      const byte = byteAt(sitename + i);
      if (byte === 0) break;
      text += printableByte(byte);
    }
    text += '"';
  };
  const repairRequest = (start: number, remaining: number): void => {
    text += ' wb-rreq:';
    if (remaining < REQUEST_BYTES) throw new Invalid();
    text += ` please repair ${address(start)} ${address(start + 4)}:${u32(start + 8)}<${u32(start + 12)}:${u32(start + 16)}>`;
  };
  const pageRequest = (start: number, remaining: number): void => {
    text += ' wb-preq:';
    if (remaining < PAGE_REQUEST_BYTES) throw new Invalid();
    text += ` need ${u32(start + 8)}/${address(start)}:${u32(start + 4)}`;
    need(start, PAGE_REQUEST_BYTES);
  };
  const pageReply = (start: number, remaining: number): void => {
    text += ' wb-prep:';
    if (remaining < PAGE_VECTOR_BYTES) throw new Invalid();
    let count = u32(start);
    let state = start + PAGE_VECTOR_BYTES;
    while (count !== 0) {
      text += ` ${u32(state)}/${address(state + 4)}:${u32(state + 8)}`;
      need(state, PAGE_STATE_BYTES);
      const identifiers = byteAt(state + 12);
      state = idOffsets(state + PAGE_STATE_BYTES, identifiers);
      text += '>';
      count = (count - 1) >>> 0;
    }
  };
  const repairReply = (start: number, remaining: number): void => {
    text += ' wb-rrep:';
    if (remaining < REPLY_BYTES) throw new Invalid();
    const dop = start + 4;
    text += ` for ${address(start)} ${address(dop)}:${u32(dop + 4)}<${u32(dop + 8)}:${u32(dop + 12)}>`;
    verboseOperations(dop);
  };
  const verboseOperations = (dop: number): void => {
    if (verbose) operations(dop, u32(dop + 8), u32(dop + 12));
  };
  const drawOperation = (start: number, remaining: number): void => {
    text += ' wb-dop:';
    if (remaining < DRAW_OPERATION_BYTES) throw new Invalid();
    text += ` ${address(start)}:${u32(start + 4)}<${u32(start + 8)}:${u32(start + 12)}>`;
    verboseOperations(start);
  };
  return ((): string => {
    try {
      if (length < HEADER_BYTES) throw new Invalid();
      need(0, HEADER_BYTES);
      const remaining = length - HEADER_BYTES;
      if (byteAt(11)) text += '*';
      const type = byteAt(10);
      switch (type) {
        case TYPE_KILL:
          text += ' wb-kill';
          return text;
        case TYPE_ID: identification(HEADER_BYTES, remaining); break;
        case TYPE_REPAIR_REQUEST: repairRequest(HEADER_BYTES, remaining); break;
        case TYPE_REPAIR_REPLY: repairReply(HEADER_BYTES, remaining); break;
        case TYPE_DRAW_OPERATION: drawOperation(HEADER_BYTES, remaining); break;
        case TYPE_PAGE_REQUEST: pageRequest(HEADER_BYTES, remaining); break;
        case TYPE_PAGE_REPLY: pageReply(HEADER_BYTES, remaining); break;
        default:
          text += ` wb-${type}!`;
          throw new Invalid();
      }
    } catch (error) {
      if (error instanceof Truncated) return text + TRUNCATED;
      if (error instanceof Invalid) return text + INVALID;
      throw error;
    }
    return text;
  })();
}
