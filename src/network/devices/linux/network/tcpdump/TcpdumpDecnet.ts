import { hexAndAsciiLines } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export interface DecnetContext {
  readonly verbose: number;
}

const SHORT_HEADER = 6;
const LONG_HEADER = 21;
const INIT_MESSAGE = 12;
const VERIFICATION_MESSAGE = 4;
const TEST_MESSAGE = 4;
const L1_ROUTING_MESSAGE = 4;
const L2_ROUTING_MESSAGE = 4;
const ROUTER_HELLO_MESSAGE = 18;
const ENDNODE_HELLO_MESSAGE = 32;
const NSP_HEADER = 5;
const MINIMUM_SEGMENT_HEADER = 7;
const SEGMENT_HEADER = 11;
const LINK_SERVICE_MESSAGE = 2;
const ACK_MESSAGE = 9;
const CONNECT_INITIATE_MESSAGE = 9;
const CONNECT_CONFIRM_MESSAGE = 10;
const DISCONNECT_INITIATE_MESSAGE = 8;

const AREA_MASK = 0o176000;
const AREA_SHIFT = 10;
const NODE_MASK = 0o1777;

const RMF_MASK = 7;
const RMF_SHORT = 2;
const RMF_LONG = 6;
const RMF_RQR = 0o10;
const RMF_RTS = 0o20;
const RMF_IE = 0o40;
const RMF_FVER = 0o100;
const RMF_PAD = 0o200;
const RMF_PADMASK = 0o177;
const VIS_MASK = 0o77;
const RMF_CTLMASK = 0o17;
const RMF_CTLMSG = 0o1;
const RMF_INIT = 0o1;
const RMF_VER = 0o3;
const RMF_TEST = 0o5;
const RMF_L1ROUT = 0o7;
const RMF_L2ROUT = 0o11;
const RMF_RHELLO = 0o13;
const RMF_EHELLO = 0o15;

const TI_L2ROUT = 1;
const TI_L1ROUT = 2;
const TI_ENDNODE = 3;
const TI_VERIF = 4;
const TI_BLOCK = 0o10;
const II_VERIF = 4;
const II_NOMCAST = 0o40;
const II_BLOCK = 0o100;
const II_TYPEMASK = 3;

const NSP_TYPEMASK = 0o14;
const NSP_SUBMASK = 0o160;
const MFT_DATA = 0;
const MFT_ACK = 0o4;
const MFT_CTL = 0o10;
const MFS_ILS = 0o20;
const MFS_BOM = 0o40;
const MFS_MOM = 0;
const MFS_EOM = 0o100;
const MFS_INT = 0o40;
const MFS_DACK = 0;
const MFS_IACK = 0o20;
const MFS_CACK = 0o40;
const MFS_CI = 0o20;
const MFS_CC = 0o40;
const MFS_DI = 0o60;
const MFS_DC = 0o100;
const MFS_RCI = 0o140;

const SGQ_ACK = 0o100000;
const SGQ_NAK = 0o110000;
const SGQ_OACK = 0o120000;
const SGQ_ONAK = 0o130000;
const SGQ_MASK = 0o7777;
const LSM_MASK = 3;
const LSM_NOCHANGE = 0;
const LSM_DONOTSEND = 1;
const LSM_SEND = 2;
const LSI_MASK = 0o14;
const LSI_DATA = 0;
const LSI_INTR = 4;
const COS_MASK = 0o14;
const COS_SEGMENT = 0o4;
const COS_MESSAGE = 0o10;
const COI_MASK = 3;
const ROUTE_COUNT_LIMIT = 1024;

interface OtherAcknowledgement {
  readonly positive: string;
  readonly negative: string;
}

const DATA_OTHER: OtherAcknowledgement = { positive: 'oack', negative: 'onak' };
const INTERRUPT_OTHER: OtherAcknowledgement = { positive: 'ackdat', negative: 'nakdat' };

const CONNECTION_VERSIONS: readonly string[] = ['ver 3.2 ', 'ver 3.1 ', 'ver 4.0 ', 'ver 4.1 '];

