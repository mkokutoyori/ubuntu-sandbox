import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import { icmpRedirectPhrase, icmpTimeExceededPhrase, icmpUnreachablePhrase } from '@/network/core/IcmpPhrase';
import { icmpExtensionText } from './TcpdumpIcmpExt';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

export interface IcmpContext {
  readonly verbose: number;
  host(address: string): string;
  port(port: number, transport: 'tcp' | 'udp'): string;
  ip(bytes: readonly number[], length: number): string;
}

const ICMP_HEADER_BYTES = 8;
const QUOTED_DESTINATION_AT = 24;
const QUOTED_PROTOCOL_AT = 17;
const TIMESTAMP_LAST_AT = 16;
const BUFFER_LIMIT = 163;
const EXTENSION_FULL_BYTES = 141;
const EXTENSION_MINIMUM = 136;
const TCP_PROTOCOL = 6;
const UDP_PROTOCOL = 17;
const NEED_FRAGMENT = 4;
const PORT_UNREACHABLE = 3;

const TYPE_NAMES: Readonly<Record<number, string>> = {
  0: 'echo reply', 4: 'source quench', 8: 'echo request', 10: 'router solicitation', 13: 'time stamp request',
  14: 'time stamp reply', 15: 'information request', 16: 'information reply', 17: 'address mask request',
};

const ERROR_TYPES = new Set([3, 4, 5, 11, 12]);
const MULTIPART_TYPES = new Set([3, 11, 12]);

