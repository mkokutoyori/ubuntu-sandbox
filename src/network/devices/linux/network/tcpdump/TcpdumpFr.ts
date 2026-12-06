import { hexPrintLines, printableByte } from './TcpdumpHex';
import { NLPID_NAMES } from './TcpdumpIsisTables';
import { bitTokens, ETHERTYPE_NAMES, type BitToken } from './TcpdumpTokens';
import { Truncated } from './TcpdumpTruncated';

export interface FrContext {
  readonly verbose: number;
  readonly linkLevel: boolean;
  readonly quiet: boolean;
  readonly hexSuppressed: boolean;
  readonly xflag: boolean;
  ethertype(ethertype: number, bytes: readonly number[], length: number): string | null;
  nlpid(nlpid: number, bytes: readonly number[], length: number): string | null;
  snap(bytes: readonly number[], length: number): { text: string; handled: boolean };
  defaultPrint(bytes: readonly number[]): string;
  timestamp(seconds: number, microseconds: number): string;
}

const FR_EA_BIT = 0x01;
const LLC_UI = 0x03;
const NLPID_IP = 0xcc;
const NLPID_IP6 = 0x8e;
const NLPID_CLNP = 0x81;
const NLPID_ESIS = 0x82;
const NLPID_ISIS = 0x83;
const NLPID_SNAP = 0x80;
const NLPID_Q933 = 0x08;
const NLPID_MFR = 0xb1;
const NLPID_PPP = 0xcf;

const HEADER_FLAGS: readonly BitToken[] = [[0x02000000, 'C!'], [0x00020000, 'DE'], [0x00040000, 'BECN'], [0x00080000, 'FECN'], [0x00000002, 'sdlcore']];

const MFR_B_BIT = 0x80;
const MFR_E_BIT = 0x40;
const MFR_C_BIT = 0x20;
const MFR_BEC_MASK = MFR_B_BIT | MFR_E_BIT | MFR_C_BIT;
const MFR_CTRL_FRAME = MFR_B_BIT | MFR_E_BIT | MFR_C_BIT;
const MFR_FRAG_FRAME = MFR_B_BIT | MFR_E_BIT;
const FRF_FLAGS: readonly BitToken[] = [[MFR_B_BIT, 'Begin'], [MFR_E_BIT, 'End'], [MFR_C_BIT, 'Control']];
const FR_FRF15_FRAGTYPE = 0x01;

const MFR_CTRL_MESSAGES: Readonly<Record<number, string>> = {
  1: 'Add Link', 2: 'Add Link ACK', 3: 'Add Link Reject', 4: 'Hello', 5: 'Hello ACK', 6: 'Remove Link', 7: 'Remove Link ACK',
};
const MFR_CTRL_IES: Readonly<Record<number, string>> = { 1: 'Bundle ID', 2: 'Link ID', 3: 'Magic Number', 5: 'Timestamp', 6: 'Vendor Extension', 7: 'Cause' };
const MFR_ID_STRING_MAXLEN = 50;
const IE_TLV_HEADER = 2;
const TIMEVAL_BYTES = 16;

const Q933_MESSAGES: Readonly<Record<number, string>> = {
  0x00: 'ESC to National', 0x01: 'Alert', 0x02: 'Call proceeding', 0x07: 'Connect', 0x0f: 'Connect ACK', 0x03: 'Progress', 0x05: 'Setup',
  0x45: 'Disconnect', 0x4d: 'Release', 0x5a: 'Release Complete', 0x46: 'Restart', 0x4e: 'Restart ACK', 0x7d: 'Status Reply', 0x75: 'Status Enquiry',
};
const Q933_IES_CODESET_0_5: Readonly<Record<number, string>> = {
  0x01: 'ANSI Report Type', 0x19: 'ANSI Link Verify', 0x03: 'ANSI Link Verify', 0x07: 'ANSI PVC Status',
  0x51: 'CCITT Report Type', 0x53: 'CCITT Link Verify', 0x57: 'CCITT PVC Status',
};
const LMI_REPORT_TYPES: Readonly<Record<number, string>> = { 0: 'Full Status', 1: 'Link verify', 2: 'Async PVC Status' };

