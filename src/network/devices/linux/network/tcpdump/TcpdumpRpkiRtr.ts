import { hexPrintLines, printableByte } from './TcpdumpHex';
import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export const RPKI_RTR_PORT = 323;

const HEADER_BYTES = 8;
const IPV4_PREFIX_BYTES = 20;
const IPV6_PREFIX_BYTES = 32;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|rpki_rtr]';

const PDU_NAMES: Readonly<Record<number, string>> = {
  0: 'Serial Notify', 1: 'Serial Query', 2: 'Reset Query', 3: 'Cache Response', 4: 'IPV4 Prefix', 6: 'IPV6 Prefix', 7: 'End of Data', 8: 'Cache Reset',
  10: 'Error Report',
};
const ERROR_NAMES: Readonly<Record<number, string>> = {
  0: 'Corrupt Data', 1: 'Internal Error', 2: 'No Data Available', 3: 'Invalid Request', 4: 'Unsupported Protocol Version', 5: 'Unsupported PDU Type',
  6: 'Withdrawal of Unknown Record', 7: 'Duplicate Announcement Received',
};

function indentString(indent: number): string {
  if (20 < Math.floor(indent / 8) + (indent % 8) + 2) return '';
  return `\n${'\t'.repeat(Math.floor(indent / 8))}${' '.repeat(indent % 8)}`;
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly verbose: number, private readonly host: (address: string) => string) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private check(at: number, length: number): void {
    if (length !== 0 && at + length > this.bytes.length) throw new LongjmpTruncated();
  }

  private invalid(at: number, length: number): number {
    this.out += INVALID;
    this.check(at, length);
    return length;
  }

  private pdu(at: number, length: number, recurse: boolean, indent: number): number {
    if (this.u8(at) !== 0) {
      this.out += `${indentString(8)}RPKI-RTRv${this.u8(at)} (unknown)`;
      return length;
    }
    if (length < HEADER_BYTES) {
      this.out += `(${length} bytes is too few to decode)`;
      return this.invalid(at, length);
    }
    this.check(at, HEADER_BYTES);
    const type = this.u8(at + 1);
    const pduLength = this.u32(at + 4);
    let hexdump = false;
    this.out += `${indentString(8)}RPKI-RTRv${this.u8(at)}, ${PDU_NAMES[type] ?? 'Unknown'} PDU (${type}), length: ${pduLength}`;
    if (pduLength < HEADER_BYTES || pduLength > length) return this.invalid(at, length);
    switch (type) {
      case 0:
      case 1:
      case 7:
        if (pduLength !== HEADER_BYTES + 4) return this.invalid(at, length);
        this.out += `${indentString(indent + 2)}Session ID: 0x${this.u16(at + 2).toString(16).padStart(4, '0')}, Serial: ${this.u32(at + 8)}`;
        break;
      case 2:
      case 8:
        if (pduLength !== HEADER_BYTES) return this.invalid(at, length);
        break;
      case 3:
        if (pduLength !== HEADER_BYTES) return this.invalid(at, length);
        this.out += `${indentString(indent + 2)}Session ID: 0x${this.u16(at + 2).toString(16).padStart(4, '0')}`;
        break;
      case 4:
        if (pduLength !== IPV4_PREFIX_BYTES) return this.invalid(at, length);
        this.out += `${indentString(indent + 2)}IPv4 Prefix ${this.host(`${this.u8(at + 12)}.${this.u8(at + 13)}.${this.u8(at + 14)}.${this.u8(at + 15)}`)}/${this.u8(at + 9)}-${this.u8(at + 10)}, origin-as ${this.u32(at + 16)}, flags 0x${this.u8(at + 8).toString(16).padStart(2, '0')}`;
        break;
      case 6:
        if (pduLength !== IPV6_PREFIX_BYTES) return this.invalid(at, length);
        this.u8(at + 27);
        this.out += `${indentString(indent + 2)}IPv6 Prefix ${this.host(ipv6Text(this.bytes, at + 12))}/${this.u8(at + 9)}-${this.u8(at + 10)}, origin-as ${this.u32(at + 28)}, flags 0x${this.u8(at + 8).toString(16).padStart(2, '0')}`;
        break;
      case 10: {
        let used = HEADER_BYTES;
        if (pduLength < used + 4) return this.invalid(at, length);
        this.check(at, used + 4);
        const encapsulated = this.u32(at + 8);
        used += 4;
        const errorCode = this.u16(at + 2);
        this.out += `${indentString(indent + 2)}Error code: ${ERROR_NAMES[errorCode] ?? 'Unknown'} (${errorCode}), Encapsulated PDU length: ${encapsulated}`;
        if (encapsulated) {
          if (pduLength < used + encapsulated) return this.invalid(at, length);
          if (!recurse) {
            this.check(at, used + encapsulated);
          } else {
            this.out += `${indentString(indent + 4)}-----encapsulated PDU-----`;
            this.pdu(at + used, encapsulated, false, indent + 2);
          }
          used += encapsulated;
        }
        if (pduLength < used + 4) return this.invalid(at, length);
        this.check(at, used + 4);
        const textLength = this.u32(at + used);
        used += 4;
        if (textLength) {
          if (pduLength < used + textLength) return this.invalid(at, length);
          this.out += `${indentString(indent + 2)}Error text: `;
          for (let i = 0; i < textLength && at + used + i < this.bytes.length; i++) this.out += printableByte(this.bytes[at + used + i]);
        }
        break;
      }
      default:
        this.check(at, pduLength);
        hexdump = true;
        break;
    }
    if (this.verbose > 1 || (this.verbose && hexdump)) this.out += hexPrintLines(this.bytes.slice(at, at + pduLength), '\n\t  ');
    return pduLength;
  }

  print(length: number): void {
    if (!this.verbose) {
      this.out += ', RPKI-RTR';
      return;
    }
    let at = 0;
    let left = length;
    while (left) {
      const consumed = this.pdu(at, left, true, 8);
      left -= consumed;
      at += consumed;
    }
  }
}

export function rpkiRtrText(bytes: readonly number[], length: number, verbose: number, host: (address: string) => string): string {
  const printer = new Printer(bytes, verbose, host);
  try {
    printer.print(length);
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}
