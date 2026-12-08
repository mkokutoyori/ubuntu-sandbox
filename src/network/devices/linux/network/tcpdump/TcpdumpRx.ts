import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated } from './TcpdumpTruncated';
import * as T from './TcpdumpRxTables';

const RX_HEADER_BYTES = 28;
const ACK_PACKET_BYTES = 18;
const FS_PORT = 7000;
const CB_PORT = 7001;
const PROT_PORT = 7002;
const VLDB_PORT = 7003;
const KAUTH_PORT = 7004;
const VOL_PORT = 7005;
const BOS_PORT = 7007;
export const RX_PORT_LOW = 7000;
export const RX_PORT_HIGH = 7009;

const AFS_OPAQUE_MAX = 1024;
const AFS_NAME_MAX = 256;
const PR_NAME_MAX = 64;
const VL_NAME_MAX = 65;
const KA_NAME_MAX = 64;
const BOS_NAME_MAX = 256;
const USER_NAME_MAX = 1024;
const CACHE_SIZE = 64;

const TYPE_DATA = 1;
const TYPE_ACK = 2;
const TYPE_ABORT = 4;
const CLIENT_INITIATED = 1;
const ACK_TYPE_NACK = 0;
const ACK_TYPE_ACK = 1;
const VOTE_LOW = 10000;
const VOTE_HIGH = 10007;
const DISK_LOW = 20000;
const DISK_HIGH = 20013;

const FLAGS: readonly (readonly [number, number, string])[] = [
  [1, 0, 'client-init'], [2, 0, 'req-ack'], [4, 0, 'last-pckt'], [8, 0, 'more-pckts'], [16, 0, 'free-pckt'], [32, 2, 'slow-start'], [32, 1, 'jumbogram'],
];
const VOLUME_TYPES = ['read-write', 'read-only', 'backup'];

interface CacheEntry {
  callNumber: number;
  client: number;
  server: number;
  port: number;
  serviceId: number;
  opcode: number;
}

export class RxCache {
  private readonly entries: CacheEntry[] = Array.from({ length: CACHE_SIZE }, () => ({ callNumber: 0, client: 0, server: 0, port: 0, serviceId: 0, opcode: 0 }));
  private next = 0;
  private hint = 0;

  insert(entry: CacheEntry): void {
    this.entries[this.next] = entry;
    this.next = (this.next + 1) % CACHE_SIZE;
  }

  find(callNumber: number, client: number, server: number, serviceId: number, port: number): number | null {
    let i = this.hint;
    do {
      const entry = this.entries[i];
      if (entry.callNumber === callNumber && entry.client === client && entry.server === server && entry.serviceId === serviceId && entry.port === port) {
        this.hint = i;
        return entry.opcode;
      }
      i = (i + 1) % CACHE_SIZE;
    } while (i !== this.hint);
    return null;
  }
}

export interface RxContext {
  readonly verbose: number;
  readonly source: number;
  readonly destination: number;
  readonly cache: RxCache;
  readonly intoa: (address: number) => string;
}

class Hard extends LongjmpTruncated {}
class Soft extends Error {}

function tok(table: ReadonlyMap<number, string>, value: number, fallback: (value: number) => string): string {
  return table.get(value >>> 0) ?? fallback(value);
}

const opNumber = (value: number): string => `op#${value >>> 0}`;

function hex(value: number, width = 1): string {
  return (value >>> 0).toString(16).padStart(width, '0');
}

