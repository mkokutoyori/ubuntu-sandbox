import { printableByte } from './TcpdumpHex';
import { bitTokens } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const INVALID = ' (invalid)';
const TRUNCATED = ' [|aoe]';
const MAXIMUM_CONFIGURATION_STRING = 1024;

const COMMANDS: Readonly<Record<number, string>> = { 0: 'Issue ATA Command', 1: 'Query Config Information', 2: 'MAC Mask List', 3: 'Reserve/Release' };
const FLAGS: readonly (readonly [number, string])[] = [[0x08, 'Response'], [0x04, 'Error'], [0x02, 'MBZ-1'], [0x01, 'MBZ-0']];
const ERRORS: Readonly<Record<number, string>> = {
  1: 'Unrecognized command code', 2: 'Bad argument parameter', 3: 'Device unavailable', 4: 'Config string present', 5: 'Unsupported version', 6: 'Target is reserved',
};
const ATA_FLAGS: readonly (readonly [number, string])[] = [
  [0x80, 'MBZ-7'], [0x40, 'Ext48'], [0x20, 'MBZ-5'], [0x10, 'Device'], [0x08, 'MBZ-3'], [0x04, 'MBZ-2'], [0x02, 'Async'], [0x01, 'Write'],
];
const CONFIGURATION_COMMANDS: Readonly<Record<number, string>> = {
  0: 'read config string', 1: 'test config string', 2: 'test config string prefix', 3: 'set config string', 4: 'force set config string',
};
const MASK_COMMANDS: Readonly<Record<number, string>> = { 0: 'Read Mac Mask List', 1: 'Edit Mac Mask List' };
const MASK_ERRORS: Readonly<Record<number, string>> = { 1: 'Unspecified Error', 2: 'Bad DCmd directive', 3: 'Mask list full' };
const DIRECTIVES: Readonly<Record<number, string>> = { 0: 'No Directive', 1: 'Add mac address to mask list', 2: 'Delete mac address from mask list' };
const RESERVE_COMMANDS: Readonly<Record<number, string>> = { 0: 'Read reserve list', 1: 'Set reserve list', 2: 'Force set reserve list' };

class Printer {
  out = '';
  private at = 0;
  private left = 0;

  constructor(private readonly bytes: readonly number[], private readonly ether: (mac: string) => string) {}

