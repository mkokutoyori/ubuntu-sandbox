import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const BABEL_PORT = 6696;
const BABEL_PORT_OLD = 6697;
const TRUNCATED = ' [|babel]';
const INVALID = ' (invalid)';
const MANDATORY_MASK = 0x80;
const UNICAST_MASK = 0x8000;
const V4_PREFIX: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0];

const PAD1 = 0;
const PADN = 1;
const ACK_REQ = 2;
const ACK = 3;
const HELLO = 4;
const IHU = 5;
const ROUTER_ID = 6;
const NEXT_HOP = 7;
const UPDATE = 8;
const ROUTE_REQUEST = 9;
const SEQNO_REQUEST = 10;
const TSPC = 11;
const HMAC = 12;
const UPDATE_SRC_SPECIFIC = 13;
const REQUEST_SRC_SPECIFIC = 14;
const MH_REQUEST_SRC_SPECIFIC = 15;
const MAC = 16;
const PC = 17;
const CHALLENGE_REQUEST = 18;
const CHALLENGE_REPLY = 19;

const SUB_PAD1 = 0;
const SUB_PADN = 1;
const SUB_DIVERSITY = 2;
const SUB_TIMESTAMP = 3;

export type AddressName = (address: string) => string;

class Invalid extends Error {}

export function isBabelPort(port: number): boolean {
  return port === BABEL_PORT || port === BABEL_PORT_OLD;
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

function formatInterval(interval: number): string {
  if (interval === 0) return '0.0s (bogus)';
  return `${Math.floor(interval / 100)}.${String(interval % 100).padStart(2, '0')}s`;
}

function formatIntervalUpdate(interval: number): string {
  return interval === 0xffff ? 'infinity' : formatInterval(interval);
}

function formatTimestamp(timestamp: number): string {
  return `${Math.floor(timestamp / 1000000)}.${String(timestamp % 1000000).padStart(6, '0')}s`;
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
    if (length > 0 && at + length > this.bytes.length) throw new Truncated();
  }

  slice(at: number, length: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < length; i++) out.push(this.u8(at + i));
    return out;
  }
}

function networkPrefix(r: Reader, ae: number, plen: number, omitted: number, at: number, defaults: readonly number[] | null, length: number): { prefix: number[]; consumed: number } | null {
  const prefixBytes = plen >= 0 ? Math.floor((plen + 7) / 8) : ae === 1 ? 4 : 16;
  if (prefixBytes > 16) return null;
  const prefix = new Array<number>(16).fill(0);
  let consumed = 0;
  switch (ae) {
    case 0:
      break;
    case 1:
      if (omitted > 4 || prefixBytes > 4 || (prefixBytes > omitted && length < prefixBytes - omitted)) return null;
      for (let i = 0; i < 12; i++) prefix[i] = V4_PREFIX[i];
      if (omitted) {
        if (defaults === null) return null;
        for (let i = 0; i < 12 + omitted; i++) prefix[i] = defaults[i];
      }
      if (prefixBytes > omitted) {
        for (let i = 0; i < prefixBytes - omitted; i++) prefix[12 + omitted + i] = r.u8(at + i);
        consumed = prefixBytes - omitted;
      }
      break;
    case 2:
      if (omitted > 16 || (prefixBytes > omitted && length < prefixBytes - omitted)) return null;
      if (omitted) {
        if (defaults === null) return null;
        for (let i = 0; i < omitted; i++) prefix[i] = defaults[i];
      }
      if (prefixBytes > omitted) {
        for (let i = 0; i < prefixBytes - omitted; i++) prefix[omitted + i] = r.u8(at + i);
        consumed = prefixBytes - omitted;
      }
      break;
    case 3:
      if (prefixBytes > 8 && length < prefixBytes - 8) return null;
      prefix[0] = 0xfe;
      prefix[1] = 0x80;
      if (prefixBytes > 8) {
        for (let i = 0; i < prefixBytes - 8; i++) prefix[8 + i] = r.u8(at + i);
        consumed = prefixBytes - 8;
      }
      break;
    default:
      return null;
  }
  return { prefix, consumed };
}