const ANSI_REPORT_TYPE = 0x01;
const ANSI_LINK_VERIFY_91 = 0x19;
const ANSI_LINK_VERIFY = 0x03;
const ANSI_PVC_STATUS = 0x07;
const CCITT_REPORT_TYPE = 0x51;
const CCITT_LINK_VERIFY = 0x53;
const CCITT_PVC_STATUS = 0x57;

function hex(value: number, width: number): string {
  return (value >>> 0).toString(16).padStart(width, '0');
}

interface Q922Header {
  readonly result: 1 | 0 | -1;
  readonly dlci: number;
  readonly addressLength: number;
  readonly flags: number;
}

class Printer {
  out = '';
  protocol = 'fr';

  constructor(private readonly bytes: readonly number[], private readonly ctx: FrContext) {}

  private fits(at: number, length: number): boolean {
    return at >= 0 && at + length <= this.bytes.length;
  }

  private u8(at: number): number {
    if (!this.fits(at, 1)) throw new Truncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    if (!this.fits(at, 2)) throw new Truncated();
    return (this.bytes[at] << 8) | this.bytes[at + 1];
  }

  private u32(at: number): number {
    if (!this.fits(at, 4)) throw new Truncated();
    return ((this.bytes[at] << 24) | (this.bytes[at + 1] << 16) | (this.bytes[at + 2] << 8) | this.bytes[at + 3]) >>> 0;
  }

  private emit(piece: string): void {
    this.out += piece;
  }

  private printTrunc(): void {
    this.emit(` [|${this.protocol}]`);
  }

  private defaultPrint(at: number, declared: number): void {
    const available = this.bytes.slice(at, at + declared);
    this.emit(this.ctx.defaultPrint(available));
    if (declared > available.length) throw new Truncated();
  }

  private unknownData(at: number, length: number, ident: string): void {
    if (at > this.bytes.length) {
      this.emit(`${ident}Dissector error: print_unknown_data called with pointer past end of packet`);
      return;
    }
    this.emit(hexPrintLines(this.bytes.slice(at, Math.min(at + length, this.bytes.length)), ident));
  }

  parseHeader(start: number, length: number): Q922Header {
    let p = start;
    let remaining = length;
    const none = (result: 1 | 0 | -1, dlci = 0, addressLength = 0, flags = 0): Q922Header => ({ result, dlci, addressLength, flags });
    if (!this.fits(p, 1) || remaining < 1) return none(-1);
    if ((this.bytes[p] & FR_EA_BIT) !== 0) return none(0);
    if (!this.fits(p + 1, 1) || remaining < 2) return none(-1);
    let addressLength = 2;
    let dlci = ((this.bytes[p] & 0xfc) << 2) | ((this.bytes[p + 1] & 0xf0) >> 4);
    let flags = ((this.bytes[p] & 0x02) << 24) | ((this.bytes[p + 1] & 0x0e) << 16);
    if ((this.bytes[p + 1] & FR_EA_BIT) !== 0) return none(1, dlci, addressLength, flags);
    p += 2;
    remaining -= 2;
    if (!this.fits(p, 1) || remaining < 1) return none(-1);
    addressLength++;
    if ((this.bytes[p] & FR_EA_BIT) === 0) {
      dlci = ((dlci << 7) | (this.bytes[p] >> 1)) >>> 0;
      addressLength++;
      p++;
      remaining--;
    }
    if (!this.fits(p, 1) || remaining < 1) return none(-1);
    if ((this.bytes[p] & FR_EA_BIT) === 0) return none(0);
    flags |= this.bytes[p] & 0x02;
    dlci = ((dlci << 6) | (this.bytes[p] >> 2)) >>> 0;
    return none(1, dlci, addressLength, flags >>> 0);
  }

  private headerPrint(length: number, addressLength: number, dlci: number, flags: number, nlpid: number): void {
    if (this.ctx.quiet) {
      this.emit(`Q.922, DLCI ${dlci}, length ${length}: `);
      return;
    }
    const flagText = bitTokens(HEADER_FLAGS, flags, 'none');
    if (nlpid <= 0xff) {
      this.emit(`Q.922, hdr-len ${addressLength}, DLCI ${dlci}, Flags [${flagText}], NLPID ${NLPID_NAMES[nlpid] ?? 'unknown'} (0x${hex(nlpid, 2)}), length ${length}: `);
    } else {
      this.emit(`Q.922, hdr-len ${addressLength}, DLCI ${dlci}, Flags [${flagText}], cisco-ethertype ${ETHERTYPE_NAMES[nlpid] ?? 'unknown'} (0x${hex(nlpid, 4)}), length ${length}: `);
    }
  }

