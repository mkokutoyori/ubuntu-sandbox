import { routeDistinguisher } from './TcpdumpBgp';
import { hexPrintLines } from './TcpdumpHex';
import { ntpTimestampText } from './TcpdumpNtp';
import { SMI_VENDORS } from './TcpdumpRadiusTables';
import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const COMMON_HEADER_BYTES = 32;
const TLV_HEADER_BYTES = 4;
const TOO_SHORT = '\n\t\t packet is too short';
const TRUNCATED = ' [|lspping]';
const UDP_PORT = 3503;

const MESSAGE_TYPES: Readonly<Record<number, string>> = { 1: 'MPLS Echo Request', 2: 'MPLS Echo Reply' };
const REPLY_MODES: Readonly<Record<number, string>> = {
  1: 'Do not reply', 2: 'Reply via an IPv4/IPv6 UDP packet', 3: 'Reply via an IPv4/IPv6 UDP packet with Router Alert',
  4: 'Reply via application level control channel',
};
const RETURN_CODES: Readonly<Record<number, string>> = {
  0: 'No return code or return code contained in the Error Code TLV', 1: 'Malformed echo request received',
  2: 'One or more of the TLVs was not understood', 3: 'Replying router is an egress for the FEC at stack depth',
  4: 'Replying router has no mapping for the FEC at stack depth', 5: 'Reserved', 6: 'Reserved', 7: 'Reserved',
  8: 'Label switched at stack-depth', 9: 'Label switched but no MPLS forwarding at stack-depth',
  10: 'Mapping for this FEC is not the given label at stack depth', 11: 'No label entry at stack-depth',
  12: 'Protocol not associated with interface at FEC stack depth',
  13: 'Premature termination of ping due to label stack shrinking to a single label',
};
const RETURN_CODES_WITH_SUBCODE = new Set([3, 4, 8, 10, 11, 12]);
const TLV_NAMES: Readonly<Record<number, string>> = {
  1: 'Target FEC Stack', 2: 'Downstream Mapping', 3: 'Pad', 9: 'Error Code', 5: 'Vendor Enterprise Code',
  7: 'Interface Label Stack', 10: 'Reply TOS Byte', 15: 'BFD Discriminator', 0xfc00: 'Vendor Private Code',
};
const SUBTLV_NAMES: Readonly<Record<number, string>> = {
  1: 'LDP IPv4 prefix', 2: 'LDP IPv6 prefix', 3: 'RSVP IPv4 Session Query', 4: 'RSVP IPv6 Session Query', 5: 'Reserved',
  6: 'VPN IPv4 prefix', 7: 'VPN IPv6 prefix', 8: 'L2 VPN endpoint', 9: 'FEC 128 pseudowire (old)', 10: 'FEC 128 pseudowire',
  12: 'BGP labeled IPv4 prefix', 13: 'BGP labeled IPv6 prefix',
};
const ADDRESS_TYPES: Readonly<Record<number, string>> = { 1: 'IPv4', 2: 'Unnumbered IPv4', 3: 'IPv6', 4: 'IPv6' };
const PW_TYPES: Readonly<Record<number, string>> = {
  0x0000: 'Reserved', 0x0001: 'Frame Relay DLCI (Martini Mode)', 0x0002: 'ATM AAL5 SDU VCC transport',
  0x0003: 'ATM transparent cell transport', 0x0004: 'Ethernet VLAN', 0x0005: 'Ethernet', 0x0006: 'Cisco-HDLC', 0x0007: 'PPP',
  0x0008: 'SONET/SDH Circuit Emulation Service over MPLS', 0x0009: 'ATM n-to-one VCC cell transport',
  0x000a: 'ATM n-to-one VPC cell transport', 0x000b: 'IP Layer2 Transport', 0x000c: 'ATM one-to-one VCC Cell Mode',
  0x000d: 'ATM one-to-one VPC Cell Mode', 0x000e: 'ATM AAL5 PDU VCC transport', 0x000f: 'Frame-Relay Port mode',
  0x0010: 'SONET/SDH Circuit Emulation over Packet', 0x0011: 'Structure-agnostic E1 over Packet',
  0x0012: 'Structure-agnostic T1 (DS1) over Packet', 0x0013: 'Structure-agnostic E3 over Packet',
  0x0014: 'Structure-agnostic T3 (DS3) over Packet', 0x0015: 'CESoPSN basic mode', 0x0016: 'TDMoIP basic mode',
  0x0017: 'CESoPSN TDM with CAS', 0x0018: 'TDMoIP TDM with CAS', 0x0019: 'Frame Relay DLCI', 0x0040: 'IP-interworking',
};