function dateText(seconds: number): string {
  const date = new Date(seconds * 1000);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

class Printer {
  out = '';
  bp = 0;

  constructor(readonly bytes: readonly number[], readonly length: number, readonly context: RxContext) {}

  u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Hard();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  s32(at: number): number {
    return this.u32(at) | 0;
  }

  u64(at: number): bigint {
    return (BigInt(this.u32(at)) << 32n) | BigInt(this.u32(at + 4));
  }

  emit(text: string): void {
    this.out += text;
  }

  check(count: number): void {
    if (this.bp + count > this.bytes.length) throw new Soft();
  }

  fid(): void {
    this.check(12);
    const a = this.u32(this.bp);
    const b = this.u32(this.bp + 4);
    const c = this.u32(this.bp + 8);
    this.bp += 12;
    this.emit(` fid ${a}/${b}/${c}`);
  }

  str(maximum: number): void {
    const count = this.u32(this.bp);
    if (count > maximum) throw new Soft();
    this.bp += 4;
    this.emit(' "');
    let remaining = count;
    let at = this.bp;
    while (remaining > 0 && at < this.bytes.length) {
      remaining--;
      this.emit(printableByte(this.bytes[at]));
      at++;
    }
    if (remaining !== 0) throw new Soft();
    this.emit('"');
    this.bp += Math.floor((count + 3) / 4) * 4;
  }

  int(): void {
    const value = this.s32(this.bp);
    this.bp += 4;
    this.emit(` ${value}`);
  }

  uint(): void {
    const value = this.u32(this.bp);
    this.bp += 4;
    this.emit(` ${value}`);
  }

  uint64(): void {
    const value = this.u64(this.bp);
    this.bp += 8;
    this.emit(` ${value}`);
  }

  date(): void {
    const value = this.s32(this.bp);
    this.bp += 4;
    this.emit(` ${dateText(value)}`);
  }

  storeAttributes(): void {
    this.check(24);
    const mask = this.u32(this.bp);
    this.bp += 4;
    if (mask) this.emit(' StoreStatus');
    if (mask & 1) {
      this.emit(' date');
      this.date();
    } else {
      this.bp += 4;
    }
    let value = this.u32(this.bp);
    this.bp += 4;
    if (mask & 2) this.emit(` owner ${value}`);
    value = this.u32(this.bp);
    this.bp += 4;
    if (mask & 4) this.emit(` group ${value}`);
    value = this.u32(this.bp);
    this.bp += 4;
    if (mask & 8) this.emit(` mode ${(value & 0o7777).toString(8)}`);
    value = this.u32(this.bp);
    this.bp += 4;
    if (mask & 16) this.emit(` segsize ${value}`);
    if (mask & 1024) this.emit(' fsync');
  }

  ubikVersion(): void {
    this.check(8);
    const epoch = this.u32(this.bp);
    const counter = this.u32(this.bp + 4);
    this.bp += 8;
    this.emit(` ${epoch}.${counter}`);
  }

  uuid(): void {
    this.check(44);
    this.emit(` ${hex(this.u32(this.bp), 8)}`);
    this.bp += 4;
    this.emit(hex(this.u32(this.bp), 4));
    this.bp += 4;
    this.emit(hex(this.u32(this.bp), 4));
    this.bp += 4;
    for (let i = 0; i < 8; i++) {
      this.emit(hex(this.u32(this.bp) & 0xff, 2));
      this.bp += 4;
    }
  }

  vector(maximum: number): void {
    this.check(maximum * 4);
    let text = '';
    let ended = false;
    for (let k = 0; k < maximum; k++) {
      const byte = this.u32(this.bp) & 0xff;
      this.bp += 4;
      if (byte === 0) ended = true;
      if (!ended) text += printableByte(byte);
    }
    this.emit(` "${text}"`);
  }

  destinationServer(): void {
    this.check(12);
    const a = this.u32(this.bp);
    const b = this.u32(this.bp + 4);
    const c = this.u32(this.bp + 8);
    this.bp += 12;
    this.emit(` server ${a}:${b}:${c}`);
  }

  acl(text: string): void {
    const scanner = new Scanner(text);
    const positive = scanner.integer();
    const negative = positive === null ? null : scanner.integer();
    if (positive === null || negative === null) return;
    scanner.space();
    for (const [count, sign] of [[positive, '+'], [negative, '-']] as const) {
      for (let i = 0; i < count; i++) {
        const user = scanner.word(USER_NAME_MAX);
        const acl = user === null ? null : scanner.integer();
        if (user === null || acl === null) return;
        scanner.space();
        let letters = '';
        for (const [bit, letter] of [[1, 'r'], [8, 'l'], [4, 'i'], [16, 'd'], [2, 'w'], [32, 'k'], [64, 'a']] as const) if (acl & bit) letters += letter;
        this.emit(` ${sign}{`);
        for (const c of user) this.emit(c.charCodeAt(0) === 0 ? '' : printableByte(c.charCodeAt(0)));
        this.emit(` ${letters}}`);
      }
    }
  }

  readAclText(): string {
    let count = this.u32(this.bp);
    this.bp += 4;
    this.check(count);
    count = Math.min(AFS_OPAQUE_MAX, count);
    let text = '';
    for (let i = 0; i < count; i++) {
      const byte = this.bytes[this.bp + i];
      if (byte === 0) break;
      text += String.fromCharCode(byte);
    }
    return text;
  }
}

class Scanner {
  private at = 0;

  constructor(private readonly text: string) {}

  space(): void {
    while (this.at < this.text.length && /\s/.test(this.text[this.at])) this.at++;
  }

  integer(): number | null {
    this.space();
    const match = /^[+-]?\d+/.exec(this.text.slice(this.at));
    if (match === null) return null;
    this.at += match[0].length;
    return Number(match[0]) | 0;
  }

  word(maximum: number): string | null {
    this.space();
    let end = this.at;
    while (end < this.text.length && end - this.at < maximum && !/\s/.test(this.text[end])) end++;
    if (end === this.at) return null;
    const word = this.text.slice(this.at, end);
    this.at = end;
    return word;
  }
}

type Body = (p: Printer) => void;

function guarded(p: Printer, marker: string, body: Body): void {
  try {
    body(p);
  } catch (error) {
    if (error instanceof Soft) p.emit(` [|${marker}]`);
    else throw error;
  }
}

function isUbik(opcode: number): boolean {
  return (opcode >= VOTE_LOW && opcode <= VOTE_HIGH) || (opcode >= DISK_LOW && opcode <= DISK_HIGH);
}

function fsCall(p: Printer, length: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'fs', () => {
    const operation = p.u32(p.bp + RX_HEADER_BYTES);
    p.emit(` fs call ${tok(T.fsReq, operation, opNumber)}`);
    p.bp += RX_HEADER_BYTES + 4;
    switch (operation) {
      case 130:
        p.fid(); p.emit(' offset'); p.uint(); p.emit(' length'); p.uint();
        break;
      case 131: case 132: case 143: case 144: case 145: case 156: case 157: case 158:
        p.fid();
        break;
      case 135:
        p.fid(); p.storeAttributes();
        break;
      case 133:
        p.fid(); p.storeAttributes(); p.emit(' offset'); p.uint(); p.emit(' length'); p.uint(); p.emit(' flen'); p.uint();
        break;
      case 134:
        p.fid();
        p.acl(p.readAclText());
        break;
      case 137: case 141:
        p.fid(); p.str(AFS_NAME_MAX); p.storeAttributes();
        break;
      case 136: case 142:
        p.fid(); p.str(AFS_NAME_MAX);
        break;
      case 138:
        p.emit(' old'); p.fid(); p.str(AFS_NAME_MAX); p.emit(' new'); p.fid(); p.str(AFS_NAME_MAX);
        break;
      case 139:
        p.fid(); p.str(AFS_NAME_MAX); p.emit(' link to'); p.str(AFS_NAME_MAX);
        break;
      case 140:
        p.fid(); p.str(AFS_NAME_MAX); p.emit(' link to'); p.fid();
        break;
      case 148:
        p.str(AFS_NAME_MAX);
        break;
      case 149: case 150:
        p.emit(' volid'); p.uint();
        break;
      case 154:
        p.emit(' volname'); p.str(AFS_NAME_MAX);
        break;
      case 155: case 65536: {
        const count = p.u32(p.bp);
        p.bp += 4;
        for (let i = 0; i < count; i++) {
          p.fid();
          if (i !== count - 1) p.emit(',');
        }
        if (count === 0) p.emit(' <none!>');
        break;
      }
      case 65537:
        p.fid(); p.emit(' offset'); p.uint64(); p.emit(' length'); p.uint64();
        break;
      case 65538:
        p.fid(); p.storeAttributes(); p.emit(' offset'); p.uint64(); p.emit(' length'); p.uint64(); p.emit(' flen'); p.uint64();
        break;
      case 65541:
        p.emit(' addr'); p.uint();
        break;
      default:
    }
  });
}

