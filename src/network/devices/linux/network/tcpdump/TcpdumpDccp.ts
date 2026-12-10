export const DCCP_PROTOCOL = 33;
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const GENERIC_BYTES = 12;
const EXTENDED_BYTES = 16;
const TRUNCATED = ' [|dccp]';

const PACKET_TYPES: readonly string[] = [
  'DCCP-Request', 'DCCP-Response', 'DCCP-Data', 'DCCP-Ack', 'DCCP-DataAck', 'DCCP-CloseReq', 'DCCP-Close', 'DCCP-Reset', 'DCCP-Sync', 'DCCP-SyncAck',
];
const RESET_CODES: readonly string[] = [
  'unspecified', 'closed', 'aborted', 'no_connection', 'packet_error', 'option_error', 'mandatory_error', 'connection_refused', 'bad_service_code',
  'too_busy', 'bad_init_cookie', 'aggression_penalty',
];
const FEATURE_NUMBERS: readonly string[] = [
  'reserved', 'ccid', 'allow_short_seqno', 'sequence_window', 'ecn_incapable', 'ack_ratio', 'send_ack_vector', 'send_ndp_count', 'minimum checksum coverage',
  'check data checksum',
];
const OPTION_NAMES: Readonly<Record<number, string>> = {
  0: 'nop', 1: 'mandatory', 2: 'slowreceiver', 32: 'change_l', 33: 'confirm_l', 34: 'change_r', 35: 'confirm_r', 36: 'initcookie', 37: 'ndp_count',
  38: 'ack_vector0', 39: 'ack_vector1', 40: 'data_dropped', 41: 'timestamp', 42: 'timestamp_echo', 43: 'elapsed_time', 44: 'data_checksum',
};

export interface DccpContext {
  verbose: number;
  quiet: boolean;
  checksum(coverage: number): number;
}

export function dccpPorts(bytes: readonly number[]): [number, number] | null {
  if (bytes.length < 4) return null;
  return [(bytes[0] << 8) | bytes[1], (bytes[2] << 8) | bytes[3]];
}

