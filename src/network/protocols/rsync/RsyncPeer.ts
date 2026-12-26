import { bytesToFileText, concatBytes, fileTextToBytes } from '@/crypto/encoding';
import { ScpByteQueue } from '../ssh/scp/ScpByteQueue';
import type { ScpTransport } from '../ssh/scp/ScpPeer';
import { RERR, RsyncExit } from './RsyncErrors';

const MPLEX_BASE = 7;

export const MSG = { DATA: 0, ERROR_XFER: 1, INFO: 2, ERROR: 3, WARNING: 4, NO_SEND: 102, DELETED: 101, SUCCESS: 100, ERROR_EXIT: 86 } as const;

export type RsyncTransport = Pick<ScpTransport, 'write' | 'eof' | 'close' | 'onData' | 'onEof' | 'onClose'>;

export type MessageHandler = (tag: number, payload: Uint8Array) => void;

export const NDX_DONE = -1;

export class RsyncPeer {
  private readonly raw = new ScpByteQueue();
  private pending = new Uint8Array(0);
  private out: Uint8Array[] = [];
  private multiplexesIn = false;
  private multiplexesOut = false;
  private lastSent = -1;
  private lastReceived = -1;
  onMessage: MessageHandler = () => undefined;
  onSaid: (text: string) => void = () => undefined;
  written = 0;
  read = 0;

  constructor(private readonly transport: RsyncTransport) {
    transport.onData((bytes) => this.raw.push(bytes));
    transport.onEof(() => this.raw.end());
    transport.onClose(() => this.raw.end());
  }

  resetCounts(): void {
    this.written = 0;
    this.read = 0;
  }

  startMultiplexing(): void {
    this.flush();
    this.multiplexesIn = true;
    this.multiplexesOut = true;
  }

  private send(bytes: Uint8Array): void {
    this.written += bytes.length;
    this.transport.write(bytes);
  }

  private frame(tag: number, payload: Uint8Array): void {
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, ((MPLEX_BASE + tag) * 0x1000000) + payload.length, true);
    this.send(concatBytes([header, payload]));
  }

  message(tag: number, text: string): void {
    this.flush();
    this.frame(tag, fileTextToBytes(text));
    if (tag >= MSG.ERROR_XFER && tag <= MSG.WARNING) this.onSaid(text);
  }

  flush(): void {
    if (this.out.length === 0) return;
    const bytes = concatBytes(this.out);
    this.out = [];
    if (!this.multiplexesOut) { this.send(bytes); return; }
    for (let at = 0; at < bytes.length; at += 0x8000) this.frame(MSG.DATA, bytes.subarray(at, at + 0x8000));
  }

  bytes(payload: Uint8Array): void {
    this.out.push(payload);
  }

  line(text: string): void {
    this.bytes(fileTextToBytes(`${text}\n`));
    this.flush();
  }

  byte(value: number): void {
    this.bytes(Uint8Array.of(value & 0xff));
  }

  short(value: number): void {
    this.bytes(Uint8Array.of(value & 0xff, (value >> 8) & 0xff));
  }

  int(value: number): void {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setInt32(0, value | 0, true);
    this.bytes(bytes);
  }

  number(value: number, minimum = 1): void {
    const digits: number[] = [];
    for (let left = value; left > 0 || digits.length < minimum; left = Math.floor(left / 256)) digits.push(left % 256);
    const extra = digits.length - minimum;
    const room = 7 - extra;
    const top = digits[digits.length - 1];
    if (top < 2 ** room) this.bytes(Uint8Array.of((0xff << (8 - extra)) & 0xff | top, ...digits.slice(0, -1)));
    else this.bytes(Uint8Array.of((0xff << (7 - extra)) & 0xff, ...digits));
  }

  text(value: string): void {
    const bytes = fileTextToBytes(value);
    this.number(bytes.length);
    this.bytes(bytes);
  }

  index(ndx: number): void {
    if (ndx === NDX_DONE) { this.byte(0); return; }
    const difference = ndx - this.lastSent;
    this.lastSent = ndx;
    if (difference > 0 && difference < 0xfe) this.byte(difference);
    else {
      this.byte(0xfe);
      this.int(ndx);
    }
  }

  async readRawLine(): Promise<string | null> {
    const line = await this.raw.line();
    if (line === null) return null;
    this.read += line.length;
    return bytesToFileText(line).replace(/\r?\n$/, '');
  }

  async readTerminated(): Promise<string | null> {
    const collected: number[] = [];
    for (;;) {
      const byte = await this.take(1);
      if (byte[0] === 0) return bytesToFileText(Uint8Array.from(collected));
      collected.push(byte[0]);
    }
  }

  private async takeRaw(count: number): Promise<Uint8Array> {
    const bytes = await this.raw.take(count);
    if (bytes === null) throw new RsyncExit(RERR.STREAMIO, 'io.c(228)', [`rsync: connection unexpectedly closed (${this.read} bytes received so far) [%ROLE%]`]);
    this.read += bytes.length;
    return bytes;
  }

  async take(count: number): Promise<Uint8Array> {
    if (!this.multiplexesIn) return this.takeRaw(count);
    while (this.pending.length < count) {
      const header = await this.takeRaw(4);
      const word = new DataView(header.buffer, header.byteOffset, 4).getUint32(0, true);
      const payload = await this.takeRaw(word % 0x1000000);
      const tag = Math.floor(word / 0x1000000) - MPLEX_BASE;
      if (tag === MSG.DATA) this.pending = concatBytes([this.pending, payload]);
      else this.onMessage(tag, payload);
    }
    const taken = this.pending.slice(0, count);
    this.pending = this.pending.slice(count);
    return taken;
  }

  async readByte(): Promise<number> {
    return (await this.take(1))[0];
  }

  async readShort(): Promise<number> {
    const [low, high] = await this.take(2);
    return low | (high << 8);
  }

  async readInt(): Promise<number> {
    const bytes = await this.take(4);
    return new DataView(bytes.buffer, bytes.byteOffset, 4).getInt32(0, true);
  }

  async readNumber(minimum = 1): Promise<number> {
    const first = await this.readByte();
    let extra = 0;
    while (extra < 7 && (first & (0x80 >> extra)) !== 0) extra++;
    const rest = await this.take(minimum - 1 + extra);
    const top = first & (0xff >> (extra + 1));
    let value = extra < 7 ? top : 0;
    for (let at = rest.length - 1; at >= 0; at--) value = value * 256 + rest[at];
    return value;
  }

  async readText(): Promise<string> {
    return bytesToFileText(await this.take(await this.readNumber()));
  }

  async readIndex(): Promise<number> {
    const first = await this.readByte();
    if (first === 0) return NDX_DONE;
    this.lastReceived = first === 0xfe ? await this.readInt() : this.lastReceived + first;
    return this.lastReceived;
  }

  async drain(): Promise<void> {
    try {
      for (;;) await this.take(1);
    } catch (error) {
      if (!(error instanceof RsyncExit)) throw error;
    }
  }

  end(): void {
    this.flush();
    this.transport.eof();
  }

  close(): void {
    this.flush();
    this.transport.eof();
    this.transport.close();
  }
}