  private u8(at: number): number {
    if (at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  private u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  private u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  private step(count: number): void {
    this.at += count;
    this.left -= count;
  }

  private check(at: number, size: number): void {
    if (size !== 0 && at + size > this.bytes.length) throw new LongjmpTruncated();
  }

  private invalid(): void {
    this.out += INVALID;
    this.check(this.at, this.left);
  }

  private mac(at: number): string {
    return this.ether([0, 1, 2, 3, 4, 5].map((i) => this.u8(at + i).toString(16).padStart(2, '0')).join(':'));
  }

  private issue(): void {
    if (this.left < 12) return this.invalid();
    this.out += `\n\tAFlags: [${bitTokens(ATA_FLAGS, this.u8(this.at), 'none')}]`;
    this.step(1);
    this.out += `, Err/Feature: ${this.u8(this.at)}`;
    this.step(1);
    this.out += `, Sector Count: ${this.u8(this.at)}`;
    this.step(1);
    this.out += `, Cmd/Status: ${this.u8(this.at)}`;
    this.step(1);
    this.out += `\n\tlba0: ${this.u8(this.at)}`;
    this.step(1);
    for (let i = 1; i <= 5; i++) {
      this.out += `, lba${i}: ${this.u8(this.at)}`;
      this.step(1);
    }
    this.check(this.at, 2);
    this.step(2);
    if (this.left) this.out += `\n\tData: ${this.left} bytes`;
  }

  private query(): void {
    if (this.left < 8) return this.invalid();
    this.out += `\n\tBuffer Count: ${this.u16(this.at)}`;
    this.step(2);
    this.out += `, Firmware Version: ${this.u16(this.at)}`;
    this.step(2);
    this.out += `, Sector Count: ${this.u8(this.at)}`;
    this.step(1);
    const command = this.u8(this.at) & 0x0f;
    this.out += `, AoE: ${(this.u8(this.at) & 0xf0) >> 4}, CCmd: ${CONFIGURATION_COMMANDS[command] ?? 'Unknown (0x02x)'}`;
    this.step(1);
    const length = this.u16(this.at);
    this.step(2);
    if (length > MAXIMUM_CONFIGURATION_STRING || length > this.left) return this.invalid();
    if (length) {
      this.out += `\n\tConfig String (length ${length}): `;
      for (let i = 0; i < length && this.at + i < this.bytes.length; i++) this.out += printableByte(this.bytes[this.at + i]);
    }
  }

  private maskList(): void {
    if (this.left < 4) return this.invalid();
    this.step(1);
    const command = this.u8(this.at);
    this.out += `\n\tMCmd: ${MASK_COMMANDS[command] ?? `Unknown (0x${command.toString(16).padStart(2, '0')})`}`;
    this.step(1);
    const error = this.u8(this.at);
    this.out += `, MError: ${MASK_ERRORS[error] ?? `Unknown (0x${error.toString(16).padStart(2, '0')})`}`;
    this.step(1);
    const count = this.u8(this.at);
    this.step(1);
    this.out += `, Dir Count: ${count}`;
    if (count * 8 > this.left) return this.invalid();
    for (let i = 0; i < count; i++) {
      this.step(1);
      const directive = this.u8(this.at);
      this.out += `\n\t DCmd: ${DIRECTIVES[directive] ?? `Unknown (0x${directive.toString(16).padStart(2, '0')})`}`;
      this.step(1);
      this.out += `, Ethernet Address: ${this.mac(this.at)}`;
      this.step(6);
    }
  }

  private reserve(): void {
    if (this.left < 2 || (this.left - 2) % 6) return this.invalid();
    const command = this.u8(this.at);
    this.out += `\n\tRCmd: ${RESERVE_COMMANDS[command] ?? `Unknown (0x${command.toString(16).padStart(2, '0')})`}`;
    this.step(1);
    const count = this.u8(this.at);
    this.step(1);
    this.out += `, NMacs: ${count}`;
    if (count * 6 !== this.left) return this.invalid();
    for (let i = 0; i < count; i++) {
      this.out += `\n\tEthernet Address ${i}: ${this.mac(this.at)}`;
      this.step(6);
    }
  }

  private version1(verbose: number): void {
    if (this.left < 10) return this.invalid();
    const flags = this.u8(this.at) & 0x0f;
    this.out += `, Flags: [${bitTokens(FLAGS, flags, 'none')}]`;
    this.step(1);
    if (!verbose) return;
    if (flags & 0x04) this.out += `\n\tError: ${ERRORS[this.u8(this.at)] ?? `Invalid (${this.u8(this.at)})`}`;
    this.step(1);
    this.out += `\n\tMajor: 0x${this.u16(this.at).toString(16).padStart(4, '0')}`;
    this.step(2);
    this.out += `, Minor: 0x${this.u8(this.at).toString(16).padStart(2, '0')}`;
    this.step(1);
    const command = this.u8(this.at);
    this.step(1);
    this.out += `, Command: ${COMMANDS[command] ?? `Unknown (0x${command.toString(16).padStart(2, '0')})`}`;
    this.out += `, Tag: 0x${this.u32(this.at).toString(16).padStart(8, '0')}`;
    this.step(4);
    if (command === 0) this.issue();
    else if (command === 1) this.query();
    else if (command === 2) this.maskList();
    else if (command === 3) this.reserve();
  }

  print(length: number, verbose: number): void {
    this.left = length;
    this.out += `AoE length ${length}`;
    if (length < 1) return this.invalid();
    const version = (this.u8(0) & 0xf0) >> 4;
    this.out += `, Ver ${version}`;
    if (version === 1) this.version1(verbose);
  }
}

export function aoeText(bytes: readonly number[], length: number, verbose: number, ether: (mac: string) => string): string {
  const printer = new Printer(bytes, ether);
  try {
    printer.print(length, verbose);
  } catch (error) {
    if (error instanceof Truncated) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}
