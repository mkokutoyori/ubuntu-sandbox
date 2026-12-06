import { hexPrintLines, printableByte } from './TcpdumpHex';
import { fixedText, ipv6Text, maskToPrefixLength } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

const OLSR_PORT = 698;
const TRUNCATED = ' [|olsr]';
const INVALID = ' (invalid)';
const COMMON_BYTES = 4;
const MESSAGE4_BYTES = 12;
const MESSAGE6_BYTES = 24;
const HELLO_BYTES = 4;
const HELLO_LINK_BYTES = 4;
const TC_BYTES = 4;
const LQ_NEIGHBOR4_BYTES = 8;
const LQ_NEIGHBOR6_BYTES = 20;
const HNA4_BYTES = 8;
const HNA6_BYTES = 32;
const MAX_SMARTGW_SPEED = 320000000;

const HELLO = 1;
const TC = 2;
const MID = 3;
const HNA = 4;
const NAMESERVICE = 130;
const HELLO_LQ = 201;
const TC_LQ = 202;

const MESSAGE_NAMES: Readonly<Record<number, string>> = {
  1: 'Hello', 2: 'TC', 3: 'MID', 4: 'HNA', 128: 'Powerinfo', 130: 'Nameservice', 201: 'Hello-LQ', 202: 'TC-LQ',
};
const LINK_TYPES: Readonly<Record<number, string>> = { 0: 'Unspecified', 1: 'Asymmetric', 2: 'Symmetric', 3: 'Lost' };
const NEIGHBOR_TYPES: Readonly<Record<number, string>> = { 0: 'Not-Neighbor', 1: 'Symmetric', 2: 'Symmetric-MPR' };
const GATEWAY_FLAGS: ReadonlyArray<readonly [number, string]> = [
  [0x01, ' LINKSPEED'], [0x02, ' IPV4'], [0x04, ' IPV4-NAT'], [0x08, ' IPV6'], [0x10, ' IPv6-PREFIX'],
];
const HNA_FLAGS_AT = 1;
const HNA_UPLINK_AT = 2;
const HNA_DOWNLINK_AT = 3;

export type AddressName = (address: string) => string;

export function isOlsrPort(port: number): boolean {
  return port === OLSR_PORT;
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

  slice(at: number, length: number): number[] {
    this.check(at, length);
    return this.bytes.slice(at, at + length);
  }
}

function gatewaySpeed(value: number): number {
  if (!value) return 0;
  if (value === 255) return MAX_SMARTGW_SPEED;
  let speed = (value >> 3) + 1;
  for (let exponent = value & 7; exponent !== 0; exponent--) speed *= 10;
  return speed;
}

function timeValue(code: number): number {
  return 0.0625 * (1 + (code >> 4) / 16) * (1 << (code & 0x0f));
}

function ipv6MaskLength(mask: readonly number[]): number {
  let length = 0;
  for (const byte of mask) {
    const bits = [0x00, 0x80, 0xc0, 0xe0, 0xf0, 0xf8, 0xfc, 0xfe, 0xff].indexOf(byte);
    if (bits !== -1) length += bits;
    if (byte !== 0xff) break;
  }
  return length;
}

function hex4(value: number): string {
  return `0x${value.toString(16).padStart(4, '0')}`;
}

function hex2(value: number): string {
  return `0x${value.toString(16).padStart(2, '0')}`;
}

class Printer {
  private out = '';

  constructor(
    private readonly r: Reader,
    private readonly name: AddressName,
    private readonly ipv6: boolean,
  ) {}

  text(): string {
    return this.out;
  }

  private emit(text: string): void {
    this.out += text;
  }

  private address(at: number): string {
    return this.name(this.ipv6 ? this.r.ipv6(at) : this.r.ipv4(at));
  }

  private plainNeighbors(at: number, length: number): void {
    this.emit('\n\t      neighbor\n\t\t');
    let cursor = at;
    let left = length;
    while (left >= 4) {
      this.emit(`${this.name(this.r.ipv4(cursor))} `);
      cursor += 4;
      left -= 4;
    }
  }

