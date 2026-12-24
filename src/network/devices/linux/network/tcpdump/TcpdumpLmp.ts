import {
  GMPLS_ENCODINGS, GMPLS_SWITCHING, LMP_SERVICE_LINK_TYPES, LMP_SERVICE_SIGNAL_SDH, LMP_SERVICE_SIGNAL_SONET, megabitsPerSecond,
} from './TcpdumpGmpls';
import { hexPrintLines } from './TcpdumpHex';
import { bitTokens, ipv6Text, type BitToken } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const LMP_PORT = 701;

const COMMON_HEADER_BYTES = 8;
const OBJECT_HEADER_BYTES = 4;
const TRUNCATED = ' [|lmp]';
const INVALID = ' (invalid)';

const HEADER_FLAGS: readonly BitToken[] = [[0x01, 'Control Channel Down'], [0x02, 'LMP restart']];
const TE_LINK_FLAGS: readonly BitToken[] = [[0x01, 'Fault Management Supported'], [0x02, 'Link Verification Supported']];
const DATA_LINK_FLAGS: readonly BitToken[] = [[0x01, 'Data Link Port'], [0x02, 'Allocated for user traffic'], [0x04, 'Failed link']];
const CHANNEL_STATUS: Readonly<Record<number, string>> = { 1: 'Signal Okay', 2: 'Signal Degraded', 3: 'Signal Fail' };
const BEGIN_VERIFY_FLAGS: readonly BitToken[] = [[0x0001, 'Verify all links'], [0x0002, 'Data link type']];
const BEGIN_VERIFY_ERRORS: readonly BitToken[] = [
  [0x01, 'Link Verification Procedure Not supported'], [0x02, 'Unwilling to verify'], [0x04, 'Unsupported verification transport mechanism'],
  [0x08, 'Link-Id configuration error'], [0x10, 'Unknown object c-type'],
];
const LINK_SUMMARY_ERRORS: readonly BitToken[] = [
  [0x01, 'Unacceptable non-negotiable LINK-SUMMARY parameters'], [0x02, 'Renegotiate LINK-SUMMARY parameters'], [0x04, 'Invalid TE-LINK Object'],
  [0x08, 'Invalid DATA-LINK Object'], [0x10, 'Unknown TE-LINK Object c-type'], [0x20, 'Unknown DATA-LINK Object c-type'],
];
const SERVICE_PROTOCOL_FLAGS: readonly BitToken[] = [[0x01, 'RSVP Supported'], [0x02, 'LDP Supported']];
const SERVICE_TRANSPARENCY_FLAGS: readonly BitToken[] = [
  [0x01, 'Path/VC Overhead Transparency Supported'], [0x02, 'Line/MS Overhead Transparency Supported'], [0x04, 'Section/RS Overhead Transparency Supported'],
];
const SERVICE_CONCATENATION_FLAGS: readonly BitToken[] = [[0x01, 'Contiguous Concatenation Types Supported']];
const SERVICE_NETWORK_TRANSPARENCY_FLAGS: readonly BitToken[] = [[0x01, 'Standard SOH/RSOH Transparency Supported'], [0x02, 'Standard LOH/MSOH Transparency Supported']];
const SERVICE_TCM_FLAGS: readonly BitToken[] = [[0x01, 'Transparent Tandem Connection Monitoring Supported']];
const SERVICE_DIVERSITY_FLAGS: readonly BitToken[] = [[0x01, 'Node Diversity Supported'], [0x02, 'Link Diversity Supported'], [0x04, 'SRLG Diversity Supported']];

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  1: 'Config', 2: 'Config ACK', 3: 'Config NACK', 4: 'Hello', 5: 'Begin Verify', 6: 'Begin Verify ACK', 7: 'Begin Verify NACK', 8: 'End Verify',
  9: 'End Verify ACK', 10: 'Test', 11: 'Test Status Success', 12: 'Test Status Failure', 13: 'Test Status ACK', 14: 'Link Summary',
  15: 'Link Summary ACK', 16: 'Link Summary NACK', 17: 'Channel Status', 18: 'Channel Status ACK', 19: 'Channel Status Request',
  20: 'Channel Status Response', 50: 'Service Config', 51: 'Service Config ACK', 52: 'Service Config NACK',
};

