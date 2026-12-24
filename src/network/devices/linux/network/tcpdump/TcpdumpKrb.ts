import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const KERBEROS_PORT = 88;
const KERBEROS_SECONDARY_PORT = 750;
const TRUNCATED = ' [|krb]';

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  2: 'KDC_REQUEST', 4: 'KDC_REPLY', 6: 'APPL_REQUEST', 8: 'APPL_REQUEST_MUTUAL', 10: 'ERR_REPLY', 12: 'PRIVATE', 14: 'SAFE', 16: 'APPL_ERR', 126: 'DIE',
};
const ERROR_NAMES: Readonly<Record<number, string>> = {
  0: 'OK', 1: 'NAME_EXP', 2: 'SERVICE_EXP', 3: 'AUTH_EXP', 4: 'PKT_VER', 5: 'NAME_MAST_KEY_VER', 6: 'SERV_MAST_KEY_VER', 7: 'BYTE_ORDER',
  8: 'PRINCIPAL_UNKNOWN', 9: 'PRINCIPAL_NOT_UNIQUE', 10: 'NULL_KEY',
};
const AUTH_MSG_KDC_REQUEST = 2;
const AUTH_MSG_KDC_REPLY = 4;
const AUTH_MSG_APPL_REQUEST = 6;
const AUTH_MSG_ERR_REPLY = 10;

export function isKerberosPort(port: number): boolean {
  return port === KERBEROS_PORT || port === KERBEROS_SECONDARY_PORT;
}

class Printer {
  private out = '';

  constructor(private readonly bytes: readonly number[]) {}

  text(): string {
    return this.out;
  }

  private u8(at: number): number {
    if (at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number, littleEndian: boolean): number {
    return littleEndian ? this.u8(at) | (this.u8(at + 1) << 8) : (this.u8(at) << 8) | this.u8(at + 1);
  }

  private string(at: number): number {
    let cursor = at;
    while (cursor < this.bytes.length) {
      const byte = this.bytes[cursor++];
      if (byte === 0) return cursor;
      this.out += printableByte(byte);
    }
    throw new Truncated();
  }

  private header(at: number): number {
    let cursor = this.string(at + 2);
    this.out += '.';
    cursor = this.string(cursor);
    this.out += '@';
    return this.string(cursor);
  }

  private version4(): void {
    const littleEndian = (this.u8(1) & 1) !== 0;
    const type = this.u8(1) & 0xfe;
    this.out += ` ${littleEndian ? 'le' : 'be'} ${MESSAGE_TYPES[type] ?? `#${type}`}: `;
    switch (type) {
      case AUTH_MSG_KDC_REQUEST: {
        let cursor = this.header(0) + 4;
        this.out += ` ${this.u8(cursor) * 5}min `;
        cursor = this.string(cursor + 1);
        this.out += '.';
        this.string(cursor);
        break;
      }
      case AUTH_MSG_APPL_REQUEST: {
        let cursor = 2;
        this.out += `v${this.u8(cursor)} `;
        cursor = this.string(cursor + 1);
        this.out += ` (${this.u8(cursor)})`;
        this.out += ` (${this.u8(cursor + 1)})`;
        break;
      }
      case AUTH_MSG_KDC_REPLY: {
        const cursor = this.header(0) + 10;
        this.out += ` (${this.u16(cursor, littleEndian)})`;
        break;
      }
      case AUTH_MSG_ERR_REPLY: {
        let cursor = this.header(0) + 4;
        const code = this.u16(cursor, littleEndian);
        this.out += ` ${ERROR_NAMES[code] ?? `#${code}`} `;
        cursor += 4;
        this.string(cursor);
        break;
      }
      default:
        this.out += '(unknown)';
    }
  }

  run(): void {
    if (this.bytes.length === 0) throw new Truncated();
    const version = this.u8(0);
    switch (version) {
      case 1:
      case 2:
      case 3:
        this.out += ` v${version}`;
        break;
      case 4:
        this.out += ` v${version}`;
        this.version4();
        break;
      case 106:
      case 107:
        this.out += ' v5';
        break;
      default:
        break;
    }
  }
}

export function krbText(bytes: readonly number[]): string {
  const printer = new Printer(bytes);
  try {
    printer.run();
    return printer.text();
  } catch (error) {
    if (error instanceof Truncated) return `${printer.text()}${TRUNCATED}`;
    throw error;
  }
}
