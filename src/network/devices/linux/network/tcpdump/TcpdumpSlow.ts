import { hexPrintLines } from './TcpdumpHex';
import { ouiName } from './TcpdumpNames';
import { bitTokens, type BitToken } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const PROTO_LACP = 1;
const PROTO_MARKER = 2;
const PROTO_OAM = 3;
const SUPPORTED_VERSION = 1;
const TLV_HEADER_BYTES = 2;
const ACTOR_PARTNER_VALUE_BYTES = 18;
const COLLECTOR_VALUE_BYTES = 2 + 12;
const MARKER_VALUE_BYTES = 2 + 6 + 4 + 2;
const OAM_INFO_BYTES = 16;
const OAM_LINK_EVENT_BYTES = 40;
const TRUNCATED = ' [|slow]';
const TOO_SHORT = '\n\t\t packet is too short';
const PARSER_MASK = 0x3;
const MUX_MASK = 0x4;
const PDU_SIZE_MASK = 0x7ff;

const PROTO_NAMES: Readonly<Record<number, string>> = { 1: 'LACP', 2: 'MARKER', 3: 'OAM' };
const TLV_NAMES: Readonly<Record<number, string>> = {
  [(PROTO_LACP << 8) + 0]: 'Terminator',
  [(PROTO_LACP << 8) + 1]: 'Actor Information',
  [(PROTO_LACP << 8) + 2]: 'Partner Information',
  [(PROTO_LACP << 8) + 3]: 'Collector Information',
  [(PROTO_MARKER << 8) + 0]: 'Terminator',
  [(PROTO_MARKER << 8) + 1]: 'Marker Information',
};
const LACP_STATE: readonly BitToken[] = [
  [0x01, 'Activity'], [0x02, 'Timeout'], [0x04, 'Aggregation'], [0x08, 'Synchronization'],
  [0x10, 'Collecting'], [0x20, 'Distributing'], [0x40, 'Default'], [0x80, 'Expired'],
];
const OAM_FLAGS: readonly BitToken[] = [
  [0x0001, 'Link Fault'], [0x0002, 'Dying Gasp'], [0x0004, 'Critical Event'], [0x0008, 'Local Evaluating'],
  [0x0010, 'Local Stable'], [0x0020, 'Remote Evaluating'], [0x0040, 'Remote Stable'],
];
const OAM_CODES: Readonly<Record<number, string>> = {
  0x00: 'Information', 0x01: 'Event Notification', 0x02: 'Variable Request', 0x03: 'Variable Response',
  0x04: 'Loopback Control', 0xfe: 'Vendor Private',
};
const OAM_INFO_TYPES: Readonly<Record<number, string>> = {
  0x00: 'End of TLV marker', 0x01: 'Local', 0x02: 'Remote', 0xfe: 'Organization specific',
};
const OAM_PARSER_ACTIONS: Readonly<Record<number, string>> = { 0: 'forwarding', 1: 'looping back', 2: 'discarding', 3: 'reserved' };
const OAM_MUX_ACTIONS: Readonly<Record<number, string>> = { 0: 'forwarding', 4: 'discarding' };
const OAM_CONFIG: readonly BitToken[] = [
  [0x01, 'Active'], [0x02, 'Unidirectional'], [0x04, 'Remote-Loopback'], [0x08, 'Link-Events'], [0x10, 'Variable-Retrieval'],
];
const OAM_LINK_EVENTS: Readonly<Record<number, string>> = {
  0x00: 'End of TLV marker', 0x01: 'Errored Symbol Period Event', 0x02: 'Errored Frame Event',
  0x03: 'Errored Frame Period Event', 0x04: 'Errored Frame Seconds Summary Event', 0xfe: 'Organization specific',
};
const OAM_LOOPBACK_COMMANDS: Readonly<Record<number, string>> = { 1: 'Enable OAM Remote Loopback', 2: 'Disable OAM Remote Loopback' };

export type EtherName = (mac: string) => string;

class TooShort extends Error {}

function u8(bytes: readonly number[], at: number): number {
  if (at >= bytes.length) throw new LongjmpTruncated();
  return bytes[at];
}

function u16(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 8) | u8(bytes, at + 1);
}

function u24(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 16) | (u8(bytes, at + 1) << 8) | u8(bytes, at + 2);
}

function u32(bytes: readonly number[], at: number): number {
  return ((u8(bytes, at) << 24) | (u8(bytes, at + 1) << 16) | (u8(bytes, at + 2) << 8) | u8(bytes, at + 3)) >>> 0;
}

