import { printableByte } from './TcpdumpHex';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const NFS_PORT = 2049;
const NFS_VER3 = 3;
const NFS_NPROCS = 26;
const NFSX_V2FH = 32;
const NFSX_V2FATTR = 68;
const NFSX_V3FATTR = 84;
const NFSX_V2STATFS = 20;
const NFSX_V3STATFS = 52;
const NFSX_V3FSINFO = 48;
const NFSX_V3PATHCONF = 24;
const NFSX_V3FHMAX = 64;
const ACCESS_FULL = 0x3f;
const SATTRTIME_TOCLIENT = 2;
const XID_MAP_SIZE = 64;
const OPAQUE_HANDLE_BYTES = 2 * 32;
const TRUNCATED = ' [|nfs]';
const INVALID = ' (invalid)';
const CALL = 0;
const REPLY = 1;
const MSG_ACCEPTED = 0;
const MSG_DENIED = 1;
const RPC_MISMATCH = 0;
const AUTH_ERROR = 1;

const PROC_NULL = 0;
const PROC_GETATTR = 1;
const PROC_SETATTR = 2;
const PROC_LOOKUP = 3;
const PROC_ACCESS = 4;
const PROC_READLINK = 5;
const PROC_READ = 6;
const PROC_WRITE = 7;
const PROC_CREATE = 8;
const PROC_MKDIR = 9;
const PROC_SYMLINK = 10;
const PROC_MKNOD = 11;
const PROC_REMOVE = 12;
const PROC_RMDIR = 13;
const PROC_RENAME = 14;
const PROC_LINK = 15;
const PROC_READDIR = 16;
const PROC_READDIRPLUS = 17;
const PROC_FSSTAT = 18;
const PROC_FSINFO = 19;
const PROC_PATHCONF = 20;
const PROC_COMMIT = 21;
const PROC_NOOP = 25;

const NFSV3_PROC_ID: readonly number[] = [
  PROC_NULL, PROC_GETATTR, PROC_SETATTR, PROC_NOOP, PROC_LOOKUP, PROC_READLINK, PROC_READ, PROC_NOOP, PROC_WRITE, PROC_CREATE,
  PROC_REMOVE, PROC_RENAME, PROC_LINK, PROC_SYMLINK, PROC_MKDIR, PROC_RMDIR, PROC_READDIR, PROC_FSSTAT,
  PROC_NOOP, PROC_NOOP, PROC_NOOP, PROC_NOOP, PROC_NOOP, PROC_NOOP, PROC_NOOP, PROC_NOOP,
];

const PROC_NAMES: Readonly<Record<number, string>> = {
  [PROC_NOOP]: 'nop', [PROC_NULL]: 'null', [PROC_GETATTR]: 'getattr', [PROC_SETATTR]: 'setattr', [PROC_LOOKUP]: 'lookup',
  [PROC_ACCESS]: 'access', [PROC_READLINK]: 'readlink', [PROC_READ]: 'read', [PROC_WRITE]: 'write', [PROC_CREATE]: 'create',
  [PROC_MKDIR]: 'mkdir', [PROC_SYMLINK]: 'symlink', [PROC_MKNOD]: 'mknod', [PROC_REMOVE]: 'remove', [PROC_RMDIR]: 'rmdir',
  [PROC_RENAME]: 'rename', [PROC_LINK]: 'link', [PROC_READDIR]: 'readdir', [PROC_READDIRPLUS]: 'readdirplus',
  [PROC_FSSTAT]: 'fsstat', [PROC_FSINFO]: 'fsinfo', [PROC_PATHCONF]: 'pathconf', [PROC_COMMIT]: 'commit',
};

const STATUS_NAMES: Readonly<Record<number, string>> = {
  1: 'Operation not permitted', 2: 'No such file or directory', 5: 'Input/output error', 6: 'Device not configured',
  11: 'Resource deadlock avoided', 12: 'Cannot allocate memory', 13: 'Permission denied', 17: 'File exists',
  18: 'Cross-device link', 19: 'Operation not supported by device', 20: 'Not a directory', 21: 'Is a directory',
  22: 'Invalid argument', 26: 'Text file busy', 27: 'File too large', 28: 'No space left on device',
  30: 'Read-only file system', 31: 'Too many links', 45: 'Operation not supported', 62: 'Too many levels of symbolic links',
  63: 'File name too long', 66: 'Directory not empty', 69: 'Disc quota exceeded', 70: 'Stale NFS file handle',
  71: 'Too many levels of remote in path', 99: 'Write cache flushed to disk', 10001: 'Illegal NFS file handle',
  10002: 'Update synchronization mismatch', 10003: 'READDIR/READDIRPLUS cookie is stale', 10004: 'Operation not supported',
  10005: 'Buffer or request is too small', 10006: 'Unspecified error on server', 10007: 'Object of that type not supported',
  10008: "Request couldn't be completed in time",
};

