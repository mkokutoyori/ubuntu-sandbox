import { decodePrefix4, decodePrefix6 } from './TcpdumpBgp';
import { hexPrintLines, printableByte } from './TcpdumpHex';
import { bitTokens, ipv6Text, type BitToken } from './TcpdumpTokens';
import { Truncated as BaseTruncated } from './TcpdumpTruncated';

type AddressName = (address: string) => string;

const LDP_PORT = 646;
const COMMON_HEADER = 10;
const MESSAGE_HEADER = 8;
const VERSION = 1;
const FAMILY_IPV4 = 1;
const FAMILY_IPV6 = 2;

const MESSAGE_NAMES: Readonly<Record<number, string>> = {
  0x0001: 'Notification', 0x0100: 'Hello', 0x0200: 'Initialization', 0x0201: 'Keepalive', 0x0300: 'Address', 0x0301: 'Address Withdraw',
  0x0400: 'Label Mapping', 0x0401: 'Label Request', 0x0402: 'Label Withdraw', 0x0403: 'Label Release', 0x0404: 'Label Abort Request',
};
const TLV_NAMES: Readonly<Record<number, string>> = {
  0x0100: 'FEC', 0x0101: 'Address List', 0x0103: 'Hop Count', 0x0104: 'Path Vector', 0x0200: 'Generic Label', 0x0201: 'ATM Label',
  0x0202: 'Frame-Relay Label', 0x0300: 'Status', 0x0301: 'Extended Status', 0x0302: 'Returned PDU', 0x0303: 'Returned Message',
  0x0400: 'Common Hello Parameters', 0x0401: 'IPv4 Transport Address', 0x0402: 'Configuration Sequence Number', 0x0403: 'IPv6 Transport Address',
  0x0500: 'Common Session Parameters', 0x0501: 'ATM Session Parameters', 0x0502: 'Frame-Relay Session Parameters',
  0x0503: 'Fault-Tolerant Session Parameters', 0x0600: 'Label Request Message ID', 0x0601: 'MTU',
};
const FEC_NAMES: Readonly<Record<number, string>> = { 1: 'Wildcard', 2: 'Prefix', 3: 'Host address', 0x80: 'Martini VC' };
const FEC_PARAMETER_NAMES: Readonly<Record<number, string>> = { 1: 'MTU', 3: 'Description', 0x0c: 'VCCV' };
const VCCV_CONTROL: readonly BitToken[] = [[1, 'PWE3 control word'], [2, 'MPLS Router Alert Label'], [4, 'MPLS inner label TTL = 1']];
const VCCV_TYPES: readonly BitToken[] = [[1, 'ICMP Ping'], [2, 'LSP Ping'], [4, 'BFD']];
const FAMILY_NAMES: Readonly<Record<number, string>> = { 1: 'IPv4', 2: 'IPv6' };
const PSEUDOWIRE_TYPES: Readonly<Record<number, string>> = {
  0x0000: 'Reserved', 0x0001: 'Frame Relay DLCI (Martini Mode)', 0x0002: 'ATM AAL5 SDU VCC transport', 0x0003: 'ATM transparent cell transport',
  0x0004: 'Ethernet VLAN', 0x0005: 'Ethernet', 0x0006: 'Cisco-HDLC', 0x0007: 'PPP', 0x0008: 'SONET/SDH Circuit Emulation Service over MPLS',
  0x0009: 'ATM n-to-one VCC cell transport', 0x000a: 'ATM n-to-one VPC cell transport', 0x000b: 'IP Layer2 Transport',
  0x000c: 'ATM one-to-one VCC Cell Mode', 0x000d: 'ATM one-to-one VPC Cell Mode', 0x000e: 'ATM AAL5 PDU VCC transport', 0x000f: 'Frame-Relay Port mode',
  0x0010: 'SONET/SDH Circuit Emulation over Packet', 0x0011: 'Structure-agnostic E1 over Packet', 0x0012: 'Structure-agnostic T1 (DS1) over Packet',
  0x0013: 'Structure-agnostic E3 over Packet', 0x0014: 'Structure-agnostic T3 (DS3) over Packet', 0x0015: 'CESoPSN basic mode',
  0x0016: 'TDMoIP basic mode', 0x0017: 'CESoPSN TDM with CAS', 0x0018: 'TDMoIP TDM with CAS', 0x0019: 'Frame Relay DLCI', 0x0040: 'IP-interworking',
};

