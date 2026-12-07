import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated as BaseTruncated } from './TcpdumpTruncated';

export const IPPROTO_HOPOPTS = 0;
export const IPPROTO_ROUTING = 43;
export const IPPROTO_FRAGMENT = 44;
export const IPPROTO_DSTOPTS = 60;
const IPHEADER_BYTES = 40;
const IPPROTO_MOBILITY_OLD = 62;
const IPPROTO_MOBILITY = 135;
const INVALID = ' (invalid)';

const OPTION_PAD1 = 0x00;
const OPTION_PADN = 0x01;
const OPTION_ROUTER_ALERT = 0x05;
const OPTION_JUMBO = 0xc2;
const OPTION_HOME_ADDRESS = 0xc9;
const OPTION_MINIMUM = 2;
const ROUTER_ALERT_LENGTH = 4;
const JUMBO_LENGTH = 6;
const HOME_ADDRESS_MINIMUM = 18;
const MOBILITY_TYPES: readonly string[] = ['BRR', 'HoTI', 'CoTI', 'HoT', 'CoT', 'BU', 'BA', 'BE'];
const MOBILITY_HEADER_LENGTHS: readonly number[] = [8, 16, 16, 24, 24, 12, 12, 24];
const MOBILITY_UPDATE_BITS: readonly (readonly [number, string])[] = [[0x08, 'A'], [0x04, 'H'], [0x02, 'L'], [0x01, 'K']];

class Truncated extends BaseTruncated {
  constructor(readonly label: string) {
    super(label);
  }
}

class GetTruncated extends LongjmpTruncated {
  constructor(readonly label: string) {
    super();
  }
}

export function isIp6ExtensionHeader(protocol: number): boolean {
  return protocol === IPPROTO_HOPOPTS || protocol === IPPROTO_ROUTING || protocol === IPPROTO_DSTOPTS || protocol === IPPROTO_MOBILITY_OLD || protocol === IPPROTO_MOBILITY;
}

export function unsigned64Text(value: number): string {
  return BigInt.asUintN(64, BigInt(value)).toString();
}

export function ip6FragmentHeaderText(verbose: number, identification: number, offsetBytes: number, length: number): string {
  return verbose > 0
    ? `frag (0x${identification.toString(16).padStart(8, '0')}:${offsetBytes}|${unsigned64Text(length)})`
    : `frag (${offsetBytes}|${unsigned64Text(length)})`;
}

export interface Ip6ExtensionContext {
  verbose: number;
  host(address: string): string;
  prefix: string;
  source: string;
  destination: string;
  printUpper(protocol: number, at: number, length: number, fragmented: boolean): string;
}

class Printer {
  out = '';
  private label = 'ip6';
  private foundJumbo = false;
  private payloadLength = 0;

