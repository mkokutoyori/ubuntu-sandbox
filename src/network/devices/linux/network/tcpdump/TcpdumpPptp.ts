import { printableByte } from './TcpdumpHex';
import { Truncated } from './TcpdumpTruncated';

export const PPTP_PORT = 1723;
const MAGIC_COOKIE = 0x1a2b3c4d;
const HEADER_BYTES = 12;
const TRUNCATED = ' [|pptp]';

const MESSAGE_TYPES: readonly string[] = [
  'NOT_DEFINED', 'SCCRQ', 'SCCRP', 'StopCCRQ', 'StopCCRP', 'ECHORQ', 'ECHORP', 'OCRQ', 'OCRP', 'ICRQ', 'ICRP', 'ICCN', 'CCRQ', 'CDN', 'WEN', 'SLI',
];
const BEARER_TYPES: Readonly<Record<number, string>> = { 1: 'A', 2: 'D', 3: 'Any' };
const FRAMING_TYPES: Readonly<Record<number, string>> = { 1: 'A', 2: 'S', 3: 'E' };
const ERROR_CODES: Readonly<Record<number, string>> = {
  0: 'None', 1: 'Not-Connected', 2: 'Bad-Format', 3: 'Bad-Value', 4: 'No-Resource', 5: 'Bad-Call-ID', 6: 'PAC-Error',
};
const SCCRP_RESULTS: Readonly<Record<number, string>> = {
  1: 'Successful channel establishment', 2: 'General error', 3: 'Command channel already exists',
  4: 'Requester is not authorized to establish a command channel', 5: 'The protocol version of the requester is not supported',
};
const ECHO_RESULTS: Readonly<Record<number, string>> = { 1: 'OK', 2: 'General Error' };
const OCRP_RESULTS: Readonly<Record<number, string>> = {
  1: 'Connected', 2: 'General Error', 3: 'No Carrier', 4: 'Busy', 5: 'No Dial Tone', 6: 'Time-out', 7: 'Do Not Accept',
};
const ICRP_RESULTS: Readonly<Record<number, string>> = { 1: 'Connect', 2: 'General Error', 3: 'Do Not Accept' };
const CDN_RESULTS: Readonly<Record<number, string>> = { 1: 'Lost Carrier', 2: 'General Error', 3: 'Admin Shutdown', 4: 'Request' };

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly verbose: number) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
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

  private jnp(at: number, length: number): void {
    for (let i = 0; i < length; i++) {
      const c = this.u8(at + i);
      if (c === 0) break;
      this.emit(printableByte(c));
    }
  }

  private reserved16(at: number): void {
    if (this.u16(at)) this.emit(` [ERROR: reserved=${this.u16(at)} must be zero]`);
  }

  private reserved8(at: number): void {
    if (this.u8(at)) this.emit(` [ERROR: reserved=${this.u8(at)} must be zero]`);
  }

  private result(at: number, dictionary: Readonly<Record<number, string>> | null): void {
    const code = this.u8(at);
    this.emit(` RESULT_CODE(${code}`);
    if (this.verbose && dictionary !== null) this.emit(`:${dictionary[code] ?? '?'}`);
    this.emit(')');
  }

  private error(at: number): void {
    const code = this.u8(at);
    this.emit(` ERR_CODE(${code}`);
    if (this.verbose) this.emit(`:${ERROR_CODES[code] ?? '?'}`);
    this.emit(')');
  }

  private protocolVersion(at: number): void {
    this.emit(` PROTO_VER(${this.u16(at) >> 8}.${this.u16(at) & 0xff})`);
  }

  private framingCapability(at: number): void {
    const value = this.u32(at);
    this.emit(` FRAME_CAP(${value & 1 ? 'A' : ''}${value & 2 ? 'S' : ''})`);
  }

  private bearerCapability(at: number): void {
    const value = this.u32(at);
    this.emit(` BEARER_CAP(${value & 2 ? 'D' : ''}${value & 1 ? 'A' : ''})`);
  }

  private named(label: string, at: number, bytes: 2 | 4): void {
    this.emit(` ${label}(${bytes === 2 ? this.u16(at) : this.u32(at)})`);
  }

  private string(label: string, at: number, length: number): void {
    this.emit(` ${label}(`);
    this.jnp(at, length);
    this.emit(')');
  }

  private startRequest(d: number): void {
    this.protocolVersion(d);
    this.reserved16(d + 2);
    this.framingCapability(d + 4);
    this.bearerCapability(d + 8);
    this.named('MAX_CHAN', d + 12, 2);
    this.named('FIRM_REV', d + 14, 2);
    this.string('HOSTNAME', d + 16, 64);
    this.string('VENDOR', d + 80, 64);
  }

  private startReply(d: number): void {
    this.protocolVersion(d);
    this.result(d + 2, SCCRP_RESULTS);
    this.error(d + 3);
    this.framingCapability(d + 4);
    this.bearerCapability(d + 8);
    this.named('MAX_CHAN', d + 12, 2);
    this.named('FIRM_REV', d + 14, 2);
    this.string('HOSTNAME', d + 16, 64);
    this.string('VENDOR', d + 80, 64);
  }

  private stopRequest(d: number): void {
    const reason = this.u8(d);
    this.emit(` REASON(${reason}`);
    if (this.verbose) {
      this.emit(reason === 1 ? ':None' : reason === 2 ? ':Stop-Protocol' : reason === 3 ? ':Stop-Local-Shutdown' : ':?');
    }
    this.emit(')');
    this.reserved8(d + 1);
    this.reserved16(d + 2);
  }

  private outgoingRequest(d: number): void {
    this.named('CALL_ID', d, 2);
    this.named('CALL_SER_NUM', d + 2, 2);
    this.emit(` MIN_BPS(${this.u32(d + 4)})`);
    this.emit(` MAX_BPS(${this.u32(d + 8)})`);
    this.emit(` BEARER_TYPE(${BEARER_TYPES[this.u32(d + 12)] ?? '?'})`);
    this.emit(` FRAME_TYPE(${FRAMING_TYPES[this.u32(d + 16)] ?? '?'})`);
    this.named('RECV_WIN', d + 20, 2);
    this.named('PROC_DELAY', d + 22, 2);
    this.emit(` PHONE_NO_LEN(${this.u16(d + 24)})`);
    this.reserved16(d + 26);
    this.emit(' PHONE_NO(');
    this.jnp(d + 28, Math.min(64, this.u16(d + 24)));
    this.emit(')');
    this.string('SUB_ADDR', d + 92, 64);
  }

  private outgoingReply(d: number): void {
    this.named('CALL_ID', d, 2);
    this.named('PEER_CALL_ID', d + 2, 2);
    this.result(d + 4, OCRP_RESULTS);
    this.error(d + 5);
    this.named('CAUSE_CODE', d + 6, 2);
    this.named('CONN_SPEED', d + 8, 4);
    this.named('RECV_WIN', d + 12, 2);
    this.named('PROC_DELAY', d + 14, 2);
    this.named('PHY_CHAN_ID', d + 16, 4);
  }

  private incomingRequest(d: number): void {
    this.named('CALL_ID', d, 2);
    this.named('CALL_SER_NUM', d + 2, 2);
    this.emit(` BEARER_TYPE(${BEARER_TYPES[this.u32(d + 4)] ?? '?'})`);
    this.named('PHY_CHAN_ID', d + 8, 4);
    this.emit(` DIALED_NO_LEN(${this.u16(d + 12)})`);
    this.emit(` DIALING_NO_LEN(${this.u16(d + 14)})`);
    this.emit(' DIALED_NO(');
    this.jnp(d + 16, Math.min(64, this.u16(d + 12)));
    this.emit(')');
    this.emit(' DIALING_NO(');
    this.jnp(d + 80, Math.min(64, this.u16(d + 14)));
    this.emit(')');
    this.string('SUB_ADDR', d + 144, 64);
  }

  private incomingReply(d: number): void {
    this.named('CALL_ID', d, 2);
    this.named('PEER_CALL_ID', d + 2, 2);
    this.result(d + 4, ICRP_RESULTS);
    this.error(d + 5);
    this.named('RECV_WIN', d + 6, 2);
    this.named('PROC_DELAY', d + 8, 2);
    this.reserved16(d + 10);
  }

  private incomingConnected(d: number): void {
    this.named('PEER_CALL_ID', d, 2);
    this.reserved16(d + 2);
    this.named('CONN_SPEED', d + 4, 4);
    this.named('RECV_WIN', d + 8, 2);
    this.named('PROC_DELAY', d + 10, 2);
    this.emit(` FRAME_TYPE(${FRAMING_TYPES[this.u32(d + 12)] ?? '?'})`);
  }

  private disconnectNotify(d: number): void {
    this.named('CALL_ID', d, 2);
    this.result(d + 2, CDN_RESULTS);
    this.error(d + 3);
    this.named('CAUSE_CODE', d + 4, 2);
    this.reserved16(d + 6);
    this.string('CALL_STATS', d + 8, 128);
  }

  private wanError(d: number): void {
    this.named('PEER_CALL_ID', d, 2);
    this.reserved16(d + 2);
    this.emit(` CRC_ERR(${this.u32(d + 4)})`);
    this.emit(` FRAMING_ERR(${this.u32(d + 8)})`);
    this.emit(` HARDWARE_OVERRUN(${this.u32(d + 12)})`);
    this.emit(` BUFFER_OVERRUN(${this.u32(d + 16)})`);
    this.emit(` TIMEOUT_ERR(${this.u32(d + 20)})`);
    this.emit(` ALIGN_ERR(${this.u32(d + 24)})`);
  }

  print(): void {
    this.emit(': pptp');
    if (this.verbose) this.emit(` Length=${this.u16(0)}`);
    if (this.verbose) {
      const type = this.u16(2);
      this.emit(type === 1 ? ' CTRL-MSG' : type === 2 ? ' MGMT-MSG' : ' UNKNOWN-MSG-TYPE');
    }
    const cookie = this.u32(4);
    if (cookie !== MAGIC_COOKIE) this.emit(` UNEXPECTED Magic-Cookie!!(${cookie.toString(16).padStart(8, '0')})`);
    if (this.verbose || cookie !== MAGIC_COOKIE) this.emit(` Magic-Cookie=${cookie.toString(16).padStart(8, '0')}`);
    const type = this.u16(8);
    this.emit(type < MESSAGE_TYPES.length ? ` CTRL_MSGTYPE=${MESSAGE_TYPES[type]}` : ` UNKNOWN_CTRL_MSGTYPE(${type})`);
    this.reserved16(10);
    const d = HEADER_BYTES;
    switch (type) {
      case 1: this.startRequest(d); break;
      case 2: this.startReply(d); break;
      case 3: this.stopRequest(d); break;
      case 4:
        this.result(d, ECHO_RESULTS);
        this.error(d + 1);
        this.reserved16(d + 2);
        break;
      case 5: this.named('ID', d, 4); break;
      case 6:
        this.named('ID', d, 4);
        this.result(d + 4, ECHO_RESULTS);
        this.error(d + 5);
        this.reserved16(d + 6);
        break;
      case 7: this.outgoingRequest(d); break;
      case 8: this.outgoingReply(d); break;
      case 9: this.incomingRequest(d); break;
      case 10: this.incomingReply(d); break;
      case 11: this.incomingConnected(d); break;
      case 12:
        this.named('CALL_ID', d, 2);
        this.reserved16(d + 2);
        break;
      case 13: this.disconnectNotify(d); break;
      case 14: this.wanError(d); break;
      case 15:
        this.named('PEER_CALL_ID', d, 2);
        this.reserved16(d + 2);
        this.emit(` SEND_ACCM(0x${this.u32(d + 4).toString(16).padStart(8, '0')})`);
        this.emit(` RECV_ACCM(0x${this.u32(d + 8).toString(16).padStart(8, '0')})`);
        break;
      default: break;
    }
  }
}

export function pptpText(bytes: readonly number[], verbose: number): string {
  const printer = new Printer(bytes, verbose);
  try {
    printer.print();
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}
