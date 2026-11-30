import { ipv6Text } from './TcpdumpTokens';

const SUBTYPE_UNKNOWN = 8;
const SUBTYPE_NAMES = ['capable', 'join', 'dss', 'add-addr', 'rem-addr', 'prio', 'fail', 'fast-close', 'unknown'] as const;
const FLAG_SYN = 0x02;
const FLAG_ACK = 0x10;
const CAPABLE_CHECKSUM = 0x80;
const JOIN_BACKUP = 0x01;
const PRIORITY_BACKUP = 0x01;
const DSS_FIN = 0x10;
const DSS_DATA_SEQUENCE_8 = 0x08;
const DSS_DATA_SEQUENCE = 0x04;
const DSS_ACK_8 = 0x02;
const DSS_ACK = 0x01;
const ADDRESS_VERSIONS: Readonly<Record<number, string>> = { 0x6: 'v0-ip6', 0x4: 'v0-ip4', 0x1: 'v1-echo', 0x0: 'v1' };

export type AddressName = (address: string) => string;

export interface MptcpText {
  readonly text: string;
  readonly ok: boolean;
}

function be16(option: readonly number[], at: number): number {
  return (option[at] << 8) | option[at + 1];
}

function be32(option: readonly number[], at: number): number {
  return ((option[at] << 24) | (option[at + 1] << 16) | (option[at + 2] << 8) | option[at + 3]) >>> 0;
}

function be64(option: readonly number[], at: number): bigint {
  return (BigInt(be32(option, at)) << BigInt(32)) | BigInt(be32(option, at + 4));
}

function hex64(option: readonly number[], at: number): string {
  return be64(option, at).toString(16);
}

function ipv4(option: readonly number[], at: number, name: AddressName): string {
  return name(option.slice(at, at + 4).join('.'));
}

class Printer {
  text = '';

  constructor(
    private readonly option: readonly number[],
    private readonly length: number,
    private readonly flags: number,
    private readonly name: AddressName,
  ) {}

  private emit(text: string): void {
    this.text += text;
  }

  capable(): boolean {
    const { option, length, flags } = this;
    const synchronise = ((length === 12 || length === 4) && (flags & FLAG_SYN) !== 0);
    const acknowledge = ((length === 20 || length === 22) && (flags & (FLAG_SYN | FLAG_ACK)) === FLAG_ACK);
    if (!synchronise && !acknowledge) return false;
    const version = option[2] & 0x0f;
    if (version > 1) {
      this.emit(` Unknown Version (${version})`);
      return true;
    }
    this.emit(` v${version}`);
    if (option[3] & CAPABLE_CHECKSUM) this.emit(' csum');
    if (length === 12 || length >= 20) {
      this.emit(` {0x${hex64(option, 4)}`);
      if (length >= 20) this.emit(`,0x${hex64(option, 12)}`);
      this.emit('}');
    }
    return true;
  }

  join(): boolean {
    const { option, length, flags } = this;
    const valid = (length === 12 && (flags & FLAG_SYN) !== 0)
      || (length === 16 && (flags & (FLAG_SYN | FLAG_ACK)) === (FLAG_SYN | FLAG_ACK))
      || (length === 24 && (flags & FLAG_ACK) !== 0);
    if (!valid) return false;
    if (length !== 24) {
      if (option[2] & JOIN_BACKUP) this.emit(' backup');
      this.emit(` id ${option[3]}`);
    }
    switch (length) {
      case 12:
        this.emit(` token 0x${be32(option, 4).toString(16)} nonce 0x${be32(option, 8).toString(16)}`);
        break;
      case 16:
        this.emit(` hmac 0x${hex64(option, 4)} nonce 0x${be32(option, 12).toString(16)}`);
        break;
      case 24:
        this.emit(` hmac 0x${option.slice(4, 24).map((byte) => byte.toString(16).padStart(2, '0')).join('')}`);
        break;
      default:
        break;
    }
    return true;
  }