  frPrint(start: number, declared: number): number {
    this.protocol = 'fr';
    const header = this.parseHeader(start, declared);
    if (header.result === -1) {
      this.printTrunc();
      return 0;
    }
    if (header.result === 0) {
      this.emit('Q.922, invalid address');
      return 0;
    }
    const { dlci, addressLength, flags } = header;
    let length = declared;
    if (!this.fits(start + addressLength, 1)) {
      this.printTrunc();
      return 0;
    }
    if (length < addressLength + 1) {
      this.printTrunc();
      return 0;
    }
    if (this.bytes[start + addressLength] !== LLC_UI && dlci !== 0) {
      if (!this.fits(start + addressLength, 2) || length < addressLength + 2) {
        this.emit(`UI ${hex(this.bytes[start + addressLength], 2)}! `);
      } else {
        const extracted = this.u16(start + addressLength);
        if (this.ctx.linkLevel) this.headerPrint(length, addressLength, dlci, flags, extracted);
        const inner = this.ctx.ethertype(extracted, this.bytes.slice(start + addressLength + 2), length - addressLength - 2);
        if (inner === null) this.emit(`UI ${hex(this.bytes[start + addressLength], 2)}! `);
        else {
          this.emit(inner);
          return addressLength + 2;
        }
      }
    }
    if (!this.fits(start + addressLength + 1, 1)) {
      this.printTrunc();
      return 0;
    }
    if (length < addressLength + 2) {
      this.printTrunc();
      return 0;
    }
    let headerLength: number;
    if (this.bytes[start + addressLength + 1] === 0) {
      if (addressLength !== 3) this.emit('Pad! ');
      headerLength = addressLength + 3;
    } else {
      if (addressLength === 3) this.emit('No pad! ');
      headerLength = addressLength + 2;
    }
    if (!this.fits(start + headerLength - 1, 1)) {
      this.printTrunc();
      return 0;
    }
    if (length < headerLength) {
      this.printTrunc();
      return 0;
    }
    const nlpid = this.bytes[start + headerLength - 1];
    if (this.ctx.linkLevel) this.headerPrint(length, addressLength, dlci, flags, nlpid);
    const bodyAt = start + headerLength;
    length -= headerLength;
    const body = this.bytes.slice(bodyAt);
    switch (nlpid) {
      case NLPID_IP:
      case NLPID_IP6:
      case NLPID_PPP: {
        this.emit(this.ctx.nlpid(nlpid, body, length) ?? '');
        break;
      }
      case NLPID_CLNP:
      case NLPID_ESIS:
      case NLPID_ISIS:
        this.emit(this.ctx.nlpid(nlpid, this.bytes.slice(bodyAt - 1), length + 1) ?? '');
        break;
      case NLPID_SNAP: {
        const snap = this.ctx.snap(body, length);
        this.emit(snap.text);
        if (!snap.handled) {
          if (!this.ctx.linkLevel) this.headerPrint(length + headerLength, headerLength, dlci, flags, nlpid);
          if (!this.ctx.hexSuppressed) this.defaultPrint(bodyAt - headerLength, length + headerLength);
        }
        break;
      }
      case NLPID_Q933:
        this.q933Print(bodyAt, length);
        break;
      case NLPID_MFR:
        this.frf15Print(bodyAt, length);
        break;
      default:
        if (!this.ctx.linkLevel) this.headerPrint(length + headerLength, addressLength, dlci, flags, nlpid);
        if (!this.ctx.xflag) this.defaultPrint(bodyAt, length);
        break;
    }
    return headerLength;
  }

