import { printableByte } from './TcpdumpHex';
import { Truncated } from './TcpdumpTruncated';

export interface AtalkContext {
  readonly linkLevel: boolean;
  readonly numeric: boolean;
  readonly verbose: number;
  ether(mac: string): string;
  eigrp(bytes: readonly number[], length: number): string;
}

const LAP_SIZE = 3;
const DDP_SIZE = 13;
const DDP_SHORT_SIZE = 5;
const LAP_SHORT_DDP = 1;
const LAP_DDP = 2;
const DDP_NBP = 2;
const DDP_ATP = 3;
const DDP_EIGRP = 88;
const NBP_HEADER_SIZE = 2;
const NBP_TUPLE_SIZE = 5;
const NBP_BROADCAST_REQUEST = 0x10;
const NBP_LOOKUP = 0x20;
const NBP_LOOKUP_REPLY = 0x30;
const ATP_REQUEST = 0x40;
const ATP_RESPONSE = 0x80;
const ATP_RELEASE = 0xc0;
const ATP_XO = 0x20;
const ATP_EOM = 0x10;
const ATP_STS = 0x08;
const AARP_SIZE = 28;
const ETHERTYPE_ATALK = 0x809b;

const DDP_TYPES: Readonly<Record<number, string>> = { 1: 'rtmp', 5: 'rtmpReq', 4: 'echo', 22: 'IP', 23: 'ARP', 0x4b: 'KLAP' };
const SOCKETS: Readonly<Record<number, string>> = { 1: 'rtmp', 2: 'nis', 4: 'echo', 6: 'zip' };

function hex(value: number): string {
  return (value >>> 0).toString(16);
}

class Printer {
  out = '';
  protocol = 'atalk';

  constructor(private readonly bytes: readonly number[], private readonly ctx: AtalkContext) {}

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

  private address(net: number, host: number): string {
    return host !== 255 ? `${net}.${host}` : `${net}`;
  }

  private socket(skt: number): string {
    return this.ctx.numeric ? `${skt}` : (SOCKETS[skt] ?? `${skt}`);
  }