function fsReply(p: Printer, length: number, opcode: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'fs', () => {
    p.emit(` fs reply ${tok(T.fsReq, opcode, opNumber)}`);
    const type = p.u8(20);
    p.bp += RX_HEADER_BYTES;
    if (type === TYPE_DATA) {
      switch (opcode) {
        case 131:
          p.acl(p.readAclText());
          break;
        case 137: case 141:
          p.emit(' new'); p.fid();
          break;
        case 151:
          p.emit(' root volume'); p.str(AFS_NAME_MAX);
          break;
        case 153:
          p.date();
          break;
        default:
      }
    } else if (type === TYPE_ABORT) {
      const code = p.s32(p.bp);
      p.bp += 4;
      p.emit(` error ${tok(T.afsFsErrors, code, (v) => `#${v | 0}`)}`);
    } else {
      p.emit(` strange fs reply of type ${type}`);
    }
  });
}

function cbCall(p: Printer, length: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'cb', () => {
    const operation = p.u32(p.bp + RX_HEADER_BYTES);
    p.emit(` cb call ${tok(T.cbReq, operation, opNumber)}`);
    p.bp += RX_HEADER_BYTES + 4;
    if (operation === 204) {
      let count = p.u32(p.bp);
      p.bp += 4;
      for (let i = 0; i < count; i++) {
        p.fid();
        if (i !== count - 1) p.emit(',');
      }
      if (count === 0) p.emit(' <none!>');
      count = p.u32(p.bp);
      p.bp += 4;
      if (count !== 0) p.emit(';');
      for (let i = 0; i < count; i++) {
        p.emit(' ver'); p.int(); p.emit(' expires'); p.date();
        p.u32(p.bp);
        p.bp += 4;
      }
    } else if (operation === 214) {
      p.emit(' afsuuid'); p.uuid();
    }
  });
}

