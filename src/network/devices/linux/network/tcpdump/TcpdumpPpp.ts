import { hexPrintLines, printableByte } from './TcpdumpHex';
import { q933Text } from './TcpdumpFr';
import { isoclnsText, type IsisOptions } from './TcpdumpIsis';
import { ouiName } from './TcpdumpOui';
import { bitTokens } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const ADDRESS = 0xff;
const CONTROL = 0x03;
const PPPD_IN = 0x00;
const PPPD_OUT = 0x01;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|ppp]';
const ETHERTYPE_IP = 0x0800;
const ETHERTYPE_IPV6 = 0x86dd;
const ETHERTYPE_MPLS = 0x8847;
const ETHERTYPE_IPX = 0x8137;

const PPP_IP = 0x0021;
const PPP_VJNC = 0x002f;
const PPP_ML = 0x003d;
const PPP_IPV6 = 0x0057;
const PPP_COMP = 0x00fd;
const PPP_MPLS_UCAST = 0x0281;
const PPP_MPLS_MCAST = 0x0283;
const PPP_IPCP = 0x8021;
const PPP_OSICP = 0x8023;
const PPP_IPV6CP = 0x8057;
const PPP_CCP = 0x80fd;
const PPP_MPLSCP = 0x8281;
const PPP_LCP = 0xc021;
const PPP_PAP = 0xc023;
const PPP_LQM = 0xc025;
const PPP_CHAP = 0xc223;
const PPP_BACP = 0xc02b;
const PPP_BAP = 0xc02d;
const PPP_EAP = 0xc227;
const PPP_SPAP = 0xc027;
const PPP_SPAP_OLD = 0xc123;
const PPP_VJC = 0x002d;
const PPP_IPX = 0x002b;
const PPP_OSI = 0x0023;

const PROTOCOL_NAMES: ReadonlyMap<number, string> = new Map([
  [0x0021, 'IP'], [0x0023, 'OSI'], [0x0025, 'NS'], [0x0027, 'DECNET'], [0x0029, 'APPLE'], [0x002b, 'IPX'], [0x002d, 'VJC IP'], [0x002f, 'VJNC IP'],
  [0x0031, 'BRPDU'], [0x0033, 'STII'], [0x0035, 'VINES'], [0x0281, 'MPLS'], [0x0283, 'MPLS'], [0x00fd, 'Compressed'], [0x003d, 'MLPPP'], [0x0057, 'IP6'],
  [0x0201, 'HELLO'], [0x0231, 'LUXCOM'], [0x0233, 'SNS'], [0x8021, 'IPCP'], [0x8023, 'OSICP'], [0x8025, 'NSCP'], [0x8027, 'DECNETCP'],
  [0x8029, 'APPLECP'], [0x802b, 'IPXCP'], [0x8033, 'STIICP'], [0x8035, 'VINESCP'], [0x8057, 'IP6CP'], [0x8281, 'MPLSCP'], [0xc021, 'LCP'],
  [0xc023, 'PAP'], [0xc025, 'LQM'], [0xc223, 'CHAP'], [0xc227, 'EAP'], [0xc027, 'SPAP'], [0xc123, 'Old-SPAP'], [0xc02b, 'BACP'], [0xc02d, 'BAP'],
  [0xc03d, 'MLPPP-CP'], [0x80fd, 'CCP'],
]);

const CODES: ReadonlyMap<number, string> = new Map([
  [0, 'Vendor-Extension'], [1, 'Conf-Request'], [2, 'Conf-Ack'], [3, 'Conf-Nack'], [4, 'Conf-Reject'], [5, 'Term-Request'], [6, 'Term-Ack'],
  [7, 'Code-Reject'], [8, 'Prot-Reject'], [9, 'Echo-Request'], [10, 'Echo-Reply'], [11, 'Disc-Req'], [12, 'Ident'], [13, 'Time-Rem'], [14, 'Reset-Req'],
  [15, 'Reset-Ack'],
]);