  private ddp(at: number, length: number, type: number, snet: number, snode: number, skt: number): void {
    switch (type) {
      case DDP_NBP:
        this.nbp(at, length, snet, snode, skt);
        break;
      case DDP_ATP:
        this.atp(at, length);
        break;
      case DDP_EIGRP:
        this.emit(this.ctx.eigrp(this.bytes.slice(at), length));
        break;
      default:
        this.emit(` at-${DDP_TYPES[type] ?? `#${type}`} ${length}`);
        break;
    }
  }

  llap(length: number): number {
    this.protocol = 'llap';
    if (length < LAP_SIZE) {
      this.emit(` [|llap ${length}]`);
      return length;
    }
    if (!this.fits(0, LAP_SIZE)) {
      this.printTrunc();
      return 0;
    }
    let remaining = length - LAP_SIZE;
    let headerLength = LAP_SIZE;
    const destination = this.bytes[0];
    const source = this.bytes[1];
    const type = this.bytes[2];
    let at = LAP_SIZE;
    if (type === LAP_SHORT_DDP) {
      if (remaining < DDP_SHORT_SIZE) {
        this.emit(` [|sddp ${remaining}]`);
        return remaining;
      }
      if (!this.fits(at, DDP_SHORT_SIZE)) {
        this.emit(' [|sddp]');
        return 0;
      }
      const destinationSocket = this.bytes[at + 2];
      const sourceSocket = this.bytes[at + 3];
      this.emit(`${this.address(0, source)}.${this.socket(sourceSocket)}`);
      this.emit(` > ${this.address(0, destination)}.${this.socket(destinationSocket)}:`);
      const ddpType = this.bytes[at + 4];
      at += DDP_SHORT_SIZE;
      remaining -= DDP_SHORT_SIZE;
      headerLength += DDP_SHORT_SIZE;
      this.ddp(at, remaining, ddpType, 0, source, sourceSocket);
    } else if (type === LAP_DDP) {
      if (remaining < DDP_SIZE) {
        this.emit(` [|ddp ${remaining}]`);
        return remaining;
      }
      if (!this.fits(at, DDP_SIZE)) {
        this.emit(' [|ddp]');
        return 0;
      }
      const sourceNet = this.u16(at + 6);
      this.emit(`${this.address(sourceNet, this.bytes[at + 9])}.${this.socket(this.bytes[at + 11])}`);
      this.emit(` > ${this.address(this.u16(at + 4), this.bytes[at + 8])}.${this.socket(this.bytes[at + 10])}:`);
      const ddpType = this.bytes[at + 12];
      const sourceNode = this.bytes[at + 9];
      const sourceSocket = this.bytes[at + 11];
      at += DDP_SIZE;
      remaining -= DDP_SIZE;
      headerLength += DDP_SIZE;
      this.ddp(at, remaining, ddpType, sourceNet, sourceNode, sourceSocket);
    } else {
      this.emit(`${source} > ${destination} at-lap#${type} ${remaining}`);
    }
    return headerLength;
  }

  atalk(length: number): void {
    this.protocol = 'atalk';
    if (!this.ctx.linkLevel) this.emit('AT ');
    if (length < DDP_SIZE) {
      this.emit(` [|ddp ${length}]`);
      return;
    }
    if (!this.fits(0, DDP_SIZE)) {
      this.emit(' [|ddp]');
      return;
    }
    const sourceNet = this.u16(6);
    this.emit(`${this.address(sourceNet, this.bytes[9])}.${this.socket(this.bytes[11])}`);
    this.emit(` > ${this.address(this.u16(4), this.bytes[8])}.${this.socket(this.bytes[10])}: `);
    this.ddp(DDP_SIZE, length - DDP_SIZE, this.bytes[12], sourceNet, this.bytes[9], this.bytes[11]);
  }

  aarp(length: number): void {
    this.protocol = 'aarp';
    this.emit('aarp ');
    if (!this.fits(0, AARP_SIZE)) {
      this.printTrunc();
      return;
    }
    if (length < AARP_SIZE) {
      this.emit(` [|aarp ${length}]`);
      return;
    }
    const at = (offset: number): string => this.address((this.bytes[offset + 1] << 8) | this.bytes[offset + 2], this.bytes[offset + 3]);
    if (this.u16(0) === 1 && this.u16(2) === ETHERTYPE_ATALK && this.bytes[4] === 6 && this.bytes[5] === 4) {
      switch (this.u16(6)) {
        case 1:
          this.emit(`who-has ${at(24)} tell ${at(14)}`);
          return;
        case 2:
          this.emit(`reply ${at(14)} is-at ${this.ctx.ether([0, 1, 2, 3, 4, 5].map((index) => this.bytes[8 + index].toString(16).padStart(2, '0')).join(':'))}`);
          return;
        case 3:
          this.emit(`probe ${at(24)} tell ${at(14)}`);
          return;
        default:
          break;
      }
    }
    this.emit(`len ${length} op ${this.u16(6)} htype ${this.u16(0)} ptype 0x${hex(this.u16(2))} halen ${this.bytes[4]} palen ${this.bytes[5]}`);
  }

  private atp(at: number, length: number): void {
    if (at + 8 > this.bytes.length) {
      this.printTrunc();
      return;
    }
    if (length < 8) {
      this.emit(` [|atp ${length}]`);
      return;
    }
    const remaining = length - 8;
    const control = this.u8(at);
    const bitmap = this.u8(at + 1);
    const transaction = this.u16(at + 2);
    switch (control & 0xc0) {
      case ATP_REQUEST:
        this.emit(` atp-req${(control & ATP_XO) !== 0 ? ' ' : '*'} ${transaction}`);
        this.bitmap(bitmap);
        if (remaining !== 0) this.emit(` [len=${remaining}]`);
        switch (control & (ATP_EOM | ATP_STS)) {
          case ATP_EOM: this.emit(' [EOM]'); break;
          case ATP_STS: this.emit(' [STS]'); break;
          case ATP_EOM | ATP_STS: this.emit(' [EOM,STS]'); break;
          default: break;
        }
        break;
      case ATP_RESPONSE:
        this.emit(` atp-resp${(control & ATP_EOM) !== 0 ? '*' : ' '}${transaction}:${bitmap} (${remaining})`);
        switch (control & (ATP_XO | ATP_STS)) {
          case ATP_XO: this.emit(' [XO]'); break;
          case ATP_STS: this.emit(' [STS]'); break;
          case ATP_XO | ATP_STS: this.emit(' [XO,STS]'); break;
          default: break;
        }
        break;
      case ATP_RELEASE: {
        this.emit(` atp-rel  ${transaction}`);
        this.bitmap(bitmap);
        if (remaining !== 0) this.emit(` [len=${remaining}]`);
        if ((control & (ATP_XO | ATP_EOM | ATP_STS)) !== 0) {
          let separator = '[';
          if ((control & ATP_XO) !== 0) {
            this.emit(`${separator}XO`);
            separator = ',';
          }
          if ((control & ATP_EOM) !== 0) {
            this.emit(`${separator}EOM`);
            separator = ',';
          }
          if ((control & ATP_STS) !== 0) this.emit(`${separator}STS`);
          this.emit(']');
        }
        break;
      }
      default:
        this.emit(` atp-0x${hex(control)}  ${transaction} (${remaining})`);
        break;
    }
    const data = this.u32(at + 4);
    if (data !== 0) this.emit(` 0x${hex(data)}`);
  }

  private bitmap(initial: number): void {
    let bm = initial;
    if (((bm + 1) & (bm & 0xff)) !== 0) {
      let separator = '<';
      for (let index = 0; bm !== 0; index++) {
        if ((bm & 1) !== 0) {
          this.emit(`${separator}${index}`);
          separator = ',';
        }
        bm >>= 1;
      }
      this.emit('>');
    } else {
      let bits = 0;
      for (; bm !== 0; bits++) bm >>= 1;
      this.emit(bits > 1 ? `<0-${bits - 1}>` : '<0>');
    }
  }

  private cstring(start: number): number | null {
    let cp = start;
    const end = this.bytes.length;
    if (cp >= end) {
      this.printTrunc();
      return null;
    }
    let remaining = this.u8(cp);
    cp++;
    if (remaining > 32) {
      this.emit(`[len=${remaining}]`);
      return null;
    }
    while (remaining !== 0) {
      if (cp >= end) {
        this.printTrunc();
        return null;
      }
      this.emit(printableByte(this.u8(cp)));
      cp++;
      remaining--;
    }
    return cp;
  }

  private namePrint(tuple: number): number | null {
    let cp: number | null = tuple + NBP_TUPLE_SIZE;
    this.emit(' ');
    this.emit('"');
    cp = this.cstring(cp);
    if (cp !== null) {
      this.emit(':');
      cp = this.cstring(cp);
      if (cp !== null) {
        this.emit('@');
        cp = this.cstring(cp);
        if (cp !== null) this.emit('"');
      }
    }
    return cp;
  }

  private tuplePrint(tuple: number, snet: number, snode: number, skt: number): number | null {
    if (tuple + NBP_TUPLE_SIZE > this.bytes.length) {
      this.printTrunc();
      return null;
    }
    const next = this.namePrint(tuple);
    if (this.u8(tuple + 4) !== 1) this.emit(`(${this.u8(tuple + 4)})`);
    if (this.u8(tuple + 3) !== skt) this.emit(` ${this.u8(tuple + 3)}`);
    if (this.u16(tuple) !== snet || this.u8(tuple + 2) !== snode) this.emit(` [addr=${this.address(this.u16(tuple), this.u8(tuple + 2))}]`);
    return next;
  }

  private nbp(at: number, length: number, snet: number, snode: number, skt: number): void {
    let tuple = at + NBP_HEADER_SIZE;
    if (length < NBP_HEADER_SIZE) {
      this.emit(` truncated-nbp ${length}`);
      return;
    }
    const remaining = length - NBP_HEADER_SIZE;
    if (remaining < 8) {
      this.emit(` truncated-nbp ${remaining + NBP_HEADER_SIZE}`);
      return;
    }
    if (tuple > this.bytes.length) {
      this.printTrunc();
      return;
    }
    const control = this.u8(at);
    const kind = control & 0xf0;
    switch (kind) {
      case NBP_BROADCAST_REQUEST:
      case NBP_LOOKUP:
        this.emit(`${kind === NBP_LOOKUP ? ' nbp-lkup ' : ' nbp-brRq '}${this.u8(at + 1)}:`);
        if (tuple + NBP_TUPLE_SIZE > this.bytes.length) {
          this.printTrunc();
          return;
        }
        this.namePrint(tuple);
        if ((control & 0xf) !== 1) this.emit(` [ntup=${control & 0xf}]`);
        if (this.u8(tuple + 4) !== 0) this.emit(` [enum=${this.u8(tuple + 4)}]`);
        if (this.u16(tuple) !== snet || this.u8(tuple + 2) !== snode || this.u8(tuple + 3) !== skt) {
          this.emit(` [addr=${this.address(this.u16(tuple), this.u8(tuple + 2))}.${this.u8(tuple + 3)}]`);
        }
        break;
      case NBP_LOOKUP_REPLY: {
        this.emit(` nbp-reply ${this.u8(at + 1)}:`);
        let next: number | null = tuple;
        for (let count = control & 0xf; count !== 0 && next !== null; count--) next = this.tuplePrint(next, snet, snode, skt);
        tuple = next ?? tuple;
        break;
      }
      default:
        this.emit(` nbp-0x${hex(control)}  ${this.u8(at + 1)} (${remaining})`);
        break;
    }
  }
}

function run(bytes: readonly number[], ctx: AtalkContext, protocol: string, body: (printer: Printer) => void): string {
  const printer = new Printer(bytes, ctx);
  printer.protocol = protocol;
  try {
    body(printer);
    return printer.out;
  } catch (error) {
    if (error instanceof Truncated) return `${printer.out} [|${printer.protocol}]`;
    throw error;
  }
}

export function atalkText(bytes: readonly number[], length: number, ctx: AtalkContext): string {
  return run(bytes, ctx, 'atalk', (printer) => printer.atalk(length));
}

export function aarpText(bytes: readonly number[], length: number, ctx: AtalkContext): string {
  return run(bytes, ctx, 'aarp', (printer) => printer.aarp(length));
}

export function llapIfText(bytes: readonly number[], originalLength: number, ctx: AtalkContext): string {
  return run(bytes, ctx, 'llap', (printer) => {
    printer.llap(originalLength);
  });
}