const WRITE_MODES: Readonly<Record<number, string>> = { 0: 'unstable', 1: 'datasync', 2: 'filesync' };
const FILE_TYPES: Readonly<Record<number, string>> = { 0: 'NON', 1: 'REG', 2: 'DIR', 3: 'BLK', 4: 'CHR', 5: 'LNK', 7: 'FIFO' };
const AUTH_FAILURES: Readonly<Record<number, string>> = {
  0: 'OK', 1: 'Bogus Credentials (seal broken)', 2: 'Rejected Credentials (client should begin new session)',
  3: 'Bogus Verifier (seal broken)', 4: 'Verifier expired or was replayed', 5: 'Credentials are too weak',
  6: 'Bogus response verifier', 7: 'Unknown failure',
};
const ACCEPT_FAILURES: Readonly<Record<number, string>> = {
  1: 'PROG_UNAVAIL', 2: 'PROG_MISMATCH', 3: 'PROC_UNAVAIL', 4: 'GARBAGE_ARGS', 5: 'SYSTEM_ERR',
};
const ACCESS_BITS: ReadonlyArray<readonly [number, string]> = [
  [0x01, 'NFS_ACCESS_READ'], [0x02, 'NFS_ACCESS_LOOKUP'], [0x04, 'NFS_ACCESS_MODIFY'],
  [0x08, 'NFS_ACCESS_EXTEND'], [0x10, 'NFS_ACCESS_DELETE'], [0x20, 'NFS_ACCESS_EXECUTE'],
];

interface XidEntry {
  xid: number;
  ipVersion: number;
  client: string;
  server: string;
  proc: number;
  vers: number;
}

export class NfsXidMap {
  private readonly ring: XidEntry[] = Array.from({ length: XID_MAP_SIZE }, () => ({ xid: 0, ipVersion: 0, client: '', server: '', proc: 0, vers: 0 }));
  private next = 0;
  private hint = 0;

  enter(xid: number, ipVersion: number, client: string, server: string, proc: number, vers: number): void {
    this.ring[this.next] = { xid, ipVersion, client, server, proc, vers };
    this.next = (this.next + 1) % XID_MAP_SIZE;
  }

  find(xid: number, ipVersion: number, source: string, destination: string): { proc: number; vers: number } | null {
    let at = this.hint;
    do {
      const entry = this.ring[at];
      if (entry.ipVersion === ipVersion && entry.xid === xid && entry.server === source && entry.client === destination) {
        this.hint = at;
        return { proc: entry.proc, vers: entry.vers };
      }
      at = (at + 1) % XID_MAP_SIZE;
    } while (at !== this.hint);
    return null;
  }
}

export interface NfsContext {
  readonly verbose: number;
  readonly quiet: boolean;
  readonly undecodedHandles: boolean;
  readonly ipVersion: number;
  readonly source: string;
  readonly destination: string;
  readonly xids: NfsXidMap;
}

function hex(value: number | bigint, width = 0): string {
  return value.toString(16).padStart(width, '0');
}

function tokenName(table: Readonly<Record<number, string>>, value: number, fallback: string): string {
  return table[value] ?? fallback.replace('%u', String(value)).replace('%d', String(value | 0));
}

function microsText(fraction: number): string {
  return String(fraction).padStart(6, '0');
}

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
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

  s64(at: number): bigint {
    return BigInt.asIntN(64, this.u64(at));
  }

  test(at: number, length: number): boolean {
    return at + length <= this.bytes.length;
  }
}

interface Sattr3 {
  modeSet: number; mode: number; uidSet: number; uid: number; gidSet: number; gid: number;
  sizeSet: number; atimeType: number; atimeSec: number; atimeNsec: number;
  mtimeType: number; mtimeSec: number; mtimeNsec: number;
}

class NfsPrinter {
  text = '';
  private nfsError = false;

  constructor(private readonly r: Reader, private readonly ctx: NfsContext) {}

  private emit(piece: string): void {
    this.text += piece;
  }

  private get verbose(): number {
    return this.ctx.verbose;
  }

  private parseReq(length: number): number | null {
    let dp = 24;
    if (length < 8) return null;
    let len = this.r.u32(dp + 4);
    let rounded = (len + 3) & ~3;
    if (!this.r.test(dp + 8, rounded)) return null;
    if (8 + rounded <= length) {
      dp += len + 11 - ((len + 11) % 4);
      length -= 8 + rounded;
      if (length < 8) return null;
      len = this.r.u32(dp + 4);
      rounded = (len + 3) & ~3;
      if (!this.r.test(dp + 8, rounded)) return null;
      if (8 + rounded < length) {
        dp += len + 11 - ((len + 11) % 4);
        return dp;
      }
    }
    return null;
  }

  private printHandle(dp: number, words: number): void {
    const r = this.r;
    if (this.ctx.undecodedHandles) {
      const parts: string[] = [];
      for (let i = 0; i < words; i++) parts.push(hex(r.u32(dp + 4 * i)));
      this.emit(` fh[${parts.join(':')}]`);
      return;
    }
    const handle = parseHandle(r, dp, words);
    if (handle.fsName !== null) {
      const limited = handle.fsName.slice(0, Math.min(words, NFSX_V3FHMAX));
      const space = limited.indexOf(' ');
      this.emit(` fh ${space >= 0 ? limited.slice(0, space) : limited}/`);
    } else {
      this.emit(` fh ${handle.major},${handle.minor}/`);
    }
    this.emit(handle.minor === 257 ? handle.opaque : String(handle.inode));
  }

  private parseFh(dp: number, v3: boolean): number | null {
    let words: number;
    if (v3) {
      words = Math.floor(this.r.u32(dp) / 4);
      dp += 4;
    } else {
      words = NFSX_V2FH / 4;
    }
    if (this.r.test(dp, words * 4)) {
      this.printHandle(dp, words);
      return dp + words * 4;
    }
    return null;
  }