  mfrPrint(start: number, length: number): number {
    this.protocol = 'mfr';
    if (length < 4) {
      this.emit(`[length ${length} < 4]`);
      this.emit(' (invalid)');
      return length;
    }
    if (!this.fits(start, 4)) {
      this.printTrunc();
      return length;
    }
    const first = this.bytes[start];
    if ((first & MFR_BEC_MASK) === MFR_CTRL_FRAME && this.bytes[start + 1] === 0) {
      this.emit(`FRF.16 Control, Flags [${bitTokens(FRF_FLAGS, first & MFR_BEC_MASK, 'none')}], ${MFR_CTRL_MESSAGES[this.bytes[start + 2]] ?? `Unknown Message (0x${hex(this.bytes[start + 2], 2)})`}, length ${length}`);
      let tptr = start + 3;
      let tlen = length - 3;
      const headerLength = 3;
      if (this.ctx.verbose === 0) return headerLength;
      while (tlen > IE_TLV_HEADER) {
        if (!this.fits(tptr, IE_TLV_HEADER)) {
          this.printTrunc();
          return length;
        }
        const type = this.bytes[tptr];
        let ieLength = this.bytes[tptr + 1];
        this.emit(`\n\tIE ${MFR_CTRL_IES[type] ?? 'Unknown'} (${type}), length ${ieLength}: `);
        if (type === 0 || ieLength <= IE_TLV_HEADER) return headerLength;
        if (!this.fits(tptr, ieLength)) {
          this.printTrunc();
          return length;
        }
        tptr += IE_TLV_HEADER;
        ieLength -= IE_TLV_HEADER;
        tlen -= IE_TLV_HEADER;
        switch (type) {
          case 3:
            if (ieLength !== 4) {
              this.emit(`[IE data length ${ieLength} != 4]`);
              this.emit(' (invalid)');
              break;
            }
            this.emit(`0x${hex(this.u32(tptr), 8)}`);
            break;
          case 1:
          case 2:
            for (let index = 0; index < ieLength && index < MFR_ID_STRING_MAXLEN; index++) {
              if (this.bytes[tptr + index] !== 0) this.emit(printableByte(this.bytes[tptr + index]));
              else break;
            }
            break;
          case 5:
            if (ieLength === TIMEVAL_BYTES) {
              const seconds = Number(this.u32(tptr + 4)) * 0x100000000 + this.u32(tptr);
              this.emit(this.ctx.timestamp(seconds, this.u32(tptr + 8)));
              break;
            }
            if (this.ctx.verbose <= 1) this.unknownData(tptr, ieLength, '\n\t  ');
            break;
          default:
            if (this.ctx.verbose <= 1) this.unknownData(tptr, ieLength, '\n\t  ');
            break;
        }
        if (this.ctx.verbose > 1) this.unknownData(tptr, ieLength, '\n\t  ');
        tlen -= ieLength;
        tptr += ieLength;
      }
      return headerLength;
    }
    const sequence = ((first & 0x1e) << 7) | this.bytes[start + 1];
    if ((first & MFR_BEC_MASK) === MFR_FRAG_FRAME || (first & MFR_BEC_MASK) === MFR_B_BIT) {
      this.emit(`FRF.16 Frag, seq ${sequence}, Flags [${bitTokens(FRF_FLAGS, first & MFR_BEC_MASK, 'none')}], `);
      const headerLength = 2;
      this.frPrint(start + headerLength, length - headerLength);
      return headerLength;
    }
    this.emit(`FRF.16 Frag, seq ${sequence}, Flags [${bitTokens(FRF_FLAGS, first & MFR_BEC_MASK, 'none')}]`);
    this.unknownData(start, length, '\n\t');
    return 0;
  }

  private frf15Print(start: number, length: number): void {
    this.protocol = 'fr';
    if (length < 2) {
      this.printTrunc();
      return;
    }
    const flags = this.u8(start) & MFR_BEC_MASK;
    const sequence = ((this.u8(start) & 0x1e) << 7) | this.u8(start + 1);
    this.emit(`FRF.15, seq 0x${hex(sequence, 3)}, Flags [${bitTokens(FRF_FLAGS, flags, 'none')}],${(this.u8(start) & FR_FRF15_FRAGTYPE) !== 0 ? 'Interface' : 'End-to-End'} Fragmentation, length ${length}`);
  }