function cbReply(p: Printer, length: number, opcode: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'cb', () => {
    p.emit(` cb reply ${tok(T.cbReq, opcode, opNumber)}`);
    const type = p.u8(20);
    p.bp += RX_HEADER_BYTES;
    if (type === TYPE_DATA) {
      if (opcode === 213) p.uuid();
    } else {
      p.emit(' errcode'); p.int();
    }
  });
}

function protCall(p: Printer, length: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'pt', () => {
    const operation = p.u32(p.bp + RX_HEADER_BYTES);
    p.emit(' pt');
    if (isUbik(operation)) {
      ubikCall(p);
      return;
    }
    p.emit(` call ${tok(T.ptReq, operation, opNumber)}`);
    p.bp += RX_HEADER_BYTES + 4;
    switch (operation) {
      case 500:
        p.str(PR_NAME_MAX); p.emit(' id'); p.int(); p.emit(' oldid'); p.int();
        break;
      case 501: case 506: case 508: case 512: case 514: case 517: case 518: case 519: case 530:
        p.emit(' id'); p.int();
        break;
      case 502:
        p.emit(' pos'); p.int();
        break;
      case 503: case 507: case 515:
        p.emit(' uid'); p.int(); p.emit(' gid'); p.int();
        break;
      case 504: {
        const count = p.u32(p.bp);
        p.bp += 4;
        for (let i = 0; i < count; i++) p.vector(PR_NAME_MAX);
        if (count === 0) p.emit(' <none!>');
        break;
      }
      case 505: {
        p.emit(' ids:');
        const count = p.u32(p.bp);
        p.bp += 4;
        let j = 0;
        for (; j < count; j++) p.int();
        if (j === 0) p.emit(' <none!>');
        break;
      }
      case 509:
        p.str(PR_NAME_MAX); p.emit(' flag'); p.int(); p.emit(' oid'); p.int();
        break;
      case 511:
        p.emit(' id'); p.int(); p.emit(' gflag'); p.int();
        break;
      case 513:
        p.emit(' id'); p.int(); p.str(PR_NAME_MAX); p.emit(' oldid'); p.int(); p.emit(' newid'); p.int();
        break;
      case 520:
        p.emit(' id'); p.int(); p.str(PR_NAME_MAX);
        break;
      default:
    }
  });
}

function protReply(p: Printer, length: number, opcode: number): void {
  if (length < RX_HEADER_BYTES) return;
  guarded(p, 'pt', () => {
    p.emit(' pt');
    if (isUbik(opcode)) {
      ubikReply(p, length, opcode);
      return;
    }
    p.emit(` reply ${tok(T.ptReq, opcode, opNumber)}`);
    const type = p.u8(20);
    p.bp += RX_HEADER_BYTES;
    if (type === TYPE_DATA) {
      switch (opcode) {
        case 504: {
          p.emit(' ids:');
          const count = p.u32(p.bp);
          p.bp += 4;
          let j = 0;
          for (; j < count; j++) p.int();
          if (j === 0) p.emit(' <none!>');
          break;
        }
        case 505: {
          const count = p.u32(p.bp);
          p.bp += 4;
          for (let i = 0; i < count; i++) p.vector(PR_NAME_MAX);
          if (count === 0) p.emit(' <none!>');
          break;
        }
        case 508: case 514: case 517: case 518: case 519: {
          const count = p.u32(p.bp);
          p.bp += 4;
          for (let i = 0; i < count; i++) p.int();
          if (count === 0) p.emit(' <none!>');
          break;
        }
        case 510:
          p.emit(' maxuid'); p.int(); p.emit(' maxgid'); p.int();
          break;
        default:
      }
    } else {
      p.emit(' errcode'); p.int();
    }
  });
}

function volumeType(p: Printer): void {
  const index = p.u32(p.bp);
  p.bp += 4;
  if (index <= 2) p.emit(` type ${VOLUME_TYPES[index]}`);
}

function vldbCall(p: Printer, length: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'vldb', () => {
    const operation = p.u32(p.bp + RX_HEADER_BYTES);
    p.emit(' vldb');
    if (isUbik(operation)) {
      ubikCall(p);
      return;
    }
    p.emit(` call ${tok(T.vldbReq, operation, opNumber)}`);
    p.bp += RX_HEADER_BYTES + 4;
    switch (operation) {
      case 501: case 517:
        p.vector(VL_NAME_MAX);
        break;
      case 502: case 503: case 507: case 508: case 509: case 518:
        p.emit(' volid'); p.int(); volumeType(p);
        break;
      case 504: case 519: case 524: case 527:
        p.str(VL_NAME_MAX);
        break;
      case 505:
        p.emit(' bump'); p.int();
        break;
      case 506: case 520:
        p.emit(' volid'); p.int(); volumeType(p); p.vector(VL_NAME_MAX);
        break;
      case 510: case 521:
        p.emit(' index'); p.int();
        break;
      default:
    }
  });
}