  private parseFn(dp: number): number | null {
    const r = this.r;
    const len = r.u32(dp);
    dp += 4;
    if (0xffffffff - len < 3) {
      this.emit('[cannot pad to 32-bit boundaries]');
      this.emit(INVALID);
      return null;
    }
    const rounded = (len + 3) & ~3;
    if (!r.test(dp, rounded)) return null;
    this.emit('"');
    let printed = 0;
    while (printed < len && r.test(dp + printed, 1)) {
      this.emit(printableByte(r.u8(dp + printed)));
      printed++;
    }
    this.emit('"');
    if (printed < len) return null;
    return dp + rounded;
  }

  private parseFhn(dp: number, v3: boolean): number | null {
    const next = this.parseFh(dp, v3);
    if (next === null) return null;
    this.emit(' ');
    return this.parseFn(next);
  }

  private parseSattr3(start: number): { dp: number; sattr: Sattr3 } {
    const r = this.r;
    let dp = start;
    const sa: Sattr3 = { modeSet: 0, mode: 0, uidSet: 0, uid: 0, gidSet: 0, gid: 0, sizeSet: 0, atimeType: 0, atimeSec: 0, atimeNsec: 0, mtimeType: 0, mtimeSec: 0, mtimeNsec: 0 };
    sa.modeSet = r.u32(dp); dp += 4;
    if (sa.modeSet) { sa.mode = r.u32(dp); dp += 4; }
    sa.uidSet = r.u32(dp); dp += 4;
    if (sa.uidSet) { sa.uid = r.u32(dp); dp += 4; }
    sa.gidSet = r.u32(dp); dp += 4;
    if (sa.gidSet) { sa.gid = r.u32(dp); dp += 4; }
    sa.sizeSet = r.u32(dp); dp += 4;
    if (sa.sizeSet) dp += 4;
    sa.atimeType = r.u32(dp); dp += 4;
    if (sa.atimeType === SATTRTIME_TOCLIENT) { sa.atimeSec = r.u32(dp); sa.atimeNsec = r.u32(dp + 4); dp += 8; }
    sa.mtimeType = r.u32(dp); dp += 4;
    if (sa.mtimeType === SATTRTIME_TOCLIENT) { sa.mtimeSec = r.u32(dp); sa.mtimeNsec = r.u32(dp + 4); dp += 8; }
    return { dp, sattr: sa };
  }

  private printSattr3(sa: Sattr3): void {
    if (sa.modeSet) this.emit(` mode ${sa.mode.toString(8)}`);
    if (sa.uidSet) this.emit(` uid ${sa.uid}`);
    if (sa.gidSet) this.emit(` gid ${sa.gid}`);
    if (this.verbose > 1) {
      if (sa.atimeType === SATTRTIME_TOCLIENT) this.emit(` atime ${sa.atimeSec}.${microsText(sa.atimeNsec)}`);
      if (sa.mtimeType === SATTRTIME_TOCLIENT) this.emit(` mtime ${sa.mtimeSec}.${microsText(sa.mtimeNsec)}`);
    }
  }

  private accessText(flags: number): void {
    if ((flags & ~ACCESS_FULL) !== 0) {
      this.emit(` ${hex(flags, 4)}`);
    } else if ((flags & ACCESS_FULL) === ACCESS_FULL) {
      this.emit(' NFS_ACCESS_FULL');
    } else {
      let separator = ' ';
      for (const [bit, name] of ACCESS_BITS) {
        if (flags & bit) {
          this.emit(`${separator}${name}`);
          separator = '|';
        }
      }
    }
  }