  q933Print(start: number, declared: number): void {
    this.protocol = 'q.933';
    let p = start;
    let length = declared;
    const eflag = this.ctx.linkLevel;
    const comma = eflag ? '' : ', ';
    this.emit(eflag ? '' : 'Q.933');
    if (length === 0 || !this.fits(p, 1)) {
      this.emit(`${comma}length ${length}`);
      this.printTrunc();
      return;
    }
    const originalLength = length;
    const callReferenceLength = this.bytes[p] & 0x0f;
    p++;
    length--;
    const callReference: number[] = [];
    for (let index = 0; index < callReferenceLength; index++) {
      if (length === 0 || !this.fits(p, 1)) {
        this.emit(`${comma}length ${originalLength}`);
        this.printTrunc();
        return;
      }
      callReference.push(this.bytes[p]);
      p++;
      length--;
    }
    if (length === 0 || !this.fits(p, 1)) {
      this.emit(`${comma}length ${originalLength}`);
      this.printTrunc();
      return;
    }
    const messageType = this.bytes[p];
    p++;
    length--;
    let codeset = 0;
    let isAnsi = false;
    let nonLockingShift = 0;
    let unshiftCodeset = codeset;
    if (length !== 0) {
      if (!this.fits(p, 1)) {
        this.emit(`${comma}length ${originalLength}`);
        this.printTrunc();
        return;
      }
      const code = this.bytes[p];
      if ((code & 0xf0) === 0x90) {
        p++;
        length--;
        codeset = code & 0x07;
        if ((code & 0x08) === 0) {
          if (codeset === 5) isAnsi = true;
        } else {
          nonLockingShift = 1;
          unshiftCodeset = 0;
        }
      }
    }
    this.emit(`${comma}${isAnsi ? 'ANSI' : 'CCITT'}, codeset ${codeset}`);
    if (callReferenceLength !== 0 && (callReferenceLength > 1 || this.u8(p) !== 0)) {
      this.emit(', Call Ref: 0x');
      for (const byte of callReference) this.emit(hex(byte, 2));
    }
    if (this.ctx.verbose !== 0) {
      this.emit(`, ${Q933_MESSAGES[messageType] ?? 'unknown message'} (0x${hex(messageType, 2)}), length ${originalLength}`);
    } else {
      this.emit(`, ${Q933_MESSAGES[messageType] ?? `unknown message 0x${hex(messageType, 2)}`}`);
    }
    while (length !== 0) {
      if (nonLockingShift === 1) {
        nonLockingShift = 2;
      } else if (nonLockingShift === 2) {
        codeset = unshiftCodeset;
        nonLockingShift = 0;
      }
      if (!this.fits(p, 1)) {
        if (this.ctx.verbose === 0) this.emit(`, length ${originalLength}`);
        this.printTrunc();
        return;
      }
      const code = this.bytes[p];
      p++;
      length--;
      if ((code & 0x80) !== 0) {
        if ((code & 0xf0) === 0x90) {
          if ((code & 0x08) === 0) {
            nonLockingShift = 0;
          } else {
            nonLockingShift = 1;
            unshiftCodeset = codeset;
          }
          codeset = code & 0x07;
        }
        continue;
      }
      if (length === 0 || !this.fits(p, 1)) {
        if (this.ctx.verbose === 0) this.emit(`, length ${originalLength}`);
        this.printTrunc();
        return;
      }
      const ieLength = this.bytes[p];
      p++;
      length--;
      if (this.ctx.verbose !== 0) {
        const names = codeset === 0 || codeset === 5 ? Q933_IES_CODESET_0_5 : {};
        this.emit(`\n\t${names[code] ?? 'unknown'} IE (0x${hex(code, 2)}), length ${ieLength}: `);
      }
      if (code === 0 || ieLength === 0) return;
      if (length < ieLength || !this.fits(p, ieLength)) {
        if (this.ctx.verbose === 0) this.emit(`, length ${originalLength}`);
        this.printTrunc();
        return;
      }
      const known = codeset === 0 || codeset === 5 ? this.ie(code, ieLength, p) : false;
      if (known) {
        if (this.ctx.verbose > 1) this.unknownData(p, ieLength, '\n\t  ');
      } else if (this.ctx.verbose >= 1) {
        this.unknownData(p, ieLength, '\n\t');
      }
      length -= ieLength;
      p += ieLength;
    }
    if (this.ctx.verbose === 0) this.emit(`, length ${originalLength}`);
  }

