import { hexPrintLines } from './TcpdumpHex';
import { ipv6Text } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const SFLOW_PORT = 6343;
const DATAGRAM_V4_BYTES = 28;
const DATAGRAM_V6_BYTES = 40;
const SAMPLE_HEADER_BYTES = 8;
const RECORD_HEADER_BYTES = 8;
const TRUNCATED = ' [|sflow]';
const INVALID = ' (invalid)';

const FLOW_SAMPLE = 1;
const COUNTER_SAMPLE = 2;
const EXPANDED_FLOW_SAMPLE = 3;
const EXPANDED_COUNTER_SAMPLE = 4;

const SAMPLE_FORMATS: Readonly<Record<number, string>> = { 1: 'flow sample', 2: 'counter sample', 3: 'expanded flow sample', 4: 'expanded counter sample' };
const FLOW_TYPES: Readonly<Record<number, string>> = {
  1: 'Raw packet', 2: 'Ethernet frame', 3: 'IPv4 Data', 4: 'IPv6 Data', 1001: 'Extended Switch data', 1002: 'Extended Router data',
  1003: 'Extended Gateway data', 1004: 'Extended User data', 1005: 'Extended URL data', 1006: 'Extended MPLS data', 1007: 'Extended NAT data',
  1008: 'Extended MPLS tunnel', 1009: 'Extended MPLS VC', 1010: 'Extended MPLS FEC', 1011: 'Extended MPLS LVP FEC', 1012: 'Extended VLAN Tunnel',
};
const RAW_PROTOCOLS: Readonly<Record<number, string>> = { 1: 'Ethernet', 11: 'IPv4', 12: 'IPv6' };
const COUNTER_TYPES: Readonly<Record<number, string>> = {
  1: 'Generic counter', 2: 'Ethernet counter', 3: 'Token ring counter', 4: '100 BaseVG counter', 5: 'Vlan counter', 1001: 'Processor counter',
};
const DIRECTIONS: Readonly<Record<number, string>> = { 0: 'unknown', 1: 'full-duplex', 2: 'half-duplex', 3: 'in', 4: 'out' };

const FLOW_STRUCTURE_BYTES = { flowSample: 32, expandedFlowSample: 44, counterSample: 12, expandedCounterSample: 16 } as const;
const RECORD_BYTES = { raw: 16, ethernet: 24, switch: 16, generic: 88, ethernetCounter: 52, baseVg: 80, vlan: 28, processor: 28 } as const;

export type AddressName = (address: string) => string;

class Invalid extends Error {}

