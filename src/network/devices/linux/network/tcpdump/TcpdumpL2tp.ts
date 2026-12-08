import { printableByte } from './TcpdumpHex';
import { type PppContext, pppPrint } from './TcpdumpPpp';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const L2TP_PORT = 1701;
const FLAG_TYPE = 0x8000;
const FLAG_LENGTH = 0x4000;
const FLAG_SEQUENCE = 0x0800;
const FLAG_OFFSET = 0x0200;
const FLAG_PRIORITY = 0x0100;
const VERSION_MASK = 0x000f;
const VERSION_L2F = 1;
const VERSION_L2TP = 2;
const AVP_FLAG_MANDATORY = 0x8000;
const AVP_FLAG_HIDDEN = 0x4000;
const AVP_LENGTH_MASK = 0x03ff;
const TOO_SHORT = 'AVP too short';
const TRUNCATED = ' [|l2tp]';

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  1: 'SCCRQ', 2: 'SCCRP', 3: 'SCCCN', 4: 'StopCCN', 6: 'HELLO', 7: 'OCRQ', 8: 'OCRP', 9: 'OCCN', 10: 'ICRQ', 11: 'ICRP', 12: 'ICCN', 14: 'CDN', 15: 'WEN',
  16: 'SLI',
};
const AVP_NAMES: Readonly<Record<number, string>> = {
  0: 'MSGTYPE', 1: 'RESULT_CODE', 2: 'PROTO_VER', 3: 'FRAMING_CAP', 4: 'BEARER_CAP', 5: 'TIE_BREAKER', 6: 'FIRM_VER', 7: 'HOST_NAME', 8: 'VENDOR_NAME',
  9: 'ASSND_TUN_ID', 10: 'RECV_WIN_SIZE', 11: 'CHALLENGE', 12: 'Q931_CC', 13: 'CHALLENGE_RESP', 14: 'ASSND_SESS_ID', 15: 'CALL_SER_NUM', 16: 'MINIMUM_BPS',
  17: 'MAXIMUM_BPS', 18: 'BEARER_TYPE', 19: 'FRAMING_TYPE', 20: 'PACKET_PROC_DELAY', 21: 'CALLED_NUMBER', 22: 'CALLING_NUMBER', 23: 'SUB_ADDRESS',
  24: 'TX_CONN_SPEED', 25: 'PHY_CHANNEL_ID', 26: 'INI_RECV_LCP', 27: 'LAST_SENT_LCP', 28: 'LAST_RECV_LCP', 29: 'PROXY_AUTH_TYPE', 30: 'PROXY_AUTH_NAME',
  31: 'PROXY_AUTH_CHAL', 32: 'PROXY_AUTH_ID', 33: 'PROXY_AUTH_RESP', 34: 'CALL_ERRORS', 35: 'ACCM', 36: 'RANDOM_VECTOR', 37: 'PRIVATE_GRP_ID',
  38: 'RX_CONN_SPEED', 39: 'SEQ_REQUIRED', 46: 'PPP_DISCON_CC',
};
const AUTHENTICATION_TYPES: Readonly<Record<number, string>> = {
  0: 'Reserved', 1: 'Textual', 2: 'CHAP', 3: 'PAP', 4: 'No Auth', 5: 'MS-CHAPv1',
};
const DISCONNECT_DIRECTIONS: Readonly<Record<number, string>> = { 0: 'global error', 1: 'at peer', 2: 'at local' };