function networkAddress(r: Reader, ae: number, at: number, length: number): { prefix: number[]; consumed: number } | null {
  return networkPrefix(r, ae, -1, 0, at, null, length);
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

  trailerSeparator(): void {
    this.emit(this.verbose ? '\n\t----' : ' |');
  }

  private emit(text: string): void {
    this.out += text;
  }

  private isV4(prefix: readonly number[]): boolean {
    return V4_PREFIX.slice(0, 12).every((byte, i) => prefix[i] === byte);
  }

  private formatId(at: number): string {
    return this.r.slice(at, 8).map((byte) => hex(byte, 2)).join(':');
  }

  private formatAddress(prefix: readonly number[]): string {
    return this.isV4(prefix) ? this.name(prefix.slice(12, 16).join('.')) : this.name(ipv6Text(prefix, 0));
  }

  private formatPrefix(prefix: readonly number[], plen: number): string {
    if (plen >= 96 && this.isV4(prefix)) return `${this.name(prefix.slice(12, 16).join('.'))}/${plen - 96}`;
    return `${this.name(ipv6Text(prefix, 0))}/${plen}`;
  }

  private subTlvs(start: number, end: number, tlvType: number): void {
    const r = this.r;
    let cp = start;
    while (cp < end) {
      const subtype = r.u8(cp);
      cp++;
      if (subtype === SUB_PAD1) {
        this.emit(' sub-pad1');
        continue;
      }
      if ((MANDATORY_MASK & subtype) !== 0) this.emit(' (M)');
      if (cp === end) {
        this.emit(INVALID);
        return;
      }
      let sublen = r.u8(cp);
      cp++;
      if (cp + sublen > end) {
        this.emit(INVALID);
        return;
      }
      switch (subtype) {
        case SUB_PADN:
          this.emit(' sub-padn');
          cp += sublen;
          break;
        case SUB_DIVERSITY: {
          this.emit(' sub-diversity');
          if (sublen === 0) {
            this.emit(' empty');
            break;
          }
          let separator = ' ';
          while (sublen) {
            const channel = r.u8(cp);
            this.emit(`${separator}${channel === 0 ? 'reserved' : channel === 255 ? 'all' : channel}`);
            cp++;
            separator = '-';
            sublen--;
          }
          if (tlvType !== UPDATE && tlvType !== UPDATE_SRC_SPECIFIC) this.emit(' (bogus)');
          break;
        }
        case SUB_TIMESTAMP:
          this.emit(' sub-timestamp');
          if (tlvType === HELLO) {
            if (sublen < 4) {
              this.emit(INVALID);
              return;
            }
            this.emit(` ${formatTimestamp(r.u32(cp))}`);
          } else if (tlvType === IHU) {
            if (sublen < 8) {
              this.emit(INVALID);
              return;
            }
            this.emit(` ${formatTimestamp(r.u32(cp))}|${formatTimestamp(r.u32(cp + 4))}`);
          } else {
            this.emit(' (bogus)');
          }
          cp += sublen;
          break;
        default:
          this.emit(` sub-unknown-0x${hex(subtype, 2)}`);
          cp += sublen;
      }
    }
  }

  tlvs(start: number, tlvsLength: number, remaining: number): void {
    const r = this.r;
    const verbose = this.verbose;
    let v4Prefix = V4_PREFIX.slice();
    let v6Prefix = new Array<number>(16).fill(0);
    const bounded = (i: number, length: number): void => {
      if (i + length > tlvsLength || i + length > remaining) throw new Invalid();
    };
    let i = 0;
    while (i < tlvsLength) {
      const message = start + i;
      bounded(i, 1);
      const type = r.u8(message);
      if (type === PAD1) {
        this.emit(verbose ? '\n\tPad 1' : ' pad1');
        i += 1;
        continue;
      }
      bounded(i, 2);
      r.check(message, 2);
      const len = r.u8(message + 1);
      bounded(i, 2 + len);
      r.check(message, 2 + len);

      switch (type) {
        case PADN:
          this.emit(verbose ? `\n\tPad ${len + 2}` : ' padN');
          break;
        case ACK_REQ:
          if (!verbose) {
            this.emit(' ack-req');
          } else {
            this.emit('\n\tAcknowledgment Request ');
            if (len < 6) throw new Invalid();
            this.emit(`${hex(r.u16(message + 4), 4)} ${formatInterval(r.u16(message + 6))}`);
          }
          break;
        case ACK:
          if (!verbose) {
            this.emit(' ack');
          } else {
            this.emit('\n\tAcknowledgment ');
            if (len < 2) throw new Invalid();
            this.emit(hex(r.u16(message + 2), 4));
          }
          break;
        case HELLO:
          if (!verbose) {
            this.emit(' hello');
          } else {
            this.emit('\n\tHello ');
            if (len < 6) throw new Invalid();
            const unicast = r.u16(message + 2) & UNICAST_MASK;
            const seqno = r.u16(message + 4);
            const interval = r.u16(message + 6);
            if (unicast) this.emit('(Unicast) ');
            this.emit(`seqno ${seqno} `);
            this.emit(interval !== 0 ? `interval ${formatInterval(interval)}` : 'unscheduled');
            if (len > 6) this.subTlvs(message + 8, message + 2 + len, type);
          }
          break;
        case IHU:
          if (!verbose) {
            this.emit(' ihu');
          } else {
            this.emit('\n\tIHU ');
            if (len < 6) throw new Invalid();
            const rxcost = r.u16(message + 4);
            const interval = r.u16(message + 6);
            const ae = r.u8(message + 2);
            const address = networkAddress(r, ae, message + 8, len - 6);
            if (address === null) {
              this.emit(TRUNCATED);
              break;
            }
            this.emit(`${ae === 0 ? 'any' : this.formatAddress(address.prefix)} rxcost ${rxcost} interval ${formatInterval(interval)}`);
            if (address.consumed < len - 6) this.subTlvs(message + 8 + address.consumed, message + 2 + len, type);
          }
          break;
        case ROUTER_ID:
          if (!verbose) {
            this.emit(' router-id');
          } else {
            this.emit('\n\tRouter Id');
            if (len < 10) throw new Invalid();
            this.emit(` ${this.formatId(message + 4)}`);
          }
          break;
        case NEXT_HOP:
          if (!verbose) {
            this.emit(' nh');
          } else {
            this.emit('\n\tNext Hop');
            if (len < 2) throw new Invalid();
            const ae = r.u8(message + 2);
            const nextHop = networkAddress(r, ae, message + 4, len - 2);
            if (nextHop === null) throw new Invalid();
            this.emit(` ${ae === 0 ? 'invalid AE 0' : this.formatAddress(nextHop.prefix)}`);
          }
          break;
        case UPDATE: {
          const flagText = (flags: number): string => `${flags & 0x80 ? '/prefix' : ''}${flags & 0x40 ? '/id' : ''}${flags & 0x3f ? '/unknown' : ''}`;
          if (!verbose) {
            this.emit(' update');
            if (len < 10) throw new Invalid();
            this.emit(flagText(r.u8(message + 3)));
          } else {
            this.emit('\n\tUpdate');
            if (len < 10) throw new Invalid();
            const flags = r.u8(message + 3);
            const ae = r.u8(message + 2);
            const plen = (r.u8(message + 4) + (ae === 1 ? 96 : 0)) & 0xff;
            const parsed = networkPrefix(r, ae, r.u8(message + 4), r.u8(message + 5), message + 12, ae === 1 ? v4Prefix : v6Prefix, len - 10);
            if (parsed === null) throw new Invalid();
            const interval = r.u16(message + 6);
            const seqno = r.u16(message + 8);
            const metric = r.u16(message + 10);
            this.emit(`${flagText(flags)} ${ae === 0 ? 'any' : this.formatPrefix(parsed.prefix, plen)} metric ${metric} seqno ${seqno} interval ${formatIntervalUpdate(interval)}`);
            if (flags & 0x80) {
              if (ae === 1) v4Prefix = parsed.prefix;
              else v6Prefix = parsed.prefix;
            }
            if (parsed.consumed < len - 10) this.subTlvs(message + 12 + parsed.consumed, message + 2 + len, type);
          }
          break;
        }
        case ROUTE_REQUEST:
          if (!verbose) {
            this.emit(' route-request');
          } else {
            this.emit('\n\tRoute Request ');
            if (len < 2) throw new Invalid();
            const ae = r.u8(message + 2);
            const plen = (r.u8(message + 3) + (ae === 1 ? 96 : 0)) & 0xff;
            const parsed = networkPrefix(r, ae, r.u8(message + 3), 0, message + 4, null, len - 2);
            if (parsed === null) throw new Invalid();
            this.emit(`for ${ae === 0 ? 'any' : this.formatPrefix(parsed.prefix, plen)}`);
          }
          break;
        case SEQNO_REQUEST:
          if (!verbose) {
            this.emit(' seqno-request');
          } else {
            this.emit('\n\tSeqno Request ');
            if (len < 14) throw new Invalid();
            const ae = r.u8(message + 2);
            const seqno = r.u16(message + 4);
            const parsed = networkPrefix(r, ae, r.u8(message + 3), 0, message + 16, null, len - 14);
            if (parsed === null) throw new Invalid();
            const plen = (r.u8(message + 3) + (ae === 1 ? 96 : 0)) & 0xff;
            this.emit(`(${r.u8(message + 6)} hops) for ${ae === 0 ? 'invalid AE 0' : this.formatPrefix(parsed.prefix, plen)} seqno ${seqno} id ${this.formatId(message + 8)}`);
          }
          break;
        case TSPC:
          if (!verbose) {
            this.emit(' tspc');
          } else {
            this.emit('\n\tTS/PC ');
            if (len < 6) throw new Invalid();
            this.emit(`timestamp ${r.u32(message + 4)} packetcounter ${r.u16(message + 2)}`);
          }
          break;
        case HMAC:
          if (!verbose) {
            this.emit(' hmac');
          } else {
            this.emit('\n\tHMAC ');
            if (len < 18) throw new Invalid();
            this.emit(`key-id ${r.u16(message + 2)} digest-${len - 2} `);
            for (let j = 0; j < len - 2; j++) this.emit(hex(r.u8(message + j + 4), 2).toUpperCase());
          }
          break;
        case UPDATE_SRC_SPECIFIC:
          if (!verbose) {
            this.emit(' ss-update');
          } else {
            this.emit('\n\tSS-Update');
            if (len < 10) throw new Invalid();
            const ae = r.u8(message + 2);
            let sourcePlen = r.u8(message + 3);
            let plen = r.u8(message + 4);
            const omitted = r.u8(message + 5);
            const interval = r.u16(message + 6);
            const seqno = r.u16(message + 8);
            const metric = r.u16(message + 10);
            let parsedLength = 10;
            const first = networkPrefix(r, ae, plen, omitted, message + 2 + parsedLength, ae === 1 ? v4Prefix : v6Prefix, len - parsedLength);
            if (first === null) throw new Invalid();
            if (ae === 1) plen = (plen + 96) & 0xff;
            parsedLength += first.consumed;
            const second = networkPrefix(r, ae, sourcePlen, 0, message + 2 + parsedLength, null, len - parsedLength);
            if (second === null) throw new Invalid();
            if (ae === 1) sourcePlen = (sourcePlen + 96) & 0xff;
            parsedLength += second.consumed;
            this.emit(` ${this.formatPrefix(first.prefix, plen)} from`);
            this.emit(` ${this.formatPrefix(second.prefix, sourcePlen)} metric ${metric} seqno ${seqno} interval ${formatIntervalUpdate(interval)}`);
            if (parsedLength < len) this.subTlvs(message + 2 + parsedLength, message + 2 + len, type);
          }
          break;
        case REQUEST_SRC_SPECIFIC:
          if (!verbose) {
            this.emit(' ss-request');
          } else {
            this.emit('\n\tSS-Request ');
            if (len < 3) throw new Invalid();
            const ae = r.u8(message + 2);
            let plen = r.u8(message + 3);
            let sourcePlen = r.u8(message + 4);
            let parsedLength = 3;
            const first = networkPrefix(r, ae, plen, 0, message + 2 + parsedLength, null, len - parsedLength);
            if (first === null) throw new Invalid();
            if (ae === 1) plen = (plen + 96) & 0xff;
            parsedLength += first.consumed;
            const second = networkPrefix(r, ae, sourcePlen, 0, message + 2 + parsedLength, null, len - parsedLength);
            if (second === null) throw new Invalid();
            if (ae === 1) sourcePlen = (sourcePlen + 96) & 0xff;
            if (ae === 0) this.emit('for any');
            else this.emit(`for (${this.formatPrefix(first.prefix, plen)}, ${this.formatPrefix(second.prefix, sourcePlen)})`);
          }
          break;
        case MH_REQUEST_SRC_SPECIFIC:
          if (!verbose) {
            this.emit(' ss-mh-request');
          } else {
            this.emit('\n\tSS-MH-Request ');
            if (len < 14) throw new Invalid();
            const ae = r.u8(message + 2);
            let plen = r.u8(message + 3);
            const seqno = r.u16(message + 4);
            const hops = r.u8(message + 6);
            let sourcePlen = r.u8(message + 7);
            let parsedLength = 14;
            const first = networkPrefix(r, ae, plen, 0, message + 2 + parsedLength, null, len - parsedLength);
            if (first === null) throw new Invalid();
            if (ae === 1) plen = (plen + 96) & 0xff;
            parsedLength += first.consumed;
            const second = networkPrefix(r, ae, sourcePlen, 0, message + 2 + parsedLength, null, len - parsedLength);
            if (second === null) throw new Invalid();
            if (ae === 1) sourcePlen = (sourcePlen + 96) & 0xff;
            this.emit(`(${hops} hops) for (${this.formatPrefix(first.prefix, plen)}, ${this.formatPrefix(second.prefix, sourcePlen)}) seqno ${seqno} id ${this.formatId(message + 8)}`);
          }
          break;
        case MAC:
          this.emit(verbose ? `\n\tMAC len ${len}` : ' mac');
          break;
        case PC:
          if (!verbose) {
            this.emit(' pc');
          } else {
            this.emit('\n\tPC');
            if (len < 4) throw new Invalid();
            this.emit(` value ${r.u32(message + 2)} index len ${len - 4}`);
          }
          break;
        case CHALLENGE_REQUEST:
          if (!verbose) {
            this.emit(' challenge_request');
          } else {
            this.emit('\n\tChallenge Request');
            if (len > 192) throw new Invalid();
            this.emit(` len ${len}`);
          }
          break;
        case CHALLENGE_REPLY:
          if (!verbose) {
            this.emit(' challenge_reply');
          } else {
            this.emit('\n\tChallenge Reply');
            if (len > 192) throw new Invalid();
            this.emit(` len ${len}`);
          }
          break;
        default:
          this.emit(verbose ? `\n\tUnknown message type ${type}` : ' unknown');
      }
      i += len + 2;
    }
  }
}

export function babelText(bytes: readonly number[], length: number, verbose: boolean, name: AddressName): string {
  const reader = new Reader(bytes);
  const printer = new Printer(reader, verbose, name);
  let head = 'babel';
  try {
    reader.check(0, 4);
    if (reader.u8(0) !== 42) return `${head} invalid header`;
    head += ` ${reader.u8(1)}`;
    if (reader.u8(1) !== 2) return `${head} unknown version`;
    if (length < 4) return `${head}${INVALID}`;
    const bodyLength = reader.u16(2);
    head += ` (${bodyLength})`;
    let remaining = length - 4;
    if (remaining < bodyLength) return `${head}${INVALID}`;
    try {
      printer.tlvs(4, bodyLength, remaining);
      remaining -= bodyLength;
      if (remaining !== 0) {
        printer.trailerSeparator();
        printer.tlvs(4 + bodyLength, remaining, remaining);
      }
    } catch (error) {
      if (error instanceof Invalid) return `${head}${printer.text()}${INVALID}`;
      throw error;
    }
    return `${head}${printer.text()}`;
  } catch (error) {
    if (error instanceof Truncated) return `${head}${printer.text()}${TRUNCATED}`;
    throw error;
  }
}