  request(length: number, procRaw: number, versRaw: number): void {
    const r = this.r;
    const v3 = versRaw === NFS_VER3;
    let proc = procRaw;
    if (!v3 && proc < NFS_NPROCS) proc = NFSV3_PROC_ID[proc];
    this.emit(` ${tokenName(PROC_NAMES, proc, 'proc-%u')}`);
    const reqStart = (): number | null => this.parseReq(length);
    const fail = (): void => { this.emit(TRUNCATED); };
    let dp: number | null;
    switch (proc) {
      case PROC_GETATTR: case PROC_SETATTR: case PROC_READLINK: case PROC_FSSTAT: case PROC_FSINFO: case PROC_PATHCONF:
        dp = reqStart();
        if (dp === null || this.parseFh(dp, v3) === null) fail();
        break;
      case PROC_LOOKUP: case PROC_CREATE: case PROC_MKDIR: case PROC_REMOVE: case PROC_RMDIR:
        dp = reqStart();
        if (dp === null || this.parseFhn(dp, v3) === null) fail();
        break;
      case PROC_ACCESS:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFh(dp, v3);
        if (dp === null) return fail();
        this.accessText(r.u32(dp));
        break;
      case PROC_READ:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFh(dp, v3);
        if (dp === null) return fail();
        if (v3) this.emit(` ${r.u32(dp + 8)} bytes @ ${r.u64(dp)}`);
        else this.emit(` ${r.u32(dp + 4)} bytes @ ${r.u32(dp)}`);
        break;
      case PROC_WRITE:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFh(dp, v3);
        if (dp === null) return fail();
        if (v3) {
          this.emit(` ${r.u32(dp + 16)} (${r.u32(dp + 8)}) bytes @ ${r.u64(dp)}`);
          if (this.verbose) this.emit(` <${tokenName(WRITE_MODES, r.u32(dp + 12), '#%d')}>`);
        } else {
          this.emit(` ${r.u32(dp + 12)} (${r.u32(dp + 8)}) bytes @ ${r.u32(dp + 4)} (${r.u32(dp)})`);
        }
        break;
      case PROC_SYMLINK: {
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFhn(dp, v3);
        if (dp === null) return fail();
        this.emit(' ->');
        let sattr: Sattr3 | null = null;
        if (v3) {
          const parsed = this.parseSattr3(dp);
          dp = parsed.dp;
          sattr = parsed.sattr;
        }
        if (this.parseFn(dp) === null) return fail();
        if (v3 && this.verbose && sattr) this.printSattr3(sattr);
        break;
      }
      case PROC_MKNOD: {
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFhn(dp, v3);
        if (dp === null) return fail();
        const type = r.u32(dp);
        dp += 4;
        const parsed = this.parseSattr3(dp);
        dp = parsed.dp;
        this.emit(` ${tokenName(FILE_TYPES, type, 'unk-ft %u')}`);
        if (this.verbose && (type === 4 || type === 3)) {
          this.emit(` ${r.u32(dp)}/${r.u32(dp + 4)}`);
          dp += 8;
        }
        if (this.verbose) this.printSattr3(parsed.sattr);
        break;
      }
      case PROC_RENAME:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFhn(dp, v3);
        if (dp === null) return fail();
        this.emit(' ->');
        if (this.parseFhn(dp, v3) === null) fail();
        break;
      case PROC_LINK:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFh(dp, v3);
        if (dp === null) return fail();
        this.emit(' ->');
        if (this.parseFhn(dp, v3) === null) fail();
        break;
      case PROC_READDIR:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFh(dp, v3);
        if (dp === null) return fail();
        if (v3) {
          this.emit(` ${r.u32(dp + 16)} bytes @ ${r.s64(dp)}`);
          if (this.verbose) this.emit(` verf ${hex(r.u32(dp + 8), 8)}${hex(r.u32(dp + 12), 8)}`);
        } else {
          this.emit(` ${r.u32(dp + 4)} bytes @ ${r.u32(dp)}`);
        }
        break;
      case PROC_READDIRPLUS:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFh(dp, v3);
        if (dp === null) return fail();
        this.emit(` ${r.u32(dp + 16)} bytes @ ${r.s64(dp)}`);
        if (this.verbose) this.emit(` max ${r.u32(dp + 20)} verf ${hex(r.u32(dp + 8), 8)}${hex(r.u32(dp + 12), 8)}`);
        break;
      case PROC_COMMIT:
        dp = reqStart();
        if (dp === null) return fail();
        dp = this.parseFh(dp, v3);
        if (dp === null) return fail();
        this.emit(` ${r.u32(dp + 8)} bytes @ ${r.u64(dp)}`);
        break;
      default:
        break;
    }
  }

  reply(length: number): void {
    const r = this.r;
    const status = r.u32(8);
    if (status === MSG_ACCEPTED) {
      this.emit(`reply ok ${length}`);
      const found = this.ctx.xids.find(r.u32(0), this.ctx.ipVersion, this.ctx.source, this.ctx.destination);
      if (found) this.interpretReply(length, found.proc, found.vers);
    } else if (status === MSG_DENIED) {
      this.emit(`reply ERR ${length}: `);
      const rejection = r.u32(12);
      if (rejection === RPC_MISMATCH) {
        this.emit(`RPC Version mismatch (${r.u32(16)}-${r.u32(20)})`);
      } else if (rejection === AUTH_ERROR) {
        this.emit(`Auth ${tokenName(AUTH_FAILURES, r.u32(16), 'Invalid failure code %u')}`);
      } else {
        this.emit(`Unknown reason for rejecting rpc message ${rejection}`);
      }
    } else {
      this.emit(`reply Unknown rpc response code=${status} ${length}`);
    }
  }

  private parseRep(length: number): number | null {
    let dp = 12;
    const len = this.r.u32(dp + 4);
    if (len >= length) return null;
    dp += len + 11 - ((len + 11) % 4);
    const accept = this.r.u32(dp);
    if (accept !== 0) {
      this.emit(` ${tokenName(ACCEPT_FAILURES, accept, 'ar_stat %u')}`);
      this.nfsError = true;
      return null;
    }
    if (!this.r.test(dp, 4)) return null;
    return dp + 4;
  }

  private parseStatus(dp: number): { dp: number; er: number } {
    const er = this.r.u32(dp);
    if (er !== 0) {
      if (!this.ctx.quiet) this.emit(` ERROR: ${tokenName(STATUS_NAMES, er, 'unk %u')}`);
      this.nfsError = true;
    }
    return { dp: dp + 4, er };
  }