const OBJECT = {
  CC_ID: 1, NODE_ID: 2, LINK_ID: 3, INTERFACE_ID: 4, MESSAGE_ID: 5, CONFIG: 6, HELLO: 7, VERIFY_BEGIN: 8, VERIFY_BEGIN_ACK: 9, VERIFY_ID: 10, TE_LINK: 11,
  DATA_LINK: 12, CHANNEL_STATUS: 13, CHANNEL_STATUS_REQ: 14, ERROR_CODE: 20, SERVICE_CONFIG: 51,
} as const;

const OBJECT_NAMES: Readonly<Record<number, string>> = {
  1: 'Control Channel ID', 2: 'Node ID', 3: 'Link ID', 4: 'Interface ID', 5: 'Message ID', 6: 'Configuration', 7: 'Hello', 8: 'Verify Begin',
  9: 'Verify Begin ACK', 10: 'Verify ID', 11: 'TE Link', 12: 'Data Link', 13: 'Channel Status', 14: 'Channel Status Request', 20: 'Error Code',
  51: 'Service Config',
};

const CLASS_TYPES: ReadonlyArray<readonly [number, number, string]> = [
  [OBJECT.CC_ID, 1, 'Local'], [OBJECT.CC_ID, 2, 'Remote'], [OBJECT.NODE_ID, 1, 'Local'], [OBJECT.NODE_ID, 2, 'Remote'],
  [OBJECT.LINK_ID, 1, 'IPv4 Local'], [OBJECT.LINK_ID, 2, 'IPv4 Remote'], [OBJECT.LINK_ID, 3, 'IPv6 Local'], [OBJECT.LINK_ID, 4, 'IPv6 Remote'],
  [OBJECT.LINK_ID, 5, 'Unnumbered Local'], [OBJECT.LINK_ID, 6, 'Unnumbered Remote'],
  [OBJECT.INTERFACE_ID, 1, 'IPv4 Local'], [OBJECT.INTERFACE_ID, 2, 'IPv4 Remote'], [OBJECT.INTERFACE_ID, 3, 'IPv6 Local'],
  [OBJECT.INTERFACE_ID, 4, 'IPv6 Remote'], [OBJECT.INTERFACE_ID, 5, 'Unnumbered Local'], [OBJECT.INTERFACE_ID, 6, 'Unnumbered Remote'],
  [OBJECT.MESSAGE_ID, 1, '1'], [OBJECT.MESSAGE_ID, 2, '2'], [OBJECT.CONFIG, 1, '1'], [OBJECT.HELLO, 1, '1'], [OBJECT.VERIFY_BEGIN, 1, '1'],
  [OBJECT.VERIFY_BEGIN_ACK, 1, '1'], [OBJECT.VERIFY_ID, 1, '1'],
  [OBJECT.TE_LINK, 1, 'IPv4'], [OBJECT.TE_LINK, 2, 'IPv6'], [OBJECT.TE_LINK, 3, 'Unnumbered'],
  [OBJECT.DATA_LINK, 1, 'IPv4'], [OBJECT.DATA_LINK, 2, 'IPv6'], [OBJECT.DATA_LINK, 3, 'Unnumbered'],
  [OBJECT.CHANNEL_STATUS, 1, 'IPv4'], [OBJECT.CHANNEL_STATUS, 2, 'IPv6'], [OBJECT.CHANNEL_STATUS, 3, 'Unnumbered'],
  [OBJECT.CHANNEL_STATUS_REQ, 1, 'IPv4'], [OBJECT.CHANNEL_STATUS_REQ, 2, 'IPv6'], [OBJECT.CHANNEL_STATUS_REQ, 3, 'Unnumbered'],
  [OBJECT.ERROR_CODE, 1, '1'], [OBJECT.ERROR_CODE, 2, '2'],
  [OBJECT.SERVICE_CONFIG, 1, '1'], [OBJECT.SERVICE_CONFIG, 2, '2'], [OBJECT.SERVICE_CONFIG, 3, '3'], [OBJECT.SERVICE_CONFIG, 4, '4'],
];
const CLASS_TYPE_NAMES: ReadonlyMap<number, string> = new Map(CLASS_TYPES.map(([object, type, name]) => [object * 256 + type, name]));

const DATA_LINK_SUBOBJECTS: Readonly<Record<number, string>> = { 1: 'Interface Switching Type', 2: 'Wavelength' };
const SUBOBJECT_SWITCHING_TYPE = 1;
const SUBOBJECT_WAVELENGTH = 2;
const SERVICE_LINK_SDH = 5;
const SERVICE_LINK_SONET = 6;

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function name(table: Readonly<Record<number, string>>, value: number, fallback = 'Unknown'): string {
  return table[value] ?? fallback;
}

