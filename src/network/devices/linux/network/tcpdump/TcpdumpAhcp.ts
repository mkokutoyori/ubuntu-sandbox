import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const AHCP_PORT = 5359;
const MAGIC_NUMBER = 43;
const VERSION_1 = 1;
const HEADER_FIXED_BYTES = 24;
const BODY_MINIMUM_BYTES = 4;
const TRUNCATED = ' [|ahcp]';
const INVALID = ' (invalid)';

const MESSAGE_NAMES: Readonly<Record<number, string>> = { 0: 'Discover', 1: 'Offer', 2: 'Request', 3: 'Ack', 4: 'Nack', 5: 'Release' };
const OPTION_NAMES: Readonly<Record<number, string>> = {
  0: 'Pad', 1: 'Mandatory', 2: 'Origin Time', 3: 'Expires', 4: 'My-IPv6-Address', 5: 'My-IPv4-Address', 6: 'IPv6 Prefix', 7: 'IPv4 Prefix',
  8: 'IPv6 Address', 9: 'IPv4 Address', 10: 'IPv6 Prefix Delegation', 11: 'IPv4 Prefix Delegation', 12: 'Name Server', 13: 'NTP Server',
};
const OPTION_PAD = 0;
const OPTION_MANDATORY = 1;

export type AddressName = (address: string) => string;

export function isAhcpPort(port: number): boolean {
  return port === AHCP_PORT;
}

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

  ipv4(at: number): string {
    return [0, 1, 2, 3].map((i) => this.u8(at + i)).join('.');
  }

  ipv6(at: number): string {
    this.check(at, 16);
    return ipv6Text(this.bytes, at);
  }

  linkAddress(at: number): string {
    return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => this.u8(at + i).toString(16).padStart(2, '0')).join(':');
  }
}

function utcTime(seconds: number): string {
  const date = new Date(seconds * 1000);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} UTC`;
}

class Printer {
  private out = '';

  constructor(
    private readonly r: Reader,
    private readonly verbose: number,
    private readonly name: AddressName,
  ) {}

  text(): string {
    return this.out;
  }

  private emit(text: string): void {
    this.out += text;
  }

  private invalidThenCheck(cp: number, length: number): void {
    this.emit(INVALID);
    this.r.check(cp, length);
  }

  private addresses(cp: number, length: number, size: number, read: (at: number) => string): void {
    let separator = ': ';
    let left = length;
    let at = cp;
    while (left) {
      if (left < size) {
        this.invalidThenCheck(at, left);
        return;
      }
      this.emit(`${separator}${read(at)}`);
      at += size;
      left -= size;
      separator = ', ';
    }
  }

  private decode(option: number, cp: number, length: number): boolean {
    const r = this.r;
    switch (option) {
      case 2:
        if (length !== 4) this.invalidThenCheck(cp, length);
        else this.emit(`: ${utcTime(r.u32(cp))}`);
        return true;
      case 3:
        if (length !== 4) this.invalidThenCheck(cp, length);
        else this.emit(`: ${r.u32(cp)}s`);
        return true;
      case 4:
      case 8:
      case 12:
      case 13:
        this.addresses(cp, length, 16, (at) => this.name(r.ipv6(at)));
        return true;
      case 5:
      case 9:
        this.addresses(cp, length, 4, (at) => this.name(r.ipv4(at)));
        return true;
      case 6:
      case 10:
        this.addresses(cp, length, 17, (at) => `${this.name(r.ipv6(at))}/${r.u8(at + 16)}`);
        return true;
      case 11:
        this.addresses(cp, length, 5, (at) => `${this.name(r.ipv4(at))}/${r.u8(at + 4)}`);
        return true;
      default:
        return false;
    }
  }

  options(start: number, total: number): void {
    const r = this.r;
    let cp = start;
    let left = total;
    while (left) {
      const option = r.u8(cp);
      cp += 1;
      left -= 1;
      this.emit(`\n\t ${OPTION_NAMES[option] ?? `Unknown-${option}`}`);
      if (option === OPTION_PAD || option === OPTION_MANDATORY) continue;
      if (!left) {
        this.invalidThenCheck(cp, left);
        return;
      }
      const length = r.u8(cp);
      cp += 1;
      left -= 1;
      if (length > left) {
        this.invalidThenCheck(cp, left);
        return;
      }
      if (!this.decode(option, cp, length)) {
        this.emit(` (Length ${length})`);
        r.check(cp, length);
      }
      cp += length;
      left -= length;
    }
  }

  body(start: number, available: number): void {
    const r = this.r;
    if (available < BODY_MINIMUM_BYTES) {
      this.invalidThenCheck(start, available);
      return;
    }
    const type = r.u8(start);
    const mustBeZero = r.u8(start + 1);
    const bodyLength = r.u16(start + 2);
    const cp = start + 4;
    const left = available - 4;
    if (this.verbose) {
      this.emit(`\n\t${MESSAGE_NAMES[type] ?? `Unknown-${type}`}`);
      if (mustBeZero !== 0) this.emit(`, MBZ ${mustBeZero}`);
      this.emit(`, Length ${bodyLength}`);
    }
    if (bodyLength > left) {
      this.invalidThenCheck(cp, left);
      return;
    }
    if (this.verbose >= 2) this.options(cp, bodyLength);
    else r.check(cp, bodyLength);
  }

  header(length: number): void {
    const r = this.r;
    if (length < 2) {
      this.invalidThenCheck(0, length);
      return;
    }
    if (r.u8(0) !== MAGIC_NUMBER) {
      this.invalidThenCheck(0, length);
      return;
    }
    const version = r.u8(1);
    let cp = 2;
    let left = length - 2;
    if (version !== VERSION_1) {
      this.emit(` Version ${version} (unknown)`);
      r.check(cp, left);
      return;
    }
    this.emit(' Version 1');
    if (left < HEADER_FIXED_BYTES - 2) {
      this.invalidThenCheck(cp, left);
      return;
    }
    if (!this.verbose) {
      r.check(cp, HEADER_FIXED_BYTES - 2);
    } else {
      this.emit(`\n\tHopcount ${r.u8(cp)}`);
      this.emit(`, Original Hopcount ${r.u8(cp + 1)}`);
      this.emit(`, Nonce 0x${r.u32(cp + 2).toString(16).padStart(8, '0')}`);
      this.emit(`, Source Id ${r.linkAddress(cp + 6)}`);
      this.emit(`, Destination Id ${r.linkAddress(cp + 14)}`);
    }
    cp += HEADER_FIXED_BYTES - 2;
    left -= HEADER_FIXED_BYTES - 2;
    this.body(cp, left);
  }
}

export function ahcpText(bytes: readonly number[], length: number, verbose: number, name: AddressName): string {
  const printer = new Printer(new Reader(bytes), verbose, name);
  try {
    printer.header(length);
    return `AHCP${printer.text()}`;
  } catch (error) {
    if (error instanceof Truncated) return `AHCP${printer.text()}${TRUNCATED}`;
    throw error;
  }
}