  private parseFattr(dp: number, verbose: number, v3: boolean): number | null {
    const r = this.r;
    if (!r.test(dp + 16, 4)) return null;
    if (verbose) {
      this.emit(` ${tokenName(FILE_TYPES, r.u32(dp), 'unk-ft %u ')} ${r.u32(dp + 4).toString(8)} ids ${r.s32(dp + 12)}/${r.s32(dp + 16)}`);
      if (v3) this.emit(` sz ${r.u64(dp + 20)}`);
      else this.emit(` sz ${r.u32(dp + 20)}`);
    }
    if (verbose > 1) {
      if (v3) {
        if (!r.test(dp + 76, 8)) return null;
        this.emit(` nlink ${r.u32(dp + 8)} rdev ${r.u32(dp + 36)}/${r.u32(dp + 40)}`);
        this.emit(` fsid ${hex(r.u64(dp + 44))}`);
        this.emit(` fileid ${hex(r.u64(dp + 52))}`);
        this.emit(` a/m/ctime ${r.u32(dp + 60)}.${microsText(r.u32(dp + 64))}`);
        this.emit(` ${r.u32(dp + 68)}.${microsText(r.u32(dp + 72))}`);
        this.emit(` ${r.u32(dp + 76)}.${microsText(r.u32(dp + 80))}`);
      } else {
        if (!r.test(dp + 60, 8)) return null;
        this.emit(` nlink ${r.u32(dp + 8)} rdev 0x${hex(r.u32(dp + 28))} fsid 0x${hex(r.u32(dp + 36))} nodeid 0x${hex(r.u32(dp + 40))} a/m/ctime`);
        this.emit(` ${r.u32(dp + 44)}.${microsText(r.u32(dp + 48))}`);
        this.emit(` ${r.u32(dp + 52)}.${microsText(r.u32(dp + 56))}`);
        this.emit(` ${r.u32(dp + 60)}.${microsText(r.u32(dp + 64))}`);
      }
    }
    return dp + (v3 ? NFSX_V3FATTR : NFSX_V2FATTR);
  }

  private parseAttrStat(dp: number, verbose: number, v3: boolean): boolean {
    const status = this.parseStatus(dp);
    if (status.er) return true;
    return this.parseFattr(status.dp, verbose, v3) !== null;
  }

  private parseDirOpRes(dp: number): boolean {
    const status = this.parseStatus(dp);
    if (status.er) return true;
    const next = this.parseFh(status.dp, false);
    if (next === null) return false;
    return this.parseFattr(next, this.verbose, false) !== null;
  }

  private parseLinkRes(dp: number, v3: boolean): boolean {
    const status = this.parseStatus(dp);
    if (status.er) return true;
    let next = status.dp;
    if (v3) {
      const attr = this.parsePostOpAttr(next, this.verbose);
      if (attr === null) return false;
      next = attr;
    }
    this.emit(' ');
    return this.parseFn(next) !== null;
  }

  private parseStatFs(dp: number, v3: boolean): boolean {
    const r = this.r;
    const status = this.parseStatus(dp);
    if (!v3 && status.er) return true;
    if (this.ctx.quiet) return true;
    let next = status.dp;
    if (v3) {
      if (this.verbose) this.emit(' POST:');
      const attr = this.parsePostOpAttr(next, this.verbose);
      if (attr === null) return false;
      next = attr;
    }
    if (!r.test(next, v3 ? NFSX_V3STATFS : NFSX_V2STATFS)) return false;
    if (v3) {
      this.emit(` tbytes ${r.u64(next)} fbytes ${r.u64(next + 8)} abytes ${r.u64(next + 16)}`);
      if (this.verbose) this.emit(` tfiles ${r.u64(next + 24)} ffiles ${r.u64(next + 32)} afiles ${r.u64(next + 40)} invar ${r.u32(next + 48)}`);
    } else {
      this.emit(` tsize ${r.u32(next)} bsize ${r.u32(next + 4)} blocks ${r.u32(next + 8)} bfree ${r.u32(next + 12)} bavail ${r.u32(next + 16)}`);
    }
    return true;
  }

  private parseRdDirRes(dp: number): boolean {
    const r = this.r;
    const status = this.parseStatus(dp);
    if (status.er) return true;
    if (this.ctx.quiet) return true;
    this.emit(` offset 0x${hex(r.u32(status.dp))} size ${r.u32(status.dp + 4)} `);
    if (r.u32(status.dp + 8) !== 0) this.emit(' eof');
    return true;
  }

  private parseWccAttr(dp: number): number {
    const r = this.r;
    this.emit(` sz ${r.u64(dp)}`);
    this.emit(` mtime ${r.u32(dp + 8)}.${microsText(r.u32(dp + 12))} ctime ${r.u32(dp + 16)}.${microsText(r.u32(dp + 20))}`);
    return dp + 24;
  }

  private parsePreOpAttr(dp: number, verbose: number): number | null {
    if (!this.r.u32(dp)) return dp + 4;
    dp += 4;
    if (!this.r.test(dp, 24)) return null;
    return verbose > 1 ? this.parseWccAttr(dp) : dp + 24;
  }

  private parsePostOpAttr(dp: number, verbose: number): number | null {
    if (!this.r.u32(dp)) return dp + 4;
    dp += 4;
    return verbose ? this.parseFattr(dp, verbose, true) : dp + NFSX_V3FATTR;
  }

  private parseWccData(dp: number, verbose: number): number | null {
    if (verbose > 1) this.emit(' PRE:');
    const pre = this.parsePreOpAttr(dp, verbose);
    if (pre === null) return null;
    if (verbose) this.emit(' POST:');
    return this.parsePostOpAttr(pre, verbose);
  }

  private parseCreateOpRes(dp: number, verbose: number): number | null {
    const status = this.parseStatus(dp);
    let next = status.dp;
    if (status.er) return this.parseWccData(next, verbose);
    if (!this.r.u32(next)) return next + 4;
    next += 4;
    const handle = this.parseFh(next, true);
    if (handle === null) return null;
    next = handle;
    if (verbose) {
      const attr = this.parsePostOpAttr(next, verbose);
      if (attr === null) return null;
      next = attr;
      if (this.verbose > 1) {
        this.emit(' dir attr:');
        const wcc = this.parseWccData(next, verbose);
        if (wcc === null) return null;
        next = wcc;
      }
    }
    return next;
  }