class LmpPrinter {
  text = '';

  constructor(private readonly bytes: readonly number[], private readonly verbose: number, private readonly host: (address: string) => string) {}

  private byteAt(index: number): number {
    if (index >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[index];
  }

  private u16(index: number): number {
    return (this.byteAt(index) << 8) | this.byteAt(index + 1);
  }

  private u32(index: number): number {
    return ((this.byteAt(index) << 24) | (this.byteAt(index + 1) << 16) | (this.byteAt(index + 2) << 8) | this.byteAt(index + 3)) >>> 0;
  }

  private ipv4(index: number): string {
    return this.host(`${this.byteAt(index)}.${this.byteAt(index + 1)}.${this.byteAt(index + 2)}.${this.byteAt(index + 3)}`);
  }

  private ipv6(index: number): string {
    for (let i = 0; i < 16; i++) this.byteAt(index + i);
    return this.host(ipv6Text(this.bytes, index));
  }

  private word(index: number): string {
    return `0x${hex(this.u32(index), 8)}`;
  }

  private unknownData(index: number, length: number, ident: string): void {
    if (index > this.bytes.length) {
      this.text += `${ident}Dissector error: print_unknown_data called with pointer past end of packet`;
      return;
    }
    this.text += hexPrintLines(this.bytes.slice(index, index + Math.min(length, this.bytes.length - index)), ident);
  }

  private dataLinkSubobjects(at: number, total: number, start: number): boolean {
    let remaining = total | 0;
    let offset = start;
    let hexdump = false;
    while (remaining > 0 && !hexdump) {
      const type = this.byteAt(at + offset);
      const length = this.byteAt(at + offset + 1);
      this.text += `\n\t    Subobject, Type: ${name(DATA_LINK_SUBOBJECTS, type)} (${type}), Length: ${length}`;
      if (length < 4) {
        this.text += ' (too short)';
        break;
      }
      if (length % 4 !== 0) {
        this.text += ' (not a multiple of 4)';
        break;
      }
      if (remaining < length) {
        this.text += ' (goes past the end of the object)';
        break;
      }
      if (type === SUBOBJECT_SWITCHING_TYPE) {
        this.text += `\n\t      Switching Type: ${name(GMPLS_SWITCHING, this.byteAt(at + offset + 2))} (${this.byteAt(at + offset + 2)})`;
        this.text += `\n\t      Encoding Type: ${name(GMPLS_ENCODINGS, this.byteAt(at + offset + 3))} (${this.byteAt(at + offset + 3)})`;
        this.text += `\n\t      Min Reservable Bandwidth: ${megabitsPerSecond(this.u32(at + offset + 4))} Mbps`;
        this.text += `\n\t      Max Reservable Bandwidth: ${megabitsPerSecond(this.u32(at + offset + 8))} Mbps`;
      } else if (type === SUBOBJECT_WAVELENGTH) {
        this.text += `\n\t      Wavelength: ${this.u32(at + offset + 4)}`;
      } else hexdump = true;
      remaining -= length;
      offset += length;
    }
    return hexdump;
  }

  private channelStatus(at: number, length: number, addressBytes: number, label: (index: number) => string): void {
    for (let offset = 0; offset + addressBytes + 4 <= length; offset += addressBytes + 4) {
      const status = this.u32(at + offset + addressBytes);
      this.text += `\n\t    Interface ID: ${label(at + offset)} (0x${hex(this.u32(at + offset), 8)})`;
      this.text += `\n\t\t    Active: ${status >>> 31 ? 'Allocated' : 'Non-allocated'} (${status >>> 31})`;
      this.text += `\n\t\t    Direction: ${(status >>> 30) & 1 ? 'Transmit' : 'Receive'} (${(status >>> 30) & 1})`;
      this.text += `\n\t\t    Channel Status: ${name(CHANNEL_STATUS, status & 0x3ffffff)} (${status & 0x3ffffff})`;
    }
  }

  private object(classNumber: number, ctype: number, at: number, length: number): boolean {
    const wrong = (): void => {
      this.text += ' (not correct for object)';
    };
    let hexdump = false;
    switch (classNumber) {
      case OBJECT.CC_ID:
        if (ctype === 1 || ctype === 2) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Control Channel ID: ${this.u32(at)} (${this.word(at)})`;
        } else hexdump = true;
        break;
      case OBJECT.LINK_ID: case OBJECT.INTERFACE_ID:
        if (ctype === 1 || ctype === 2) {
          if (length !== 4) wrong();
          else this.text += `\n\t    IPv4 Link ID: ${this.ipv4(at)} (${this.word(at)})`;
        } else if (ctype === 3 || ctype === 4) {
          if (length !== 16) wrong();
          else this.text += `\n\t    IPv6 Link ID: ${this.ipv6(at)} (${this.word(at)})`;
        } else if (ctype === 5 || ctype === 6) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Link ID: ${this.u32(at)} (${this.word(at)})`;
        } else hexdump = true;
        break;
      case OBJECT.MESSAGE_ID:
        if (ctype === 1 || ctype === 2) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Message ID${ctype === 2 ? ' Ack' : ''}: ${this.u32(at)} (${this.word(at)})`;
        } else hexdump = true;
        break;
      case OBJECT.NODE_ID:
        if (ctype === 1 || ctype === 2) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Node ID: ${this.ipv4(at)} (${this.word(at)})`;
        } else hexdump = true;
        break;
      case OBJECT.CONFIG:
        if (ctype === 1) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Hello Interval: ${this.u16(at)}\n\t    Hello Dead Interval: ${this.u16(at + 2)}`;
        } else hexdump = true;
        break;
      case OBJECT.HELLO:
        if (ctype === 1) {
          if (length !== 8) wrong();
          else this.text += `\n\t    Tx Seq: ${this.u32(at)}, Rx Seq: ${this.u32(at + 4)}`;
        } else hexdump = true;
        break;
      case OBJECT.TE_LINK:
        if (ctype === 1) {
          if (length !== 12) wrong();
          else {
            this.text += `\n\t    Flags: [${bitTokens(TE_LINK_FLAGS, this.byteAt(at))}]`;
            this.text += `\n\t    Local Link-ID: ${this.ipv4(at + 4)} (${this.word(at + 4)})\n\t    Remote Link-ID: ${this.ipv4(at + 8)} (${this.word(at + 8)})`;
          }
        } else if (ctype === 2) {
          if (length !== 36) wrong();
          else {
            this.text += `\n\t    Flags: [${bitTokens(TE_LINK_FLAGS, this.byteAt(at))}]`;
            this.text += `\n\t    Local Link-ID: ${this.ipv6(at + 4)} (${this.word(at + 4)})\n\t    Remote Link-ID: ${this.ipv6(at + 20)} (${this.word(at + 20)})`;
          }
        } else if (ctype === 3) {
          if (length !== 12) wrong();
          else {
            this.text += `\n\t    Flags: [${bitTokens(TE_LINK_FLAGS, this.byteAt(at))}]`;
            this.text += `\n\t    Local Link-ID: ${this.u32(at + 4)} (${this.word(at + 4)})\n\t    Remote Link-ID: ${this.u32(at + 8)} (${this.word(at + 8)})`;
          }
        } else hexdump = true;
        break;
      case OBJECT.DATA_LINK:
        if (ctype === 1) {
          if (length < 12) wrong();
          else {
            this.text += `\n\t    Flags: [${bitTokens(DATA_LINK_FLAGS, this.byteAt(at))}]`;
            this.text += `\n\t    Local Interface ID: ${this.ipv4(at + 4)} (${this.word(at + 4)})\n\t    Remote Interface ID: ${this.ipv4(at + 8)} (${this.word(at + 8)})`;
            if (this.dataLinkSubobjects(at, length - 12, 12)) hexdump = true;
          }
        } else if (ctype === 2) {
          if (length < 36) wrong();
          else {
            this.text += `\n\t    Flags: [${bitTokens(DATA_LINK_FLAGS, this.byteAt(at))}]`;
            this.text += `\n\t    Local Interface ID: ${this.ipv6(at + 4)} (${this.word(at + 4)})\n\t    Remote Interface ID: ${this.ipv6(at + 20)} (${this.word(at + 20)})`;
            if (this.dataLinkSubobjects(at, length - 36, 36)) hexdump = true;
          }
        } else if (ctype === 3) {
          if (length < 12) wrong();
          else {
            this.text += `\n\t    Flags: [${bitTokens(DATA_LINK_FLAGS, this.byteAt(at))}]`;
            this.text += `\n\t    Local Interface ID: ${this.u32(at + 4)} (${this.word(at + 4)})\n\t    Remote Interface ID: ${this.u32(at + 8)} (${this.word(at + 8)})`;
            if (this.dataLinkSubobjects(at, length - 12, 12)) hexdump = true;
          }
        } else hexdump = true;
        break;
      case OBJECT.VERIFY_BEGIN:
        if (ctype === 1) {
          if (length !== 20) wrong();
          else {
            this.text += `\n\t    Flags: ${bitTokens(BEGIN_VERIFY_FLAGS, this.u16(at))}`;
            this.text += `\n\t    Verify Interval: ${this.u16(at + 2)}`;
            this.text += `\n\t    Data links: ${this.u32(at + 4)}`;
            this.text += `\n\t    Encoding type: ${name(GMPLS_ENCODINGS, this.byteAt(at + 8))}`;
            this.text += `\n\t    Verify Transport Mechanism: ${this.u16(at + 10)} (0x${hex(this.u16(at + 10), 0)})${this.u16(at + 10) & 8000 ? ' (Payload test messages capable)' : ''}`;
            this.text += `\n\t    Transmission Rate: ${megabitsPerSecond(this.u32(at + 12))} Mbps`;
            this.text += `\n\t    Wavelength: ${this.u32(at + 16)}`;
          }
        } else hexdump = true;
        break;
      case OBJECT.VERIFY_BEGIN_ACK:
        if (ctype === 1) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Verify Dead Interval: ${this.u16(at)}\n\t    Verify Transport Response: ${this.u16(at + 2)}`;
        } else hexdump = true;
        break;
      case OBJECT.VERIFY_ID:
        if (ctype === 1) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Verify ID: ${this.u32(at)}`;
        } else hexdump = true;
        break;
      case OBJECT.CHANNEL_STATUS:
        if (ctype === 1) this.channelStatus(at, length, 4, (index) => this.ipv4(index));
        else if (ctype === 2) this.channelStatus(at, length, 16, (index) => this.ipv6(index));
        else if (ctype === 3) this.channelStatus(at, length, 4, (index) => String(this.u32(index)));
        else hexdump = true;
        break;
      case OBJECT.CHANNEL_STATUS_REQ:
        if (ctype === 1) {
          for (let offset = 0; offset + 4 <= length; offset += 4) this.text += `\n\t    Interface ID: ${this.ipv4(at + offset)} (${this.word(at + offset)})`;
        } else if (ctype === 2) {
          for (let offset = 0; offset + 16 <= length; offset += 16) this.text += `\n\t    Interface ID: ${this.ipv6(at + offset)} (${this.word(at + offset)})`;
        } else if (ctype === 3) {
          for (let offset = 0; offset + 4 <= length; offset += 4) this.text += `\n\t    Interface ID: ${this.u32(at + offset)} (${this.word(at + offset)})`;
        } else hexdump = true;
        break;
      case OBJECT.ERROR_CODE:
        if (ctype === 1 || ctype === 2) {
          if (length !== 4) wrong();
          else this.text += `\n\t    Error Code: ${bitTokens(ctype === 1 ? BEGIN_VERIFY_ERRORS : LINK_SUMMARY_ERRORS, this.u32(at))}`;
        } else hexdump = true;
        break;
      case OBJECT.SERVICE_CONFIG:
        hexdump = this.serviceConfig(ctype, at, length);
        break;
      default:
        if (this.verbose <= 1) this.unknownData(at, length, '\n\t    ');
    }
    return hexdump;
  }

  private serviceConfig(ctype: number, at: number, length: number): boolean {
    const wrong = (): void => {
      this.text += ' (not correct for object)';
    };
    switch (ctype) {
      case 1:
        if (length !== 4) wrong();
        else this.text += `\n\t Flags: ${bitTokens(SERVICE_PROTOCOL_FLAGS, this.byteAt(at))}\n\t  UNI Version: ${this.byteAt(at + 1)}`;
        return false;
      case 2: {
        if (length !== 16) {
          wrong();
          return false;
        }
        const linkType = this.byteAt(at);
        this.text += `\n\t Link Type: ${name(LMP_SERVICE_LINK_TYPES, linkType)} (${linkType})`;
        if (linkType === SERVICE_LINK_SDH) this.text += `\n\t Signal Type: ${name(LMP_SERVICE_SIGNAL_SDH, this.byteAt(at + 1))} (${this.byteAt(at + 1)})`;
        else if (linkType === SERVICE_LINK_SONET) this.text += `\n\t Signal Type: ${name(LMP_SERVICE_SIGNAL_SONET, this.byteAt(at + 1))} (${this.byteAt(at + 1)})`;
        this.text += `\n\t Transparency: ${bitTokens(SERVICE_TRANSPARENCY_FLAGS, this.byteAt(at + 2))}`;
        this.text += `\n\t Contiguous Concatenation Types: ${bitTokens(SERVICE_CONCATENATION_FLAGS, this.byteAt(at + 3))}`;
        this.text += `\n\t Minimum NCC: ${this.u16(at + 4)}`;
        this.text += `\n\t Maximum NCC: ${this.u16(at + 6)}`;
        this.text += `\n\t Minimum NVC:${this.u16(at + 8)}`;
        this.text += `\n\t Maximum NVC:${this.u16(at + 10)}`;
        this.text += `\n\t    Local Interface ID: ${this.ipv4(at + 12)} (${this.word(at + 12)})`;
        return false;
      }
      case 3:
        if (length !== 8) wrong();
        else {
          this.text += `\n\t Transparency Flags: ${bitTokens(SERVICE_NETWORK_TRANSPARENCY_FLAGS, this.u32(at))}`;
          this.text += `\n\t TCM Monitoring Flags: ${bitTokens(SERVICE_TCM_FLAGS, this.byteAt(at + 7))}`;
        }
        return false;
      case 4:
        if (length !== 4) wrong();
        else this.text += `\n\t Diversity: Flags: ${bitTokens(SERVICE_DIVERSITY_FLAGS, this.byteAt(at + 3))}`;
        return false;
      default:
        return true;
    }
  }

  print(length: number): void {
    for (let i = 0; i < COMMON_HEADER_BYTES; i++) this.byteAt(i);
    const versionWord = this.u16(0);
    const version = (versionWord & 0xf000) >> 12;
    if (version !== 1) {
      this.text += `LMP version ${version} packet not supported`;
      return;
    }
    const type = this.byteAt(3);
    if (this.verbose < 1) {
      this.text += `LMPv${version} ${name(MESSAGE_TYPES, type, `unknown (${type})`)} Message, length: ${length}`;
      return;
    }
    let remaining = this.u16(4);
    this.text += `\n\tLMPv${version}, msg-type: ${name(MESSAGE_TYPES, type, `unknown, type: ${type}`)}, Flags: [${bitTokens(HEADER_FLAGS, this.byteAt(2))}], length: ${remaining}`;
    if (remaining < COMMON_HEADER_BYTES) {
      this.text += ' (too short)';
      return;
    }
    if (remaining > length) {
      this.text += ' (too long)';
      remaining = length;
    }
    let cursor = COMMON_HEADER_BYTES;
    remaining = (remaining - COMMON_HEADER_BYTES) >>> 0;
    while (remaining > 0) {
      const objectLength = this.u16(cursor + 2);
      const classNumber = this.byteAt(cursor + 1);
      const ctype = this.byteAt(cursor) & 0x7f;
      this.text += `\n\t  ${name(OBJECT_NAMES, classNumber)} Object (${classNumber}), Class-Type: ${CLASS_TYPE_NAMES.get((classNumber << 8) + ctype) ?? 'Unknown'} (${ctype}) Flags: [${this.byteAt(cursor) & 0x80 ? '' : 'non-'}negotiable], length: ${objectLength}`;
      if (objectLength < 4) {
        this.text += ' (too short)';
        return;
      }
      if (objectLength % 4 !== 0) {
        this.text += ' (not a multiple of 4)';
        return;
      }
      const bodyAt = cursor + OBJECT_HEADER_BYTES;
      const bodyLength = objectLength - OBJECT_HEADER_BYTES;
      for (let i = 0; i < objectLength; i++) this.byteAt(cursor + i);
      const hexdump = this.object(classNumber, ctype, bodyAt, bodyLength);
      if (this.verbose > 1 || hexdump) this.unknownData(bodyAt, bodyLength, '\n\t    ');
      if (remaining < objectLength) {
        this.text += ` [remaining objects length ${remaining} < ${objectLength}]${INVALID}`;
        break;
      }
      cursor += objectLength;
      remaining = (remaining - objectLength) >>> 0;
    }
  }
}

export function lmpText(bytes: readonly number[], length: number, verbose: number, host: (address: string) => string): string {
  const printer = new LmpPrinter(bytes, verbose, host);
  try {
    printer.print(length);
  } catch (error) {
    if (error instanceof Truncated) return printer.text + TRUNCATED;
    throw error;
  }
  return printer.text;
}