function u64(bytes: readonly number[], at: number): bigint {
  return (BigInt(u32(bytes, at)) << 32n) | BigInt(u32(bytes, at + 4));
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function macText(bytes: readonly number[], at: number, name: EtherName): string {
  const octets: string[] = [];
  for (let i = 0; i < 6; i++) octets.push(hex(u8(bytes, at + i), 2));
  return name(octets.join(':'));
}

function check(bytes: readonly number[], at: number, length: number): void {
  if (length > 0) u8(bytes, at + length - 1);
}

function unknownData(bytes: readonly number[], at: number, length: number, ident: string): string {
  check(bytes, at, length);
  return hexPrintLines(bytes.slice(at, at + length), ident);
}

function markerLacpTlvs(bytes: readonly number[], start: number, length: number, subtype: number, verbose: number, name: EtherName, emit: (text: string) => void): void {
  let at = start;
  let remaining = length;
  while (remaining > 0) {
    if (remaining < TLV_HEADER_BYTES) throw new TooShort();
    const type = u8(bytes, at);
    const tlvLength = u8(bytes, at + 1);
    emit(`\n\t${TLV_NAMES[(subtype << 8) + type] ?? 'Unknown'} TLV (0x${hex(type, 2)}), length ${tlvLength}`);
    if (type === 0) return;
    if (tlvLength < TLV_HEADER_BYTES) {
      emit(`\n\t    ERROR: illegal length - should be >= ${TLV_HEADER_BYTES}`);
      return;
    }
    if (remaining < tlvLength) throw new TooShort();
    check(bytes, at, tlvLength);
    const value = at + TLV_HEADER_BYTES;
    const valueLength = tlvLength - TLV_HEADER_BYTES;
    const key = (subtype << 8) + type;
    const actorOrPartner = key === (PROTO_LACP << 8) + 1 || key === (PROTO_LACP << 8) + 2;
    const collector = key === (PROTO_LACP << 8) + 3;
    const marker = key === (PROTO_MARKER << 8) + 1;
    if (actorOrPartner || collector || marker) {
      const expected = actorOrPartner ? ACTOR_PARTNER_VALUE_BYTES : collector ? COLLECTOR_VALUE_BYTES : MARKER_VALUE_BYTES;
      if (valueLength !== expected) {
        emit(`\n\t    ERROR: illegal length - should be ${TLV_HEADER_BYTES + expected}`);
      } else if (actorOrPartner) {
        emit(`\n\t  System ${macText(bytes, value + 2, name)}, System Priority ${u16(bytes, value)}, Key ${u16(bytes, value + 8)}`
          + `, Port ${u16(bytes, value + 12)}, Port Priority ${u16(bytes, value + 10)}\n\t  State Flags [${bitTokens(LACP_STATE, u8(bytes, value + 14))}]`);
      } else if (collector) {
        emit(`\n\t  Max Delay ${u16(bytes, value)}`);
      } else {
        emit(`\n\t  Request System ${macText(bytes, value + 2, name)}, Request Port ${u16(bytes, value)}, Request Transaction ID 0x${hex(u32(bytes, value + 8), 8)}`);
      }
    } else if (verbose <= 1) {
      emit(unknownData(bytes, value, valueLength, '\n\t  '));
    }
    if (verbose > 1) emit(unknownData(bytes, value, valueLength, '\n\t  '));
    at += tlvLength;
    remaining -= tlvLength;
  }
}

function oamInformation(bytes: readonly number[], start: number, length: number, verbose: number, emit: (text: string) => void): void {
  let at = start;
  let remaining = length;
  while (remaining > 0) {
    if (remaining < TLV_HEADER_BYTES) throw new TooShort();
    const type = u8(bytes, at);
    const tlvLength = u8(bytes, at + 1);
    emit(`\n\t  ${OAM_INFO_TYPES[type] ?? 'Reserved'} Information Type (${type}), length ${tlvLength}`);
    if (type === 0) return;
    if (tlvLength < TLV_HEADER_BYTES) {
      emit(`\n\t    ERROR: illegal length - should be >= ${TLV_HEADER_BYTES}`);
      return;
    }
    if (remaining < tlvLength) throw new TooShort();
    check(bytes, at, tlvLength);
    let dump = true;
    if (type === 0x01 || type === 0x02) {
      if (u8(bytes, at + 1) !== OAM_INFO_BYTES) {
        emit(`\n\t    ERROR: illegal length - should be ${OAM_INFO_BYTES}`);
      } else {
        dump = false;
        const state = u8(bytes, at + 5);
        emit(`\n\t    OAM-Version ${u8(bytes, at + 2)}, Revision ${u16(bytes, at + 3)}`);
        emit(`\n\t    State-Parser-Action ${OAM_PARSER_ACTIONS[state & PARSER_MASK] ?? 'Reserved'}, State-MUX-Action ${OAM_MUX_ACTIONS[state & MUX_MASK] ?? 'Reserved'}`);
        emit(`\n\t    OAM-Config Flags [${bitTokens(OAM_CONFIG, u8(bytes, at + 6))}], OAM-PDU-Config max-PDU size ${u16(bytes, at + 7) & PDU_SIZE_MASK}`);
        const oui = u24(bytes, at + 9);
        emit(`\n\t    OUI ${ouiName(oui)} (0x${hex(oui, 6)}), Vendor-Private 0x${hex(u32(bytes, at + 12), 8)}`);
      }
    }
    if (verbose > 1 || dump) emit(unknownData(bytes, at, tlvLength, '\n\t  '));
    remaining -= tlvLength;
    at += tlvLength;
  }
}

function oamEvents(bytes: readonly number[], start: number, length: number, verbose: number, emit: (text: string) => void): void {
  let at = start;
  let remaining = length;
  if (remaining < 2) throw new TooShort();
  emit(`\n\t  Sequence Number ${u16(bytes, at)}`);
  at += 2;
  remaining -= 2;
  while (remaining > 0) {
    if (remaining < TLV_HEADER_BYTES) throw new TooShort();
    const type = u8(bytes, at);
    const tlvLength = u8(bytes, at + 1);
    emit(`\n\t  ${OAM_LINK_EVENTS[type] ?? 'Reserved'} Link Event Type (${type}), length ${tlvLength}`);
    if (type === 0) return;
    if (tlvLength < TLV_HEADER_BYTES) {
      emit(`\n\t    ERROR: illegal length - should be >= ${TLV_HEADER_BYTES}`);
      return;
    }
    if (remaining < tlvLength) throw new TooShort();
    check(bytes, at, tlvLength);
    let dump = true;
    if (type >= 0x01 && type <= 0x04) {
      if (u8(bytes, at + 1) !== OAM_LINK_EVENT_BYTES) {
        emit(`\n\t    ERROR: illegal length - should be ${OAM_LINK_EVENT_BYTES}`);
      } else {
        dump = false;
        emit(`\n\t    Timestamp ${u16(bytes, at + 2) * 100} ms, Errored Window ${u64(bytes, at + 4)}`
          + `\n\t    Errored Threshold ${u64(bytes, at + 12)}`
          + `\n\t    Errors ${u64(bytes, at + 20)}`
          + `\n\t    Error Running Total ${u64(bytes, at + 28)}`
          + `\n\t    Event Running Total ${u32(bytes, at + 36)}`);
      }
    }
    if (verbose > 1 || dump) emit(unknownData(bytes, at, tlvLength, '\n\t  '));
    remaining -= tlvLength;
    at += tlvLength;
  }
}

function oam(bytes: readonly number[], start: number, length: number, verbose: number, emit: (text: string) => void): void {
  if (length < 3) throw new TooShort();
  check(bytes, start, 3);
  const flags = u16(bytes, start);
  const code = u8(bytes, start + 2);
  emit(`\n\tCode ${OAM_CODES[code] ?? `Unknown (${code})`} OAM PDU, Flags [${bitTokens(OAM_FLAGS, flags)}]`);
  const at = start + 3;
  const remaining = length - 3;
  if (code === 0x00) {
    oamInformation(bytes, at, remaining, verbose, emit);
  } else if (code === 0x01) {
    oamEvents(bytes, at, remaining, verbose, emit);
  } else if (code === 0x04) {
    if (remaining < 1) throw new TooShort();
    const command = u8(bytes, at);
    emit(`\n\t  Command ${OAM_LOOPBACK_COMMANDS[command] ?? 'Unknown'} (${command})`);
  } else if (verbose <= 1) {
    emit(unknownData(bytes, at, remaining, '\n\t  '));
  }
}

function print(bytes: readonly number[], length: number, verbose: number, name: EtherName, emit: (text: string) => void): void {
  if (length < 1) throw new TooShort();
  const subtype = u8(bytes, 0);
  let version: number | null = null;
  if (subtype === PROTO_LACP || subtype === PROTO_MARKER) {
    if (length < 2) throw new TooShort();
    version = u8(bytes, 1);
    if (version !== SUPPORTED_VERSION) {
      emit(`${PROTO_NAMES[subtype]} version ${version} packet not supported`);
      return;
    }
  }
  const label = PROTO_NAMES[subtype] ?? `unknown (${subtype})`;
  emit(version === null ? `${label}, length ${length}` : `${label}v${version}, length ${length}`);
  if (subtype !== PROTO_LACP && subtype !== PROTO_MARKER && subtype !== PROTO_OAM) {
    emit(unknownData(bytes, 0, length, '\n\t'));
    return;
  }
  if (verbose === 0) return;
  if (subtype === PROTO_OAM) oam(bytes, 1, length - 1, verbose, emit);
  else markerLacpTlvs(bytes, 2, length - 2, subtype, verbose, name, emit);
}

export function slowText(bytes: readonly number[], length: number, verbose: number, name: EtherName): string {
  let text = '';
  try {
    print(bytes, length, verbose, name, (piece) => { text += piece; });
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    if (error instanceof TooShort) return text + (verbose === 0 ? ' (packet is too short)' : TOO_SHORT);
    throw error;
  }
  return text;
}