  private parseWccRes(dp: number, verbose: number): number | null {
    return this.parseWccData(this.parseStatus(dp).dp, verbose);
  }

  private parseV3RdDirRes(dp: number, verbose: number): number | null {
    const status = this.parseStatus(dp);
    if (this.verbose) this.emit(' POST:');
    let next = this.parsePostOpAttr(status.dp, verbose);
    if (next === null) return null;
    if (status.er) return next;
    if (this.verbose) {
      this.emit(` verf ${hex(this.r.u32(next), 8)}${hex(this.r.u32(next + 4), 8)}`);
      next += 8;
    }
    return next;
  }

  private parseFsInfo(dp: number): boolean {
    const r = this.r;
    const status = this.parseStatus(dp);
    if (this.verbose) this.emit(' POST:');
    const next = this.parsePostOpAttr(status.dp, this.verbose);
    if (next === null) return false;
    if (status.er) return true;
    if (!r.test(next, NFSX_V3FSINFO)) return false;
    this.emit(` rtmax ${r.u32(next)} rtpref ${r.u32(next + 4)} wtmax ${r.u32(next + 12)} wtpref ${r.u32(next + 16)} dtpref ${r.u32(next + 24)}`);
    if (this.verbose) {
      this.emit(` rtmult ${r.u32(next + 8)} wtmult ${r.u32(next + 20)} maxfsz ${r.u64(next + 28)}`);
      this.emit(` delta ${r.u32(next + 36)}.${microsText(r.u32(next + 40))} `);
    }
    return true;
  }

  private parsePathConf(dp: number): boolean {
    const r = this.r;
    const status = this.parseStatus(dp);
    if (this.verbose) this.emit(' POST:');
    const next = this.parsePostOpAttr(status.dp, this.verbose);
    if (next === null) return false;
    if (status.er) return true;
    if (!r.test(next, NFSX_V3PATHCONF)) return false;
    this.emit(` linkmax ${r.u32(next)} namemax ${r.u32(next + 4)} ${r.u32(next + 8) ? 'notrunc' : ''} ${r.u32(next + 12) ? 'chownres' : ''} ${r.u32(next + 16) ? 'igncase' : ''} ${r.u32(next + 20) ? 'keepcase' : ''}`);
    return true;
  }