const LCP_OPTIONS: readonly string[] = [
  'Vend-Ext', 'MRU', 'ACCM', 'Auth-Prot', 'Qual-Prot', 'Magic-Num', 'deprecated(6)', 'PFC', 'ACFC', 'FCS-Alt', 'SDP', 'Num-Mode', 'deprecated(12)',
  'Call-Back', 'deprecated(14)', 'deprecated(15)', 'deprecated(16)', 'MRRU', '12-Bit seq #', 'End-Disc', 'Proprietary', 'DCE-Id', 'MP+', 'Link-Disc',
  'LCP-Auth-Opt', 'COBS', 'Prefix-elision', 'Multilink-header-Form', 'I18N', 'SDL-over-SONET/SDH', 'PPP-Muxing',
];
const CCP_OPTIONS: ReadonlyMap<number, string> = new Map([
  [0, 'OUI'], [1, 'Pred-1'], [2, 'Pred-2'], [3, 'Puddle'], [16, 'HP-PPC'], [17, 'Stac-LZS'], [18, 'MPPC'], [19, 'Gand-FZA'], [20, 'V.42bis'],
  [21, 'BSD-Comp'], [23, 'LZS-DCP'], [24, 'MVRCA'], [25, 'DEC'], [26, 'Deflate'], [255, 'Reserved'],
]);
const BACP_OPTIONS: ReadonlyMap<number, string> = new Map([[1, 'Favored-Peer']]);
const IPCP_OPTIONS: ReadonlyMap<number, string> = new Map([
  [1, 'IP-Addrs'], [2, 'IP-Comp'], [3, 'IP-Addr'], [4, 'Home-Addr'], [129, 'Pri-DNS'], [130, 'Pri-NBNS'], [131, 'Sec-DNS'], [132, 'Sec-NBNS'],
]);
const IPCP_COMPRESSION: ReadonlyMap<number, string> = new Map([[PPP_VJC, 'VJ-Comp'], [0x61, 'IP Header Compression']]);
const IPCP_COMPRESSION_SUBOPTIONS: ReadonlyMap<number, string> = new Map([[1, 'RTP-Compression'], [2, 'Enhanced RTP-Compression']]);
const IP6CP_OPTIONS: ReadonlyMap<number, string> = new Map([[1, 'Interface-ID']]);
const AUTHENTICATION_ALGORITHMS: ReadonlyMap<number, string> = new Map([[5, 'MD5'], [128, 'MS-CHAPv1'], [129, 'MS-CHAPv2']]);
const CALLBACK_OPERATIONS: ReadonlyMap<number, string> = new Map([
  [0, 'UserAuth'], [1, 'DialString'], [2, 'LocalID'], [3, 'E.164'], [4, 'X.500'], [6, 'CBCP'],
]);
const CHAP_CODES: ReadonlyMap<number, string> = new Map([[1, 'Challenge'], [2, 'Response'], [3, 'Success'], [4, 'Fail']]);
const PAP_CODES: ReadonlyMap<number, string> = new Map([[1, 'Auth-Req'], [2, 'Auth-ACK'], [3, 'Auth-NACK']]);
const MULTILINK_FLAGS: readonly (readonly [number, string])[] = [[0x80, 'begin'], [0x40, 'end']];
const IPCP_COMPRESSION_MINIMUM = 14;

export interface PppContext {
  verbose: number;
  linkLevel: boolean;
  numeric: boolean;
  host(address: string): string;
  ether(mac: string): string;
  inner(ethertype: number, bytes: readonly number[], length: number): string;
}

export function isoclnsOptionsOf(context: PppContext, quiet = false): IsisOptions {
  return {
    verbose: context.verbose, linkLevel: context.linkLevel, quiet, name: context.host, ether: context.ether,
    delegate: (nlpid, bytes, length) => {
      if (nlpid === 0xcc) return context.inner(ETHERTYPE_IP, bytes, length);
      if (nlpid === 0x8e) return context.inner(ETHERTYPE_IPV6, bytes, length);
      if (nlpid === 0xcf) return pppText(bytes, length, context);
      if (nlpid === 0x08) {
        return q933Text(bytes, length, {
          verbose: context.verbose, linkLevel: context.linkLevel, quiet, hexSuppressed: false, xflag: false,
          ethertype: () => null, nlpid: () => null, snap: () => ({ text: '', handled: false }), defaultPrint: () => '', timestamp: () => '',
        });
      }
      return null;
    },
  };
}

export interface PppResult {
  text: string;
  headerLength: number;
  aborted: boolean;
}

function protocolName(proto: number, fallback: string): string {
  return PROTOCOL_NAMES.get(proto) ?? fallback;
}

class Printer {
  out = '';

  constructor(private bytes: readonly number[], private readonly context: PppContext) {}