function volumeTail(p: Printer, slots: number, nservers: number, withIpv4: boolean, withUuid: boolean): void {
  p.emit(' servers');
  for (let i = 0; i < slots; i++) {
    if (withUuid) {
      if (i < nservers) {
        p.emit(' afsuuid');
        p.uuid();
      } else {
        p.check(44);
        p.bp += 44;
      }
    } else {
      p.check(4);
      if (i < nservers && withIpv4) p.emit(` ${p.context.intoa(p.u32(p.bp))}`);
      p.bp += 4;
    }
  }
  if (withUuid) {
    p.check(4 * 13);
    p.bp += 4 * 13;
  }
  p.emit(' partitions');
  for (let i = 0; i < slots; i++) {
    const j = p.u32(p.bp);
    if (i < nservers && j <= 26) p.emit(` ${String.fromCharCode(0x61 + j)}`);
    else if (i < nservers) p.emit(` ${j}`);
    p.bp += 4;
  }
  p.check(slots * 4);
  p.bp += slots * 4;
  p.emit(' rwvol'); p.uint(); p.emit(' rovol'); p.uint(); p.emit(' backup'); p.uint();
}

function vldbReply(p: Printer, length: number, opcode: number): void {
  if (length < RX_HEADER_BYTES) return;
  guarded(p, 'vldb', () => {
    p.emit(' vldb');
    if (isUbik(opcode)) {
      ubikReply(p, length, opcode);
      return;
    }
    p.emit(` reply ${tok(T.vldbReq, opcode, opNumber)}`);
    const type = p.u8(20);
    p.bp += RX_HEADER_BYTES;
    if (type !== TYPE_DATA) {
      p.emit(' errcode'); p.int();
      return;
    }
    switch (opcode) {
      case 510:
        p.emit(' count'); p.int(); p.emit(' nextindex'); p.int();
        entryEight(p);
        break;
      case 503: case 504:
        entryEight(p);
        break;
      case 505:
        p.emit(' newvol'); p.uint();
        break;
      case 521: case 529:
        p.emit(' count'); p.int(); p.emit(' nextindex'); p.int();
        entryThirteen(p);
        break;
      case 518: case 519:
        entryThirteen(p);
        break;
      case 526: case 527:
        p.vector(VL_NAME_MAX);
        p.emit(' numservers');
        {
          const servers = p.u32(p.bp);
          p.bp += 4;
          p.emit(` ${servers}`);
          volumeTail(p, 13, servers, false, true);
        }
        break;
      default:
    }
  });
}

function entryEight(p: Printer): void {
  p.vector(VL_NAME_MAX);
  p.check(4);
  p.bp += 4;
  p.emit(' numservers');
  const servers = p.u32(p.bp);
  p.bp += 4;
  p.emit(` ${servers}`);
  volumeTail(p, 8, servers, true, false);
}

function entryThirteen(p: Printer): void {
  p.vector(VL_NAME_MAX);
  p.emit(' numservers');
  const servers = p.u32(p.bp);
  p.bp += 4;
  p.emit(` ${servers}`);
  volumeTail(p, 13, servers, true, false);
}

function kauthCall(p: Printer, length: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'kauth', () => {
    const operation = p.u32(p.bp + RX_HEADER_BYTES);
    p.emit(' kauth');
    if (isUbik(operation)) {
      ubikCall(p);
      return;
    }
    p.emit(` call ${tok(T.kauthReq, operation, opNumber)}`);
    p.bp += RX_HEADER_BYTES + 4;
    switch (operation) {
      case 1: case 21: case 22: case 2: case 5: case 6: case 7: case 8: case 14: case 15:
        p.emit(' principal'); p.str(KA_NAME_MAX); p.str(KA_NAME_MAX);
        break;
      case 3: case 23: {
        p.emit(' kvno'); p.int(); p.emit(' domain'); p.str(KA_NAME_MAX);
        const count = p.u32(p.bp);
        p.bp += 4;
        p.check(count);
        p.bp += count;
        p.emit(' principal'); p.str(KA_NAME_MAX); p.str(KA_NAME_MAX);
        break;
      }
      case 4:
        p.emit(' principal'); p.str(KA_NAME_MAX); p.str(KA_NAME_MAX); p.emit(' kvno'); p.int();
        break;
      case 12:
        p.emit(' name'); p.str(KA_NAME_MAX);
        break;
      default:
    }
  });
}

function kauthReply(p: Printer, length: number, opcode: number): void {
  if (length <= RX_HEADER_BYTES) return;
  p.emit(' kauth');
  if (isUbik(opcode)) {
    guarded(p, 'ubik', () => ubikReply(p, length, opcode));
    return;
  }
  p.emit(` reply ${tok(T.kauthReq, opcode, opNumber)}`);
  const type = p.u8(20);
  p.bp += RX_HEADER_BYTES;
  if (type !== TYPE_DATA) {
    p.emit(' errcode');
    p.int();
  }
}