  private interpretReply(length: number, procRaw: number, vers: number): void {
    const r = this.r;
    const v3 = vers === NFS_VER3;
    let proc = procRaw;
    if (!v3 && proc < NFS_NPROCS) proc = NFSV3_PROC_ID[proc];
    this.emit(` ${tokenName(PROC_NAMES, proc, 'proc-%u')}`);
    const failed = (): void => { if (!this.nfsError) this.emit(TRUNCATED); };
    let dp: number | null;
    switch (proc) {
      case PROC_GETATTR:
        dp = this.parseRep(length);
        if (dp === null || !this.parseAttrStat(dp, this.ctx.quiet ? 0 : 1, v3)) failed();
        break;
      case PROC_SETATTR:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          if (this.parseWccRes(dp, this.verbose) === null) failed();
        } else if (!this.parseAttrStat(dp, this.ctx.quiet ? 0 : 1, false)) {
          failed();
        }
        break;
      case PROC_LOOKUP:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          const status = this.parseStatus(dp);
          dp = status.dp;
          if (status.er) {
            if (this.verbose > 1) {
              this.emit(' post dattr:');
              if (this.parsePostOpAttr(dp, this.verbose) === null) return failed();
            }
          } else {
            const handle = this.parseFh(dp, v3);
            if (handle === null) return failed();
            const attr = this.parsePostOpAttr(handle, this.verbose);
            if (attr === null) return failed();
            if (this.verbose > 1) {
              this.emit(' post dattr:');
              if (this.parsePostOpAttr(attr, this.verbose) === null) return failed();
            }
          }
        } else if (!this.parseDirOpRes(dp)) {
          failed();
        }
        break;
      case PROC_ACCESS: {
        dp = this.parseRep(length);
        if (dp === null) return failed();
        const status = this.parseStatus(dp);
        if (this.verbose) this.emit(' attr:');
        const attr = this.parsePostOpAttr(status.dp, this.verbose);
        if (attr === null) return failed();
        if (!status.er) this.emit(` c ${hex(r.u32(attr), 4)}`);
        break;
      }
      case PROC_READLINK:
        dp = this.parseRep(length);
        if (dp === null || !this.parseLinkRes(dp, v3)) failed();
        break;
      case PROC_READ:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          const status = this.parseStatus(dp);
          const attr = this.parsePostOpAttr(status.dp, this.verbose);
          if (attr === null) return failed();
          if (!status.er && this.verbose) {
            this.emit(` ${r.u32(attr)} bytes`);
            if (r.u32(attr + 4)) this.emit(' EOF');
          }
        } else if (!this.parseAttrStat(dp, this.verbose, false)) {
          failed();
        }
        break;
      case PROC_WRITE:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          const status = this.parseStatus(dp);
          const wcc = this.parseWccData(status.dp, this.verbose);
          if (wcc === null) return failed();
          if (!status.er && this.verbose) {
            this.emit(` ${r.u32(wcc)} bytes`);
            if (this.verbose > 1) {
              this.emit(` <${tokenName(WRITE_MODES, r.u32(wcc + 4), '#%d')}>`);
              this.emit(` verf ${hex(r.u64(wcc + 8))}`);
            }
          }
          return;
        }
        if (!this.parseAttrStat(dp, this.verbose, v3)) failed();
        break;
      case PROC_CREATE: case PROC_MKDIR:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          if (this.parseCreateOpRes(dp, this.verbose) === null) failed();
        } else if (!this.parseDirOpRes(dp)) {
          failed();
        }
        break;
      case PROC_SYMLINK:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          if (this.parseCreateOpRes(dp, this.verbose) === null) failed();
        } else {
          this.parseStatus(dp);
        }
        break;
      case PROC_MKNOD:
        dp = this.parseRep(length);
        if (dp === null || this.parseCreateOpRes(dp, this.verbose) === null) failed();
        break;
      case PROC_REMOVE: case PROC_RMDIR:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          if (this.parseWccRes(dp, this.verbose) === null) failed();
        } else {
          this.parseStatus(dp);
        }
        break;
      case PROC_RENAME:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          dp = this.parseStatus(dp).dp;
          if (this.verbose) {
            this.emit(' from:');
            const from = this.parseWccData(dp, this.verbose);
            if (from === null) return failed();
            this.emit(' to:');
            if (this.parseWccData(from, this.verbose) === null) return failed();
          }
        } else {
          this.parseStatus(dp);
        }
        break;
      case PROC_LINK:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          dp = this.parseStatus(dp).dp;
          if (this.verbose) {
            this.emit(' file POST:');
            const file = this.parsePostOpAttr(dp, this.verbose);
            if (file === null) return failed();
            this.emit(' dir:');
            if (this.parseWccData(file, this.verbose) === null) return failed();
          }
          return;
        }
        this.parseStatus(dp);
        break;
      case PROC_READDIR:
        dp = this.parseRep(length);
        if (dp === null) return failed();
        if (v3) {
          if (this.parseV3RdDirRes(dp, this.verbose) === null) failed();
        } else if (!this.parseRdDirRes(dp)) {
          failed();
        }
        break;
      case PROC_READDIRPLUS:
        dp = this.parseRep(length);
        if (dp === null || this.parseV3RdDirRes(dp, this.verbose) === null) failed();
        break;
      case PROC_FSSTAT:
        dp = this.parseRep(length);
        if (dp === null || !this.parseStatFs(dp, v3)) failed();
        break;
      case PROC_FSINFO:
        dp = this.parseRep(length);
        if (dp === null || !this.parseFsInfo(dp)) failed();
        break;
      case PROC_PATHCONF:
        dp = this.parseRep(length);
        if (dp === null || !this.parsePathConf(dp)) failed();
        break;
      case PROC_COMMIT: {
        dp = this.parseRep(length);
        if (dp === null) return failed();
        const wcc = this.parseWccRes(dp, this.verbose);
        if (wcc === null) return failed();
        if (this.verbose > 1) this.emit(` verf ${hex(r.u64(wcc))}`);
        break;
      }
      default:
        break;
    }
  }
}

interface ParsedHandle {
  major: number;
  minor: number;
  inode: number;
  opaque: string;
  fsName: string | null;
}

const FHT_UNKNOWN = 0;
const FHT_AUSPEX = 1;
const FHT_DECOSF = 2;
const FHT_IRIX4 = 3;
const FHT_SUNOS4 = 6;
const FHT_ULTRIX = 7;
const FHT_VMSUCX = 8;
const FHT_SUNOS5 = 9;
const FHT_HPUX9 = 11;
const FHT_BSD44 = 12;

function leU32(r: Reader, at: number): number {
  return ((r.u8(at + 3) << 24) | (r.u8(at + 2) << 16) | (r.u8(at + 1) << 8) | r.u8(at)) >>> 0;
}

function leU16(r: Reader, at: number): number {
  return (r.u8(at + 1) << 8) | r.u8(at);
}

function isUcx(r: Reader, at: number, words: number): boolean {
  if (words < 28 / 4) return false;
  let seenNull = false;
  for (let i = 1; i < 14; i++) {
    const c = r.u8(at + i);
    if (c >= 0x20 && c < 0x7f) {
      if (seenNull) return false;
    } else if (c === 0) {
      seenNull = true;
    } else {
      return false;
    }
  }
  return true;
}

function handleType(r: Reader, fh: number, words: number): number {
  if (words < 16 / 4) return FHT_UNKNOWN;
  const b = (i: number): number => r.u8(fh + i);
  if (b(0) === 0 && b(1) === 0) {
    if (b(2) === 0 && b(3) === 0) return FHT_AUSPEX;
    if (b(4) !== 0 && b(5) === 0 && b(8) === 12 && b(9) === 0) return FHT_DECOSF;
    if (b(4) === 0 && b(5) === 8 && b(6) === 0 && b(7) === 0) return FHT_IRIX4;
    return FHT_SUNOS4;
  }
  if (b(2) === 0 && b(3) === 0) {
    if (b(6) === 0 && b(7) === 0) return FHT_BSD44;
    if (words >= 24 / 4 && b(21) === 0 && b(23) === 0) return FHT_ULTRIX;
    return b(9) === 10 ? FHT_SUNOS5 : FHT_UNKNOWN;
  }
  if (b(8) === 12 && b(9) === 0) return FHT_DECOSF;
  if (b(8) === 0 && b(9) === 10) {
    if (b(7) === 0 && b(6) === 0 && b(5) === 0 && b(4) === 0) return FHT_HPUX9;
    return FHT_SUNOS5;
  }
  return isUcx(r, fh, words) ? FHT_VMSUCX : FHT_UNKNOWN;
}