  dss(): boolean {
    const { option, flags } = this;
    let left = this.length;
    if (left < 4) return false;
    if (flags & FLAG_SYN) return false;
    const dssFlags = option[3];
    if (dssFlags & DSS_FIN) this.emit(' fin');
    let at = 4;
    left -= 4;
    if (dssFlags & DSS_ACK) {
      this.emit(' ack ');
      if (dssFlags & DSS_ACK_8) {
        if (left < 8) return false;
        this.emit(be64(option, at).toString());
        at += 8;
        left -= 8;
      } else {
        if (left < 4) return false;
        this.emit(String(be32(option, at)));
        at += 4;
        left -= 4;
      }
    }
    if (dssFlags & DSS_DATA_SEQUENCE) {
      this.emit(' seq ');
      if (dssFlags & DSS_DATA_SEQUENCE_8) {
        if (left < 8) return false;
        this.emit(be64(option, at).toString());
        at += 8;
        left -= 8;
      } else {
        if (left < 4) return false;
        this.emit(String(be32(option, at)));
        at += 4;
        left -= 4;
      }
      if (left < 4) return false;
      this.emit(` subseq ${be32(option, at)}`);
      at += 4;
      left -= 4;
      if (left < 2) return false;
      this.emit(` len ${be16(option, at)}`);
      at += 2;
      left -= 2;
      if (left >= 2) {
        this.emit(` csum 0x${be16(option, at).toString(16)}`);
        left -= 2;
      }
    }
    return left === 0;
  }

  addAddress(): boolean {
    const { option, length } = this;
    if (![8, 10, 16, 18, 20, 22, 28, 30].includes(length)) return false;
    this.emit(` ${ADDRESS_VERSIONS[option[2] & 0x0f] ?? '[bad version/echo]'}`);
    this.emit(` id ${option[3]}`);
    if (length === 8 || length === 10 || length === 16 || length === 18) {
      this.emit(` ${ipv4(option, 4, this.name)}`);
      if (length === 10 || length === 18) this.emit(`:${be16(option, 8)}`);
      if (length === 16) this.emit(` hmac 0x${hex64(option, 8)}`);
      if (length === 18) this.emit(` hmac 0x${hex64(option, 10)}`);
    }
    if (length === 20 || length === 22 || length === 28 || length === 30) {
      this.emit(` ${this.name(ipv6Text(option, 4))}`);
      if (length === 22 || length === 30) this.emit(`:${be16(option, 20)}`);
      if (length === 28) this.emit(` hmac 0x${hex64(option, 20)}`);
      if (length === 30) this.emit(` hmac 0x${hex64(option, 22)}`);
    }
    return true;
  }

  removeAddress(): boolean {
    if (this.length < 4) return false;
    this.emit(' id');
    for (let i = 0; i < this.length - 3; i++) this.emit(` ${this.option[3 + i]}`);
    return true;
  }

  priority(): boolean {
    const { option, length } = this;
    if (length !== 3 && length !== 4) return false;
    this.emit(option[2] & PRIORITY_BACKUP ? ' backup' : ' non-backup');
    if (length === 4) this.emit(` id ${option[3]}`);
    return true;
  }

  fail(): boolean {
    if (this.length !== 12) return false;
    this.emit(` seq ${be64(this.option, 4)}`);
    return true;
  }

  fastClose(): boolean {
    if (this.length !== 12) return false;
    this.emit(` key 0x${hex64(this.option, 4)}`);
    return true;
  }
}

export function mptcpText(option: readonly number[], length: number, flags: number, name: AddressName): MptcpText {
  if (length < 3) return { text: '', ok: false };
  const subtype = Math.min((option[2] >> 4) & 0x0f, SUBTYPE_UNKNOWN);
  const printer = new Printer(option, length, flags, name);
  printer.text = ` ${length} ${SUBTYPE_NAMES[subtype]}`;
  const printers: ReadonlyArray<() => boolean> = [
    () => printer.capable(), () => printer.join(), () => printer.dss(), () => printer.addAddress(),
    () => printer.removeAddress(), () => printer.priority(), () => printer.fail(), () => printer.fastClose(), () => true,
  ];
  const ok = printers[subtype]();
  return { text: printer.text, ok };
}