function volCall(p: Printer, length: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'vol', () => {
    const operation = p.u32(p.bp + RX_HEADER_BYTES);
    p.emit(` vol call ${tok(T.volReq, operation, opNumber)}`);
    p.bp += RX_HEADER_BYTES + 4;
    switch (operation) {
      case 100:
        p.emit(' partition'); p.uint(); p.emit(' name'); p.str(AFS_NAME_MAX); p.emit(' type'); p.uint(); p.emit(' parent'); p.uint();
        break;
      case 101: case 107: case 104:
        p.emit(' trans'); p.uint();
        break;
      case 102:
        p.emit(' totrans'); p.uint(); p.emit(' flags'); p.uint();
        break;
      case 103:
        p.emit(' fromtrans'); p.uint(); p.emit(' fromdate'); p.date(); p.destinationServer(); p.emit(' desttrans'); p.int();
        break;
      case 105:
        p.emit(' trans'); p.uint(); p.emit(' purgevol'); p.uint(); p.emit(' newtype'); p.uint(); p.emit(' newname'); p.str(AFS_NAME_MAX);
        break;
      case 106:
        p.emit(' trans'); p.uint(); p.emit(' flags'); p.uint();
        break;
      case 108:
        p.emit(' vol'); p.uint(); p.emit(' partition'); p.uint(); p.emit(' flags'); p.uint();
        break;
      case 109: case 655537:
        p.emit(' fromtrans'); p.uint(); p.emit(' fromdate'); p.date();
        break;
      case 110:
        p.emit(' index'); p.uint();
        break;
      case 111:
        p.emit(' tid'); p.uint(); p.emit(' newsite'); p.uint();
        break;
      case 112: case 113:
        p.emit(' tid');
        break;
      case 114:
        p.emit(' name'); p.str(AFS_NAME_MAX); p.emit(' type'); p.uint(); p.emit(' pid'); p.uint(); p.emit(' cloneid'); p.uint();
        break;
      case 116:
        p.emit(' partition'); p.uint(); p.emit(' flags'); p.uint();
        break;
      case 117:
        p.emit(' tid'); p.uint(); p.emit(' name'); p.str(AFS_NAME_MAX); p.emit(' type'); p.uint(); p.emit(' pid'); p.uint(); p.emit(' clone'); p.uint(); p.emit(' backup'); p.uint();
        break;
      case 119:
        p.emit(' name'); p.str(AFS_NAME_MAX);
        break;
      case 120:
        p.emit(' tid'); p.uint();
        break;
      case 121: case 122: case 124: case 125: case 65536:
        p.emit(' partid'); p.uint(); p.emit(' volid'); p.uint();
        break;
      case 123:
        p.emit(' tid'); p.uint(); p.emit(' date'); p.date();
        break;
      case 126:
        p.emit(' tid'); p.uint();
        break;
      case 128: {
        p.emit(' fromtrans'); p.uint(); p.emit(' fromdate'); p.date();
        const count = p.u32(p.bp);
        p.bp += 4;
        for (let i = 0; i < count; i++) {
          p.destinationServer();
          if (i !== count - 1) p.emit(',');
        }
        if (count === 0) p.emit(' <none!>');
        break;
      }
      case 65538:
        p.emit(' fromtrans'); p.uint(); p.emit(' fromdate'); p.date(); p.emit(' flags'); p.uint();
        break;
      default:
    }
  });
}

function volReply(p: Printer, length: number, opcode: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'vol', () => {
    p.emit(` vol reply ${tok(T.volReq, opcode, opNumber)}`);
    const type = p.u8(20);
    p.bp += RX_HEADER_BYTES;
    if (type !== TYPE_DATA) {
      p.emit(' errcode'); p.int();
      return;
    }
    switch (opcode) {
      case 100:
        p.emit(' volid'); p.uint(); p.emit(' trans'); p.uint();
        break;
      case 104: case 107:
        p.uint();
        break;
      case 105:
        p.emit(' newvol'); p.uint();
        break;
      case 108:
        p.emit(' trans'); p.uint();
        break;
      case 110:
        p.emit(' volume'); p.uint(); p.emit(' partition'); p.uint();
        break;
      case 112:
        p.str(AFS_NAME_MAX);
        break;
      case 113:
        for (const label of ['volid', 'nextuniq', 'type', 'parentid', 'clone', 'backup', 'restore', 'maxquota', 'minquota', 'owner']) {
          p.emit(` ${label}`);
          p.uint();
        }
        for (const label of ['create', 'access', 'update', 'expire', 'backup', 'copy']) {
          p.emit(` ${label}`);
          p.date();
        }
        break;
      case 116: case 121: {
        const count = p.u32(p.bp);
        p.bp += 4;
        for (let i = 0; i < count; i++) {
          p.emit(' name'); p.vector(32); p.emit(' volid'); p.uint(); p.emit(' type');
          p.bp += 4 * 21;
          if (i !== count - 1) p.emit(',');
        }
        if (count === 0) p.emit(' <none!>');
        break;
      }
      default:
    }
  });
}