function checksumShouldBe(stored: number, computed: number): number {
  let value = stored + computed;
  value = (value & 0xffff) + (value >>> 16);
  return value & 0xffff;
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly context: DccpContext) {}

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

  private u48(at: number): bigint {
    return (BigInt(this.u32(at)) << 16n) | BigInt(this.u16(at + 4));
  }

  private extended(): boolean {
    return (this.u8(8) & 1) !== 0;
  }

  private typeOf(): number {
    return (this.u8(8) >> 1) & 0xf;
  }

  private headerBytes(): number {
    return this.extended() ? EXTENDED_BYTES : GENERIC_BYTES;
  }

  private coverage(length: number): number {
    const cscov = this.u8(5) & 0xf;
    if (cscov === 0) return length;
    const covered = (this.u8(4) + cscov - 1) * 4;
    return covered > length ? length : covered;
  }

  private sequence(): bigint {
    return this.extended() ? this.u48(10) : BigInt((this.u8(9) << 16) | (this.u8(10) << 8) | this.u8(11));
  }

  private option(at: number, headerLength: number): number {
    const first = this.u8(at);
    let length: number;
    if (first >= 32) {
      length = this.u8(at + 1);
      if (length < 2) {
        this.out += first >= 128 ? `CCID option ${first} optlen too short` : `${OPTION_NAMES[first] ?? `Option ${first}`} optlen too short`;
        return 0;
      }
    } else {
      length = 1;
    }
    if (headerLength < length) {
      this.out += first >= 128 ? `CCID option ${first} optlen goes past header length` : `${OPTION_NAMES[first] ?? `Option ${first}`} optlen goes past header length`;
      return 0;
    }
    if (at + length > this.bytes.length) {
      this.out += TRUNCATED;
      return 0;
    }
    if (first >= 128) {
      this.out += `CCID option ${first}`;
      if (length === 4) this.out += ` ${this.u16(at + 2)}`;
      else if (length === 6) this.out += ` ${this.u32(at + 2)}`;
      return length;
    }
    this.out += OPTION_NAMES[first] ?? `Option ${first}`;
    const hexRun = (): void => {
      if (length > 2) {
        this.out += ' 0x';
        for (let i = 0; i < length - 2; i++) this.out += this.u8(at + 2 + i).toString(16).padStart(2, '0');
      }
    };
    switch (first) {
      case 32:
      case 33:
      case 34:
      case 35:
        if (length < 3) {
          this.out += ' optlen too short';
          return length;
        }
        if (this.u8(at + 2) < 10) {
          this.out += ` ${FEATURE_NUMBERS[this.u8(at + 2)]}`;
          for (let i = 0; i < length - 3; i++) this.out += ` ${this.u8(at + 3 + i)}`;
        }
        break;
      case 36:
      case 38:
      case 39:
      case 40:
        hexRun();
        break;
      case 37:
        for (let i = 0; i < length - 2; i++) this.out += ` ${this.u8(at + 2 + i)}`;
        break;
      case 41:
        this.out += length === 6 ? ` ${this.u32(at + 2)}` : ' [optlen != 6]';
        break;
      case 42:
        if (length === 6) this.out += ` ${this.u32(at + 2)}`;
        else if (length === 8) this.out += ` ${this.u32(at + 2)} (elapsed time ${this.u16(at + 6)})`;
        else if (length === 10) this.out += ` ${this.u32(at + 2)} (elapsed time ${this.u32(at + 6)})`;
        else this.out += ' [optlen != 6 or 8 or 10]';
        break;
      case 43:
        if (length === 6) this.out += ` ${this.u32(at + 2)}`;
        else if (length === 4) this.out += ` ${this.u16(at + 2)}`;
        else this.out += ' [optlen != 4 or 6]';
        break;
      case 44:
        if (length > 2) {
          this.out += ' ';
          for (let i = 0; i < length - 2; i++) this.out += this.u8(at + 2 + i).toString(16).padStart(2, '0');
        }
        break;
      default:
        break;
    }
    return length;
  }

  print(length: number): void {
    if (this.bytes.length < GENERIC_BYTES) {
      this.out += TRUNCATED;
      return;
    }
    if (length < GENERIC_BYTES) {
      this.out += `truncated-dccp - ${GENERIC_BYTES - length} bytes missing!`;
      return;
    }
    let fixed = this.headerBytes();
    if (length < fixed) {
      this.out += `truncated-dccp - ${fixed - length} bytes missing!`;
      return;
    }
    if (fixed > this.bytes.length) throw new Truncated();
    let headerLength = this.u8(4) * 4;
    this.out += 'DCCP';
    if (this.context.quiet) {
      this.out += ` ${(length - headerLength) >>> 0}`;
      if (headerLength > length) this.out += ` [bad hdr length ${headerLength} - too long, > ${length}]`;
      return;
    }
    const verbose = this.context.verbose;
    if (verbose) this.out += ` (CCVal ${(this.u8(5) >> 4) & 0xf}, CsCov ${this.u8(5) & 0xf}`;
    if (verbose && length <= this.bytes.length) {
      const stored = this.u16(6);
      this.out += `, cksum 0x${stored.toString(16).padStart(4, '0')} `;
      const sum = this.context.checksum(this.coverage(length));
      this.out += sum !== 0 ? `(incorrect -> 0x${checksumShouldBe(stored, sum).toString(16).padStart(4, '0')})` : '(correct)';
    }
    if (verbose) this.out += ')';
    this.out += ' ';
    const type = this.typeOf();
    const missing = (needed: number): boolean => {
      fixed += needed;
      if (length < fixed) {
        this.out += `truncated-${PACKET_TYPES[type]} - ${fixed - length} bytes missing!`;
        return true;
      }
      if (fixed > this.bytes.length) throw new Truncated();
      return false;
    };
    const base = this.headerBytes();
    switch (type) {
      case 0:
        if (missing(4)) return;
        this.out += `${PACKET_TYPES[type]} (service=${this.u32(base)}) `;
        break;
      case 1:
        if (missing(12)) return;
        this.out += `${PACKET_TYPES[type]} (service=${this.u32(base + 8)}) `;
        break;
      case 2:
        this.out += `${PACKET_TYPES[type]} `;
        break;
      case 3:
      case 4:
      case 5:
      case 6:
      case 8:
      case 9:
        if (missing(8)) return;
        this.out += `${PACKET_TYPES[type]} `;
        break;
      case 7: {
        if (missing(12)) return;
        const code = this.u8(base + 8);
        this.out += `${PACKET_TYPES[type]} (code=${code >= RESET_CODES.length ? 'invalid' : RESET_CODES[code]}) `;
        break;
      }
      default:
        this.out += `unknown-type-${type} `;
        break;
    }
    if (type !== 2 && type !== 0) {
      const ack = base;
      this.out += `(ack=${this.extended() ? this.u48(ack + 2) : (this.u8(ack + 1) << 16) | (this.u8(ack + 2) << 8) | this.u8(ack + 3)}) `;
    }
    if (verbose < 2) return;
    this.out += `seq ${this.sequence()}`;
    if (headerLength > fixed) {
      let cursor = fixed;
      this.out += ' <';
      headerLength -= fixed;
      for (;;) {
        const optionLength = this.option(cursor, headerLength);
        if (!optionLength) break;
        if (headerLength <= optionLength) break;
        headerLength -= optionLength;
        cursor += optionLength;
        this.out += ', ';
      }
      this.out += '>';
    }
  }
}

export function dccpText(bytes: readonly number[], length: number, context: DccpContext): string {
  const printer = new Printer(bytes, context);
  try {
    printer.print(length);
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}
