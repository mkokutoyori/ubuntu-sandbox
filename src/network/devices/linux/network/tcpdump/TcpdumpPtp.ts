import { bitTokens, type BitToken } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const PTP_EVENT_PORT = 319;
const PTP_GENERAL_PORT = 320;
const HEADER_BYTES = 0x22;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|ptp]';

const SYNC = 0x0;
const DELAY_REQ = 0x1;
const PDELAY_REQ = 0x2;
const PDELAY_RESP = 0x3;
const FOLLOW_UP = 0x8;
const DELAY_RESP = 0x9;
const PDELAY_RESP_FOLLOW_UP = 0xa;
const ANNOUNCE = 0xb;
const SIGNALLING = 0xc;
const MANAGEMENT = 0xd;

const MESSAGE_TYPES: Readonly<Record<number, string>> = {
  0x0: 'sync msg', 0x1: 'delay req msg', 0x2: 'peer delay req msg', 0x3: 'peer delay resp msg', 0x8: 'follow up msg', 0x9: 'delay resp msg',
  0xa: 'pdelay resp fup msg', 0xb: 'announce msg', 0xc: 'signalling msg', 0xd: 'management msg',
};
const CONTROL_FIELDS: Readonly<Record<number, string>> = { 0: 'Sync', 1: 'Delay_Req', 2: 'Follow_Up', 3: 'Delay_Resp', 4: 'Management', 5: 'Other' };
const FLAGS: readonly BitToken[] = [
  [0x1, 'l1 61'], [0x2, 'l1 59'], [0x4, 'utc reasonable'], [0x8, 'timescale'], [0x10, 'time tracable'], [0x20, 'frequency tracable'],
  [0x100, 'alternate master'], [0x200, 'two step'], [0x400, 'unicast'], [0x1000, 'profile specific 1'], [0x2000, 'profile specific 2'],
  [0x4000, 'security mask'], [0x18c0, 'unknown'],
];
const PRECISE_ORIGIN = 'preciseOriginTimeStamp';
const ORIGIN = 'originTimeStamp';
const RECEIVE = 'receiveTimeStamp';

export function isPtpPort(port: number): boolean {
  return port === PTP_EVENT_PORT || port === PTP_GENERAL_PORT;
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

  u48(at: number): number {
    return this.u16(at) * 0x100000000 + this.u32(at + 2);
  }

  u64(at: number): bigint {
    return (BigInt(this.u32(at)) << BigInt(32)) | BigInt(this.u32(at + 4));
  }
}

class Printer {
  private out = '';

  constructor(private readonly r: Reader) {}

  text(): string {
    return this.out;
  }

  private emit(text: string): void {
    this.out += text;
  }

  private timestamp(at: number, name: string, separator: string): void {
    this.emit(`, ${name} :`);
    this.emit(` ${this.r.u48(at)} seconds${separator}`);
    this.emit(` ${this.r.u32(at + 6)} nanoseconds`);
  }

  private portIdentity(at: number): void {
    this.emit(`, port identity : 0x${this.r.u64(at).toString(16)}`);
    this.emit(`, port id : ${this.r.u16(at + 8)}`);
  }

  private announce(at: number): void {
    const r = this.r;
    this.timestamp(at, ORIGIN, '');
    this.emit(`, origin cur utc :${r.u16(at + 10)}`);
    this.emit(`, rsvd : ${r.u8(at + 12)}`);
    this.emit(`, gm priority_1 : ${r.u8(at + 13)}`);
    this.emit(`, gm clock class : ${r.u8(at + 14)}`);
    this.emit(`, gm clock accuracy : ${r.u8(at + 15)}`);
    this.emit(`, gm clock variance : ${r.u16(at + 16)}`);
    this.emit(`, gm priority_2 : ${r.u8(at + 18)}`);
    this.emit(`, gm clock id : 0x${r.u64(at + 19).toString(16)}`);
    this.emit(`, steps removed : ${r.u16(at + 27)}`);
    this.emit(`, time source : 0x${r.u8(at + 29).toString(16)}`);
  }

  private management(at: number): void {
    const r = this.r;
    this.portIdentity(at);
    this.emit(`, , start boundary hops  ${r.u8(at)}`);
    this.emit(`, , boundary hops  ${r.u8(at)}`);
    this.emit(`, , flags  0x${r.u8(at).toString(16)}`);
    this.emit(`, , reserved  0x${r.u8(at).toString(16)}`);
  }

  version2(): void {
    const r = this.r;
    const first = r.u8(0);
    const type = first & 0x0f;
    this.emit(`, v1 compat : ${first & 0x10 ? 'yes' : 'no'}`);
    this.emit(`, msg type : ${MESSAGE_TYPES[type] ?? 'Reserved'}`);
    this.emit(`, length : ${r.u16(2)}`);
    this.emit(`, domain : ${r.u8(4)}`);
    this.emit(`, reserved1 : ${r.u8(5)}`);
    this.emit(`, Flags [${bitTokens(FLAGS, r.u16(6))}]`);
    this.emit(`, NS correction : ${r.u48(8)}`);
    this.emit(`, sub NS correction : ${r.u16(14)}`);
    this.emit(`, reserved2 : ${r.u32(16)}`);
    this.emit(`, clock identity : 0x${r.u64(20).toString(16)}`);
    this.emit(`, port id : ${r.u16(28)}`);
    this.emit(`, seq id : ${r.u16(30)}`);
    const control = r.u8(32);
    this.emit(`, control : ${control} (${CONTROL_FIELDS[control] ?? 'Reserved'})`);
    this.emit(`, log message interval : ${r.u8(33)}`);
    const body = 34;
    switch (type) {
      case SYNC:
      case DELAY_REQ:
        this.timestamp(body, ORIGIN, ',');
        break;
      case FOLLOW_UP:
        this.timestamp(body, PRECISE_ORIGIN, ',');
        break;
      case PDELAY_REQ:
      case PDELAY_RESP_FOLLOW_UP:
        this.timestamp(body, PRECISE_ORIGIN, ',');
        this.portIdentity(body + 10);
        break;
      case PDELAY_RESP:
      case DELAY_RESP:
        this.timestamp(body, RECEIVE, ',');
        this.portIdentity(body + 10);
        break;
      case ANNOUNCE:
        this.announce(body);
        break;
      case SIGNALLING:
        this.portIdentity(body);
        break;
      case MANAGEMENT:
        this.management(body);
        break;
      default:
        break;
    }
  }
}

export function ptpText(bytes: readonly number[], length: number): string {
  if (length < HEADER_BYTES) return ` [length ${length} < ${HEADER_BYTES}]${INVALID}`;
  const printer = new Printer(new Reader(bytes));
  let head = '';
  try {
    const version = new Reader(bytes).u16(0) & 0xff;
    head = `PTPv${version}`;
    if (version === 1) return `${head} (not implemented)`;
    if (version === 2) {
      printer.version2();
    }
    return `${head}${printer.text()}`;
  } catch (error) {
    if (error instanceof Truncated) return `${head}${printer.text()}${TRUNCATED}`;
    throw error;
  }
}
