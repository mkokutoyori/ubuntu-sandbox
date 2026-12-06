import { hexAndAsciiLines } from './TcpdumpHex';
import { Truncated } from './TcpdumpTruncated';

export const SCTP_PROTOCOL = 132;

const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 4;
const DATA_HEADER_BYTES = 12;
const INIT_BYTES = 16;
const SACK_BYTES = 12;
const GAP_BYTES = 4;
const TRUNCATED = ' [|sctp]';

const CHUNK_DATA = 0x00;
const CHUNK_INITIATION = 0x01;
const CHUNK_INITIATION_ACK = 0x02;
const CHUNK_SELECTIVE_ACK = 0x03;

const FRAGMENT_LAST = 0x01;
const FRAGMENT_FIRST = 0x02;
const UNORDERED = 0x04;

const FORCES_CHANNELS: Readonly<Record<number, string>> = { 6704: 'ForCES HP', 6705: 'ForCES MP', 6706: 'ForCES LP' };
const FORCES_PAYLOAD_IDS = new Set([21, 22, 23]);
const M3UA_PAYLOAD_ID = 3;

const CHUNK_NAMES: Readonly<Record<number, string>> = {
  0x00: 'DATA', 0x01: 'INIT', 0x02: 'INIT ACK', 0x03: 'SACK', 0x04: 'HB REQ', 0x05: 'HB ACK', 0x06: 'ABORT', 0x07: 'SHUTDOWN',
  0x08: 'SHUTDOWN ACK', 0x09: 'OP ERR', 0x0a: 'COOKIE ECHO', 0x0b: 'COOKIE ACK', 0x0c: 'ECN ECHO', 0x0d: 'ECN CWR',
  0x0e: 'SHUTDOWN COMPLETE', 0xc0: 'FOR CUM TSN', 0xc1: 'REL CTRL', 0xc2: 'REL CTRL ACK',
};

const PAYLOAD_PROTOCOLS: Readonly<Record<number, string>> = {
  1: 'ISDN Q.921', 2: 'M2UA', 3: 'M3UA', 4: 'SUA', 5: 'M2PA', 6: 'V5.2', 7: 'H.248', 8: 'BICC', 9: 'TALI', 10: 'DUA', 11: 'ASAP', 12: 'ENRP',
  13: 'H.323', 14: 'Q.IPC', 15: 'SIMCO', 16: 'DDPSC', 17: 'DDPSSC', 18: 'S1AP', 19: 'RUA', 20: 'HNBAP', 21: 'ForCES HP', 22: 'ForCES MP',
  23: 'ForCES LP', 24: 'SBc-AP', 25: 'NBAP', 27: 'X2AP',
};

class Finished extends Error {}

export interface SctpContext {
  readonly source: string;
  readonly destination: string;
  readonly host: (address: string) => string;
  readonly suppressDefaultPrint: boolean;
  readonly forces?: (bytes: readonly number[], length: number) => string;
  readonly m3ua?: (bytes: readonly number[], length: number) => string;
}