function bosCall(p: Printer, length: number): void {
  if (length <= RX_HEADER_BYTES) return;
  guarded(p, 'bos', () => {
    const operation = p.u32(p.bp + RX_HEADER_BYTES);
    p.emit(` bos call ${tok(T.bosReq, operation, opNumber)}`);
    p.bp += RX_HEADER_BYTES + 4;
    switch (operation) {
      case 80:
        p.emit(' type'); p.str(BOS_NAME_MAX); p.emit(' instance'); p.str(BOS_NAME_MAX);
        break;
      case 81: case 83: case 85: case 87: case 88: case 93: case 96: case 97: case 104: case 106: case 108: case 112: case 114:
        p.str(BOS_NAME_MAX);
        break;
      case 82: case 98:
        p.str(BOS_NAME_MAX); p.emit(' status'); p.int();
        break;
      case 86:
        p.str(BOS_NAME_MAX); p.emit(' num'); p.int();
        break;
      case 84: case 89: case 90: case 91: case 92: case 95:
        p.int();
        break;
      case 105:
        p.str(BOS_NAME_MAX); p.emit(' size'); p.int(); p.emit(' flags'); p.int(); p.emit(' date'); p.int();
        break;
      default:
    }
  });
}

function bosReply(p: Printer, length: number, opcode: number): void {
  if (length <= RX_HEADER_BYTES) return;
  p.emit(` bos reply ${tok(T.bosReq, opcode, opNumber)}`);
  const type = p.u8(20);
  p.bp += RX_HEADER_BYTES;
  if (type !== TYPE_DATA) {
    p.emit(' errcode');
    p.int();
  }
}

function ubikCall(p: Printer): void {
  const operation = p.u32(p.bp + RX_HEADER_BYTES);
  p.emit(` ubik call ${tok(T.ubikReq, operation, opNumber)}`);
  p.bp += RX_HEADER_BYTES + 4;
  switch (operation) {
    case 10000: {
      const syncSite = p.u32(p.bp);
      p.bp += 4;
      p.emit(` syncsite ${syncSite ? 'yes' : 'no'}`);
      p.emit(' votestart'); p.date(); p.emit(' dbversion'); p.ubikVersion(); p.emit(' tid'); p.ubikVersion();
      break;
    }
    case 10003:
      p.emit(' site'); p.uint();
      break;
    case 20000: case 20001: case 20007: case 20008: case 20010:
      p.emit(' tid'); p.ubikVersion();
      break;
    case 20002:
      p.emit(' tid'); p.ubikVersion(); p.emit(' file'); p.int(); p.emit(' pos'); p.int(); p.emit(' length'); p.int();
      p.u32(p.bp);
      p.bp += 4;
      break;
    case 20003:
      p.emit(' tid'); p.ubikVersion(); p.emit(' file'); p.int(); p.emit(' pos'); p.int();
      break;
    case 20005:
      p.emit(' file'); p.int();
      break;
    case 20006:
      p.emit(' file'); p.int(); p.emit(' length'); p.int(); p.emit(' dbversion'); p.ubikVersion();
      break;
    case 20009:
      p.emit(' tid'); p.ubikVersion(); p.emit(' file'); p.int(); p.emit(' length'); p.int();
      break;
    case 20012:
      p.emit(' tid'); p.ubikVersion(); p.emit(' oldversion'); p.ubikVersion(); p.emit(' newversion'); p.ubikVersion();
      break;
    default:
  }
}

function ubikReply(p: Printer, length: number, opcode: number): void {
  if (length < RX_HEADER_BYTES) return;
  p.emit(` ubik reply ${tok(T.ubikReq, opcode, opNumber)}`);
  const type = p.u8(20);
  p.bp += RX_HEADER_BYTES;
  if (type === TYPE_DATA) {
    if (opcode === 10000) p.emit(' vote no');
    else if (opcode === 20004) {
      p.emit(' dbversion');
      p.ubikVersion();
    }
  } else if (opcode === 10000) {
    p.emit(' vote yes until');
    p.date();
  } else {
    p.emit(' errcode');
    p.int();
  }
}