  private qualityNeighbors(at: number, length: number): void {
    const size = this.ipv6 ? LQ_NEIGHBOR6_BYTES : LQ_NEIGHBOR4_BYTES;
    const addressBytes = this.ipv6 ? 16 : 4;
    let cursor = at;
    let left = length;
    while (left >= size) {
      this.r.check(cursor, size);
      const linkQuality = this.r.u8(cursor + addressBytes);
      const neighborQuality = this.r.u8(cursor + addressBytes + 1);
      this.emit(`\n\t      neighbor ${this.address(cursor)}, link-quality ${fixedText(linkQuality / 2.55, 2)}%, neighbor-link-quality ${fixedText(neighborQuality / 2.55, 2)}%`);
      cursor += size;
      left -= size;
    }
  }

  private hello(type: number, start: number, total: number): void {
    const r = this.r;
    if (total < HELLO_BYTES) throw new Truncated();
    r.check(start, HELLO_BYTES);
    this.emit(`\n\t  hello-time ${fixedText(timeValue(r.u8(start + 2)), 3)}s, MPR willingness ${r.u8(start + 3)}`);
    let cursor = start + HELLO_BYTES;
    let left = total - HELLO_BYTES;
    while (left >= HELLO_LINK_BYTES) {
      r.check(cursor, HELLO_LINK_BYTES);
      let helloLength = r.u16(cursor + 2);
      const code = r.u8(cursor);
      const valid = helloLength <= left && helloLength >= HELLO_LINK_BYTES;
      this.emit(`\n\t    link-type ${LINK_TYPES[code & 3] ?? 'Unknown'}, neighbor-type ${NEIGHBOR_TYPES[code >> 2] ?? 'Unknown'}, len ${helloLength}${valid ? '' : INVALID}`);
      if (!valid) break;
      cursor += HELLO_LINK_BYTES;
      left -= HELLO_LINK_BYTES;
      helloLength -= HELLO_LINK_BYTES;
      r.check(cursor, helloLength);
      if (type === HELLO) this.plainNeighbors(cursor, helloLength);
      else this.qualityNeighbors(cursor, helloLength);
      cursor += helloLength;
      left -= helloLength;
    }
  }

  private topology(type: number, start: number, total: number): void {
    const r = this.r;
    if (total < TC_BYTES) throw new Truncated();
    r.check(start, TC_BYTES);
    this.emit(`\n\t    advertised neighbor seq ${hex4(r.u16(start))}`);
    if (type === TC) this.plainNeighbors(start + TC_BYTES, total - TC_BYTES);
    else this.qualityNeighbors(start + TC_BYTES, total - TC_BYTES);
  }

  private interfaces(start: number, total: number): void {
    const size = this.ipv6 ? 16 : 4;
    let cursor = start;
    let left = total;
    while (left >= size) {
      this.r.check(cursor, size);
      this.emit(`\n\t  interface address ${this.address(cursor)}`);
      cursor += size;
      left -= size;
    }
  }

  private networks(start: number, total: number): void {
    const r = this.r;
    let cursor = start;
    let left = total;
    if (this.ipv6) {
      this.emit(`\n\t  Advertised networks (total ${Math.floor(total / HNA6_BYTES)})`);
      for (let index = 0; left >= HNA6_BYTES; index++) {
        r.check(cursor, HNA6_BYTES);
        this.emit(`\n\t    #${index}: ${this.name(r.ipv6(cursor))}/${ipv6MaskLength(r.slice(cursor + 16, 16))}`);
        cursor += HNA6_BYTES;
        left -= HNA6_BYTES;
      }
      return;
    }
    this.emit(`\n\t  Advertised networks (total ${Math.floor(total / HNA4_BYTES)})`);
    let column = 0;
    while (left >= HNA4_BYTES) {
      r.check(cursor, HNA4_BYTES);
      const separator = column === 0 ? '\n\t    ' : ', ';
      const flags = r.u8(cursor + 4 + HNA_FLAGS_AT);
      const smartGateway = r.u32(cursor) === 0 && r.u8(cursor + 4) === 0 && flags !== 0;
      if (smartGateway) {
        const speed = (flags & 0x01) !== 0;
        const names = GATEWAY_FLAGS.filter(([bit]) => (flags & bit) !== 0).map(([, text]) => text).join('');
        this.emit(`${separator}Smart-Gateway:${names} ${speed ? gatewaySpeed(r.u8(cursor + 4 + HNA_UPLINK_AT)) : 0}/${speed ? gatewaySpeed(r.u8(cursor + 4 + HNA_DOWNLINK_AT)) : 0}`);
      } else {
        const prefix = maskToPrefixLength(r.u32(cursor + 4));
        this.emit(`${separator}${this.name(r.ipv4(cursor))}/${prefix < 0 ? 4294967295 : prefix}`);
      }
      cursor += HNA4_BYTES;
      left -= HNA4_BYTES;
      column = (column + 1) % 4;
    }
  }