const REASONS: ReadonlyMap<number, string> = new Map([
  [0, 'object rejected connect'], [1, 'insufficient resources'], [2, 'unrecognized node name'], [3, 'node is shutting down'],
  [4, 'unrecognized object'], [5, 'invalid object name format'], [6, 'object too busy'], [7, 'protocol error discovered'],
  [8, 'third party abort'], [9, 'user abort'], [10, 'invalid node name format'], [11, 'local node shutting down'],
  [32, 'insufficient local resources'], [33, 'insufficient remote user resources'], [34, 'invalid access control information'],
  [36, 'bad ACCOUNT information'], [38, 'no response from object'], [39, 'node unreachable'], [41, 'no link terminate'],
  [42, 'disconnect complete'], [43, 'bad image data in connect'], [54, 'cryptographic service mismatch'],
]);

export function decnetAddress(address: number): string {
  const area = (address & AREA_MASK) >> AREA_SHIFT;
  return `${area}.${address & NODE_MASK}`;
}

function octal(value: number): string {
  return value.toString(8);
}

function hex(value: number): string {
  return value.toString(16);
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly ctx: DecnetContext) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return this.u8(at) | (this.u8(at + 1) << 8);
  }

  private check(at: number, length: number): void {
    if (at < 0 || at + length > this.bytes.length) throw new LongjmpTruncated();
  }

  private defaultPrint(at: number, length: number): void {
    this.check(at, length);
    this.out += hexAndAsciiLines(this.bytes.slice(at, at + length), '\n\t');
  }

  decnet(declaredLength: number): void {
    let at = 0;
    let length = declaredLength;
    let caplen = this.bytes.length;
    if (length < SHORT_HEADER) {
      this.out += ` (length ${length} < ${SHORT_HEADER})`;
      return this.invalid();
    }
    const pktlen = this.u16(at);
    if (pktlen < SHORT_HEADER) {
      this.out += ` (pktlen ${pktlen} < ${SHORT_HEADER})`;
      return this.invalid();
    }
    if (pktlen > length) {
      this.out += ` (pktlen ${pktlen} > ${length})`;
      return this.invalid();
    }
    length = pktlen;

    let flags = this.u8(at + 2);
    if ((flags & RMF_PAD) !== 0) {
      const padlen = flags & RMF_PADMASK;
      if (this.ctx.verbose > 0) this.out += `[pad:${padlen}] `;
      if (length < padlen + 2) {
        this.out += ` (length ${length} < ${padlen + 2})`;
        return this.invalid();
      }
      this.check(at + 2, padlen);
      at += padlen;
      length -= padlen;
      caplen -= padlen;
      flags = this.u8(at + 2);
    }

    if ((flags & RMF_FVER) !== 0) {
      this.out += 'future-version-decnet';
      this.defaultPrint(at, Math.min(length, caplen));
      return;
    }

    if ((flags & RMF_CTLMSG) !== 0) {
      if (!this.control(at + 2, flags, length, caplen)) this.invalid();
      return;
    }

    let source: number;
    let destination: number;
    let hops: number;
    let nspAt: number;
    let nspLength: number;
    switch (flags & RMF_MASK) {
      case RMF_LONG:
        if (length < LONG_HEADER) {
          this.out += ` (length ${length} < ${LONG_HEADER})`;
          return this.invalid();
        }
        this.check(at + 2, LONG_HEADER);
        destination = this.u16(at + 2 + 7);
        source = this.u16(at + 2 + 15);
        hops = this.u8(at + 2 + 18);
        nspAt = at + 2 + LONG_HEADER;
        nspLength = length - LONG_HEADER;
        break;
      case RMF_SHORT:
        destination = this.u16(at + 2 + 1);
        source = this.u16(at + 2 + 3);
        hops = (this.u8(at + 2 + 5) & VIS_MASK) + 1;
        nspAt = at + 2 + SHORT_HEADER;
        nspLength = length - SHORT_HEADER;
        break;
      default:
        this.out += 'unknown message flags under mask';
        this.defaultPrint(at, Math.min(length, caplen));
        return;
    }

    this.out += `${decnetAddress(source)} > ${decnetAddress(destination)} ${pktlen} `;
    if (this.ctx.verbose > 0) {
      if ((flags & RMF_RQR) !== 0) this.out += 'RQR ';
      if ((flags & RMF_RTS) !== 0) this.out += 'RTS ';
      if ((flags & RMF_IE) !== 0) this.out += 'IE ';
      this.out += `${hops} hops `;
    }
    if (!this.nsp(nspAt, nspLength)) this.invalid();
  }

  private invalid(): void {
    this.out += ' (invalid)';
  }

  private control(at: number, flags: number, length: number, caplen: number): boolean {
    switch (flags & RMF_CTLMASK) {
      case RMF_INIT: {
        this.out += 'init ';
        if (length < INIT_MESSAGE) return false;
        this.check(at, INIT_MESSAGE);
        const source = this.u16(at + 1);
        const info = this.u8(at + 3);
        const blksize = this.u16(at + 4);
        const vers = this.u8(at + 6);
        const eco = this.u8(at + 7);
        const ueco = this.u8(at + 8);
        const hello = this.u16(at + 9);
        this.nodeInfo(info);
        this.out += `src ${decnetAddress(source)}blksize ${blksize} vers ${vers} eco ${eco} ueco ${ueco} hello ${hello}`;
        break;
      }
      case RMF_VER: {
        this.out += 'verification ';
        if (length < VERIFICATION_MESSAGE) return false;
        const source = this.u16(at + 1);
        const other = this.u8(at + 3);
        this.out += `src ${decnetAddress(source)} fcnval ${octal(other)}`;
        break;
      }
      case RMF_TEST: {
        this.out += 'test ';
        if (length < TEST_MESSAGE) return false;
        const source = this.u16(at + 1);
        const other = this.u8(at + 3);
        this.out += `src ${decnetAddress(source)} data ${octal(other)}`;
        break;
      }
      case RMF_L1ROUT:
        this.out += 'lev-1-routing ';
        if (length < L1_ROUTING_MESSAGE) return false;
        this.check(at, L1_ROUTING_MESSAGE);
        this.out += `src ${decnetAddress(this.u16(at + 1))} `;
        this.routes(at + L1_ROUTING_MESSAGE, length - L1_ROUTING_MESSAGE, 'ids');
        break;
      case RMF_L2ROUT:
        this.out += 'lev-2-routing ';
        if (length < L2_ROUTING_MESSAGE) return false;
        this.check(at, L2_ROUTING_MESSAGE);
        this.out += `src ${decnetAddress(this.u16(at + 1))} `;
        this.routes(at + L2_ROUTING_MESSAGE, length - L2_ROUTING_MESSAGE, 'areas');
        break;
      case RMF_RHELLO: {
        this.out += 'router-hello ';
        if (length < ROUTER_HELLO_MESSAGE) return false;
        this.check(at, ROUTER_HELLO_MESSAGE);
        const vers = this.u8(at + 1);
        const eco = this.u8(at + 2);
        const ueco = this.u8(at + 3);
        const source = this.u16(at + 8);
        const info = this.u8(at + 10);
        const blksize = this.u16(at + 11);
        const priority = this.u8(at + 13);
        const hello = this.u16(at + 15);
        this.interfaceInfo(info);
        this.out += `vers ${vers} eco ${eco} ueco ${ueco} src ${decnetAddress(source)} blksize ${blksize} pri ${priority} hello ${hello}`;
        break;
      }
      case RMF_EHELLO: {
        this.out += 'endnode-hello ';
        if (length < ENDNODE_HELLO_MESSAGE) return false;
        const vers = this.u8(at + 1);
        const eco = this.u8(at + 2);
        const ueco = this.u8(at + 3);
        const source = this.u16(at + 8);
        const info = this.u8(at + 10);
        const blksize = this.u16(at + 11);
        const router = this.u16(at + 26);
        const hello = this.u16(at + 28);
        const other = this.u8(at + 31);
        this.interfaceInfo(info);
        this.out += `vers ${vers} eco ${eco} ueco ${ueco} src ${decnetAddress(source)} blksize ${blksize} rtr ${decnetAddress(router)} hello ${hello} data ${octal(other)}`;
        break;
      }
      default:
        this.out += 'unknown control message';
        this.defaultPrint(at, Math.min(length, caplen));
        break;
    }
    return true;
  }

  private nodeInfo(info: number): void {
    switch (info & 3) {
      case 0: this.out += 'reserved-ntype? '; break;
      case TI_L2ROUT: this.out += 'l2rout '; break;
      case TI_L1ROUT: this.out += 'l1rout '; break;
      case TI_ENDNODE: this.out += 'endnode '; break;
    }
    if ((info & TI_VERIF) !== 0) this.out += 'verif ';
    if ((info & TI_BLOCK) !== 0) this.out += 'blo ';
  }

  private interfaceInfo(info: number): void {
    switch (info & II_TYPEMASK) {
      case 0: this.out += 'reserved-ntype? '; break;
      case TI_L2ROUT: this.out += 'l2rout '; break;
      case TI_L1ROUT: this.out += 'l1rout '; break;
      case TI_ENDNODE: this.out += 'endnode '; break;
    }
    if ((info & II_VERIF) !== 0) this.out += 'verif ';
    if ((info & II_NOMCAST) !== 0) this.out += 'nomcast ';
    if ((info & II_BLOCK) !== 0) this.out += 'blo ';
  }

  private routes(start: number, available: number, label: 'ids' | 'areas'): void {
    let at = start;
    let remaining = available;
    while (remaining > 6) {
      this.check(at, 6);
      const count = this.u16(at);
      if (count > ROUTE_COUNT_LIMIT) return;
      const first = this.u16(at + 2);
      const info = this.u16(at + 4);
      at += 6;
      remaining -= 6;
      this.out += `{${label} ${first}-${first + count} cost ${info & 0o777} hops ${(info >> 10) & 0o37}} `;
    }
  }

  private acknowledgement(at: number, other: OtherAcknowledgement, limit: { value: number; length: number } | null): number {
    let ack = this.u16(at);
    if ((ack & SGQ_ACK) === 0) return ack;
    this.out += `${(ack & SGQ_NAK) === SGQ_NAK ? 'nak' : 'ack'} ${ack & SGQ_MASK} `;
    this.grow(limit);
    ack = this.u16(at + 2);
    if ((ack & SGQ_OACK) !== 0) {
      this.out += `${(ack & SGQ_ONAK) === SGQ_ONAK ? other.negative : other.positive} ${ack & SGQ_MASK} `;
      this.grow(limit);
      ack = this.u16(at + 4);
    }
    return ack;
  }

  private grow(limit: { value: number; length: number } | null): void {
    if (limit === null) return;
    limit.value += 2;
    if (limit.length < limit.value) throw new Invalid();
  }

  private segmentAcknowledgement(at: number, length: number, other: OtherAcknowledgement): number {
    const limit = { value: MINIMUM_SEGMENT_HEADER, length };
    if (length < limit.value) throw new Invalid();
    return this.acknowledgement(at + 5, other, limit);
  }

  private serviceBits(services: number): void {
    switch (services & COS_MASK) {
      case COS_SEGMENT: this.out += 'seg '; break;
      case COS_MESSAGE: this.out += 'msg '; break;
    }
  }

  private nsp(at: number, length: number): boolean {
    try {
      return this.nspMessage(at, length);
    } catch (error) {
      if (error instanceof Invalid) return false;
      throw error;
    }
  }

  private nspMessage(at: number, length: number): boolean {
    if (length < NSP_HEADER) {
      this.out += ` (nsplen ${length} < ${NSP_HEADER})`;
      return false;
    }
    const flags = this.u8(at);
    const destination = this.u16(at + 1);
    const source = this.u16(at + 3);

    switch (flags & NSP_TYPEMASK) {
      case MFT_DATA:
        switch (flags & NSP_SUBMASK) {
          case MFS_BOM:
          case MFS_MOM:
          case MFS_EOM:
          case MFS_BOM + MFS_EOM: {
            this.out += `data ${source}>${destination} `;
            const ack = this.segmentAcknowledgement(at, length, DATA_OTHER);
            this.out += `seg ${ack & SGQ_MASK} `;
            break;
          }
          case MFS_ILS + MFS_INT: {
            this.out += 'intr ';
            const ack = this.segmentAcknowledgement(at, length, INTERRUPT_OTHER);
            this.out += `seg ${ack & SGQ_MASK} `;
            break;
          }
          case MFS_ILS: {
            this.out += `link-service ${source}>${destination} `;
            if (length < SEGMENT_HEADER + LINK_SERVICE_MESSAGE) return false;
            const ack = this.acknowledgement(at + 5, INTERRUPT_OTHER, null);
            this.out += `seg ${ack & SGQ_MASK} `;
            const lsflags = this.u8(at + SEGMENT_HEADER);
            const fcval = this.u8(at + SEGMENT_HEADER + 1);
            switch (lsflags & LSI_MASK) {
              case LSI_DATA:
                this.out += `dat seg count ${fcval} `;
                switch (lsflags & LSM_MASK) {
                  case LSM_NOCHANGE: break;
                  case LSM_DONOTSEND: this.out += 'donotsend-data '; break;
                  case LSM_SEND: this.out += 'send-data '; break;
                  default: this.out += `reserved-fcmod? ${hex(lsflags)}`; break;
                }
                break;
              case LSI_INTR:
                this.out += `intr req count ${fcval} `;
                break;
              default:
                this.out += `reserved-fcval-int? ${hex(lsflags)}`;
                break;
            }
            break;
          }
          default:
            this.out += `reserved-subtype? ${hex(flags)} ${source} > ${destination}`;
            break;
        }
        break;
      case MFT_ACK:
        switch (flags & NSP_SUBMASK) {
          case MFS_DACK:
            this.out += `data-ack ${source}>${destination} `;
            if (length < ACK_MESSAGE) return false;
            this.check(at, ACK_MESSAGE);
            this.acknowledgementPair(at + 5, DATA_OTHER);
            break;
          case MFS_IACK:
            this.out += `ils-ack ${source}>${destination} `;
            if (length < ACK_MESSAGE) return false;
            this.check(at, ACK_MESSAGE);
            this.acknowledgementPair(at + 5, INTERRUPT_OTHER);
            break;
          case MFS_CACK:
            this.out += `conn-ack ${destination}`;
            break;
          default:
            this.out += `reserved-acktype? ${hex(flags)} ${source} > ${destination}`;
            break;
        }
        break;
      case MFT_CTL:
        switch (flags & NSP_SUBMASK) {
          case MFS_CI:
          case MFS_RCI: {
            this.out += (flags & NSP_SUBMASK) === MFS_CI ? 'conn-initiate ' : 'retrans-conn-initiate ';
            this.out += `${source}>${destination} `;
            if (length < CONNECT_INITIATE_MESSAGE) return false;
            const services = this.u8(at + 5);
            const info = this.u8(at + 6);
            const segsize = this.u16(at + 7);
            this.serviceBits(services);
            this.out += CONNECTION_VERSIONS[info & COI_MASK];
            this.out += `segsize ${segsize} `;
            break;
          }
          case MFS_CC: {
            this.out += `conn-confirm ${source}>${destination} `;
            if (length < CONNECT_CONFIRM_MESSAGE) return false;
            const services = this.u8(at + 5);
            const info = this.u8(at + 6);
            const segsize = this.u16(at + 7);
            const optlen = this.u8(at + 9);
            this.serviceBits(services);
            this.out += CONNECTION_VERSIONS[info & COI_MASK];
            this.out += `segsize ${segsize} `;
            if (optlen !== 0) this.out += `optlen ${optlen} `;
            break;
          }
          case MFS_DI: {
            this.out += `disconn-initiate ${source}>${destination} `;
            if (length < DISCONNECT_INITIATE_MESSAGE) return false;
            const reason = this.u16(at + 5);
            const optlen = this.u8(at + 7);
            this.reason(reason);
            if (optlen !== 0) this.out += `optlen ${optlen} `;
            break;
          }
          case MFS_DC:
            this.out += `disconn-confirm ${source}>${destination} `;
            this.reason(this.u16(at + 5));
            break;
          default:
            this.out += `reserved-ctltype? ${hex(flags)} ${source} > ${destination}`;
            break;
        }
        break;
      default:
        this.out += `reserved-type? ${hex(flags)} ${source} > ${destination}`;
        break;
    }
    return true;
  }

  private acknowledgementPair(at: number, other: OtherAcknowledgement): void {
    const ack = this.u16(at);
    if ((ack & SGQ_ACK) === 0) return;
    this.out += `${(ack & SGQ_NAK) === SGQ_NAK ? 'nak' : 'ack'} ${ack & SGQ_MASK} `;
    const second = this.u16(at + 2);
    if ((second & SGQ_OACK) !== 0) this.out += `${(second & SGQ_ONAK) === SGQ_ONAK ? other.negative : other.positive} ${second & SGQ_MASK} `;
  }

  private reason(reason: number): void {
    this.out += `${REASONS.get(reason) ?? `reason-${reason}`} `;
  }
}

class Invalid extends Error {}

export function decnetText(bytes: readonly number[], length: number, ctx: DecnetContext): string {
  const printer = new Printer(bytes, ctx);
  try {
    printer.decnet(length);
    return printer.out;
  } catch (error) {
    if (error instanceof Truncated) return `${printer.out} [|decnet]`;
    throw error;
  }
}