function ackPrint(p: Printer, length: number): void {
  if (length < RX_HEADER_BYTES) return;
  guarded(p, 'ack', () => {
    p.bp += RX_HEADER_BYTES;
    p.check(ACK_PACKET_BYTES);
    const ack = p.bp;
    p.bp += ACK_PACKET_BYTES;
    if (p.context.verbose > 2) p.emit(` bufspace ${p.u16(ack)} maxskew ${p.u16(ack + 2)}`);
    const firstPacket = p.u32(ack + 4);
    p.emit(` first ${firstPacket} serial ${p.u32(ack + 12)} reason ${tok(T.rxAckReasons, p.u8(ack + 16), (v) => `#${v}`)}`);
    const count = p.u8(ack + 17);
    if (count !== 0) {
      p.check(count);
      for (const wanted of [ACK_TYPE_ACK, ACK_TYPE_NACK]) {
        let start = -2;
        let last = -2;
        let i = 0;
        for (; i < count; i++) {
          if (p.u8(p.bp + i) === wanted) {
            if (last === -2) {
              p.emit(` ${wanted === ACK_TYPE_ACK ? 'acked' : 'nacked'} ${(firstPacket + i) >>> 0}`);
              start = i;
            } else if (last !== i - 1) {
              p.emit(`,${(firstPacket + i) >>> 0}`);
              start = i;
            }
            last = i;
          } else if (last === i - 1 && start !== last) {
            p.emit(`-${(firstPacket + i - 1) >>> 0}`);
          }
        }
        if (last === i - 1 && start !== last) p.emit(`-${(firstPacket + i - 1) >>> 0}`);
      }
      p.bp += count;
    }
    p.bp += 3;
    if (p.context.verbose > 1) {
      for (const label of ['ifmtu', 'maxmtu', 'rwind', 'maxpackets']) {
        if (p.bytes.length - p.bp + 1 <= 4) return;
        p.emit(` ${label}`);
        p.uint();
      }
    }
  });
}

export function rxText(bytes: readonly number[], length: number, sourcePort: number, destinationPort: number, context: RxContext): string {
  if (bytes.length < RX_HEADER_BYTES) return ` [|rx] (${length})`;
  const p = new Printer(bytes, length, context);
  try {
    const type = p.u8(20);
    p.emit(` rx ${tok(T.rxTypes, type, (v) => `type ${v}`)}`);
    const flags = p.u8(21);
    if (context.verbose) {
      let first = false;
      if (context.verbose > 1) p.emit(` cid ${hex(p.u32(4), 8)} call# ${p.u32(8)}`);
      p.emit(` seq ${p.u32(12)} ser ${p.u32(16)}`);
      if (context.verbose > 2) p.emit(` secindex ${p.u8(23)} serviceid ${p.u16(26)}`);
      if (context.verbose > 1) {
        for (const [flag, packetType, name] of FLAGS) {
          if (flags & flag && (!packetType || type === packetType)) {
            p.emit(first ? ',' : ' ');
            first = true;
            p.emit(`<${name}>`);
          }
        }
      }
    }
    const sequence = p.u32(12);
    const serviceId = p.u16(26);
    const callNumber = p.u32(8);
    let reply: number | null = null;
    if (type === TYPE_DATA && sequence === 1 && flags & CLIENT_INITIATED) {
      if (bytes.length >= RX_HEADER_BYTES + 4) {
        context.cache.insert({ callNumber, client: context.source, server: context.destination, port: destinationPort, serviceId, opcode: p.u32(RX_HEADER_BYTES) });
      }
      switch (destinationPort) {
        case FS_PORT: fsCall(p, length); break;
        case CB_PORT: cbCall(p, length); break;
        case PROT_PORT: protCall(p, length); break;
        case VLDB_PORT: vldbCall(p, length); break;
        case KAUTH_PORT: kauthCall(p, length); break;
        case VOL_PORT: volCall(p, length); break;
        case BOS_PORT: bosCall(p, length); break;
        default:
      }
    } else if (((type === TYPE_DATA && sequence === 1) || type === TYPE_ABORT) && (flags & CLIENT_INITIATED) === 0
      && (reply = context.cache.find(callNumber, context.destination, context.source, serviceId, sourcePort)) !== null) {
      switch (sourcePort) {
        case FS_PORT: fsReply(p, length, reply); break;
        case CB_PORT: cbReply(p, length, reply); break;
        case PROT_PORT: protReply(p, length, reply); break;
        case VLDB_PORT: vldbReply(p, length, reply); break;
        case KAUTH_PORT: kauthReply(p, length, reply); break;
        case VOL_PORT: volReply(p, length, reply); break;
        case BOS_PORT: bosReply(p, length, reply); break;
        default:
      }
    } else if (type === TYPE_ACK) {
      ackPrint(p, length);
    }
    p.emit(` (${length})`);
  } catch (error) {
    if (error instanceof Hard) return `${p.out} [|rx]`;
    throw error;
  }
  return p.out;
}