  private nameservice(start: number, total: number): void {
    const r = this.r;
    if (total < 4) throw new Truncated();
    const entries = r.u16(start + 2);
    const addressBytes = this.ipv6 ? 16 : 4;
    const valid = entries > 0 && entries * (4 + addressBytes) <= total;
    this.emit(`\n\t  Version ${r.u16(start)}, Entries ${entries}${valid ? '' : INVALID}`);
    if (!valid) return;
    let cursor = start + 4;
    let left = total - 4;
    for (let index = 0; index < entries; index++) {
      if (left < 4) break;
      const type = r.u16(cursor);
      const length = r.u16(cursor + 2);
      cursor += 4;
      left -= 4;
      const entryValid = length > 0 && addressBytes + length <= left;
      this.emit(`\n\t    #${index}: type 0x${type.toString(16).padStart(4, '0')}, length ${length}${entryValid ? '' : INVALID}`);
      if (!entryValid) break;
      const padding = length % 4 !== 0 ? 4 - (length % 4) : 0;
      if (left < addressBytes + length + padding) throw new Truncated();
      r.check(cursor, addressBytes + length + padding);
      this.emit(`, address ${this.address(cursor)}, name "${r.slice(cursor + addressBytes, length).map(printableByte).join('')}"`);
      cursor += addressBytes + length + padding;
      left -= addressBytes + length + padding;
    }
  }

  private unknown(start: number, total: number): void {
    if (start > this.r.bytes.length) {
      this.emit('\n\t    Dissector error: print_unknown_data called with pointer past end of packet');
      return;
    }
    this.emit(hexPrintLines(this.r.bytes.slice(start, start + total), '\n\t    '));
  }

  run(length: number, verbose: number): void {
    const r = this.r;
    this.emit(`v${this.ipv6 ? 6 : 4}`);
    if (length < COMMON_BYTES) throw new Truncated();
    r.check(0, COMMON_BYTES);
    const total = Math.min(length, r.u16(0));
    this.emit(`, seq ${hex4(r.u16(2))}, length ${total}`);
    if (verbose < 1) return;
    const headerBytes = this.ipv6 ? MESSAGE6_BYTES : MESSAGE4_BYTES;
    const addressBytes = this.ipv6 ? 16 : 4;
    let cursor = COMMON_BYTES;
    while (cursor < total) {
      r.check(cursor, headerBytes);
      const type = r.u8(cursor);
      const messageLength = r.u16(cursor + 2);
      const valid = messageLength >= headerBytes && messageLength <= total;
      if (type === 0 || messageLength === 0) return;
      const ttlAt = cursor + 4 + addressBytes;
      this.emit(`\n\t${MESSAGE_NAMES[type] ?? 'Unknown'} Message (${hex2(type)}), originator ${this.address(cursor + 4)}, ttl ${r.u8(ttlAt)}, hop ${r.u8(ttlAt + 1)}`);
      this.emit(`\n\t  vtime ${fixedText(timeValue(r.u8(cursor + 1)), 3)}s, msg-seq ${hex4(r.u16(ttlAt + 2))}, length ${messageLength}${valid ? '' : INVALID}`);
      if (!valid) return;
      const data = cursor + headerBytes;
      const dataLength = messageLength - headerBytes;
      switch (type) {
        case HELLO:
        case HELLO_LQ:
          this.hello(type, data, dataLength);
          break;
        case TC:
        case TC_LQ:
          this.topology(type, data, dataLength);
          break;
        case MID:
          this.interfaces(data, dataLength);
          break;
        case HNA:
          this.networks(data, dataLength);
          break;
        case NAMESERVICE:
          this.nameservice(data, dataLength);
          break;
        default:
          this.unknown(data, dataLength);
      }
      cursor += messageLength;
    }
  }
}

export function olsrText(bytes: readonly number[], length: number, verbose: number, name: AddressName, ipv6: boolean): string {
  const printer = new Printer(new Reader(bytes), name, ipv6);
  try {
    printer.run(length, verbose);
    return `OLSR${printer.text()}`;
  } catch (error) {
    if (error instanceof Truncated) return `OLSR${printer.text()}${TRUNCATED}`;
    throw error;
  }
}