function timestampText(value: number): string {
  const milliseconds = value % 1000;
  const totalSeconds = Math.floor(value / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const pad = (number: number, width: number): string => String(number).padStart(width, '0');
  return `${pad(hours, 2)}:${pad(totalMinutes % 60, 2)}:${pad(totalSeconds % 60, 2)}.${pad(milliseconds, 3)}`;
}

class Printer {
  constructor(private readonly bytes: readonly number[], private readonly plen: number, private readonly fragmented: boolean, private readonly ctx: IcmpContext) {}

  private u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private check(at: number, length: number): void {
    if (at + length > this.bytes.length) throw new Truncated();
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private address(at: number): string {
    return this.ctx.host(`${this.u8(at)}.${this.u8(at + 1)}.${this.u8(at + 2)}.${this.u8(at + 3)}`);
  }

  private unreachable(code: number): string {
    const quoted = (): string => this.address(QUOTED_DESTINATION_AT);
    if (code === 2) return icmpUnreachablePhrase({ code, quotedDestination: quoted(), quotedProtocol: this.u8(QUOTED_PROTOCOL_AT) });
    if (code === PORT_UNREACHABLE) {
      this.check(QUOTED_PROTOCOL_AT, 1);
      const headerBytes = (this.u8(ICMP_HEADER_BYTES) & 0x0f) * 4;
      const port = this.u16(ICMP_HEADER_BYTES + headerBytes + 2);
      const protocol = this.u8(QUOTED_PROTOCOL_AT);
      const transport = protocol === TCP_PROTOCOL ? 'tcp' : protocol === UDP_PROTOCOL ? 'udp' : 'other';
      return icmpUnreachablePhrase({
        code, quotedDestination: quoted(), quotedProtocol: protocol, quotedTransport: transport,
        quotedDestinationPort: transport === 'other' ? port : this.ctx.port(port, transport),
      });
    }
    if (code === NEED_FRAGMENT) {
      const mtu = this.u16(6);
      return icmpUnreachablePhrase({ code, quotedDestination: quoted(), nextHopMtu: mtu === 0 ? undefined : mtu });
    }
    return icmpUnreachablePhrase({ code, quotedDestination: quoted() });
  }

  private routerAdvertisement(): string {
    let text = 'router advertisement';
    const append = (more: string): void => {
      text = (text + more).slice(0, BUFFER_LIMIT);
    };
    this.check(4, 4);
    append(' lifetime ');
    const lifetime = this.u16(6);
    const pad = (number: number): string => String(number).padStart(2, '0');
    if (lifetime < 60) append(String(lifetime));
    else if (lifetime < 3600) append(`${Math.floor(lifetime / 60)}:${pad(lifetime % 60)}`);
    else append(`${Math.floor(lifetime / 3600)}:${pad(Math.floor((lifetime % 3600) / 60))}:${pad(lifetime % 60)}`);
    const count = this.u8(4);
    append(` ${count}:`);
    const size = this.u8(5);
    if (size !== 2) {
      append(` [size ${size}]`);
      return text;
    }
    let at = ICMP_HEADER_BYTES;
    for (let remaining = count; remaining > 0; remaining--) {
      this.check(at, 8);
      append(` {${this.address(at)} ${this.u32(at + 4)}}`);
      at += 8;
    }
    return text;
  }

  private description(type: number, code: number): string {
    switch (type) {
      case 8:
      case 0:
        return `echo ${type === 8 ? 'request' : 'reply'}, id ${this.u16(4)}, seq ${this.u16(6)}`;
      case 3:
        return this.unreachable(code);
      case 5:
        return icmpRedirectPhrase(code, this.address(QUOTED_DESTINATION_AT), this.address(4));
      case 9:
        return this.routerAdvertisement();
      case 11:
        this.check(QUOTED_DESTINATION_AT, 4);
        return icmpTimeExceededPhrase(code);
      case 12:
        return code !== 0 ? `parameter problem - code ${code}` : `parameter problem - octet ${this.u8(4)}`;
      case 18:
        return `address mask is 0x${this.u32(ICMP_HEADER_BYTES).toString(16).padStart(8, '0')}`;
      case 13:
        return `time stamp query id ${this.u16(4)} seq ${this.u16(6)}`;
      case 14: {
        this.check(TIMESTAMP_LAST_AT, 4);
        return `time stamp reply id ${this.u16(4)} seq ${this.u16(6)}: org ${timestampText(this.u32(8))}, recv ${timestampText(this.u32(12))}, xmit ${timestampText(this.u32(16))}`;
      }
      default:
        return TYPE_NAMES[type] ?? `type-#${type}`;
    }
  }

  private checksumText(): string {
    if (this.ctx.verbose === 0 || this.fragmented || this.bytes.length < this.plen) return '';
    const covered = this.bytes.slice(0, this.plen);
    const computed = internetChecksum(covered);
    if (computed === 0) return '';
    const stored = (covered[2] << 8) | covered[3];
    const total = stored + computed;
    return ` (wrong icmp cksum ${stored.toString(16)} (->${(((total & 0xffff) + (total >>> 16)) & 0xffff).toString(16)})!)`;
  }

  private remnants(type: number, emit: (text: string) => void): void {
    if (this.ctx.verbose < 1 || !ERROR_TYPES.has(type)) return;
    emit('\n\t');
    const length = this.u16(ICMP_HEADER_BYTES + 2);
    emit(this.ctx.ip(this.bytes.slice(ICMP_HEADER_BYTES, ICMP_HEADER_BYTES + length), length));
  }

  private extension(type: number): string {
    if (this.ctx.verbose < 1 || this.plen <= EXTENSION_MINIMUM || !MULTIPART_TYPES.has(type)) return '';
    this.check(0, EXTENSION_FULL_BYTES);
    return icmpExtensionText(this.bytes, this.plen, this.ctx.verbose);
  }

  print(): string {
    let out = '';
    try {
      const type = this.u8(0);
      const code = this.u8(1);
      out = `ICMP ${this.description(type, code)}, length ${this.plen}`;
      out += this.checksumText();
      this.remnants(type, (text) => {
        out += text;
      });
      out += this.extension(type);
    } catch (error) {
      if (!(error instanceof Truncated)) throw error;
      return `${out} [|icmp]`;
    }
    return out;
  }
}

export function icmpText(bytes: readonly number[], plen: number, fragmented: boolean, ctx: IcmpContext): string {
  return new Printer(bytes, plen, fragmented, ctx).print();
}