  private ie(code: number, length: number, p: number): boolean {
    const verbose = this.ctx.verbose !== 0;
    switch (code) {
      case ANSI_REPORT_TYPE:
      case CCITT_REPORT_TYPE:
        if (length < 1) {
          if (!verbose) this.emit(', ');
          this.emit('Invalid REPORT TYPE IE');
          return true;
        }
        if (verbose) this.emit(`${LMI_REPORT_TYPES[this.u8(p)] ?? 'unknown'} (${this.u8(p)})`);
        return true;
      case ANSI_LINK_VERIFY:
      case CCITT_LINK_VERIFY:
      case ANSI_LINK_VERIFY_91:
        if (!verbose) this.emit(', ');
        if (length < 2) {
          this.emit('Invalid LINK VERIFY IE');
          return true;
        }
        this.emit(`TX Seq: ${String(this.u8(p)).padStart(3)}, RX Seq: ${String(this.u8(p + 1)).padStart(3)}`);
        return true;
      case ANSI_PVC_STATUS:
      case CCITT_PVC_STATUS: {
        if (!verbose) this.emit(', ');
        const b = (offset: number): number => this.u8(p + offset);
        if (length < 3 || (b(0) & 0x80) !== 0
          || (length === 3 && (b(1) & 0x80) === 0)
          || (length === 4 && ((b(1) & 0x80) !== 0 || (b(2) & 0x80) === 0))
          || (length === 5 && ((b(1) & 0x80) !== 0 || (b(2) & 0x80) !== 0 || (b(3) & 0x80) === 0))
          || length > 5
          || (b(length - 1) & 0x80) === 0) {
          this.emit('Invalid DLCI in PVC STATUS IE');
          return true;
        }
        let dlci = ((b(0) & 0x3f) << 4) | ((b(1) & 0x78) >> 3);
        if (length === 4) dlci = ((dlci << 6) | ((b(2) & 0x7e) >> 1)) >>> 0;
        else if (length === 5) dlci = ((dlci << 13) | (b(2) & 0x7f) | ((b(3) & 0x7e) >> 1)) >>> 0;
        this.emit(`DLCI ${dlci}: status ${(b(length - 1) & 0x8) !== 0 ? 'New, ' : ''}${(b(length - 1) & 0x2) !== 0 ? 'Active' : 'Inactive'}`);
        return true;
      }
      default:
        return false;
    }
  }
}

function run(bytes: readonly number[], ctx: FrContext, body: (printer: Printer) => number): { text: string; consumed: number } {
  const printer = new Printer(bytes, ctx);
  try {
    const consumed = body(printer);
    return { text: printer.out, consumed };
  } catch (error) {
    if (error instanceof Truncated) return { text: `${printer.out} [|${printer.protocol}]`, consumed: 0 };
    throw error;
  }
}

export function frIf(bytes: readonly number[], originalLength: number, ctx: FrContext): { text: string; consumed: number } {
  if (bytes.length < 4) return { text: ' [|fr]', consumed: bytes.length };
  return run(bytes, ctx, (printer) => printer.frPrint(0, originalLength));
}

export function frIfText(bytes: readonly number[], originalLength: number, ctx: FrContext): string {
  return frIf(bytes, originalLength, ctx).text;
}

export function mfrIf(bytes: readonly number[], originalLength: number, ctx: FrContext): { text: string; consumed: number } {
  if (bytes.length < 2) return { text: ' [|mfr]', consumed: bytes.length };
  return run(bytes, ctx, (printer) => printer.mfrPrint(0, originalLength));
}

export function mfrIfText(bytes: readonly number[], originalLength: number, ctx: FrContext): string {
  return mfrIf(bytes, originalLength, ctx).text;
}

export function q933Text(bytes: readonly number[], length: number, ctx: FrContext): string {
  return run(bytes, ctx, (printer) => {
    printer.q933Print(0, length);
    return 0;
  }).text;
}

export function q922Name(bytes: readonly number[], length: number): string {
  const printer = new Printer(bytes, { verbose: 0, linkLevel: false, quiet: false, hexSuppressed: false, xflag: false, ethertype: () => null, nlpid: () => null, snap: () => ({ text: '', handled: false }), defaultPrint: () => '', timestamp: () => '' });
  const header = printer.parseHeader(0, length);
  if (header.result === 1) return `DLCI ${header.dlci}`;
  if (header.result === 0) return '<Invalid DLCI>';
  return '<Truncated>';
}
