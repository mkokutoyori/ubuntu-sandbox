import { AFNUM_INET, AFNUM_INET6 } from './TcpdumpAf';
import { ipv6Text } from './TcpdumpTokens';
import { ZMTP_TRUNCATED, ZmtpTruncated, zmtp1Datagram } from './TcpdumpZmtp';
import { Truncated } from './TcpdumpTruncated';

const HEADER_BYTES = 16;
const MINIMUM_OPTION_BYTES = 4;
const TRUNCATED = ' [|pgm]';
const OPT_PRESENT = 0x01;
const OPT_MASK = 0x7f;
const OPT_END = 0x80;
export const PGM_PROTOCOL = 113;

const SPM = 0;
const POLL = 1;
const POLR = 2;
const ODATA = 4;
const RDATA = 5;
const NAK = 8;
const NULLNAK = 9;
const NCF = 10;
const ACK = 11;
const SPMR = 12;

export interface PgmContext {
  readonly native: boolean;
  readonly sourceIp: string;
  readonly destinationIp: string;
  readonly host: (address: string) => string;
  readonly port: (port: number) => string;
  readonly zmtpVerbosity?: number;
}

class Stop extends Error {}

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

  address(afi: number, at: number): { text: string; size: number } {
    if (afi === AFNUM_INET) {
      this.check(at, 4);
      return { text: this.bytes.slice(at, at + 4).join('.'), size: 4 };
    }
    if (afi === AFNUM_INET6) {
      this.check(at, 16);
      return { text: ipv6Text(this.bytes, at), size: 16 };
    }
    throw new Truncated();
  }
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

class Printer {
  private out = '';

  constructor(
    private readonly r: Reader,
    private readonly verbose: boolean,
    private readonly context: PgmContext,
  ) {}

  text(): string {
    return this.out;
  }

  private emit(text: string): void {
    this.out += text;
  }

  private note(text: string): never {
    this.emit(text);
    throw new Stop();
  }

  private body(type: number, at: number): number {
    const r = this.r;
    switch (type) {
      case SPM: {
        r.check(at, 16 - 4);
        const nla = r.address(r.u16(at + 12), at + 16);
        this.emit(`SPM seq ${r.u32(at)} trail ${r.u32(at + 4)} lead ${r.u32(at + 8)} nla ${nla.text}`);
        return at + 16 + nla.size;
      }
      case POLL: {
        r.check(at, 12);
        const nla = r.address(r.u16(at + 8), at + 12);
        const next = at + 12 + nla.size;
        const interval = r.u32(next);
        const random = r.u32(next + 4);
        const mask = r.u32(next + 8);
        this.emit(`POLL seq ${r.u32(at)} round ${r.u16(at + 4)} nla ${nla.text} ivl ${interval} rnd 0x${hex(random, 8)} mask 0x${hex(mask, 8)}`);
        return next + 12;
      }
      case POLR:
        r.check(at, 8);
        this.emit(`POLR seq ${r.u32(at)} round ${r.u16(at + 4)}`);
        return at + 8;
      case ODATA:
      case RDATA:
        r.check(at, 8);
        this.emit(`${type === ODATA ? 'ODATA' : 'RDATA'} trail ${r.u32(at + 4)} seq ${r.u32(at)}`);
        return at + 8;
      case NAK:
      case NULLNAK:
      case NCF: {
        r.check(at, 8);
        const source = r.address(r.u16(at + 4), at + 8);
        const groupAt = at + 8 + source.size + 4;
        const group = r.address(r.u16(groupAt), groupAt);
        this.emit(`${type === NAK ? 'NAK ' : type === NULLNAK ? 'NNAK ' : 'NCF '}(${source.text} -> ${group.text}), seq ${r.u32(at)}`);
        return groupAt + group.size;
      }
      case ACK:
        r.check(at, 8);
        this.emit(`ACK seq ${r.u32(at)}`);
        return at + 8;
      case SPMR:
        this.emit('SPMR');
        return 0;
      default:
        this.emit(`UNKNOWN type 0x${hex(type, 2)}`);
        return 0;
    }
  }

  private fixedOption(name: string, type: number, length: number, expected: number): void {
    if (length !== expected) this.note(`[Bad ${name} option, length ${length} != ${expected}]`);
    void type;
  }