export type AddressName = (address: string) => string;

class TooShort extends Error {}

class Stop extends Error {}

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  u8(at: number): number {
    if (at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  check(at: number, length: number): void {
    if (length > 0) this.u8(at + length - 1);
  }
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function named(table: Readonly<Record<number, string>>, value: number): string {
  return table[value] ?? 'unknown';
}

function ipv4(r: Reader, at: number, name: AddressName): string {
  r.u32(at);
  return name([0, 1, 2, 3].map((i) => r.bytes[at + i]).join('.'));
}

function ipv6(r: Reader, at: number): string {
  r.check(at, 16);
  return ipv6Text(r.bytes, at);
}

function unknownData(r: Reader, at: number, length: number, ident: string): string {
  r.check(at, length);
  return hexPrintLines(r.bytes.slice(at, at + length), ident);
}

interface SubTlvShape {
  readonly length: number;
  readonly text: (at: number) => string;
}

function subTlvShape(r: Reader, type: number, name: AddressName): SubTlvShape | null {
  switch (type) {
    case 1: case 12:
      return { length: 5, text: (at) => `\n\t      ${ipv4(r, at, name)}/${r.u8(at + 4)}` };
    case 2: case 13:
      return { length: 17, text: (at) => `\n\t      ${ipv6(r, at)}/${r.u8(at + 16)}` };
    case 3:
      return {
        length: 20,
        text: (at) => `\n\t      tunnel end-point ${ipv4(r, at, name)}, tunnel sender ${ipv4(r, at + 12, name)}, lsp-id 0x${hex(r.u16(at + 18), 4)}`
          + `\n\t      tunnel-id 0x${hex(r.u16(at + 6), 4)}, extended tunnel-id ${ipv4(r, at + 8, name)}`,
      };
    case 4:
      return {
        length: 56,
        text: (at) => `\n\t      tunnel end-point ${ipv6(r, at)}, tunnel sender ${ipv6(r, at + 36)}, lsp-id 0x${hex(r.u16(at + 54), 4)}`
          + `\n\t      tunnel-id 0x${hex(r.u16(at + 18), 4)}, extended tunnel-id ${ipv6(r, at + 20)}`,
      };
    case 6:
      return { length: 13, text: (at) => `\n\t      RD: ${routeDistinguisher(r.bytes, at)}, ${ipv4(r, at + 8, name)}/${r.u8(at + 12)}` };
    case 7:
      return { length: 25, text: (at) => `\n\t      RD: ${routeDistinguisher(r.bytes, at)}, ${ipv6(r, at + 8)}/${r.u8(at + 24)}` };
    case 8:
      return {
        length: 14,
        text: (at) => `\n\t      RD: ${routeDistinguisher(r.bytes, at)}, Sender VE ID: ${r.u16(at + 8)}, Receiver VE ID: ${r.u16(at + 10)}`
          + `\n\t      Encapsulation Type: ${named(PW_TYPES, r.u16(at + 12))} (${r.u16(at + 12)})`,
      };
    case 9:
      return {
        length: 10,
        text: (at) => `\n\t      Remote PE: ${ipv4(r, at, name)}\n\t      PW ID: 0x${hex(r.u32(at + 4), 8)}, PW Type: ${named(PW_TYPES, r.u16(at + 8))} (${r.u16(at + 8)})`,
      };
    case 10:
      return {
        length: 14,
        text: (at) => `\n\t      Sender PE: ${ipv4(r, at, name)}, Remote PE: ${ipv4(r, at + 4, name)}`
          + `\n\t      PW ID: 0x${hex(r.u32(at + 8), 8)}, PW Type: ${named(PW_TYPES, r.u16(at + 12))} (${r.u16(at + 12)})`,
      };
    default:
      return null;
  }
}

function targetFecStack(r: Reader, start: number, length: number, verbose: number, name: AddressName, emit: (text: string) => void): boolean {
  let at = start;
  let left = length;
  while (left !== 0) {
    if (left < TLV_HEADER_BYTES) {
      emit('\n\t      TLV is too short');
      return true;
    }
    const type = r.u16(at);
    let subLength = r.u16(at + 2);
    const value = at + TLV_HEADER_BYTES;
    if (left < subLength + TLV_HEADER_BYTES) {
      emit('\n\t      TLV is too short');
      return true;
    }
    r.check(value, subLength);
    emit(`\n\t    ${SUBTLV_NAMES[type] ?? 'Unknown'} subTLV (${type}), length: ${subLength}`);
    const shape = subTlvShape(r, type, name);
    let dump = shape === null;
    if (shape !== null) {
      if (subLength !== shape.length) {
        emit(`\n\t      invalid subTLV length, should be ${shape.length}`);
        dump = true;
      } else {
        emit(shape.text(value));
      }
    }
    if (verbose > 1 || dump) emit(unknownData(r, value, subLength, '\n\t      '));
    if (subLength % 4) {
      subLength += 4 - (subLength % 4);
      if (left < subLength + TLV_HEADER_BYTES) {
        emit('\n\t\t TLV is too short');
        throw new Stop();
      }
    }
    at += subLength;
    left -= subLength + TLV_HEADER_BYTES;
  }
  return false;
}

function downstreamMapping(r: Reader, start: number, length: number, name: AddressName, emit: (text: string) => void): void {
  const shortError = (): never => {
    emit('\n\t      TLV is too short');
    throw new TooShort();
  };
  let at = start;
  let left = length;
  if (left < 4) shortError();
  r.check(at, 4);
  const addressType = r.u8(at + 2);
  emit(`\n\t    MTU: ${r.u16(at)}, Address-Type: ${named(ADDRESS_TYPES, addressType)} (${addressType})`);
  if (addressType === 1) {
    if (left < 12) shortError();
    r.check(at, 12);
    emit(`\n\t    Downstream IP: ${ipv4(r, at + 4, name)}\n\t    Downstream Interface IP: ${ipv4(r, at + 8, name)}`);
    at += 12;
    left -= 12;
  } else if (addressType === 2) {
    if (left < 12) shortError();
    r.check(at, 12);
    emit(`\n\t    Downstream IP: ${ipv4(r, at + 4, name)}\n\t    Downstream Interface Index: 0x${hex(r.u32(at + 8), 8)}`);
    at += 12;
    left -= 12;
  } else if (addressType === 3) {
    if (left < 36) shortError();
    r.check(at, 36);
    emit(`\n\t    Downstream IP: ${ipv6(r, at + 4)}\n\t    Downstream Interface IP: ${ipv6(r, at + 20)}`);
    at += 36;
    left -= 36;
  } else if (addressType === 4) {
    if (left < 24) shortError();
    r.check(at, 24);
    emit(`\n\t    Downstream IP: ${ipv6(r, at + 4)}\n\t    Downstream Interface Index: 0x${hex(r.u32(at + 20), 8)}`);
    at += 24;
    left -= 24;
  }
  if (left < 4) shortError();
  r.check(at, 4);
}

function tlvs(r: Reader, length: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  let at = COMMON_HEADER_BYTES;
  let left = length - COMMON_HEADER_BYTES;
  while (left !== 0) {
    if (left < TLV_HEADER_BYTES) throw new TooShort();
    const type = r.u16(at);
    let tlvLength = r.u16(at + 2);
    emit(`\n\t  ${TLV_NAMES[type] ?? 'Unknown'} TLV (${type}), length: ${tlvLength}`);
    if (tlvLength === 0) {
      at += TLV_HEADER_BYTES;
      left -= TLV_HEADER_BYTES;
      continue;
    }
    const value = at + TLV_HEADER_BYTES;
    if (left < tlvLength + TLV_HEADER_BYTES) throw new TooShort();
    r.check(value, tlvLength);
    let dump = false;
    try {
      if (type === 1) {
        dump = targetFecStack(r, value, tlvLength, verbose, name, emit);
      } else if (type === 2) {
        downstreamMapping(r, value, tlvLength, name, emit);
        dump = true;
      } else if (type === 15) {
        if (tlvLength < 4) {
          emit('\n\t      TLV is too short');
          dump = true;
        } else {
          emit(`\n\t    BFD Discriminator 0x${hex(r.u32(value), 8)}`);
        }
      } else if (type === 5) {
        if (tlvLength < 4) {
          emit('\n\t      TLV is too short');
          dump = true;
        } else {
          const vendor = r.u32(value);
          emit(`\n\t    Vendor: ${SMI_VENDORS[vendor] ?? 'Unknown'} (0x${hex(vendor, 4)})`);
        }
      } else if (verbose <= 1) {
        emit(unknownData(r, value, tlvLength, '\n\t    '));
      }
    } catch (error) {
      if (!(error instanceof TooShort)) throw error;
      dump = true;
    }
    if (verbose > 1 || dump) emit(unknownData(r, value, tlvLength, '\n\t    '));
    if (tlvLength % 4) {
      tlvLength += 4 - (tlvLength % 4);
      if (left < tlvLength + TLV_HEADER_BYTES) throw new TooShort();
    }
    at += tlvLength + TLV_HEADER_BYTES;
    left -= tlvLength + TLV_HEADER_BYTES;
  }
}

function print(r: Reader, length: number, verbose: number, name: AddressName, emit: (text: string) => void): void {
  if (length < COMMON_HEADER_BYTES) throw new TooShort();
  r.check(0, COMMON_HEADER_BYTES);
  const version = r.u16(0);
  if (version !== 1) {
    emit(`LSP-PING version ${version} packet not supported`);
    return;
  }
  const messageType = r.u8(4);
  if (verbose < 1) {
    emit(`LSP-PINGv${version}, ${MESSAGE_TYPES[messageType] ?? `unknown (${messageType})`}, seq ${r.u32(12)}, length: ${length}`);
    return;
  }
  const replyMode = r.u8(5);
  emit(`\n\tLSP-PINGv${version}, msg-type: ${named(MESSAGE_TYPES, messageType)} (${messageType}), length: ${length}\n\t  reply-mode: ${named(REPLY_MODES, replyMode)} (${replyMode})`);
  const code = r.u8(6);
  const subcode = r.u8(7);
  if (RETURN_CODES_WITH_SUBCODE.has(code)) emit(`\n\t  Return Code: ${named(RETURN_CODES, code)} ${subcode} (${code})\n\t  Return Subcode: (${subcode})`);
  else emit(`\n\t  Return Code: ${named(RETURN_CODES, code)} (${code})\n\t  Return Subcode: (${subcode})`);
  emit(`\n\t  Sender Handle: 0x${hex(r.u32(8), 8)}, Sequence: ${r.u32(12)}`);
  emit(`\n\t  Sender Timestamp: ${ntpTimestampText(r.bytes, 16)} `);
  emit('Receiver Timestamp: ');
  emit(r.u32(24) === 0 && r.u32(28) === 0 ? 'no timestamp' : ntpTimestampText(r.bytes, 24));
  tlvs(r, length, verbose, name, emit);
}

export function isLsppingPort(port: number): boolean {
  return port === UDP_PORT;
}

export function lsppingText(bytes: readonly number[], length: number, verbose: number, name: AddressName): string {
  let text = '';
  try {
    print(new Reader(bytes), length, verbose, name, (piece) => { text += piece; });
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    if (error instanceof TooShort) return text + TOO_SHORT;
    if (error instanceof Stop) return text;
    throw error;
  }
  return text;
}