function parseHandle(r: Reader, fh: number, words: number): ParsedHandle {
  const be32 = (at: number): number => r.u32(fh + at);
  const be16 = (at: number): number => (r.u8(fh + at) << 8) | r.u8(fh + at + 1);
  const be24 = (at: number): number => (r.u8(fh + at) << 16) | (r.u8(fh + at + 1) << 8) | r.u8(fh + at + 2);
  const byte = (at: number): number => r.u8(fh + at);
  const known = (major: number, minor: number, inode: number): ParsedHandle => ({ major, minor, inode, opaque: '', fsName: null });
  switch (handleType(r, fh, words)) {
    case FHT_AUSPEX:
      return known(byte(6), byte(7), be32(12));
    case FHT_BSD44:
      return known(byte(1), byte(0), leU32(r, fh + 12));
    case FHT_DECOSF: {
      const temp = leU32(r, fh);
      return known((temp >>> 20) & 0xfff, temp & 0xfffff, leU32(r, fh + 12));
    }
    case FHT_IRIX4:
      return known(byte(2), byte(3), be32(8));
    case FHT_SUNOS4:
      return known(byte(2), byte(3), be32(12));
    case FHT_SUNOS5:
      return known((be16(0) >>> 2) & 0x3fff, be24(1) & 0x3ffff, be32(12));
    case FHT_ULTRIX:
      return known(byte(1), byte(0), leU32(r, fh + 4));
    case FHT_VMSUCX: {
      let name = '';
      for (let i = 1; fh + i < r.bytes.length && r.bytes[fh + i] !== 0; i++) name += String.fromCharCode(r.bytes[fh + i]);
      return {
        major: 0, minor: 0,
        inode: ((byte(26) << 24) | (byte(27) << 16) | leU16(r, fh + 22)) >>> 0,
        opaque: '', fsName: name,
      };
    }
    case FHT_HPUX9:
      return known(byte(0), be24(1), be32(12));
    default: {
      let opaque = '';
      for (let i = 0; i < words * 4 && i * 2 < OPAQUE_HANDLE_BYTES; i++) opaque += byte(i).toString(16).toUpperCase().padStart(2, '0');
      return { major: 257, minor: 257, inode: 1, opaque, fsName: 'Unknown' };
    }
  }
}

export function isNfsPort(sourcePort: number, destinationPort: number): boolean {
  return sourcePort === NFS_PORT || destinationPort === NFS_PORT;
}

function nfsMessageText(message: Reader, length: number, sourcePort: number, destinationPort: number, ctx: NfsContext, separator: string): string | null {
  if (!message.test(4, 4)) return null;
  const direction = message.u32(4);
  const printer = new NfsPrinter(message, ctx);
  try {
    if (destinationPort === NFS_PORT && direction === CALL) {
      printer.text += `${separator}NFS request xid ${message.u32(0)} `;
      printer.text += `${length}`;
      if (!message.test(20, 4)) {
        printer.text += TRUNCATED;
        return printer.text;
      }
      ctx.xids.enter(message.u32(0), ctx.ipVersion, ctx.source, ctx.destination, message.u32(20), message.u32(16));
      printer.request(length, message.u32(20), message.u32(16));
      return printer.text;
    }
    if (sourcePort === NFS_PORT && direction === REPLY) {
      printer.text += `${separator}NFS reply xid ${message.u32(0)} `;
      printer.reply(length);
      return printer.text;
    }
  } catch (error) {
    if (error instanceof Truncated) return printer.text + TRUNCATED;
    throw error;
  }
  return null;
}

export function nfsTcpText(sourcePort: number, destinationPort: number, bytes: readonly number[], length: number, ctx: NfsContext): string | null {
  if (length < 4 || bytes.length < 4) return null;
  const record = new Reader(bytes);
  let fragment = record.u32(0) & 0x7fffffff;
  if (fragment > length - 4) fragment = length - 4;
  return nfsMessageText(new Reader(bytes.slice(4)), fragment, sourcePort, destinationPort, ctx, ': ');
}

export function nfsUdpText(sourcePort: number, destinationPort: number, bytes: readonly number[], length: number, ctx: NfsContext): string | null {
  return nfsMessageText(new Reader(bytes), length, sourcePort, destinationPort, ctx, '');
}

export function rpcDirection(bytes: readonly number[]): number | null {
  const reader = new Reader(bytes);
  return reader.test(4, 4) ? reader.u32(4) : null;
}

export function nfsRpcReplyText(bytes: readonly number[], length: number, ctx: NfsContext, numeric: boolean, host: (address: string) => string): string {
  const message = new Reader(bytes);
  const printer = new NfsPrinter(message, ctx);
  try {
    const xid = message.u32(0);
    printer.text += `${host(ctx.source)}.${numeric ? NFS_PORT : 'nfs'} > ${host(ctx.destination)}.${xid}: `;
    if (!message.test(8, 4)) return printer.text + TRUNCATED;
    printer.reply(length);
    return printer.text;
  } catch (error) {
    if (error instanceof Truncated) return printer.text + TRUNCATED;
    throw error;
  }
}