  private get end(): number {
    return this.bytes.length;
  }

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u24(at: number): number {
    return (this.u8(at) << 16) | (this.u8(at + 1) << 8) | this.u8(at + 2);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private fits(at: number, length: number): boolean {
    return length === 0 || (at >= 0 && at + length <= this.end);
  }

  private emit(text: string): void {
    this.out += text;
  }

  private hex8(value: number): string {
    return value.toString(16).padStart(8, '0');
  }

  private hex4(value: number): string {
    return value.toString(16).padStart(4, '0');
  }

  private address4(at: number): string {
    return this.context.host(`${this.u8(at)}.${this.u8(at + 1)}.${this.u8(at + 2)}.${this.u8(at + 3)}`);
  }

  private unknownData(at: number, ident: string, length: number): void {
    const available = Math.max(0, Math.min(length, this.end - at));
    this.emit(hexPrintLines(this.bytes.slice(at, at + available), ident));
  }

  private characters(at: number, count: number): string {
    let text = '';
    for (let i = 0; i < count; i++) text += printableByte(this.u8(at + i));
    return text;
  }

  private tail(at: number, length: number): number {
    if (this.context.verbose > 1) this.unknownData(at + 2, '\n\t    ', length - 2);
    return length;
  }

  private lcpOptions(at: number, length: number): number {
    if (length < 2) return 0;
    if (!this.fits(at, 2)) {
      this.emit('[|lcp]');
      return 0;
    }
    const opt = this.u8(at);
    const len = this.u8(at + 1);
    if (length < len) return 0;
    if (len < 2) {
      this.emit(opt < LCP_OPTIONS.length
        ? `\n\t  ${LCP_OPTIONS[opt]} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len} (length bogus, should be >= 2)`
        : `\n\tunknown LCP option 0x${opt.toString(16).padStart(2, '0')}`);
      return 0;
    }
    if (opt < LCP_OPTIONS.length) {
      this.emit(`\n\t  ${LCP_OPTIONS[opt]} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len}`);
    } else {
      this.emit(`\n\tunknown LCP option 0x${opt.toString(16).padStart(2, '0')}`);
      return len;
    }
    switch (opt) {
      case 0:
        if (len < 6) {
          this.emit(' (length bogus, should be >= 6)');
          return len;
        }
        this.emit(`: Vendor: ${ouiName(this.u24(at + 2)) ?? 'Unknown'} (${this.u24(at + 2)})`);
        break;
      case 1:
        if (len !== 4) {
          this.emit(' (length bogus, should be = 4)');
          return len;
        }
        this.emit(`: ${this.u16(at + 2)}`);
        break;
      case 2:
        if (len !== 6) {
          this.emit(' (length bogus, should be = 6)');
          return len;
        }
        this.emit(`: 0x${this.hex8(this.u32(at + 2))}`);
        break;
      case 3: {
        if (len < 4) {
          this.emit(' (length bogus, should be >= 4)');
          return len;
        }
        const auth = this.u16(at + 2);
        this.emit(`: ${PROTOCOL_NAMES.get(auth) ?? 'Unknown Auth Proto (0x04x)'}`);
        if (auth === PPP_CHAP) {
          const algorithm = this.u8(at + 4);
          this.emit(`, ${AUTHENTICATION_ALGORITHMS.get(algorithm) ?? `Unknown Auth Alg ${algorithm}`}`);
        } else if (auth !== PPP_PAP && auth !== PPP_EAP && auth !== PPP_SPAP && auth !== PPP_SPAP_OLD) {
          this.unknownData(at, '\n\t', len);
        }
        break;
      }
      case 4:
        if (len < 4) {
          this.emit(' (length bogus, should be >= 4)');
          return 0;
        }
        this.emit(this.u16(at + 2) === PPP_LQM ? ': LQR' : ': unknown');
        break;
      case 5:
        if (len !== 6) {
          this.emit(' (length bogus, should be = 6)');
          return 0;
        }
        this.emit(`: 0x${this.hex8(this.u32(at + 2))}`);
        break;
      case 7:
      case 8:
        break;
      case 23:
        if (len !== 4) {
          this.emit(' (length bogus, should be = 4)');
          return 0;
        }
        this.emit(`: 0x${this.hex4(this.u16(at + 2))}`);
        break;
      case 13: {
        if (len < 3) {
          this.emit(' (length bogus, should be >= 3)');
          return 0;
        }
        const operation = this.u8(at + 2);
        this.emit(`: : Callback Operation ${CALLBACK_OPERATIONS.get(operation) ?? 'Unknown'} (${operation})`);
        break;
      }
      case 17:
        if (len !== 4) {
          this.emit(' (length bogus, should be = 4)');
          return 0;
        }
        this.emit(`: ${this.u16(at + 2)}`);
        break;
      case 19: {
        if (len < 3) {
          this.emit(' (length bogus, should be >= 3)');
          return 0;
        }
        const kind = this.u8(at + 2);
        switch (kind) {
          case 0: this.emit(': Null'); break;
          case 1: this.emit(': Local'); break;
          case 2:
            if (len !== 7) {
              this.emit(' (length bogus, should be = 7)');
              return 0;
            }
            this.emit(`: IPv4 ${this.address4(at + 3)}`);
            break;
          case 3:
            if (len !== 9) {
              this.emit(' (length bogus, should be = 9)');
              return 0;
            }
            this.emit(`: MAC ${this.context.ether([0, 1, 2, 3, 4, 5].map((i) => this.u8(at + 3 + i).toString(16).padStart(2, '0')).join(':'))}`);
            break;
          case 4: this.emit(': Magic-Num-Block'); break;
          case 5: this.emit(': PSNDN'); break;
          default: this.emit(`: Unknown class ${kind}`); break;
        }
        break;
      }
      default:
        if (this.context.verbose < 2) this.unknownData(at + 2, '\n\t    ', len - 2);
        break;
    }
    return this.tail(at, len);
  }

  private ipcpOptions(at: number, length: number): number {
    if (length < 2) return 0;
    if (!this.fits(at, 2)) {
      this.emit('[|ipcp]');
      return 0;
    }
    const opt = this.u8(at);
    const len = this.u8(at + 1);
    if (length < len) return 0;
    let dumpAt = at;
    const name = IPCP_OPTIONS.get(opt) ?? 'unknown';
    if (len < 2) {
      this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len} (length bogus, should be >= 2)`);
      return 0;
    }
    this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len}`);
    switch (opt) {
      case 1:
        if (len !== 10) {
          this.emit(' (length bogus, should be = 10)');
          return len;
        }
        this.emit(`: src ${this.address4(at + 2)}, dst ${this.address4(at + 6)}`);
        break;
      case 2: {
        if (len < 4) {
          this.emit(' (length bogus, should be >= 4)');
          return 0;
        }
        const compression = this.u16(at + 2);
        this.emit(`: ${IPCP_COMPRESSION.get(compression) ?? 'Unknown'} (0x${compression.toString(16).padStart(2, '0')}):`);
        if (compression === 0x61) {
          if (len < IPCP_COMPRESSION_MINIMUM) {
            this.emit(` (length bogus, should be >= ${IPCP_COMPRESSION_MINIMUM})`);
            return 0;
          }
          if (!this.fits(at + 2, IPCP_COMPRESSION_MINIMUM)) {
            this.emit('[|ipcp]');
            return 0;
          }
          this.emit(`\n\t    TCP Space ${this.u16(at + 4)}, non-TCP Space ${this.u16(at + 6)}, maxPeriod ${this.u16(at + 8)}, maxTime ${this.u16(at + 10)}, maxHdr ${this.u16(at + 12)}`);
          if (len > IPCP_COMPRESSION_MINIMUM) {
            let total = len - IPCP_COMPRESSION_MINIMUM;
            let cursor = at + IPCP_COMPRESSION_MINIMUM;
            this.emit(`\n\t      Suboptions, length ${total}`);
            while (total >= 2) {
              if (!this.fits(cursor, 2)) {
                this.emit('[|ipcp]');
                return 0;
              }
              const sub = this.u8(cursor);
              const subLength = this.u8(cursor + 1);
              if (sub === 0 || subLength === 0) break;
              this.emit(`\n\t\t${IPCP_COMPRESSION_SUBOPTIONS.get(sub) ?? 'Unknown'} Suboption #${sub}, length ${subLength}`);
              if (total < subLength) {
                this.emit(` [remaining suboptions length ${total} < ${subLength}]`);
                this.emit(INVALID);
                break;
              }
              total -= subLength;
              cursor += subLength;
            }
            dumpAt = cursor;
          }
        }
        break;
      }
      case 3:
      case 4:
      case 129:
      case 130:
      case 131:
      case 132:
        if (len !== 6) {
          this.emit(' (length bogus, should be = 6)');
          return 0;
        }
        this.emit(`: ${this.address4(at + 2)}`);
        break;
      default:
        if (this.context.verbose < 2) this.unknownData(at + 2, '\n\t    ', len - 2);
        break;
    }
    return this.tail(dumpAt, len);
  }