export function isL2tpPort(port: number): boolean {
  return port === L2TP_PORT;
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly ppp: PppContext) {}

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

  private text(at: number, length: number): string {
    let text = '';
    for (let i = 0; i < length; i++) text += printableByte(this.u8(at + i));
    return text;
  }

  private octets(at: number, length: number): string {
    let text = '';
    for (let i = 0; i < length; i++) text += this.u8(at + i).toString(16).padStart(2, '0');
    return text;
  }

  private flagLetters(at: number, length: number, first: string, firstMask: number, second: string, secondMask: number): string {
    if (length < 4) return TOO_SHORT;
    const value = this.u32(at);
    return `${value & firstMask ? first : ''}${value & secondMask ? second : ''}`;
  }

  private avpValue(type: number, at: number, length: number): string {
    switch (type) {
      case 0: return length < 2 ? TOO_SHORT : (MESSAGE_TYPES[this.u16(at)] ?? `MSGTYPE-#${this.u16(at)}`);
      case 1: {
        if (length < 2) return TOO_SHORT;
        let text = `${this.u16(at)}`;
        let cursor = at + 2;
        let left = length - 2;
        if (left === 0) return text;
        if (left < 2) return `${text} ${TOO_SHORT}`;
        text += `/${this.u16(cursor)}`;
        cursor += 2;
        left -= 2;
        if (left === 0) return text;
        return `${text} ${this.text(cursor, left)}`;
      }
      case 2: return length < 2 ? TOO_SHORT : `${this.u16(at) >> 8}.${this.u16(at) & 0xff}`;
      case 3: return this.flagLetters(at, length, 'A', 2, 'S', 1);
      case 4: return this.flagLetters(at, length, 'A', 2, 'D', 1);
      case 5: return length < 8 ? TOO_SHORT : this.octets(at, 8);
      case 6:
      case 9:
      case 10:
      case 14: return length < 2 ? TOO_SHORT : `${this.u16(at)}`;
      case 7:
      case 8:
      case 21:
      case 22:
      case 23:
      case 30:
      case 37: return this.text(at, length);
      case 11:
      case 26:
      case 27:
      case 28:
      case 31:
      case 33:
      case 36: return this.octets(at, length);
      case 12: {
        if (length < 3) return TOO_SHORT;
        let text = `${this.u16(at)}, ${this.u8(at + 2).toString(16).padStart(2, '0')}`;
        if (length - 3 !== 0) text += ` ${this.text(at + 3, length - 3)}`;
        return text;
      }
      case 13: return length < 16 ? TOO_SHORT : this.octets(at, 16);
      case 15:
      case 16:
      case 17:
      case 24:
      case 25:
      case 38: return length < 4 ? TOO_SHORT : `${this.u32(at)}`;
      case 18: return this.flagLetters(at, length, 'A', 2, 'D', 1);
      case 19: return this.flagLetters(at, length, 'A', 2, 'S', 1);
      case 20: return 'obsolete';
      case 29: return length < 2 ? TOO_SHORT : (AUTHENTICATION_TYPES[this.u16(at)] ?? `AuthType-#${this.u16(at)}`);
      case 32: return length < 2 ? TOO_SHORT : `${this.u16(at) & 0x00ff}`;
      case 34: return this.callErrors(at, length);
      case 35: return this.accm(at, length);
      case 39: return '';
      case 46: return this.disconnectCause(at, length);
      default: return '';
    }
  }

  private callErrors(at: number, length: number): string {
    const labels = ['CRCErr', 'FrameErr', 'HardOver', 'BufOver', 'Timeout', 'AlignErr'];
    if (length < 2) return TOO_SHORT;
    let cursor = at + 2;
    let left = length - 2;
    let text = '';
    for (const label of labels) {
      if (left < 4) return text + TOO_SHORT;
      text += `${label}=${this.u32(cursor)} `;
      cursor += 4;
      left -= 4;
    }
    return text;
  }

  private accm(at: number, length: number): string {
    if (length < 2) return TOO_SHORT;
    let left = length - 2;
    if (left < 4) return TOO_SHORT;
    let text = `send=${this.u32(at + 2).toString(16).padStart(8, '0')} `;
    left -= 4;
    if (left < 4) return text + TOO_SHORT;
    text += `recv=${this.u32(at + 6).toString(16).padStart(8, '0')} `;
    return text;
  }

  private disconnectCause(at: number, length: number): string {
    if (length < 5) return TOO_SHORT;
    let text = `${this.u16(at).toString(16).padStart(4, '0')}, ${this.u16(at + 2).toString(16).padStart(4, '0')} `;
    const direction = this.u8(at + 4);
    text += DISCONNECT_DIRECTIONS[direction] ?? `Direction-#${direction}`;
    if (length - 5 !== 0) text += ` ${this.text(at + 5, length - 5)}`;
    return text;
  }

  private avp(at: number, length: number): number {
    this.out += ' ';
    const header = this.u16(at);
    const len = header & AVP_LENGTH_MASK;
    if (len < 6 || len > length || at + len > this.bytes.length) {
      this.out += TRUNCATED;
      return 0;
    }
    let cursor = at;
    let hidden = false;
    if (header & AVP_FLAG_MANDATORY) this.out += '*';
    if (header & AVP_FLAG_HIDDEN) {
      hidden = true;
      this.out += '?';
    }
    cursor += 2;
    if (this.u16(cursor)) {
      this.out += `VENDOR${this.u16(cursor).toString(16).padStart(4, '0')}:`;
      cursor += 2;
      this.out += `ATTR${this.u16(cursor).toString(16).padStart(4, '0')}`;
      cursor += 2;
      this.out += `(${this.octets(cursor, len - 6)})`;
    } else {
      cursor += 2;
      const type = this.u16(cursor);
      cursor += 2;
      this.out += `${AVP_NAMES[type] ?? `AVP-#${type}`}(`;
      this.out += hidden ? '???' : this.avpValue(type, cursor, len - 6);
      this.out += ')';
    }
    return len;
  }

  print(originalLength: number): void {
    let length = originalLength;
    let cursor = 0;
    let consumed = 0;
    const first = this.u16(0);
    if ((first & VERSION_MASK) === VERSION_L2TP) {
      this.out += ' l2tp:';
    } else if ((first & VERSION_MASK) === VERSION_L2F) {
      this.out += ' l2f:';
      return;
    } else {
      this.out += ' Unknown Version, neither L2F(1) nor L2TP(2)';
      return;
    }
    this.out += `[${first & FLAG_TYPE ? 'T' : ''}${first & FLAG_LENGTH ? 'L' : ''}${first & FLAG_SEQUENCE ? 'S' : ''}${first & FLAG_OFFSET ? 'O' : ''}${first & FLAG_PRIORITY ? 'P' : ''}]`;
    const flagType = (first & FLAG_TYPE) !== 0;
    const flagLength = (first & FLAG_LENGTH) !== 0;
    const flagSequence = (first & FLAG_SEQUENCE) !== 0;
    const flagOffset = (first & FLAG_OFFSET) !== 0;
    cursor += 2;
    consumed += 2;
    let l2tpLength = 0;
    if (flagLength) {
      l2tpLength = this.u16(cursor);
      cursor += 2;
      consumed += 2;
    }
    this.out += `(${this.u16(cursor)}/`;
    cursor += 2;
    consumed += 2;
    this.out += `${this.u16(cursor)})`;
    cursor += 2;
    consumed += 2;
    if (flagSequence) {
      this.out += `Ns=${this.u16(cursor)},`;
      cursor += 2;
      consumed += 2;
      this.out += `Nr=${this.u16(cursor)}`;
      cursor += 2;
      consumed += 2;
    }
    if (flagOffset) {
      const pad = this.u16(cursor);
      if (cursor + 2 + pad > this.bytes.length) {
        this.out += TRUNCATED;
        return;
      }
      cursor += 2 + pad;
      consumed += 2 + pad;
    }
    if (flagLength) {
      if (length < l2tpLength) {
        this.out += ` Length ${l2tpLength} larger than packet`;
        return;
      }
      length = l2tpLength;
    }
    if (length < consumed) {
      this.out += ` Length ${length} smaller than header length`;
      return;
    }
    if (flagType) {
      if (!flagLength) {
        this.out += ' No length';
        return;
      }
      if (length - consumed === 0) {
        this.out += ' ZLB';
        return;
      }
      while (length - consumed !== 0) {
        const avpLength = this.avp(cursor, length - consumed);
        if (avpLength === 0) break;
        consumed += avpLength;
        cursor += avpLength;
      }
      return;
    }
    this.out += ' {';
    const result = pppPrint(this.bytes.slice(cursor), length - consumed, this.ppp);
    this.out += result.text;
    if (!result.aborted) this.out += '}';
  }
}

export function l2tpText(bytes: readonly number[], length: number, ppp: PppContext): string {
  const printer = new Printer(bytes, ppp);
  try {
    printer.print(length);
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}
