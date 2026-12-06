import { printableByte } from './TcpdumpHex';
import { eigrpText } from './TcpdumpEigrp';
import { ipxSapName } from './TcpdumpIpxSap';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const TRUNCATED = ' [|ipx]';
const INVALID = ' (invalid)';
const HEADER_BYTES = 30;
const SAP_NAME_BYTES = 48;
const SAP_ADDRESS_BYTES = 10;
const SAP_TAIL_BYTES = 4;
const MAXIMUM_SAP_ENTRIES = 8;
const MAXIMUM_RIP_ENTRIES = 50;

const SOCKET_NCP = 0x0451;
const SOCKET_SAP = 0x0452;
const SOCKET_RIP = 0x0453;
const SOCKET_NETBIOS = 0x0455;
const SOCKET_DIAGNOSTICS = 0x0456;
const SOCKET_NWLINK_DATAGRAM = 0x0553;
const SOCKET_EIGRP = 0x85be;

export interface IpxContext {
  readonly linkLevel: boolean;
  readonly verbose: number;
  readonly host: (address: string) => string;
  readonly numeric?: boolean;
  readonly netbios?: (bytes: readonly number[], length: number) => string;
}

class Invalid extends Error {}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

class Printer {
  out = '';

  constructor(private readonly bytes: readonly number[], private readonly context: IpxContext) {}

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

  private need(at: number, count: number): void {
    if (at + count > this.bytes.length) throw new LongjmpTruncated();
  }

  private address(net: number, nodeAt: number): string {
    const node = [0, 1, 2, 3, 4, 5].map((i) => hex(this.u8(nodeAt + i), 2)).join(':');
    return `${hex(net, 8)}.${node}`;
  }

  run(): void {
    try {
      this.print();
    } catch (error) {
      if (error instanceof Truncated) this.out += TRUNCATED;
      else if (error instanceof Invalid) this.out += INVALID;
      else throw error;
    }
  }

  private print(): void {
    if (!this.context.linkLevel) this.out += 'IPX ';
    const source = `${this.address(this.u32(18), 22)}.${hex(this.u16(28), 4)} > `;
    this.out += source;
    const destination = `${this.address(this.u32(6), 10)}.${hex(this.u16(16), 4)}: `;
    this.out += destination;
    const length = this.u16(2);
    if (length < HEADER_BYTES) {
      this.out += `[length ${length} < ${HEADER_BYTES}]`;
      throw new Invalid();
    }
    this.decode(this.u16(16), HEADER_BYTES, length - HEADER_BYTES);
  }

  private decode(socket: number, at: number, length: number): void {
    switch (socket) {
      case SOCKET_NCP:
        this.out += `ipx-ncp ${length}`;
        break;
      case SOCKET_SAP:
        this.sap(at, length);
        break;
      case SOCKET_RIP:
        this.rip(at, length);
        break;
      case SOCKET_NETBIOS:
        this.out += `ipx-netbios ${length}`;
        this.out += this.context.netbios?.(this.bytes.slice(at), length) ?? '';
        break;
      case SOCKET_DIAGNOSTICS:
        this.out += `ipx-diags ${length}`;
        break;
      case SOCKET_NWLINK_DATAGRAM:
        this.out += `ipx-nwlink-dgm ${length}`;
        this.out += this.context.netbios?.(this.bytes.slice(at), length) ?? '';
        break;
      case SOCKET_EIGRP:
        this.out += eigrpText(this.bytes.slice(at), length, this.context.verbose, this.context.host);
        break;
      default:
        this.out += `ipx-#${socket.toString(16)} ${length}`;
    }
  }

  private lengthCheck(length: number, minimum: number): void {
    if (length < minimum) {
      this.out += ` [length ${length} < ${minimum}]`;
      throw new Invalid();
    }
  }

  private sap(start: number, available: number): void {
    let at = start;
    let length = available;
    const command = this.u16(at);
    this.lengthCheck(length, 2);
    at += 2;
    length -= 2;
    if (command === 1 || command === 3) {
      this.out += command === 1 ? 'ipx-sap-req' : 'ipx-sap-nearest-req';
      this.out += ` ${ipxSapName(this.u16(at), this.context.numeric === true)}`;
    } else if (command === 2 || command === 4) {
      this.out += command === 2 ? 'ipx-sap-resp' : 'ipx-sap-nearest-resp';
      for (let i = 0; i < MAXIMUM_SAP_ENTRIES && length !== 0; i++) {
        this.need(at, 2);
        if (length < 2) throw new Invalid();
        this.out += ` ${ipxSapName(this.u16(at), this.context.numeric === true)} '`;
        at += 2;
        length -= 2;
        if (length < SAP_NAME_BYTES) {
          this.out += "'";
          throw new Invalid();
        }
        for (let j = 0; j < SAP_NAME_BYTES; j++) {
          const byte = this.u8(at + j);
          if (byte === 0) break;
          this.out += printableByte(byte);
        }
        this.out += "'";
        at += SAP_NAME_BYTES;
        length -= SAP_NAME_BYTES;
        this.need(at, SAP_ADDRESS_BYTES);
        if (length < SAP_ADDRESS_BYTES) throw new Invalid();
        this.out += ` addr ${this.address(this.u32(at), at + 4)}`;
        at += SAP_ADDRESS_BYTES;
        length -= SAP_ADDRESS_BYTES;
        this.need(at, SAP_TAIL_BYTES);
        if (length < SAP_TAIL_BYTES) throw new Invalid();
        at += SAP_TAIL_BYTES;
        length -= SAP_TAIL_BYTES;
      }
    } else {
      this.out += `ipx-sap-?${command.toString(16)}`;
    }
  }

  private route(at: number): string {
    return ` ${hex(this.u32(at), 8)}/${this.u16(at + 4)}.${this.u16(at + 6)}`;
  }

  private rip(start: number, available: number): void {
    let at = start;
    let length = available;
    const command = this.u16(at);
    this.lengthCheck(length, 2);
    at += 2;
    length -= 2;
    if (command === 1) {
      this.out += 'ipx-rip-req';
      if (length !== 0) {
        if (length < 8) throw new Invalid();
        this.out += this.route(at);
      }
    } else if (command === 2) {
      this.out += 'ipx-rip-resp';
      for (let i = 0; i < MAXIMUM_RIP_ENTRIES && length !== 0; i++) {
        if (length < 8) throw new Invalid();
        this.out += this.route(at);
        at += 8;
        length -= 8;
      }
    } else {
      this.out += `ipx-rip-?${command.toString(16)}`;
    }
  }
}

export function ipxText(bytes: readonly number[], context: IpxContext): string {
  const printer = new Printer(bytes, context);
  printer.run();
  return printer.out;
}