export function sctpText(bytes: readonly number[], length: number, verbose: number, ctx: SctpContext): string {
  if (length < HEADER_BYTES) return `truncated-sctp - ${HEADER_BYTES - length} bytes missing!`;
  let text = '';
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new Truncated();
    return bytes[index];
  };
  const u16 = (index: number): number => (byteAt(index) << 8) | byteAt(index + 1);
  const u32 = (index: number): number => ((byteAt(index) << 24) | (byteAt(index + 1) << 16) | (byteAt(index + 2) << 8) | byteAt(index + 3)) >>> 0;
  const need = (index: number, count: number): void => {
    if (index + count > bytes.length) throw new Truncated();
  };
  try {
    need(0, HEADER_BYTES);
    const sourcePort = u16(0);
    const destinationPort = u16(2);
    text += `${ctx.host(ctx.source)}.${sourcePort} > ${ctx.host(ctx.destination)}.${destinationPort}: sctp`;
    let isForces = false;
    for (const port of [sourcePort, destinationPort]) {
      if (FORCES_CHANNELS[port] !== undefined) {
        text += `[${FORCES_CHANNELS[port]}]`;
        isForces = true;
      }
    }
    let cursor = HEADER_BYTES;
    let packetRemaining = (length - HEADER_BYTES) >>> 0;
    let separator = verbose >= 2 ? '\n\t' : ' (';
    for (let chunkCount = 0; packetRemaining !== 0; chunkCount++) {
      if (packetRemaining < CHUNK_HEADER_BYTES) {
        text += `${separator}${chunkCount + 1}) [chunk descriptor cut off at end of packet]`;
        break;
      }
      need(cursor, CHUNK_HEADER_BYTES);
      const chunkLength = u16(cursor + 2);
      if (chunkLength < CHUNK_HEADER_BYTES) {
        text += `${separator}${chunkCount + 1}) [Bad chunk length ${chunkLength}, < size of chunk descriptor]`;
        break;
      }
      let chunkRemaining = chunkLength;
      const align = chunkLength % 4 === 0 ? 0 : 4 - (chunkLength % 4);
      if (packetRemaining < align) {
        text += `${separator}${chunkCount + 1}) [Bad chunk length ${chunkLength}, > remaining data in packet]`;
        break;
      }
      need(cursor, chunkLength);
      const chunkStart = cursor;
      cursor += CHUNK_HEADER_BYTES;
      packetRemaining = (packetRemaining - CHUNK_HEADER_BYTES) >>> 0;
      chunkRemaining = (chunkRemaining - CHUNK_HEADER_BYTES) & 0xffff;
      text += `${separator}${chunkCount + 1}) `;
      const chunkId = byteAt(chunkStart);
      text += `[${CHUNK_NAMES[chunkId] ?? `Unknown chunk type: 0x${chunkId.toString(16)}`}] `;
      const bogus = (): never => {
        text += `bogus chunk length ${chunkLength}]`;
        throw new Finished();
      };
      const consume = (count: number): void => {
        cursor += count;
        packetRemaining = (packetRemaining - count) >>> 0;
        chunkRemaining = (chunkRemaining - count) & 0xffff;
      };
      switch (chunkId) {
        case CHUNK_DATA: {
          const flags = byteAt(chunkStart + 1);
          if ((flags & UNORDERED) === UNORDERED) text += '(U)';
          if ((flags & FRAGMENT_FIRST) === FRAGMENT_FIRST) text += '(B)';
          if ((flags & FRAGMENT_LAST) === FRAGMENT_LAST) text += '(E)';
          if ((flags & UNORDERED) === UNORDERED || (flags & FRAGMENT_FIRST) === FRAGMENT_FIRST || (flags & FRAGMENT_LAST) === FRAGMENT_LAST) text += ' ';
          if (chunkRemaining < DATA_HEADER_BYTES) bogus();
          const payloadId = u32(cursor + 8);
          text += `[TSN: ${u32(cursor)}] `;
          text += `[SID: ${u16(cursor + 4)}] `;
          text += `[SSEQ ${u16(cursor + 6)}] `;
          text += `[PPID ${PAYLOAD_PROTOCOLS[payloadId] ?? `0x${payloadId.toString(16)}`}] `;
          if (!isForces) isForces = FORCES_PAYLOAD_IDS.has(payloadId);
          consume(DATA_HEADER_BYTES);
          const payloadSize = chunkRemaining;
          if (payloadSize === 0) bogus();
          const payload = bytes.slice(cursor, cursor + payloadSize);
          if (isForces) text += ctx.forces?.(payload, payloadSize) ?? '';
          else if (verbose >= 2) {
            if (payloadId === M3UA_PAYLOAD_ID) text += ctx.m3ua?.(payload, payloadSize) ?? '';
            else text += ctx.suppressDefaultPrint ? '[Payload]' : `[Payload:${hexAndAsciiLines(payload, '\n\t')}]`;
          }
          consume(payloadSize);
          break;
        }
        case CHUNK_INITIATION: case CHUNK_INITIATION_ACK:
          if (chunkRemaining < INIT_BYTES) bogus();
          text += `[init tag: ${u32(cursor)}] `;
          text += `[rwnd: ${u32(cursor + 4)}] `;
          text += `[OS: ${u16(cursor + 8)}] `;
          text += `[MIS: ${u16(cursor + 10)}] `;
          text += `[init TSN: ${u32(cursor + 12)}] `;
          consume(INIT_BYTES);
          consume(chunkRemaining);
          break;
        case CHUNK_SELECTIVE_ACK: {
          if (chunkRemaining < SACK_BYTES) bogus();
          const cumulative = u32(cursor);
          const gaps = u16(cursor + 8);
          const duplicates = u16(cursor + 10);
          text += `[cum ack ${cumulative}] `;
          text += `[a_rwnd ${u32(cursor + 4)}] `;
          text += `[#gap acks ${gaps}] `;
          text += `[#dup tsns ${duplicates}] `;
          consume(SACK_BYTES);
          for (let gap = 0; chunkRemaining !== 0 && gap < gaps; consume(GAP_BYTES), gap++) {
            if (chunkRemaining < GAP_BYTES) bogus();
            text += `\n\t\t[gap ack block #${gap + 1}: start = ${(cumulative + u16(cursor)) >>> 0}, end = ${(cumulative + u16(cursor + 2)) >>> 0}] `;
          }
          for (let duplicate = 0; chunkRemaining !== 0 && duplicate < duplicates; consume(4), duplicate++) {
            if (chunkRemaining < 4) bogus();
            text += `\n\t\t[dup TSN #${duplicate + 1}: ${u32(cursor)}] `;
          }
          break;
        }
        default:
          consume(chunkRemaining);
      }
      consume(chunkRemaining);
      if (verbose < 2) separator = ', (';
      if (align !== 0) {
        need(cursor, align);
        cursor += align;
        packetRemaining = (packetRemaining - align) >>> 0;
      }
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    if (error instanceof Finished) return text;
    throw error;
  }
  return text;
}