  private options(start: number): void {
    const r = this.r;
    let bp = start;
    r.check(bp, MINIMUM_OPTION_BYTES);
    const first = r.u8(bp);
    bp++;
    if ((first & OPT_MASK) !== 0) this.note(`[First option bad, should be PGM_OPT_LENGTH, is ${first & OPT_MASK}]`);
    const firstLength = r.u8(bp);
    bp++;
    if (firstLength !== 4) this.note(`[Bad OPT_LENGTH option, length ${firstLength} != 4]`);
    let optionsLength = r.u16(bp);
    bp += 2;
    if (optionsLength < 4) this.note(`[Bad total option length ${optionsLength} < 4]`);
    this.emit(` OPTS LEN ${optionsLength}`);
    optionsLength -= 4;
    while (optionsLength) {
      if (optionsLength < MINIMUM_OPTION_BYTES) this.note('[Total option length leaves no room for final option]');
      const type = r.u8(bp);
      bp++;
      let length = r.u8(bp);
      bp++;
      if (length < MINIMUM_OPTION_BYTES) {
        this.emit(`[Bad option, length ${length} < ${MINIMUM_OPTION_BYTES}]`);
        break;
      }
      if (optionsLength < length) this.note('[Total option length leaves no room for final option]');
      r.check(bp, length - 2);
      switch (type & OPT_MASK) {
        case 0x00:
          if (length !== 4) this.note(`[Bad OPT_LENGTH option, length ${length} != 4]`);
          this.emit(` OPTS LEN (extra?) ${r.u16(bp)}`);
          bp += 2;
          optionsLength -= 4;
          break;
        case 0x01:
          this.fixedOption('OPT_FRAGMENT', type, length, 16);
          this.emit(` FRAG seq ${r.u32(bp + 2)} off ${r.u32(bp + 6)} len ${r.u32(bp + 10)}`);
          bp += 14;
          optionsLength -= 16;
          break;
        case 0x02:
          bp += 2;
          length -= 4;
          this.emit(' NAK LIST');
          while (length) {
            if (length < 4) this.note('[Option length not a multiple of 4]');
            this.emit(` ${r.u32(bp)}`);
            bp += 4;
            length -= 4;
            optionsLength -= 4;
          }
          break;
        case 0x03:
          this.fixedOption('OPT_JOIN', type, length, 8);
          this.emit(` JOIN ${r.u32(bp + 2)}`);
          bp += 6;
          optionsLength -= 8;
          break;
        case 0x04:
          this.fixedOption('OPT_NAK_BO_IVL', type, length, 12);
          this.emit(` BACKOFF ivl ${r.u32(bp + 2)} ivlseq ${r.u32(bp + 6)}`);
          bp += 10;
          optionsLength -= 12;
          break;
        case 0x05:
          this.fixedOption('OPT_NAK_BO_RNG', type, length, 12);
          this.emit(` BACKOFF max ${r.u32(bp + 2)} min ${r.u32(bp + 6)}`);
          bp += 10;
          optionsLength -= 12;
          break;
        case 0x07: {
          if (length < 8) this.note(`[Bad OPT_REDIRECT option, length ${length} < 8]`);
          const afi = r.u16(bp + 2);
          const nla = r.address(afi, bp + 6);
          if (length !== 8 + nla.size) this.note(`[Bad OPT_REDIRECT option, length ${length} != 8 + address size]`);
          bp += 6 + nla.size;
          optionsLength -= 8 + nla.size;
          this.emit(` REDIRECT ${nla.text}`);
          break;
        }
        case 0x08:
          this.fixedOption('OPT_PARITY_PRM', type, length, 8);
          this.emit(` PARITY MAXTGS ${r.u32(bp + 2)}`);
          bp += 6;
          optionsLength -= 8;
          break;
        case 0x09:
          this.fixedOption('OPT_PARITY_GRP', type, length, 8);
          this.emit(` PARITY GROUP ${r.u32(bp + 2)}`);
          bp += 6;
          optionsLength -= 8;
          break;
        case 0x0a:
          this.fixedOption('OPT_CURR_TGSIZE', type, length, 8);
          this.emit(` PARITY ATGS ${r.u32(bp + 2)}`);
          bp += 6;
          optionsLength -= 8;
          break;
        case 0x0b:
          this.fixedOption('OPT_NBR_UNREACH', type, length, 4);
          bp += 2;
          this.emit(' NBR_UNREACH');
          optionsLength -= 4;
          break;
        case 0x0c:
          this.emit(` PATH_NLA [${length}]`);
          bp += length;
          optionsLength -= length;
          break;
        case 0x0d:
          this.fixedOption('OPT_SYN', type, length, 4);
          bp += 2;
          this.emit(' SYN');
          optionsLength -= 4;
          break;
        case 0x0e:
          this.fixedOption('OPT_FIN', type, length, 4);
          bp += 2;
          this.emit(' FIN');
          optionsLength -= 4;
          break;
        case 0x0f:
          this.fixedOption('OPT_RST', type, length, 4);
          bp += 2;
          this.emit(' RST');
          optionsLength -= 4;
          break;
        case 0x10:
          this.emit(' CR');
          bp += length;
          optionsLength -= length;
          break;
        case 0x11:
          this.fixedOption('OPT_CRQST', type, length, 4);
          bp += 2;
          this.emit(' CRQST');
          optionsLength -= 4;
          break;
        case 0x12:
        case 0x13: {
          const name = (type & OPT_MASK) === 0x12 ? 'OPT_PGMCC_DATA' : 'PGM_OPT_PGMCC_FEEDBACK';
          if (length < 12) this.note(`[Bad ${name} option, length ${length} < 12]`);
          const offset = r.u32(bp + 2);
          const afi = r.u16(bp + 6);
          const nla = r.address(afi, bp + 10);
          if (length !== 12 + nla.size) this.note(`[Bad ${name === 'OPT_PGMCC_DATA' ? name : 'OPT_PGMCC_FEEDBACK'} option, length ${length} != 12 + address size]`);
          bp += 10 + nla.size;
          optionsLength -= 12 + nla.size;
          this.emit(` ${(type & OPT_MASK) === 0x12 ? 'PGMCC DATA' : 'PGMCC FEEDBACK'} ${offset} ${nla.text}`);
          break;
        }
        default:
          this.emit(` OPT_${hex(type, 2).toUpperCase()} [${length}] `);
          bp += length;
          optionsLength -= length;
      }
      if (type & OPT_END) break;
    }
    this.optionsEnd = bp;
  }