  constructor(private readonly bytes: readonly number[], private readonly context: Ip6ExtensionContext, private end: number) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.end) throw new GetTruncated(this.label);
    return this.bytes[at];
  }

  private check(at: number): void {
    if (at < 0 || at >= this.end) throw new Truncated(this.label);
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private emit(text: string): void {
    this.out += text;
  }

  private fits(at: number, length: number): boolean {
    return length === 0 || at + length <= this.end;
  }

  private address(at: number): string {
    this.u8(at + 15);
    return this.context.host(ipv6Text(this.bytes, at));
  }

  private suboptions(at: number, length: number): boolean {
    let optionLength = 0;
    for (let i = 0; i < length; i += optionLength) {
      if (this.u8(at + i) === OPTION_PAD1) {
        optionLength = 1;
      } else if (i + 1 < length) {
        optionLength = this.u8(at + i + 1) + 2;
      } else {
        return false;
      }
      if (i + optionLength > length) return false;
      switch (this.u8(at + i)) {
        case OPTION_PAD1:
          this.emit(', pad1');
          break;
        case OPTION_PADN:
          if (length - i < OPTION_MINIMUM) {
            this.emit(', padn: trunc');
            return false;
          }
          this.emit(', padn');
          break;
        default:
          if (length - i < OPTION_MINIMUM) {
            this.emit(`, sopt_type ${this.u8(at + i)}: trunc)`);
            return false;
          }
          this.emit(`, sopt_type 0x${this.u8(at + i).toString(16).padStart(2, '0')}: len=${this.u8(at + i + 1)}`);
          break;
      }
    }
    return true;
  }

  private options(at: number, length: number, hopByHop: boolean): boolean {
    if (length === 0) return true;
    const verbose = this.context.verbose;
    let foundJumbo = false;
    let optionLength = 0;
    for (let i = 0; i < length; i += optionLength) {
      if (this.u8(at + i) === OPTION_PAD1) {
        optionLength = 1;
      } else if (i + 1 < length) {
        optionLength = this.u8(at + i + 1) + 2;
      } else {
        return false;
      }
      if (i + optionLength > length) return false;
      switch (this.u8(at + i)) {
        case OPTION_PAD1:
          if (verbose) this.emit('(pad1)');
          break;
        case OPTION_PADN:
          if (length - i < OPTION_MINIMUM) {
            this.emit('(padn: trunc)');
            return false;
          }
          if (verbose) this.emit('(padn)');
          break;
        case OPTION_ROUTER_ALERT:
          if (length - i < ROUTER_ALERT_LENGTH) {
            this.emit('(rtalert: trunc)');
            return false;
          }
          if (this.u8(at + i + 1) !== ROUTER_ALERT_LENGTH - 2) {
            this.emit(`(rtalert: invalid len ${this.u8(at + i + 1)})`);
            return false;
          }
          if (verbose) this.emit(`(rtalert: 0x${this.u16(at + i + 2).toString(16).padStart(4, '0')}) `);
          break;
        case OPTION_JUMBO: {
          if (length - i < JUMBO_LENGTH) {
            this.emit('(jumbo: trunc)');
            return false;
          }
          if (this.u8(at + i + 1) !== JUMBO_LENGTH - 2) {
            this.emit(`(jumbo: invalid len ${this.u8(at + i + 1)})`);
            return false;
          }
          const jumbo = this.u32(at + i + 2);
          if (foundJumbo) {
            if (verbose) this.emit(`(jumbo: ${jumbo} - already seen) `);
          } else {
            foundJumbo = true;
            if (!hopByHop) {
              if (verbose) this.emit(`(jumbo: ${jumbo} - not a hop-by-hop option) `);
            } else if (this.payloadLength !== 0) {
              if (verbose) this.emit(`(jumbo: ${jumbo} - payload len != 0) `);
            } else if (jumbo < 65536) {
              if (verbose) this.emit(`(jumbo: ${jumbo} - < 65536) `);
            } else {
              this.foundJumbo = true;
              this.payloadLength = jumbo;
              if (verbose) this.emit(`(jumbo: ${jumbo}) `);
            }
          }
          break;
        }
        case OPTION_HOME_ADDRESS:
          if (length - i < HOME_ADDRESS_MINIMUM) {
            this.emit('(homeaddr: trunc)');
            return false;
          }
          if (this.u8(at + i + 1) < HOME_ADDRESS_MINIMUM - 2) {
            this.emit(`(homeaddr: invalid len ${this.u8(at + i + 1)})`);
            return false;
          }
          if (verbose) {
            this.emit(`(homeaddr: ${this.address(at + i + 2)}`);
            if (this.u8(at + i + 1) > HOME_ADDRESS_MINIMUM - 2 && !this.suboptions(at + i + HOME_ADDRESS_MINIMUM, optionLength - HOME_ADDRESS_MINIMUM)) return false;
            this.emit(')');
          }
          break;
        default:
          if (length - i < OPTION_MINIMUM) {
            this.emit(`(type ${this.u8(at + i)}: trunc)`);
            return false;
          }
          if (verbose) this.emit(`(opt_type 0x${this.u8(at + i).toString(16).padStart(2, '0')}: len=${this.u8(at + i + 1)})`);
          break;
      }
    }
    if (verbose) this.emit(' ');
    return true;
  }

  private hopByHop(at: number): number {
    this.label = 'hbhopt';
    const length = (this.u8(at + 1) + 1) << 3;
    if (!this.fits(at, length)) {
      this.emit(' [|hbhopt]');
      return -1;
    }
    this.emit('HBH ');
    if (!this.options(at + 2, length - 2, true)) {
      this.emit(' [|hbhopt]');
      return -1;
    }
    return length;
  }

  private destination(at: number): number {
    this.label = 'dstopt';
    const length = (this.u8(at + 1) + 1) << 3;
    if (!this.fits(at, length)) {
      this.emit(' [|dstopt]');
      return -1;
    }
    this.emit('DSTOPT ');
    if (this.context.verbose && !this.options(at + 2, length - 2, false)) {
      this.emit(' [|dstopt]');
      return -1;
    }
    return length;
  }

  private routing(at: number): number {
    this.label = 'rt6';
    this.emit('RT6');
    const length = this.u8(at + 1);
    this.emit(` (len=${length}`);
    const type = this.u8(at + 2);
    this.emit(`, type=${type}`);
    if (type === 0) this.emit(' [Deprecated]');
    this.emit(`, segleft=${this.u8(at + 3)}`);
    const segmentsFrom = (first: number): void => {
      let count = length;
      if (count % 2 === 1) {
        this.emit(` (invalid length ${count})`);
        throw new InvalidHeader();
      }
      count >>= 1;
      for (let i = 0; i < count; i++) this.emit(`, [${i}]${this.address(at + first + i * 16)}`);
      this.emit(') ');
    };
    try {
      if (type === 0 || type === 2) {
        const reserved = this.u32(at + 4);
        if (reserved || this.context.verbose) this.emit(`, rsv=0x${reserved.toString(16)}`);
        segmentsFrom(8);
        return (length + 1) << 3;
      }
      if (type === 4) {
        this.emit(`, last-entry=${this.u8(at + 4)}`);
        if (this.u8(at + 5) || this.context.verbose) this.emit(`, flags=0x${this.u8(at + 5).toString(16)}`);
        this.emit(`, tag=${this.u16(at + 6).toString(16)}`);
        segmentsFrom(8);
        return (length + 1) << 3;
      }
      this.emit(' (unknown type)');
      throw new InvalidHeader();
    } catch (error) {
      if (error instanceof InvalidHeader) {
        this.emit(INVALID);
        return -1;
      }
      throw error;
    }
  }

  private mobilityOptions(at: number, length: number): boolean {
    let optionLength = 0;
    for (let i = 0; i < length; i += optionLength) {
      if (this.u8(at + i) === 0) {
        optionLength = 1;
      } else if (i + 1 < length) {
        optionLength = this.u8(at + i + 1) + 2;
      } else {
        return false;
      }
      if (i + optionLength > length) return false;
      this.u8(at + i + optionLength);
      const type = this.u8(at + i);
      switch (type) {
        case 0:
          this.emit('(pad1)');
          break;
        case 1:
          if (length - i < 2) {
            this.emit('(padn: trunc)');
            return false;
          }
          this.emit('(padn)');
          break;
        case 2:
          if (length - i < 4) {
            this.emit('(refresh: trunc)');
            return false;
          }
          this.emit(`(refresh: ${this.u16(at + i + 2) << 2})`);
          break;
        case 3:
          if (length - i < 18) {
            this.emit('(altcoa: trunc)');
            return false;
          }
          this.emit(`(alt-CoA: ${this.address(at + i + 2)})`);
          break;
        case 4:
          if (length - i < 6) {
            this.emit('(ni: trunc)');
            return false;
          }
          this.emit(`(ni: ho=0x${this.u16(at + i + 2).toString(16).padStart(4, '0')} co=0x${this.u16(at + i + 4).toString(16).padStart(4, '0')})`);
          break;
        case 5:
          if (length - i < 12) {
            this.emit('(auth: trunc)');
            return false;
          }
          this.emit('(auth)');
          break;
        default:
          if (length - i < 2) {
            this.emit(`(sopt_type ${type}: trunc)`);
            return false;
          }
          this.emit(`(type-0x${type.toString(16).padStart(2, '0')}: len=${this.u8(at + i + 1)})`);
          break;
      }
    }
    return true;
  }

  private pair(label: string, at: number): string {
    return ` ${label}=${this.u32(at).toString(16).padStart(8, '0')}:${this.u32(at + 4).toString(16).padStart(8, '0')}`;
  }

  private mobility(at: number): number {
    this.label = 'mobility';
    if (at >= this.end || at + 1 >= this.end) {
      this.emit(' [|mobility]');
      return this.end - at;
    }
    const length = (this.u8(at + 1) + 1) << 3;
    const type = this.u8(at + 2);
    if (type <= 7 && length < MOBILITY_HEADER_LENGTHS[type]) {
      this.emit(`(header length ${length} is too small for type ${type}) [|mobility]`);
      return -1;
    }
    this.emit(`mobility: ${type <= 7 ? MOBILITY_TYPES[type] : `type-#${type}`}`);
    let headerLength: number;
    const verbose = this.context.verbose;
    switch (type) {
      case 0:
        headerLength = 8;
        break;
      case 1:
      case 2:
        headerLength = 8;
        if (verbose) this.emit(this.pair(`${type === 1 ? 'Home' : 'Care-of'} Init Cookie`, at + headerLength));
        headerLength += 8;
        break;
      case 3:
      case 4:
        this.emit(` nonce id=0x${this.u16(at + 6).toString(16)}`);
        headerLength = 8;
        if (verbose) this.emit(this.pair(`${type === 3 ? 'Home' : 'Care-of'} Init Cookie`, at + headerLength));
        headerLength += 8;
        if (verbose) this.emit(this.pair(`${type === 3 ? 'Home' : 'Care-of'} Keygen Token`, at + headerLength));
        headerLength += 8;
        break;
      case 5: {
        this.emit(` seq#=${this.u16(at + 6)}`);
        headerLength = 8;
        if (!this.fits(at + headerLength, 2)) {
          this.emit(' [|mobility]');
          return -1;
        }
        const bits = (this.u8(at + headerLength) & 0xf0) >> 4;
        if (bits) {
          const names = MOBILITY_UPDATE_BITS.filter(([bit]) => (bits & bit) !== 0).map(([, name]) => name).join('');
          this.emit(` ${names}`);
        }
        headerLength += 2;
        this.emit(` lifetime=${this.u16(at + headerLength) << 2}`);
        headerLength += 2;
        break;
      }
      case 6:
        this.emit(` status=${this.u8(at + 6)}`);
        if (this.u8(at + 7) & 0x80) this.emit(' K');
        headerLength = 8;
        this.emit(` seq#=${this.u16(at + headerLength)}`);
        headerLength += 2;
        this.emit(` lifetime=${this.u16(at + headerLength) << 2}`);
        headerLength += 2;
        break;
      case 7:
        this.emit(` status=${this.u8(at + 6)}`);
        headerLength = 8;
        this.emit(` homeaddr ${this.address(at + headerLength)}`);
        headerLength += 16;
        break;
      default:
        this.emit(` len=${this.u8(at + 1)}`);
        return length;
    }
    if (verbose && !this.mobilityOptions(at + headerLength, length - headerLength)) {
      this.emit(' [|mobility]');
      return -1;
    }
    return length;
  }

  private fragment(at: number): number {
    this.label = 'frag6';
    const offsetField = this.u16(at + 2);
    const identification = this.u32(at + 4);
    const offsetBytes = offsetField & 0xfff8;
    const declared = this.u16(4);
    this.emit(ip6FragmentHeaderText(this.context.verbose, identification, offsetBytes, IPHEADER_BYTES + declared - at - 8));
    if (offsetBytes !== 0) return -1;
    this.emit(' ');
    return 8;
  }

  print(length: number): void {
    const declared = this.u16(4);
    let remaining = declared !== 0 ? declared + IPHEADER_BYTES : length + IPHEADER_BYTES;
    this.payloadLength = declared;
    let nh = this.u8(6);
    let cp = 0;
    let advance = IPHEADER_BYTES;
    let total = 0;
    let foundExtension = false;
    let foundHopByHop = false;
    let previous = 255;
    let fragmented = false;
    this.end = Math.min(this.bytes.length, remaining);
    while (cp < this.end && advance > 0) {
      if (remaining < advance) {
        this.emit(' [|ip6]');
        return;
      }
      cp += advance;
      remaining -= advance;
      total += advance;
      if (cp === IPHEADER_BYTES && nh !== 6 && nh !== 17 && nh !== 33 && nh !== 132) {
        this.emit(`${this.context.prefix}`);
      }
      switch (nh) {
        case IPPROTO_HOPOPTS:
          if (foundHopByHop) {
            this.emit(`[The Hop-by-Hop Options header was already found]${INVALID}`);
            return;
          }
          if (previous !== 255) {
            this.emit(`[The Hop-by-Hop Options header don't follow the IPv6 header]${INVALID}`);
            return;
          }
          advance = this.hopByHop(cp);
          if (this.payloadLength === 0 && !this.foundJumbo) {
            this.emit(`[No valid Jumbo Payload Hop-by-Hop option found]${INVALID}`);
            return;
          }
          if (advance < 0) return;
          foundExtension = true;
          foundHopByHop = true;
          nh = this.u8(cp);
          break;
        case IPPROTO_DSTOPTS:
          advance = this.destination(cp);
          if (advance < 0) return;
          foundExtension = true;
          nh = this.u8(cp);
          break;
        case IPPROTO_FRAGMENT:
          advance = this.fragment(cp);
          if (advance < 0 || this.end <= cp + advance) return;
          foundExtension = true;
          nh = this.u8(cp);
          fragmented = true;
          break;
        case IPPROTO_MOBILITY_OLD:
        case IPPROTO_MOBILITY:
          advance = this.mobility(cp);
          return;
        case IPPROTO_ROUTING:
          this.check(cp);
          advance = this.routing(cp);
          if (advance < 0) return;
          foundExtension = true;
          nh = this.u8(cp);
          break;
        default:
          if (this.foundJumbo) {
            remaining = this.payloadLength + IPHEADER_BYTES;
            if (remaining < total) {
              this.emit(' [|ip6]');
              return;
            }
            if (length < remaining) this.emit(`truncated-ip6 - ${remaining - length} bytes missing!`);
            this.end = Math.min(this.bytes.length, remaining);
            remaining -= total;
          } else if (this.payloadLength === 0) {
            if (foundExtension) {
              this.emit(' [|ip6]');
              return;
            }
            remaining = IPHEADER_BYTES;
            this.end = Math.min(this.bytes.length, remaining);
            remaining -= total;
          }
          this.emit(this.context.printUpper(nh, cp, remaining, fragmented));
          return;
      }
      previous = nh;
      this.label = 'ip6';
    }
  }
}

class InvalidHeader extends Error {}


export function ip6FinalDestination(bytes: readonly number[]): number[] {
  const end = bytes.length;
  let destination = bytes.slice(24, 40);
  let cursor = 0;
  let advance = IPHEADER_BYTES;
  let nh = bytes[6];
  while (cursor < end) {
    cursor += advance;
    if (cursor + 1 >= end) break;
    switch (nh) {
      case IPPROTO_HOPOPTS:
      case IPPROTO_DSTOPTS:
      case IPPROTO_MOBILITY_OLD:
      case IPPROTO_MOBILITY:
        advance = (bytes[cursor + 1] + 1) << 3;
        nh = bytes[cursor];
        break;
      case IPPROTO_FRAGMENT:
        advance = 8;
        nh = bytes[cursor];
        break;
      case IPPROTO_ROUTING: {
        let count = bytes[cursor + 1];
        const type = bytes[cursor + 2];
        if (type === 0 || type === 2) {
          if (count % 2 === 1 || cursor + 8 > end) return destination;
          count >>= 1;
          for (let i = 0; i < count; i++) {
            if (cursor + 8 + i * 16 + 16 > end) return destination;
            destination = bytes.slice(cursor + 8 + i * 16, cursor + 8 + i * 16 + 16);
          }
        } else if (type === 4) {
          if (count % 2 === 1 || cursor + 8 + 16 > end) return destination;
          destination = bytes.slice(cursor + 8, cursor + 8 + 16);
        }
        return destination;
      }
      default:
        return destination;
    }
  }
  return destination;
}

export function ip6ExtensionText(bytes: readonly number[], length: number, context: Ip6ExtensionContext): string {
  const printer = new Printer(bytes, context, bytes.length);
  try {
    printer.print(length);
  } catch (error) {
    if (error instanceof Truncated || error instanceof GetTruncated) return `${printer.out} [|${error.label}]`;
    throw error;
  }
  return printer.out;
}
