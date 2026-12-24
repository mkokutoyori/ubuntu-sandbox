import { hexPrintLines } from './TcpdumpHex';
import { bitTokens, ipv6Text, type BitToken } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const LISP_CONTROL_PORT = 4342;
const HEADER_BYTES = 16;
const EID_RECORD_BYTES = 12;
const LOCATOR_BYTES = 8;
const TRUNCATED = ' [|lisp]';
const INVALID = ' (invalid)';
const AFI_IPV4 = 1;
const AFI_IPV6 = 2;
const MAP_REGISTER = 3;
const MAP_NOTIFY = 4;
const REGISTER_I_BIT = 2;
const NOTIFY_I_BIT = 8;

const TYPES: Readonly<Record<number, string>> = {
  0: 'LISP-Reserved', 1: 'LISP-Map-Request', 2: 'LISP-Map-Reply', 3: 'LISP-Map-Register', 4: 'LISP-Map-Notify', 8: 'LISP-Encapsulated-Contol-Message',
};
const REGISTER_FLAGS: readonly BitToken[] = [
  [0x08000000, 'P-Proxy-Map-Reply'], [0x04000000, 'S-LISP-SEC-Capable'], [0x02000000, 'I-xTR-ID-Present'], [0x01000000, 'R-Build-For-RTR'], [0x00000100, 'M-Want-Map-Notify'],
];
const NOTIFY_FLAGS: readonly BitToken[] = [[0x08000000, 'I-xTR-ID-Present'], [0x04000000, 'R-Build-For-RTR']];
const AUTHENTICATION: Readonly<Record<number, string>> = { 0: 'None', 1: 'SHA1', 2: 'SHA256' };
const ACTIONS: Readonly<Record<number, string>> = { 0: 'No-Action', 1: 'Natively-Forward', 2: 'Send-Map-Request', 3: 'Drop' };
const LOCATOR_FLAGS: readonly BitToken[] = [[0x0004, 'Local-Locator'], [0x0002, 'RLoc-Probed'], [0x0001, 'Reachable']];

export type AddressName = (address: string) => string;

class Invalid extends Error {}

export function isLispControlPort(port: number): boolean {
  return port === LISP_CONTROL_PORT;
}

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  u8(at: number): number {
    if (at >= this.bytes.length) throw new Truncated();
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

  ipv4(at: number): string {
    this.check(at, 4);
    return `${this.bytes[at]}.${this.bytes[at + 1]}.${this.bytes[at + 2]}.${this.bytes[at + 3]}`;
  }

  ipv6(at: number): string {
    this.check(at, 16);
    return ipv6Text(this.bytes, at);
  }
}

class Printer {
  private out = '';

  constructor(
    private readonly r: Reader,
    private readonly verbose: boolean,
    private readonly name: AddressName,
  ) {}

  text(): string {
    return this.out;
  }

  private emit(text: string): void {
    this.out += text;
  }

  run(length: number): void {
    const r = this.r;
    r.check(0, HEADER_BYTES);
    const typeAndFlags = r.u8(0);
    const type = typeAndFlags >> 4;
    this.emit(`${TYPES[type] ?? `unknown-type-${type}`},`);
    const word = r.u32(0);
    if (this.verbose) {
      if (type === MAP_REGISTER) this.emit(` flags [${bitTokens(REGISTER_FLAGS, word)}],`);
      else if (type === MAP_NOTIFY) this.emit(` flags [${bitTokens(NOTIFY_FLAGS, word)}],`);
    }
    if (type !== MAP_REGISTER && type !== MAP_NOTIFY) return;
    const hasXtr = type === MAP_REGISTER ? (typeAndFlags & REGISTER_I_BIT) !== 0 : (typeAndFlags & NOTIFY_I_BIT) !== 0;
    const authLength = r.u16(14);
    let offset = HEADER_BYTES;
    let records = r.u8(3);
    if (this.verbose) {
      this.emit(`\n    ${records} record(s), `);
      this.emit(`Authentication ${AUTHENTICATION[r.u16(12)] ?? 'unknown-type'},`);
      this.emit(hexPrintLines(r.bytes.slice(offset, offset + authLength), '\n    Authentication-Data: '));
    } else {
      this.emit(` ${records} record(s),`);
    }
    offset += authLength;
    if (records === 0) throw new Invalid();
    while (length > offset && records !== 0) {
      records--;
      r.check(offset, EID_RECORD_BYTES);
      this.emit('\n');
      const recordAt = offset;
      offset += EID_RECORD_BYTES;
      const maskLength = r.u8(recordAt + 5);
      const afi = r.u16(recordAt + 10);
      let locators = r.u8(recordAt + 4);
      if (this.verbose) {
        const flags = r.u8(recordAt + 6);
        this.emit(`      Record TTL ${r.u32(recordAt)},`);
        this.emit(` ${((flags >> 4) & 1) ? 'Authoritative' : 'Non-Authoritative'},`);
        this.emit(` ${ACTIONS[flags >> 5] ?? 'unknown'},`);
        this.emit(` Map Version: ${r.u16(recordAt + 8) & 0x0fff},`);
      }
      if (afi === AFI_IPV4) {
        this.emit(` EID ${this.name(r.ipv4(offset))}/${maskLength},`);
        offset += 4;
      } else if (afi === AFI_IPV6) {
        this.emit(` EID ${this.name(r.ipv6(offset))}/${maskLength},`);
        offset += 16;
      } else {
        return;
      }
      this.emit(` ${locators} locator(s)`);
      while (locators !== 0) {
        locators--;
        r.check(offset, LOCATOR_BYTES);
        const locatorAt = offset;
        offset += LOCATOR_BYTES;
        const locatorAfi = r.u16(locatorAt + 6);
        if (this.verbose) this.emit('\n       ');
        if (locatorAfi === AFI_IPV4) {
          this.emit(` LOC ${this.name(r.ipv4(offset))}`);
          offset += 4;
        } else if (locatorAfi === AFI_IPV6) {
          this.emit(` LOC ${this.name(r.ipv6(offset))}`);
          offset += 16;
        }
        if (this.verbose) {
          this.emit(`\n          Priority/Weight ${r.u8(locatorAt)}/${r.u8(locatorAt + 1)}, Multicast Priority/Weight ${r.u8(locatorAt + 2)}/${r.u8(locatorAt + 3)},`);
          this.emit(` flags [${bitTokens(LOCATOR_FLAGS, r.u16(locatorAt + 4))}],`);
        }
      }
    }
    if (hasXtr) {
      if (r.bytes.length < offset + 24) throw new Invalid();
      this.emit(hexPrintLines(r.bytes.slice(offset, offset + 16), '\n    xTR-ID: '));
      const high = BigInt(r.u32(offset + 16));
      this.emit(`\n    SITE-ID: ${(high << BigInt(32)) | BigInt(r.u32(offset + 20))}`);
    } else if (offset < r.bytes.length) {
      this.emit(hexPrintLines(r.bytes.slice(offset), '\n    Data: '));
    }
  }
}

export function lispText(bytes: readonly number[], length: number, verbose: boolean, name: AddressName): string {
  const printer = new Printer(new Reader(bytes), verbose, name);
  try {
    printer.run(length);
    return printer.text();
  } catch (error) {
    if (error instanceof Truncated) return `${printer.text()}${TRUNCATED}`;
    if (error instanceof Invalid) return `${printer.text()}${INVALID}`;
    throw error;
  }
}
