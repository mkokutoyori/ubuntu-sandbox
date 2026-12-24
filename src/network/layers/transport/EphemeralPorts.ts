import { sipHash24 } from '@/crypto/mac/sipHash';
import { systemRandom, type RandomSource } from '@/crypto/random';
import { IPAddress, IPv6Address } from '@/network/core/types';

const RANDOM_ATTEMPTS = 256;
const TABLE_PERTURB_SIZE = 1 << 16;
const PORT_SHUFFLE_PERIOD_MS = 10_000;
const NET_SECRET_BYTES = 16;

export const NO_EPHEMERAL_PORT = -1;

export const EPHEMERAL_EXHAUSTED = 'EADDRINUSE: No ephemeral ports available';

export function allocateEphemeralPort(
  min: number, max: number, isTaken: (port: number) => boolean,
): number {
  const range = max - min + 1;
  for (let attempt = 0; attempt < RANDOM_ATTEMPTS; attempt++) {
    const port = min + Math.floor(Math.random() * range);
    if (!isTaken(port)) return port;
  }
  for (let port = min; port <= max; port++) {
    if (!isTaken(port)) return port;
  }
  throw new Error(EPHEMERAL_EXHAUSTED);
}

export interface EphemeralRange {
  readonly min: number;
  readonly max: number;
}

export interface ConnectDestination {
  readonly localIp: string;
  readonly remoteIp: string;
  readonly remotePort: number;
}

export interface TcpPortOccupancy {
  heldForBind(port: number): boolean;
  heldForConnect(port: number): boolean;
}

export interface TcpPortSelection {
  rangeChanged(range: EphemeralRange): void;
  forConnect(range: EphemeralRange, destination: ConnectDestination, nowMs: number, occupancy: TcpPortOccupancy): number;
  forBind(range: EphemeralRange, occupancy: TcpPortOccupancy, reuseAddress: boolean): number;
}

export class SequentialPortSelection implements TcpPortSelection {
  private cursor: number;

  constructor(range: EphemeralRange) {
    this.cursor = range.min;
  }

  rangeChanged(range: EphemeralRange): void {
    this.cursor = range.min;
  }

  forConnect(range: EphemeralRange, _destination: ConnectDestination, _nowMs: number, occupancy: TcpPortOccupancy): number {
    return this.next(range, occupancy);
  }

  forBind(range: EphemeralRange, occupancy: TcpPortOccupancy, _reuseAddress: boolean): number {
    return this.next(range, occupancy);
  }

  private next(range: EphemeralRange, occupancy: TcpPortOccupancy): number {
    const size = range.max - range.min + 1;
    const start = this.cursor < range.min || this.cursor > range.max ? range.min : this.cursor;
    for (let step = 0; step < size; step++) {
      const port = range.min + ((start - range.min + step) % size);
      if (occupancy.heldForBind(port)) continue;
      this.cursor = port + 1 > range.max ? range.min : port + 1;
      return port;
    }
    return NO_EPHEMERAL_PORT;
  }
}

interface ScanHit {
  readonly port: number;
  readonly scanned: number;
}

function evenSpan(span: number): number {
  return span > 1 ? span & ~1 : span;
}

function scanParity(
  low: number, high: number, remaining: number, offset: number, held: (port: number) => boolean,
): ScanHit | null {
  let port = low + offset;
  for (let scanned = 0; scanned < remaining; scanned += 2, port += 2) {
    if (port >= high) port -= remaining;
    if (!held(port)) return { port, scanned };
  }
  return null;
}

function bindScanSpans(range: EphemeralRange, reuseAddress: boolean): Array<[number, number]> {
  const low = range.min;
  const high = range.max + 1;
  if (!reuseAddress || high - low < 4) return [[low, high]];
  const half = low + (((high - low) >> 2) << 1);
  return [[low, half], [half, high]];
}

function addressBytes(address: string): number[] {
  const v4 = IPAddress.tryParse(address);
  if (v4 !== null) return v4.getOctets();
  const v6 = new IPv6Address(address);
  return v6.getHextets().flatMap((hextet) => [hextet >>> 8, hextet & 0xff]);
}

function littleEndian32(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
}

function portOffsetInput(destination: ConnectDestination, timeseed: number): Uint8Array {
  const source = addressBytes(destination.localIp);
  const target = addressBytes(destination.remoteIp);
  const networkOrderPort = [(destination.remotePort >>> 8) & 0xff, destination.remotePort & 0xff];
  if (source.length === 4 && target.length === 4) {
    return Uint8Array.from([...source, ...target, ...networkOrderPort, 0, 0, ...littleEndian32(timeseed)]);
  }
  return Uint8Array.from([...source, ...target, ...littleEndian32(timeseed), ...networkOrderPort]);
}

export class LinuxPortSelection implements TcpPortSelection {
  private readonly netSecret: Uint8Array;
  private readonly tablePerturb = new Map<number, number>();

  constructor(private readonly random: RandomSource = systemRandom) {
    this.netSecret = random(NET_SECRET_BYTES);
  }

  rangeChanged(): void {}

  forConnect(range: EphemeralRange, destination: ConnectDestination, nowMs: number, occupancy: TcpPortOccupancy): number {
    const digest = sipHash24(
      portOffsetInput(destination, Math.floor(nowMs / PORT_SHUFFLE_PERIOD_MS) >>> 0), this.netSecret);
    const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
    const index = view.getUint32(0, true) & (TABLE_PERTURB_SIZE - 1);
    const low = range.min;
    const high = range.max + 1;
    const remaining = evenSpan(high - low);
    const offset = (((this.perturbation(index) + view.getUint32(4, true)) >>> 0) % remaining) & ~1;
    const parities = remaining > 1 ? [offset, offset + 1] : [offset];
    for (const parityOffset of parities) {
      const hit = scanParity(low, high, remaining, parityOffset, (port) => occupancy.heldForConnect(port));
      if (hit === null) continue;
      const advance = Math.max(hit.scanned, (this.randomU32() & 7) * 2);
      this.tablePerturb.set(index, (this.perturbation(index) + advance + 2) >>> 0);
      return hit.port;
    }
    return NO_EPHEMERAL_PORT;
  }

  forBind(range: EphemeralRange, occupancy: TcpPortOccupancy, reuseAddress: boolean): number {
    for (const [low, high] of bindScanSpans(range, reuseAddress)) {
      const remaining = evenSpan(high - low);
      const offset = (this.randomU32() % remaining) | 1;
      for (const parityOffset of [offset, offset - 1]) {
        const hit = scanParity(low, high, remaining, parityOffset, (port) => occupancy.heldForBind(port));
        if (hit !== null) return hit.port;
      }
    }
    return NO_EPHEMERAL_PORT;
  }

  private perturbation(index: number): number {
    const known = this.tablePerturb.get(index);
    if (known !== undefined) return known;
    const drawn = this.randomU32();
    this.tablePerturb.set(index, drawn);
    return drawn;
  }

  private randomU32(): number {
    const bytes = this.random(4);
    return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  }
}