export function isSflowPort(port: number): boolean {
  return port === SFLOW_PORT;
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

  u24(at: number): number {
    return (this.u8(at) << 16) | (this.u8(at + 1) << 8) | this.u8(at + 2);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  u64(at: number): string {
    return ((BigInt(this.u32(at)) << BigInt(32)) | BigInt(this.u32(at + 4))).toString();
  }

  check(at: number, length: number): void {
    if (length > 0) this.u8(at + length - 1);
  }

  ipv4(at: number): string {
    this.check(at, 4);
    return `${this.bytes[at]}.${this.bytes[at + 1]}.${this.bytes[at + 2]}.${this.bytes[at + 3]}`;
  }

  ipv6(at: number): string {
    this.check(at, 16);
    return ipv6Text(this.bytes, at);
  }
}

class Printer {
  private out = '';

  constructor(
    private readonly r: Reader,
    private readonly verbose: number,
    private readonly name: AddressName,
  ) {}

  text(): string {
    return this.out;
  }

  private emit(text: string): void {
    this.out += text;
  }

  private generic(at: number, length: number): boolean {
    const r = this.r;
    if (length < RECORD_BYTES.generic) return true;
    const direction = r.u32(at + 16);
    const status = r.u32(at + 20);
    this.emit(`\n\t      ifindex ${r.u32(at)}, iftype ${r.u32(at + 4)}, ifspeed ${r.u64(at + 8)}, ifdirection ${direction} (${DIRECTIONS[direction] ?? 'Unknown'})`);
    this.emit(`\n\t      ifstatus ${status}, adminstatus: ${status & 1 ? 'up' : 'down'}, operstatus: ${(status >>> 1) & 1 ? 'up' : 'down'}`);
    this.emit(`\n\t      In octets ${r.u64(at + 24)}, unicast pkts ${r.u32(at + 32)}, multicast pkts ${r.u32(at + 36)}, broadcast pkts ${r.u32(at + 40)}, discards ${r.u32(at + 44)}`);
    this.emit(`\n\t      In errors ${r.u32(at + 48)}, unknown protos ${r.u32(at + 52)}`);
    this.emit(`\n\t      Out octets ${r.u64(at + 56)}, unicast pkts ${r.u32(at + 64)}, multicast pkts ${r.u32(at + 68)}, broadcast pkts ${r.u32(at + 72)}, discards ${r.u32(at + 76)}`);
    this.emit(`\n\t      Out errors ${r.u32(at + 80)}, promisc mode ${r.u32(at + 84)}`);
    return false;
  }

  private ethernetCounter(at: number, length: number): boolean {
    const r = this.r;
    if (length < RECORD_BYTES.ethernetCounter) return true;
    this.emit(`\n\t      align errors ${r.u32(at)}, fcs errors ${r.u32(at + 4)}, single collision ${r.u32(at + 8)}, multiple collision ${r.u32(at + 12)}, test error ${r.u32(at + 16)}`);
    this.emit(`\n\t      deferred ${r.u32(at + 20)}, late collision ${r.u32(at + 24)}, excessive collision ${r.u32(at + 28)}, mac trans error ${r.u32(at + 32)}`);
    this.emit(`\n\t      carrier error ${r.u32(at + 36)}, frames too long ${r.u32(at + 40)}, mac receive errors ${r.u32(at + 44)}, symbol errors ${r.u32(at + 48)}`);
    return false;
  }

  private baseVg(at: number, length: number): boolean {
    const r = this.r;
    if (length < RECORD_BYTES.baseVg) return true;
    this.emit(`\n\t      in high prio frames ${r.u32(at)}, in high prio octets ${r.u64(at + 4)}`);
    this.emit(`\n\t      in norm prio frames ${r.u32(at + 12)}, in norm prio octets ${r.u64(at + 16)}`);
    this.emit(`\n\t      in ipm errors ${r.u32(at + 24)}, oversized ${r.u32(at + 28)}, in data errors ${r.u32(at + 32)}, null addressed frames ${r.u32(at + 36)}`);
    this.emit(`\n\t      out high prio frames ${r.u32(at + 40)}, out high prio octets ${r.u64(at + 44)}, trans into frames ${r.u32(at + 52)}`);
    this.emit(`\n\t      in hc high prio octets ${r.u64(at + 56)}, in hc norm prio octets ${r.u64(at + 64)}, out hc high prio octets ${r.u64(at + 72)}`);
    return false;
  }

  private vlan(at: number, length: number): boolean {
    const r = this.r;
    if (length < RECORD_BYTES.vlan) return true;
    this.emit(`\n\t      vlan_id ${r.u32(at)}, octets ${r.u64(at + 4)}, unicast_pkt ${r.u32(at + 12)}, multicast_pkt ${r.u32(at + 16)}, broadcast_pkt ${r.u32(at + 20)}, discards ${r.u32(at + 24)}`);
    return false;
  }

  private processor(at: number, length: number): boolean {
    const r = this.r;
    if (length < RECORD_BYTES.processor) return true;
    this.emit(`\n\t      5sec ${r.u32(at)}, 1min ${r.u32(at + 4)}, 5min ${r.u32(at + 8)}, total_mem ${r.u64(at + 12)}, total_mem ${r.u64(at + 20)}`);
    return false;
  }

  private unknownData(at: number, length: number, indent: string): void {
    const available = this.r.bytes.slice(at, at + length);
    this.emit(hexPrintLines(available, indent));
  }

  private counterRecords(start: number, length: number, records: number): boolean {
    const r = this.r;
    let at = start;
    let left = length;
    let count = records;
    while (count > 0) {
      if (left < RECORD_HEADER_BYTES) return true;
      const format = r.u32(at);
      const type = format & 0x0fff;
      const enterprise = format >>> 20;
      const recordLength = r.u32(at + 4);
      this.emit(`\n\t    enterprise ${enterprise}, ${enterprise === 0 ? COUNTER_TYPES[type] ?? 'Unknown' : 'Unknown'} (${type}) length ${recordLength}`);
      at += RECORD_HEADER_BYTES;
      left -= RECORD_HEADER_BYTES;
      if (left < recordLength) return true;
      if (enterprise === 0) {
        let failed = false;
        switch (type) {
          case 1: failed = this.generic(at, left); break;
          case 2: failed = this.ethernetCounter(at, left); break;
          case 3: break;
          case 4: failed = this.baseVg(at, left); break;
          case 5: failed = this.vlan(at, left); break;
          case 1001: failed = this.processor(at, left); break;
          default:
            if (this.verbose <= 1) this.unknownData(at, recordLength, '\n\t\t');
        }
        if (failed) return true;
      }
      at += recordLength;
      left -= recordLength;
      count--;
    }
    return false;
  }

  private flowRecords(start: number, length: number, records: number): boolean {
    const r = this.r;
    let at = start;
    let left = length;
    let count = records;
    while (count > 0) {
      if (left < RECORD_HEADER_BYTES) return true;
      const format = r.u32(at);
      const type = format & 0x0fff;
      const enterprise = format >>> 12;
      const recordLength = r.u32(at + 4);
      this.emit(`\n\t    enterprise ${enterprise} ${enterprise === 0 ? FLOW_TYPES[type] ?? 'Unknown' : 'Unknown'} (${type}) length ${recordLength}`);
      at += RECORD_HEADER_BYTES;
      left -= RECORD_HEADER_BYTES;
      if (left < recordLength) return true;
      if (enterprise === 0) {
        if (type === 1) {
          if (left < RECORD_BYTES.raw) return true;
          const protocol = r.u32(at);
          this.emit(`\n\t      protocol ${RAW_PROTOCOLS[protocol] ?? 'Unknown'} (${protocol}), length ${r.u32(at + 4)}, stripped bytes ${r.u32(at + 8)}, header_size ${r.u32(at + 12)}`);
        } else if (type === 1001) {
          if (left < RECORD_BYTES.switch) return true;
          this.emit(`\n\t      src vlan ${r.u32(at)}, src pri ${r.u32(at + 4)}, dst vlan ${r.u32(at + 8)}, dst pri ${r.u32(at + 12)}`);
        } else if (type === 2) {
          if (left < RECORD_BYTES.ethernet) return true;
          this.emit(`\n\t      frame len ${r.u32(at)}, type ${r.u32(at + 20)}`);
        } else if (!(type in FLOW_TYPES) && this.verbose <= 1) {
          this.unknownData(at, recordLength, '\n\t\t');
        }
      }
      at += recordLength;
      left -= recordLength;
      count--;
    }
    return false;
  }

  private counterSample(at: number, length: number, expanded: boolean): boolean {
    const r = this.r;
    const header = expanded ? FLOW_STRUCTURE_BYTES.expandedCounterSample : FLOW_STRUCTURE_BYTES.counterSample;
    if (length < header) return true;
    const records = r.u32(at + header - 4);
    this.emit(` seqnum ${r.u32(at)}, type ${expanded ? r.u32(at + 4) : r.u8(at + 4)}, idx ${expanded ? r.u32(at + 8) : r.u24(at + 5)}, records ${records}`);
    return this.counterRecords(at + header, length - header, records);
  }

  private flowSample(at: number, length: number, expanded: boolean): boolean {
    const r = this.r;
    const header = expanded ? FLOW_STRUCTURE_BYTES.expandedFlowSample : FLOW_STRUCTURE_BYTES.flowSample;
    if (length < header) return true;
    const records = r.u32(at + header - 4);
    if (expanded) {
      this.emit(` seqnum ${r.u32(at)}, type ${r.u32(at + 4)}, idx ${r.u32(at + 8)}, rate ${r.u32(at + 12)}, pool ${r.u32(at + 16)}, drops ${r.u32(at + 20)}, records ${records}`);
    } else {
      this.emit(` seqnum ${r.u32(at)}, type ${r.u8(at + 4)}, idx ${r.u24(at + 5)}, rate ${r.u32(at + 8)}, pool ${r.u32(at + 12)}, drops ${r.u32(at + 16)}, input ${r.u32(at + 20)} output ${r.u32(at + 24)} records ${records}`);
    }
    return this.flowRecords(at + header, length - header, records);
  }

  run(length: number): void {
    const r = this.r;
    const ipVersion = r.u32(4);
    const version = r.u32(0);
    if ((length < DATAGRAM_V4_BYTES && ipVersion === 1) || (length < DATAGRAM_V6_BYTES && ipVersion === 2)) {
      this.emit(`sFlowv${version} [length ${length} < ${DATAGRAM_V4_BYTES}]`);
      throw new Invalid();
    }
    r.check(0, DATAGRAM_V4_BYTES);
    if (version !== 5) {
      this.emit(`sFlow version ${version} packet not supported`);
      return;
    }
    const family = ipVersion === 1 ? 'IPv4' : 'IPv6';
    const agent = (): string => this.name(ipVersion === 1 ? r.ipv4(8) : r.ipv6(8));
    const idAt = ipVersion === 1 ? 12 : 24;
    if (this.verbose < 1) {
      this.emit(`sFlowv${version}, ${family} agent ${agent()}, agent-id ${r.u32(idAt)}, length ${length}`);
      return;
    }
    const samples = r.u32(idAt + 12);
    this.emit(`sFlowv${version}, ${family} agent ${agent()}, agent-id ${r.u32(idAt)}, seqnum ${r.u32(idAt + 4)}, uptime ${r.u32(idAt + 8)}, samples ${samples}, length ${length}`);
    const headerBytes = ipVersion === 1 ? DATAGRAM_V4_BYTES : DATAGRAM_V6_BYTES;
    if (length < headerBytes) throw new Invalid();
    let at = headerBytes;
    let left = length - headerBytes;
    let count = samples;
    while (count > 0 && left > 0) {
      const format = r.u32(at);
      const sampleLength = r.u32(at + 4);
      const type = format & 0x0fff;
      if (left < SAMPLE_HEADER_BYTES) throw new Invalid();
      at += SAMPLE_HEADER_BYTES;
      left -= SAMPLE_HEADER_BYTES;
      this.emit(`\n\t${SAMPLE_FORMATS[type] ?? 'Unknown'} (${type}), length ${sampleLength},`);
      if (type === 0 || sampleLength === 0) return;
      if (left < sampleLength) throw new Invalid();
      r.check(at, sampleLength);
      let failed = false;
      switch (type) {
        case FLOW_SAMPLE: failed = this.flowSample(at, left, false); break;
        case COUNTER_SAMPLE: failed = this.counterSample(at, left, false); break;
        case EXPANDED_FLOW_SAMPLE: failed = this.flowSample(at, left, true); break;
        case EXPANDED_COUNTER_SAMPLE: failed = this.counterSample(at, left, true); break;
        default:
          if (this.verbose <= 1) this.unknownData(at, sampleLength, '\n\t    ');
      }
      if (failed) throw new Invalid();
      at += sampleLength;
      left -= sampleLength;
      count--;
    }
  }
}

export function sflowText(bytes: readonly number[], length: number, verbose: number, name: AddressName): string {
  const printer = new Printer(new Reader(bytes), verbose, name);
  try {
    printer.run(length);
    return printer.text();
  } catch (error) {
    if (error instanceof Truncated) return `${printer.text()}${TRUNCATED}`;
    if (error instanceof Invalid) return `${printer.text()}${INVALID}`;
    throw error;
  }
}