  private ip6cpOptions(at: number, length: number): number {
    if (length < 2) return 0;
    if (!this.fits(at, 2)) {
      this.emit('[|ip6cp]');
      return 0;
    }
    const opt = this.u8(at);
    const len = this.u8(at + 1);
    if (length < len) return 0;
    const name = IP6CP_OPTIONS.get(opt) ?? 'unknown';
    if (len < 2) {
      this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len} (length bogus, should be >= 2)`);
      return 0;
    }
    this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len}`);
    if (opt === 1) {
      if (len !== 10) {
        this.emit(' (length bogus, should be = 10)');
        return len;
      }
      if (!this.fits(at + 2, 8)) {
        this.emit('[|ip6cp]');
        return 0;
      }
      this.emit(`: ${this.hex4(this.u16(at + 2))}:${this.hex4(this.u16(at + 4))}:${this.hex4(this.u16(at + 6))}:${this.hex4(this.u16(at + 8))}`);
    } else if (this.context.verbose < 2) {
      this.unknownData(at + 2, '\n\t    ', len - 2);
    }
    return this.tail(at, len);
  }

  private ccpOptions(at: number, length: number): number {
    if (length < 2) return 0;
    if (!this.fits(at, 2)) {
      this.emit('[|ccp]');
      return 0;
    }
    const opt = this.u8(at);
    const len = this.u8(at + 1);
    if (length < len) return 0;
    const name = CCP_OPTIONS.get(opt) ?? 'Unknown';
    if (len < 2) {
      this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len} (length bogus, should be >= 2)`);
      return 0;
    }
    this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len}`);
    switch (opt) {
      case 21:
        if (len < 3) {
          this.emit(' (length bogus, should be >= 3)');
          return len;
        }
        this.emit(`: Version: ${this.u8(at + 2) >> 5}, Dictionary Bits: ${this.u8(at + 2) & 0x1f}`);
        break;
      case 24:
        if (len < 4) {
          this.emit(' (length bogus, should be >= 4)');
          return len;
        }
        this.emit(`: Features: ${(this.u8(at + 2) & 0xc0) >> 6}, PxP: ${(this.u8(at + 2) & 0x20) ? 'Enabled' : 'Disabled'}, History: ${this.u8(at + 2) & 0x1f}, #CTX-ID: ${this.u8(at + 3)}`);
        break;
      case 26:
        if (len < 4) {
          this.emit(' (length bogus, should be >= 4)');
          return len;
        }
        this.emit(`: Window: ${(this.u8(at + 2) & 0xf0) >> 4}K, Method: ${(this.u8(at + 2) & 0x0f) === 8 ? 'zlib' : 'unknown'} (0x${(this.u8(at + 2) & 0x0f).toString(16)}), MBZ: ${(this.u8(at + 3) & 0xfc) >> 2}, CHK: ${this.u8(at + 3) & 0x03}`);
        break;
      default:
        if (this.context.verbose < 2) this.unknownData(at + 2, '\n\t    ', len - 2);
        break;
    }
    return this.tail(at, len);
  }

  private bacpOptions(at: number, length: number): number {
    if (length < 2) return 0;
    if (!this.fits(at, 2)) {
      this.emit('[|bacp]');
      return 0;
    }
    const opt = this.u8(at);
    const len = this.u8(at + 1);
    if (length < len) return 0;
    const name = BACP_OPTIONS.get(opt) ?? 'Unknown';
    if (len < 2) {
      this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len} (length bogus, should be >= 2)`);
      return 0;
    }
    this.emit(`\n\t  ${name} Option (0x${opt.toString(16).padStart(2, '0')}), length ${len}`);
    if (opt === 1) {
      if (len !== 6) {
        this.emit(' (length bogus, should be = 6)');
        return len;
      }
      this.emit(`: Magic-Num 0x${this.hex8(this.u32(at + 2))}`);
    } else if (this.context.verbose < 2) {
      this.unknownData(at + 2, '\n\t    ', len - 2);
    }
    return this.tail(at, len);
  }

  private controlProtocol(proto: number, pptr: number, originalLength: number): void {
    let length = originalLength;
    const typeName = protocolName(proto, `unknown ctrl-proto (0x${this.hex4(proto)})`);
    this.emit(`${typeName}, `);
    if (length < 4 || !this.fits(pptr, 2)) {
      this.emit(`[|${typeName}]`);
      return;
    }
    let tptr = pptr;
    const code = this.u8(tptr);
    tptr++;
    this.emit(`${CODES.get(code) ?? 'Unknown Opcode'} (0x${code.toString(16).padStart(2, '0')}), id ${this.u8(tptr)}, length ${length + 2}`);
    tptr++;
    if (!this.context.verbose) return;
    const len = this.u16(tptr);
    tptr += 2;
    if (len < 4) {
      this.emit(`\n\tencoded length ${len} (< 4))`);
      return;
    }
    if (len > length) {
      this.emit(`\n\tencoded length ${len} (> packet length ${length}))`);
      return;
    }
    length = len;
    this.emit(`\n\tencoded length ${len} (=Option(s) length ${len - 4})`);
    if (length === 4) return;
    if (this.context.verbose > 1) this.unknownData(pptr - 2, '\n\t', 6);
    switch (code) {
      case 0:
        if (length < 11) break;
        this.emit(`\n\t  Magic-Num 0x${this.hex8(this.u32(tptr))}`);
        tptr += 4;
        this.emit(` Vendor: ${ouiName(this.u24(tptr)) ?? 'Unknown'} (${this.u24(tptr)})`);
        break;
      case 1:
      case 2:
      case 3:
      case 4: {
        let remaining = len - 4;
        const handler = this.optionHandler(proto);
        if (handler === null) break;
        do {
          const advance = handler(tptr, len);
          if (advance === 0) break;
          if (remaining < advance) {
            this.emit(` [remaining options length ${remaining} < ${advance}]`);
            this.emit(INVALID);
            break;
          }
          remaining -= advance;
          tptr += advance;
        } while (remaining !== 0);
        break;
      }
      case 5:
      case 6:
      case 7:
        break;
      case 8:
        if (length < 6) break;
        this.emit(`\n\t  Rejected ${protocolName(this.u16(tptr), 'unknown')} Protocol (0x${this.hex4(this.u16(tptr))})`);
        if (len > 6) {
          this.emit('\n\t  Rejected Packet');
          this.unknownData(tptr + 2, '\n\t    ', len - 2);
        }
        break;
      case 9:
      case 10:
      case 11:
        if (length < 8) break;
        this.emit(`\n\t  Magic-Num 0x${this.hex8(this.u32(tptr))}`);
        if (len > 8) {
          this.emit('\n\t  -----trailing data-----');
          if (!this.fits(tptr + 4, len - 8)) {
            this.emit(`[|${typeName}]`);
            return;
          }
          this.unknownData(tptr + 4, '\n\t  ', len - 8);
        }
        break;
      case 12:
        if (length < 8) break;
        this.emit(`\n\t  Magic-Num 0x${this.hex8(this.u32(tptr))}`);
        if (len > 8) {
          this.emit('\n\t  Message\n\t    ');
          let printed = 0;
          while (printed < len - 4 && tptr + 4 + printed < this.end) {
            this.emit(printableByte(this.u8(tptr + 4 + printed)));
            printed++;
          }
          if (printed < len - 4) {
            this.emit(`[|${typeName}]`);
            return;
          }
        }
        break;
      case 13:
        if (length < 12) break;
        this.emit(`\n\t  Magic-Num 0x${this.hex8(this.u32(tptr))}`);
        this.emit(`, Seconds-Remaining ${this.u32(tptr + 4)}s`);
        break;
      default:
        if (this.context.verbose <= 1) this.unknownData(pptr - 2, '\n\t  ', length + 2);
        break;
    }
  }

  private optionHandler(proto: number): ((at: number, length: number) => number) | null {
    switch (proto) {
      case PPP_LCP: return (at, length) => this.lcpOptions(at, length);
      case PPP_IPCP: return (at, length) => this.ipcpOptions(at, length);
      case PPP_IPV6CP: return (at, length) => this.ip6cpOptions(at, length);
      case PPP_CCP: return (at, length) => this.ccpOptions(at, length);
      case PPP_BACP: return (at, length) => this.bacpOptions(at, length);
      default: return null;
    }
  }

  private multilink(at: number, length: number): void {
    if (!this.context.linkLevel) this.emit('MLPPP, ');
    if (length < 2 || !this.fits(at, 2)) {
      this.emit('[|mlppp]');
      return;
    }
    this.emit(`seq 0x${(this.u16(at) & 0x0fff).toString(16).padStart(3, '0')}, Flags [${bitTokens(MULTILINK_FLAGS, this.u8(at) & 0xc0)}], length ${length}`);
  }

  private chap(at: number, length: number): void {
    const start = at;
    let p = at;
    if (length < 1) {
      this.emit('[|chap]');
      return;
    }
    if (length < 4) {
      this.emit(`[|chap 0x${this.u8(p).toString(16).padStart(2, '0')}]`);
      return;
    }
    const code = this.u8(p);
    this.emit(`CHAP, ${CHAP_CODES.get(code) ?? 'unknown'} (0x${code.toString(16).padStart(2, '0')})`);
    p++;
    this.emit(`, id ${this.u8(p)}`);
    p++;
    const len = this.u16(p);
    p += 2;
    if (code === 1 || code === 2) {
      if (length - (p - start) < 1) return;
      const valueSize = this.u8(p);
      p++;
      if (length - (p - start) < valueSize) return;
      this.emit(', Value ');
      for (let i = 0; i < valueSize; i++) {
        this.emit(this.u8(p).toString(16).padStart(2, '0'));
        p++;
      }
      const nameSize = (len - (p - start)) >>> 0;
      this.emit(', Name ');
      for (let i = 0; i < nameSize; i++) {
        this.emit(printableByte(this.u8(p)));
        p++;
      }
    } else if (code === 3 || code === 4) {
      const messageSize = (len - (p - start)) >>> 0;
      this.emit(', Msg ');
      for (let i = 0; i < messageSize; i++) {
        this.emit(printableByte(this.u8(p)));
        p++;
      }
    }
  }

  private pap(at: number, originalLength: number): void {
    const start = at;
    let length = originalLength;
    let p = at;
    if (length < 1) {
      this.emit('[|pap]');
      return;
    }
    if (length < 4) {
      this.emit(`[|pap 0x${this.u8(p).toString(16).padStart(2, '0')}]`);
      return;
    }
    const code = this.u8(p);
    this.emit(`PAP, ${PAP_CODES.get(code) ?? 'unknown'} (0x${code.toString(16).padStart(2, '0')})`);
    p++;
    this.emit(`, id ${this.u8(p)}`);
    p++;
    const len = this.u16(p);
    p += 2;
    if (len > length) {
      this.emit(`, length ${len} > packet size`);
      return;
    }
    length = len;
    if (length < p - start) {
      this.emit(`, length ${length} < PAP header length`);
      return;
    }
    if (code === 1) {
      if (len < 6) {
        this.emit('[|pap]');
        return;
      }
      if (length - (p - start) < 1) return;
      const peerLength = this.u8(p);
      p++;
      if (length - (p - start) < peerLength) return;
      this.emit(', Peer ');
      for (let i = 0; i < peerLength; i++) {
        this.emit(printableByte(this.u8(p)));
        p++;
      }
      if (length - (p - start) < 1) return;
      const passwordLength = this.u8(p);
      p++;
      if (length - (p - start) < passwordLength) return;
      this.emit(', Name ');
      for (let i = 0; i < passwordLength; i++) {
        this.emit(printableByte(this.u8(p)));
        p++;
      }
    } else if (code === 2 || code === 3) {
      if (len < 5) {
        this.emit('[|pap]');
        return;
      }
      if (length - (p - start) < 1) return;
      const messageLength = this.u8(p);
      p++;
      if (length - (p - start) < messageLength) return;
      this.emit(', Msg ');
      for (let i = 0; i < messageLength; i++) {
        this.emit(printableByte(this.u8(p)));
        p++;
      }
    }
  }

  private inner(ethertype: number, at: number, length: number): void {
    this.emit(this.context.inner(ethertype, this.bytes.slice(at), length));
  }

  handle(proto: number, at: number, length: number): void {
    if ((proto & 0xff00) === 0x7e00) {
      this.hdlc(at - 1, length);
      return;
    }
    switch (proto) {
      case PPP_LCP:
      case PPP_IPCP:
      case PPP_OSICP:
      case PPP_MPLSCP:
      case PPP_IPV6CP:
      case PPP_CCP:
      case PPP_BACP:
        this.controlProtocol(proto, at, length);
        break;
      case PPP_ML: this.multilink(at, length); break;
      case PPP_CHAP: this.chap(at, length); break;
      case PPP_PAP: this.pap(at, length); break;
      case PPP_BAP: break;
      case ETHERTYPE_IP:
      case PPP_VJNC:
      case PPP_IP: this.inner(ETHERTYPE_IP, at, length); break;
      case ETHERTYPE_IPV6:
      case PPP_IPV6: this.inner(ETHERTYPE_IPV6, at, length); break;
      case ETHERTYPE_IPX:
      case PPP_IPX: this.inner(ETHERTYPE_IPX, at, length); break;
      case PPP_OSI: this.emit(isoclnsText(this.bytes.slice(at), length, isoclnsOptionsOf(this.context))); break;
      case PPP_MPLS_UCAST:
      case PPP_MPLS_MCAST: this.inner(ETHERTYPE_MPLS, at, length); break;
      case PPP_COMP: this.emit('compressed PPP data'); break;
      default:
        this.emit(`${protocolName(proto, `unknown PPP protocol (0x${this.hex4(proto)})`)} `);
        this.unknownData(at, '\n\t', length);
        break;
    }
  }

  private hdlc(at: number, length: number): void {
    const captured = this.end - at;
    if (captured <= 0 || length === 0) return;
    const unescaped: number[] = [];
    for (let s = at, i = captured; i !== 0; i--) {
      let c = this.bytes[s++];
      if (c === 0x7d) {
        if (i <= 1) break;
        i--;
        c = this.bytes[s++] ^ 0x20;
      }
      unescaped.push(c);
    }
    const nested = new Printer(unescaped, this.context);
    try {
      nested.hdlcBody();
    } finally {
      this.emit(nested.out);
    }
  }

  private hdlcBody(): void {
    const length = this.end;
    if (length < 1) {
      this.emit(TRUNCATED);
      return;
    }
    let proto = this.u8(0);
    if (proto === PPP_IP) {
      this.inner(ETHERTYPE_IP, 1, length - 1);
      return;
    }
    if (proto === PPP_IPV6) {
      this.inner(ETHERTYPE_IPV6, 1, length - 1);
      return;
    }
    if (length < 2) {
      this.emit(TRUNCATED);
      return;
    }
    proto = this.u16(0);
    if (proto === ((ADDRESS << 8) | CONTROL)) {
      if (length < 4) {
        this.emit(TRUNCATED);
        return;
      }
      proto = this.u16(2);
      if ((proto & 0xff00) === 0x7e00) this.emit(`(protocol 0x${this.hex4(proto)} invalid)`);
      else this.handle(proto, 4, length - 4);
      return;
    }
    if ((proto & 0xff00) === 0x7e00) this.emit(`(protocol 0x${this.hex4(proto)} invalid)`);
    else this.handle(proto, 2, length - 2);
  }

  hdlcInterface(wireLength: number): string | null {
    const label = ' [|ppp_hdlc]';
    const first = this.u8(0);
    if (first === ADDRESS) {
      if (this.end < 4) return label;
      if (this.context.linkLevel) this.emit(`${this.u8(0).toString(16).padStart(2, '0')} ${this.u8(1).toString(16).padStart(2, '0')} ${wireLength} `);
      const proto = this.u16(2);
      this.emit(`${protocolName(proto, `unknown PPP protocol (0x${this.hex4(proto)})`)}: `);
      this.handle(proto, 4, wireLength - 4);
      return this.out;
    }
    if (first === 0x0f || first === 0x8f) return null;
    if (this.end < 4) return label;
    if (this.context.linkLevel) this.emit(`${this.u8(0).toString(16).padStart(2, '0')} ${this.u8(1).toString(16).padStart(2, '0')} ${wireLength} `);
    this.emit(`unknown addr ${this.u8(2).toString(16).padStart(2, '0')}; ctrl ${this.u8(3).toString(16).padStart(2, '0')}`);
    return this.out;
  }

  print(originalLength: number): number {
    let at = 0;
    let length = originalLength;
    let headerLength = 0;
    if (length < 2) {
      this.emit(TRUNCATED);
      return 0;
    }
    const header = this.u16(0);
    if (header === ((PPPD_IN << 8) | CONTROL)) {
      if (this.context.linkLevel) this.emit('In  ');
      at += 2; length -= 2; headerLength += 2;
    } else if (header === ((PPPD_OUT << 8) | CONTROL)) {
      if (this.context.linkLevel) this.emit('Out ');
      at += 2; length -= 2; headerLength += 2;
    } else if (header === ((ADDRESS << 8) | CONTROL)) {
      at += 2; length -= 2; headerLength += 2;
    }
    if (length < 2) {
      this.emit(TRUNCATED);
      return 0;
    }
    let proto: number;
    if (this.u8(at) % 2) {
      proto = this.u8(at);
      at++; length--; headerLength++;
    } else {
      proto = this.u16(at);
      at += 2; length -= 2; headerLength += 2;
    }
    if (this.context.linkLevel) {
      const typeName = PROTOCOL_NAMES.get(proto) ?? 'unknown';
      this.emit(`${typeName} (0x${this.hex4(proto)}), length ${originalLength}`);
      if (!PROTOCOL_NAMES.has(proto)) return headerLength;
      this.emit(': ');
    }
    this.handle(proto, at, length);
    return headerLength;
  }
}

export function pppPrint(bytes: readonly number[], length: number, context: PppContext): PppResult {
  const printer = new Printer(bytes, context);
  try {
    const headerLength = printer.print(length);
    return { text: printer.out, headerLength, aborted: false };
  } catch (error) {
    if (error instanceof Truncated) return { text: printer.out + TRUNCATED, headerLength: 0, aborted: true };
    throw error;
  }
}

export function pppText(bytes: readonly number[], length: number, context: PppContext): string {
  return pppPrint(bytes, length, context).text;
}

const PPP_IF_HEADER_BYTES = 4;
const PPP_HDLC_ADDRESS_BYTES = 2;

export function pppIf(bytes: readonly number[], wireLength: number, context: PppContext): { text: string; consumed: number } {
  if (bytes.length < PPP_IF_HEADER_BYTES) return { text: TRUNCATED, consumed: bytes.length };
  return { text: pppText(bytes, wireLength, context), consumed: PPP_IF_HEADER_BYTES };
}

export function pppHdlcIf(bytes: readonly number[], wireLength: number, context: PppContext): { text: string | null; consumed: number } {
  const label = ' [|ppp_hdlc]';
  if (bytes.length < 2) return { text: label, consumed: bytes.length };
  const printer = new Printer(bytes, context);
  try {
    const text = printer.hdlcInterface(wireLength) ?? null;
    if (text === null) return { text, consumed: 0 };
    if (text === label) return { text, consumed: bytes.length };
    return { text, consumed: bytes[0] === ADDRESS ? PPP_IF_HEADER_BYTES : PPP_HDLC_ADDRESS_BYTES };
  } catch (error) {
    if (error instanceof Truncated) return { text: printer.out + label, consumed: 0 };
    throw error;
  }
}

export function pppIfText(bytes: readonly number[], wireLength: number, context: PppContext): string {
  return pppIf(bytes, wireLength, context).text;
}

export function pppHdlcIfText(bytes: readonly number[], wireLength: number, context: PppContext): string | null {
  return pppHdlcIf(bytes, wireLength, context).text;
}

export function pppHandleProtocol(proto: number, bytes: readonly number[], length: number, context: PppContext): string {
  const printer = new Printer(bytes, context);
  try {
    printer.handle(proto, 0, length);
    return printer.out;
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
}