  optionsEnd = 0;

  run(length: number): void {
    const r = this.r;
    const c = this.context;
    if (r.bytes.length < 4) {
      this.emit(`${c.host(c.sourceIp)} > ${c.host(c.destinationIp)}:`);
      throw new Truncated();
    }
    const sport = r.u16(0);
    const dport = r.u16(2);
    if (c.native) this.emit(`${c.host(c.sourceIp)}.${c.port(sport)} > ${c.host(c.destinationIp)}.${c.port(dport)}: `);
    else this.emit(`${c.port(sport)} > ${c.port(dport)}: `);
    r.check(0, HEADER_BYTES);
    this.emit(`PGM, length ${r.u16(14)}`);
    if (!this.verbose) return;
    const type = r.u8(4);
    this.emit(` 0x${[8, 9, 10, 11, 12, 13].map((i) => hex(r.u8(i), 2)).join('')} `);
    let bp = this.body(type, HEADER_BYTES);
    if (r.u8(5) & OPT_PRESENT) {
      this.options(bp);
      bp = this.optionsEnd;
    }
    this.emit(` [${length}]`);
    if (this.context.zmtpVerbosity !== undefined && (type === ODATA || type === RDATA)) {
      try {
        zmtp1Datagram(r.bytes, bp, r.u16(14), this.context.zmtpVerbosity, (text) => this.emit(text));
      } catch (error) {
        if (!(error instanceof ZmtpTruncated)) throw error;
        this.emit(ZMTP_TRUNCATED);
      }
    }
  }
}

export function pgmText(bytes: readonly number[], length: number, verbose: boolean, context: PgmContext): string {
  const printer = new Printer(new Reader(bytes), verbose, context);
  try {
    printer.run(length);
    return printer.text();
  } catch (error) {
    if (error instanceof Stop) return printer.text();
    if (error instanceof Truncated) return `${printer.text()}${TRUNCATED}`;
    throw error;
  }
}