class Truncated extends BaseTruncated {
  partial = '';
}

class Invalid extends Error {}

export function isLdpPort(port: number): boolean {
  return port === LDP_PORT;
}

function u8(bytes: readonly number[], at: number): number {
  if (at < 0 || at >= bytes.length) throw new Truncated();
  return bytes[at];
}

function u16(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 8) | u8(bytes, at + 1);
}

function u32(bytes: readonly number[], at: number): number {
  return ((u16(bytes, at) << 16) | u16(bytes, at + 2)) >>> 0;
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function dotted(bytes: readonly number[], at: number, name: AddressName): string {
  u8(bytes, at + 3);
  return name(`${bytes[at]}.${bytes[at + 1]}.${bytes[at + 2]}.${bytes[at + 3]}`);
}

function tlvText(bytes: readonly number[], at: number, available: number, verbose: number, name: AddressName): { text: string; used: number } {
  const rawType = u16(bytes, at);
  const length = u16(bytes, at + 2);
  if (length + 4 > available) return { text: '\n\t\t TLV contents go past end of message', used: 0 };
  let remaining = length;
  const type = rawType & 0x3fff;
  let text = `\n\t    ${TLV_NAMES[type] ?? 'Unknown'} TLV (0x${hex(type, 4)}), length: ${length}, Flags: [${(rawType & 0x8000) !== 0 ? 'continue processing' : 'ignore'} and ${(rawType & 0x4000) !== 0 ? 'do' : "don't"} forward if unknown]`;
  let cursor = at + 4;
  const need = (minimum: number): void => {
    if (remaining < minimum) {
      text += ` [tlv length ${remaining} < ${minimum}] (invalid)`;
      throw new Invalid();
    }
  };
  try {
    switch (type) {
      case 0x0400:
        need(4);
        text += `\n\t      Hold Time: ${u16(bytes, cursor)}s, Flags: [${(u16(bytes, cursor + 2) & 0x8000) !== 0 ? 'Targeted' : 'Link'} Hello${(u16(bytes, cursor + 2) & 0x4000) !== 0 ? ', Request for targeted Hellos' : ''}]`;
        break;
      case 0x0401:
        need(4);
        text += `\n\t      IPv4 Transport Address: ${dotted(bytes, cursor, name)}`;
        break;
      case 0x0403:
        need(16);
        text += `\n\t      IPv6 Transport Address: ${ipv6Text(bytes, cursor)}`;
        break;
      case 0x0402:
        need(4);
        text += `\n\t      Sequence Number: ${u32(bytes, cursor)}`;
        break;
      case 0x0101: {
        need(2);
        const family = u16(bytes, cursor);
        cursor += 2;
        remaining -= 2;
        text += `\n\t      Address Family: ${FAMILY_NAMES[family] ?? `Unknown (${family})`}, addresses`;
        if (family === FAMILY_IPV4) {
          while (remaining >= 4) { text += ` ${dotted(bytes, cursor, name)}`; remaining -= 4; cursor += 4; }
        } else if (family === FAMILY_IPV6) {
          while (remaining >= 16) { text += ` ${ipv6Text(bytes, cursor)}`; remaining -= 16; cursor += 16; }
        }
        break;
      }
      case 0x0500:
        need(8);
        text += `\n\t      Version: ${u16(bytes, cursor)}, Keepalive: ${u16(bytes, cursor + 2)}s, Flags: [Downstream ${(u16(bytes, cursor + 6) & 0x8000) !== 0 ? 'On Demand' : 'Unsolicited'}, Loop Detection ${(u16(bytes, cursor + 6) & 0x4000) !== 0 ? 'Enabled' : 'Disabled'}]`;
        break;
      case 0x0100: {
        need(1);
        const fecType = u8(bytes, cursor);
        text += `\n\t      ${FEC_NAMES[fecType] ?? 'Unknown'} FEC (0x${hex(fecType, 2)})`;
        cursor += 1;
        remaining -= 1;
        if (fecType === 2) {
          need(2);
          const family = u16(bytes, cursor);
          cursor += 2;
          remaining -= 2;
          if (family === FAMILY_IPV4) {
            const decoded = decodePrefix4(bytes, cursor, remaining, name);
            if (decoded === -2) throw new Truncated();
            text += decoded === -1 ? ': IPv4 prefix (invalid length)' : typeof decoded === 'number' ? ': IPv4 prefix (goes past end of TLV)' : `: IPv4 prefix ${decoded.text}`;
          } else if (family === FAMILY_IPV6) {
            const decoded = decodePrefix6(bytes, cursor, remaining);
            if (decoded === -2) throw new Truncated();
            text += decoded === -1 ? ': IPv6 prefix (invalid length)' : typeof decoded === 'number' ? ': IPv4 prefix (goes past end of TLV)' : `: IPv6 prefix ${decoded.text}`;
          } else text += `: Address family ${family} prefix`;
        } else if (fecType === 0x80) {
          need(7);
          let infoLength = u8(bytes, cursor + 2);
          const control = (u16(bytes, cursor) & 0x8000) !== 0 ? '' : 'no ';
          const pseudowire = PSEUDOWIRE_TYPES[u16(bytes, cursor) & 0x7fff] ?? 'Unknown';
          if (infoLength === 0) {
            text += `: ${pseudowire}, ${control}control word, group-ID ${u32(bytes, cursor + 3)}, VC-info-length: ${infoLength}`;
            break;
          }
          need(11);
          text += `: ${pseudowire}, ${control}control word, group-ID ${u32(bytes, cursor + 3)}, VC-ID ${u32(bytes, cursor + 7)}, VC-info-length: ${infoLength}`;
          if (infoLength < 4) return { text: `${text} (invalid, < 4`, used: length + 4 };
          infoLength -= 4;
          cursor += 11;
          remaining -= 11;
          need(infoLength);
          while (infoLength > 2) {
            const parameterType = u8(bytes, cursor);
            const parameterLength = u8(bytes, cursor + 1);
            if (parameterLength < 2 || infoLength < parameterLength) break;
            text += `\n\t\tInterface Parameter: ${FEC_PARAMETER_NAMES[parameterType] ?? 'Unknown'} (0x${hex(parameterType, 2)}), len ${parameterLength}`;
            if (parameterType === 1) text += `: ${u16(bytes, cursor + 2)}`;
            else if (parameterType === 3) {
              text += ': ';
              for (let i = 2; i < parameterLength; i++) text += printableByte(u8(bytes, cursor + i));
            } else if (parameterType === 0x0c) {
              text += `\n\t\t  Control Channels (0x${hex(u8(bytes, cursor + 2), 2)}) = [${bitTokens(VCCV_CONTROL, u8(bytes, cursor + 2))}]`;
              text += `\n\t\t  CV Types (0x${hex(u8(bytes, cursor + 3), 2)}) = [${bitTokens(VCCV_TYPES, u8(bytes, cursor + 3))}]`;
            } else text += hexPrintLines(bytes.slice(cursor + 2, cursor + parameterLength), '\n\t\t  ');
            infoLength -= parameterLength;
            cursor += parameterLength;
          }
        }
        break;
      }
      case 0x0200:
        need(4);
        text += `\n\t      Label: ${u32(bytes, cursor) & 0xfffff}`;
        break;
      case 0x0300: {
        need(8);
        const status = u32(bytes, cursor);
        text += `\n\t      Status: 0x${hex(status & 0x3fffffff, 2)}, Flags: [${(status & 0x80000000) !== 0 ? 'Fatal error' : 'Advisory Notification'} and ${(status & 0x40000000) !== 0 ? 'do' : "don't"} forward]`;
        const message = u32(bytes, cursor + 4);
        if (message !== 0) text += `, causing Message ID: 0x${hex(message, 8)}`;
        break;
      }
      case 0x0503: {
        need(12);
        const flags = u16(bytes, cursor);
        text += `\n\t      Flags: [${(flags & 0x8000) !== 0 ? '' : 'No '}Reconnect, ${(flags & 0x8) !== 0 ? '' : "Don't "}Save State, ${(flags & 0x4) !== 0 ? '' : 'No '}All-Label Protection, ${(flags & 0x2) !== 0 ? 'Sequence Numbered Label' : 'All Labels'} Checkpoint, ${(flags & 0x1) !== 0 ? '' : "Don't "}Re-Learn State]`;
        const timeout = u32(bytes, cursor + 4);
        if (timeout !== 0) text += `, Reconnect Timeout: ${timeout}ms`;
        const recovery = u32(bytes, cursor + 8);
        if (recovery !== 0) text += `, Recovery Time: ${recovery}ms`;
        break;
      }
      case 0x0601:
        need(2);
        text += `\n\t      MTU: ${u16(bytes, cursor)}`;
        break;
      default:
        if (verbose <= 1) text += hexPrintLines(bytes.slice(cursor, cursor + remaining), '\n\t      ');
        break;
    }
  } catch (error) {
    if (error instanceof Invalid) return { text, used: length + 4 };
    if (error instanceof Truncated) error.partial = text + error.partial;
    throw error;
  }
  return { text, used: length + 4 };
}

function pduText(bytes: readonly number[], at: number, verbose: number, name: AddressName): { text: string; used: number } {
  u8(bytes, at + COMMON_HEADER - 1);
  const version = u16(bytes, at);
  const lead = verbose < 1 ? '' : '\n\t';
  if (version !== VERSION) return { text: `${lead}LDP version ${version} packet not supported`, used: 0 };
  const pduLength = u16(bytes, at + 2);
  if (pduLength < COMMON_HEADER - 4) return { text: `${lead}LDP, pdu-length: ${pduLength} (too short, < ${COMMON_HEADER - 4})`, used: 0 };
  let text = `${lead}LDP, Label-Space-ID: ${dotted(bytes, at + 4, name)}:${u16(bytes, at + 8)}, pdu-length: ${pduLength}`;
  if (verbose < 1) return { text, used: 0 };
  let cursor = at + COMMON_HEADER;
  let left = pduLength - (COMMON_HEADER - 4);
  try {
    while (left > 0) {
      u8(bytes, cursor + MESSAGE_HEADER - 1);
      const length = u16(bytes, cursor + 2);
      const rawType = u16(bytes, cursor);
      const type = rawType & 0x7fff;
      if (length < MESSAGE_HEADER - 4) {
        text += `\n\t  ${MESSAGE_NAMES[type] ?? 'Unknown'} Message (0x${hex(type, 4)}), length: ${length} (too short, < ${MESSAGE_HEADER - 4})`;
        return { text, used: 0 };
      }
      text += `\n\t  ${MESSAGE_NAMES[type] ?? 'Unknown'} Message (0x${hex(type, 4)}), length: ${length}, Message ID: 0x${hex(u32(bytes, cursor + 4), 8)}, Flags: [${(rawType & 0x8000) !== 0 ? 'continue processing' : 'ignore'} if unknown]`;
      let messageCursor = cursor + MESSAGE_HEADER;
      let messageLeft = length - (MESSAGE_HEADER - 4);
      u8(bytes, cursor + length - 1);
      if ([0x0001, 0x0100, 0x0200, 0x0201, 0x0300, 0x0400, 0x0301, 0x0402].includes(type)) {
        while (messageLeft >= 4) {
          const tlv = tlvText(bytes, messageCursor, messageLeft, verbose, name);
          text += tlv.text;
          if (tlv.used === 0) break;
          messageLeft -= tlv.used;
          messageCursor += tlv.used;
        }
      } else if (verbose <= 1) text += hexPrintLines(bytes.slice(messageCursor, messageCursor + messageLeft), '\n\t  ');
      if (verbose > 1) text += hexPrintLines(bytes.slice(cursor + MESSAGE_HEADER, cursor + MESSAGE_HEADER + length), '\n\t  ');
      cursor += length + 4;
      left -= length + 4;
    }
  } catch (error) {
    if (error instanceof Truncated) error.partial = text + error.partial;
    throw error;
  }
  return { text, used: pduLength + 4 };
}

export function ldpText(bytes: readonly number[], length: number, verbose: number, name: AddressName): string {
  let text = '';
  let at = 0;
  let left = length;
  try {
    while (left > COMMON_HEADER + MESSAGE_HEADER) {
      const pdu = pduText(bytes, at, verbose, name);
      text += pdu.text;
      if (pdu.used === 0) return text;
      if (left < pdu.used) {
        return `${text} [remaining length ${left} < ${pdu.used}] (invalid)`;
      }
      left -= pdu.used;
      at += pdu.used;
    }
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    return `${text}${error.partial} [|ldp]`;
  }
  return text;
}
