import { bytesToFileText, bytesToUtf8, fileTextToBytes, utf8ToBytes } from '@/crypto/encoding';
import { ORACLE_ERRORS, oracleErrorCode } from './OracleConfig';
import { PlsqlException, backtraceLine } from './plsql/PlsqlException';
import type { UtlFileApi, UtlFileAttributes, UtlFileCharset, UtlFileOpened } from './plsql/PlsqlValue';

export type DirectoryAccess = 'READ' | 'WRITE';

export interface UtlFileStatus {
  readonly kind: 'absent' | 'regular' | 'other';
  readonly size: number;
}

export interface UtlFileHost {
  directoryPath(name: string, access: DirectoryAccess): string;
  status(path: string): UtlFileStatus;
  read(path: string): string | null;
  create(path: string, content: string): 'created' | 'missing' | 'refused';
  remove(path: string): boolean;
}

type FileMode = 'R' | 'W' | 'A';

interface OpenFile {
  readonly path: string;
  readonly mode: FileMode;
  readonly byteMode: boolean;
  readonly charset: UtlFileCharset;
  readonly maxLineSize: number;
  sourceText: string;
  source: string;
  position: number;
  unsent: string;
  buffer: string;
  written: string;
}

const UNIT = 'SYS.UTL_FILE';
const NEWLINE = '\n';
const OPEN_FILE_LIMIT = 50;
const DEFAULT_LINE_SIZE = 1024;
const MAX_LINE_SIZE = 32767;
const BUFFER_HEADROOM = 1024;
const BLOCK_SIZE = 4096;

const OPEN_FRAMES = [41, 478];
const SEND = [148, 403];

interface CheckedCall { readonly file: number; readonly byteMode: number; readonly charset: readonly number[] }

const GET_LINE: Readonly<Record<UtlFileCharset, CheckedCall>> = {
  CHAR: { file: 735, byteMode: 739, charset: [744] },
  NCHAR: { file: 760, byteMode: 764, charset: [769] },
};
const PUT: Readonly<Record<UtlFileCharset, CheckedCall>> = {
  CHAR: { file: 790, byteMode: 793, charset: [797] },
  NCHAR: { file: 821, byteMode: 824, charset: [827] },
};
const PUT_LINE: Readonly<Record<UtlFileCharset, CheckedCall>> = {
  CHAR: { file: 878, byteMode: 881, charset: [884] },
  NCHAR: { file: 909, byteMode: 912, charset: [915] },
};
const PUTF: Readonly<Record<UtlFileCharset, CheckedCall>> = {
  CHAR: { file: 1071, byteMode: 1074, charset: [797, 967, 1021, 1083] },
  NCHAR: { file: 1118, byteMode: 1121, charset: [827, 1003, 1046, 1130] },
};

const octetsOf = (bytes: Iterable<number>): string => Array.from(bytes, byte => String.fromCharCode(byte)).join('');
const bytesOf = (octets: string): Uint8Array => Uint8Array.from(octets, char => char.charCodeAt(0));
const encodeText = (text: string): string => octetsOf(utf8ToBytes(text));
const decodeText = (octets: string): string => bytesToUtf8(bytesOf(octets));

function failure(template: string, lines: readonly number[], previous?: PlsqlException): PlsqlException {
  const error = new PlsqlException('USER_DEFINED', oracleErrorCode(template), template);
  error.origin.push(...lines.map(line => backtraceLine(UNIT, line)), ...(previous === undefined ? [] : [previous.message, ...previous.origin]));
  return error;
}

function endOfFile(lines: readonly number[]): PlsqlException {
  const error = new PlsqlException('NO_DATA_FOUND', oracleErrorCode(ORACLE_ERRORS.ORA_01403), ORACLE_ERRORS.ORA_01403);
  error.origin.push(...lines.map(line => backtraceLine(UNIT, line)));
  return error;
}

export class UtlFileEngine implements UtlFileApi {
  private readonly files = new Map<number, OpenFile>();
  private opened = 0;

  constructor(private readonly host: UtlFileHost) {}

  fopen(location: string | null, filename: string | null, openMode: string | null, maxLineSize: number | null, charset: UtlFileCharset): UtlFileOpened {
    const requested = (openMode ?? '').toUpperCase();
    const path = this.resolve(location, filename, /^[WA]/.test(requested) ? 'WRITE' : 'READ', OPEN_FRAMES);
    if (!/^[RWA]B?$/.test(requested)) throw failure(ORACLE_ERRORS.ORA_29281, OPEN_FRAMES);
    const lineSize = maxLineSize ?? DEFAULT_LINE_SIZE;
    if (lineSize < 1 || lineSize > MAX_LINE_SIZE) throw failure(ORACLE_ERRORS.ORA_29287, OPEN_FRAMES);
    const mode = requested[0] as FileMode;
    if (this.files.size >= OPEN_FILE_LIMIT) throw this.openFailure(ORACLE_ERRORS.ORA_29283_TOO_MANY_OPEN, mode);
    const sourceText = this.openOnHost(path, mode);
    const source = octetsOf(fileTextToBytes(sourceText));
    const id = this.nextId();
    const byteMode = requested.length > 1;
    this.files.set(id, {
      path, mode, byteMode, charset, maxLineSize: lineSize, sourceText, source, position: 0,
      unsent: '', buffer: '', written: mode === 'A' ? source : '',
    });
    return { id, datatype: charset === 'NCHAR' ? 2 : 1, byteMode };
  }

  getLine(id: number | null, length: number | null, charset: UtlFileCharset): string {
    const file = this.checked(id, GET_LINE[charset], charset);
    const lines = [106, 746];
    const readable = this.readable(file, lines);
    if (readable.position >= readable.source.length) throw endOfFile(lines);
    const end = readable.source.indexOf(NEWLINE, readable.position);
    const line = readable.source.slice(readable.position, end < 0 ? undefined : end);
    if (line.length >= readable.maxLineSize) throw failure(ORACLE_ERRORS.ORA_29284, lines);
    const text = decodeText(line);
    if (length !== null && text.length >= length) {
      const taken = text.slice(0, length);
      readable.position += encodeText(taken).length;
      return taken;
    }
    readable.position += line.length + (end < 0 ? 0 : 1);
    return text;
  }

  put(id: number | null, text: string, charset: UtlFileCharset): void {
    this.queue(this.checked(id, PUT[charset], charset), text);
  }

  putf(id: number | null, text: string, charset: UtlFileCharset): void {
    this.queue(this.checked(id, PUTF[charset], charset), text);
  }

  putLine(id: number | null, text: string, autoflush: boolean, charset: UtlFileCharset): void {
    const file = this.checked(id, PUT_LINE[charset], charset);
    const lines = [148, 889];
    if (file === undefined) throw failure(ORACLE_ERRORS.ORA_29282, lines);
    this.send(file, `${this.takeUnsent(file)}${encodeText(text)}${NEWLINE}`, lines);
    if (autoflush) this.flush(file, [183, 1169, 897]);
  }

  newLine(id: number | null, count: number): void {
    if (id === null) throw failure(ORACLE_ERRORS.ORA_29282, [852]);
    const file = this.files.get(id);
    if (file?.byteMode) throw failure(ORACLE_ERRORS.ORA_29283_BARE, [856]);
    if (file === undefined) throw failure(ORACLE_ERRORS.ORA_29282, [166, 866]);
    this.sendUnsent(file, 860);
    if (count > 0) this.send(file, NEWLINE.repeat(count), [166, 866]);
  }

  putRaw(id: number | null, bytes: Uint8Array, autoflush: boolean): void {
    if (id === null) throw failure(ORACLE_ERRORS.ORA_29282, [1180]);
    const lines = [211, 1183];
    const file = this.known(id, lines);
    this.send(file, `${this.takeUnsent(file)}${octetsOf(bytes)}`, lines);
    if (autoflush) this.flush(file, [183, 1169]);
  }

  getRaw(id: number | null, length: number | null): Uint8Array {
    if (id === null) throw failure(ORACLE_ERRORS.ORA_29282, [1199]);
    const lines = [127, 1204];
    const file = this.readable(this.files.get(id), lines);
    if (length === 0) return new Uint8Array();
    if (file.position >= file.source.length) throw endOfFile(lines);
    const taken = file.source.slice(file.position, file.position + (length ?? MAX_LINE_SIZE));
    file.position += taken.length;
    return bytesOf(taken);
  }

  fflush(id: number | null): void {
    if (id === null) throw failure(ORACLE_ERRORS.ORA_29282, [1160]);
    const file = this.known(id, [183, 1169]);
    this.sendUnsent(file, 1166);
    this.flush(file, [183, 1169]);
  }

  fseek(id: number | null, absolute: number | null, relative: number | null): void {
    if (id === null) throw failure(ORACLE_ERRORS.ORA_29282, [1216]);
    const lines = [231, 1221];
    const file = this.known(id, lines);
    if (file.mode !== 'R') throw failure(ORACLE_ERRORS.ORA_29284, lines);
    const target = absolute ?? (relative === null ? -1 : Math.max(0, file.position + relative));
    if (target < 0 || target > file.source.length) throw failure(ORACLE_ERRORS.ORA_29290, lines);
    file.position = target;
  }

  fgetpos(id: number | null): number {
    if (id === null) throw failure(ORACLE_ERRORS.ORA_29282, [1270]);
    return this.known(id, [1270]).position;
  }

  fclose(id: number | null): void {
    if (id === null) return;
    const lines = [77, 690];
    const file = this.known(id, lines);
    this.sendUnsent(file, 684);
    this.files.delete(id);
    if (!this.finish(file)) throw failure(ORACLE_ERRORS.ORA_29285, lines);
  }

  fcloseAll(): void {
    for (const file of this.files.values()) this.sendUnsent(file, 705);
    if (!this.settleAll()) throw failure(ORACLE_ERRORS.ORA_29286, [95, 718]);
  }

  endSession(): void {
    this.settleAll();
  }

  fremove(location: string | null, filename: string | null): void {
    const lines = [251, 1230];
    const path = this.resolve(location, filename, 'WRITE', lines);
    this.requireRegular(path, lines);
    if (!this.host.remove(path)) throw failure(ORACLE_ERRORS.ORA_29283_CANNOT_OPEN, lines);
  }

  frename(sourceLocation: string | null, sourceFile: string | null, targetLocation: string | null, targetFile: string | null, overwrite: boolean): void {
    const lines = [348, 1290];
    const source = this.resolve(sourceLocation, sourceFile, 'WRITE', lines);
    this.requireRegular(source, lines);
    const target = this.renameTarget(targetLocation, targetFile, lines);
    const content = this.host.read(source);
    const occupied = target !== null && this.host.status(target).kind !== 'absent' && !overwrite;
    if (target === null || content === null || occupied || this.host.create(target, content) !== 'created') throw failure(ORACLE_ERRORS.ORA_29292, lines);
    if (target !== source) this.host.remove(source);
  }

  fcopy(sourceLocation: string | null, sourceFile: string | null, targetLocation: string | null, targetFile: string | null, startLine: number | null, endLine: number | null): void {
    const lines = [270, 1243];
    const source = this.resolve(sourceLocation, sourceFile, 'READ', lines);
    const target = this.resolve(targetLocation, targetFile, 'WRITE', lines);
    this.requireRegular(source, lines);
    const content = this.host.read(source);
    if (content === null) throw failure(ORACLE_ERRORS.ORA_29283_CANNOT_OPEN, lines);
    if (this.host.status(target).kind === 'other') throw failure(ORACLE_ERRORS.ORA_29283_LINK, lines);
    const rows = content.split(NEWLINE);
    if (rows[rows.length - 1] === '') rows.pop();
    const first = Math.max(1, startLine ?? 1);
    const last = endLine ?? rows.length;
    const outcome = this.host.create(target, '');
    if (outcome !== 'created') throw failure(outcome === 'missing' ? ORACLE_ERRORS.ORA_29283 : ORACLE_ERRORS.ORA_29283_CANNOT_OPEN, lines);
    if (first > Math.max(1, rows.length) || (endLine !== null && last < first)) throw failure(ORACLE_ERRORS.ORA_29290, lines);
    this.host.create(target, rows.slice(first - 1, last).map(row => `${row}${NEWLINE}`).join(''));
  }

  fgetattr(location: string | null, filename: string | null): UtlFileAttributes {
    const absent: UtlFileAttributes = { exists: false, length: null, blockSize: null };
    try {
      const { kind, size } = this.host.status(this.resolve(location, filename, 'READ', []));
      return kind === 'regular' ? { exists: true, length: size, blockSize: BLOCK_SIZE } : absent;
    } catch (refusal) {
      if (refusal instanceof PlsqlException) return absent;
      throw refusal;
    }
  }

  private checked(id: number | null, call: CheckedCall, charset: UtlFileCharset): OpenFile | undefined {
    if (id === null) throw failure(ORACLE_ERRORS.ORA_29282, [call.file]);
    const file = this.files.get(id);
    if (file?.byteMode) throw failure(ORACLE_ERRORS.ORA_29283_BARE, [call.byteMode]);
    if (file !== undefined && file.charset !== charset) throw failure(ORACLE_ERRORS.ORA_29298, call.charset);
    return file;
  }

  private known(id: number, lines: readonly number[]): OpenFile {
    const file = this.files.get(id);
    if (file === undefined) throw failure(ORACLE_ERRORS.ORA_29282, lines);
    return file;
  }

  private readable(file: OpenFile | undefined, lines: readonly number[]): OpenFile {
    if (file === undefined) throw failure(ORACLE_ERRORS.ORA_29282, lines);
    if (file.mode !== 'R') throw failure(ORACLE_ERRORS.ORA_29283_ACCESS, lines);
    const current = this.host.read(file.path) ?? file.sourceText;
    if (current !== file.sourceText) {
      file.sourceText = current;
      file.source = octetsOf(fileTextToBytes(current));
    }
    return file;
  }

  private queue(file: OpenFile | undefined, text: string): void {
    if (file !== undefined) file.unsent += encodeText(text);
  }

  private takeUnsent(file: OpenFile): string {
    const { unsent } = file;
    file.unsent = '';
    return unsent;
  }

  private sendUnsent(file: OpenFile, line: number): void {
    if (file.unsent === '') return;
    this.send(file, file.unsent, [...SEND, line]);
    file.unsent = '';
  }

  private send(file: OpenFile, octets: string, lines: readonly number[]): void {
    const capacity = (file.byteMode ? MAX_LINE_SIZE : file.maxLineSize) + BUFFER_HEADROOM;
    if (octets.length > capacity) throw failure(ORACLE_ERRORS.ORA_29285, lines);
    if (file.mode === 'R') throw failure(ORACLE_ERRORS.ORA_29283_ACCESS, lines);
    if (file.buffer.length + octets.length > capacity) this.flush(file, lines);
    if (file.buffer.length + octets.length > capacity) throw failure(ORACLE_ERRORS.ORA_29285, lines);
    file.buffer += octets;
  }

  private flush(file: OpenFile, lines: readonly number[]): void {
    if (file.mode === 'R' || !this.settle(file)) throw failure(ORACLE_ERRORS.ORA_29285, lines);
  }

  private settle(file: OpenFile): boolean {
    if (file.mode === 'R' || file.buffer === '') return true;
    const { buffer } = file;
    const end = file.byteMode ? buffer.length : buffer.lastIndexOf(NEWLINE) + 1;
    if (!file.byteMode && buffer.split(NEWLINE).some(line => line.length >= file.maxLineSize)) {
      file.buffer = '';
      return false;
    }
    file.buffer = buffer.slice(end);
    if (end === 0 || this.host.status(file.path).kind === 'absent') return true;
    file.written += buffer.slice(0, end);
    return this.host.create(file.path, bytesToFileText(bytesOf(file.written))) === 'created';
  }

  private finish(file: OpenFile): boolean {
    if (!file.byteMode && file.buffer !== '' && !file.buffer.endsWith(NEWLINE)) file.buffer += NEWLINE;
    return this.settle(file);
  }

  private settleAll(): boolean {
    const files = [...this.files.values()];
    this.files.clear();
    return files.map(file => this.finish(file)).every(Boolean);
  }

  private openOnHost(path: string, mode: FileMode): string {
    const { kind } = this.host.status(path);
    if (kind === 'other') throw this.openFailure(ORACLE_ERRORS.ORA_29283_LINK, mode);
    if (mode === 'R' && kind === 'absent') throw this.openFailure(ORACLE_ERRORS.ORA_29283, mode);
    const content = mode === 'W' || kind === 'absent' ? '' : this.host.read(path);
    if (content === null) throw this.openFailure(ORACLE_ERRORS.ORA_29283_CANNOT_OPEN, mode);
    if (mode !== 'R') {
      const outcome = this.host.create(path, content);
      if (outcome !== 'created') throw this.openFailure(outcome === 'missing' ? ORACLE_ERRORS.ORA_29283 : ORACLE_ERRORS.ORA_29283_CANNOT_OPEN, mode);
    }
    return content;
  }

  private openFailure(template: string, mode: FileMode): PlsqlException {
    return mode === 'A'
      ? failure(template, [41, 512], failure(template, OPEN_FRAMES))
      : failure(template, [536, ...OPEN_FRAMES]);
  }

  private requireRegular(path: string, lines: readonly number[]): void {
    const { kind } = this.host.status(path);
    if (kind === 'absent') throw failure(ORACLE_ERRORS.ORA_29283, lines);
    if (kind === 'other') throw failure(ORACLE_ERRORS.ORA_29283_LINK, lines);
  }

  private renameTarget(location: string | null, filename: string | null, lines: readonly number[]): string | null {
    try {
      return this.resolve(location, filename, 'WRITE', lines);
    } catch (refusal) {
      if (refusal instanceof PlsqlException && refusal.message === ORACLE_ERRORS.ORA_29280) return null;
      throw refusal;
    }
  }

  private resolve(location: string | null, filename: string | null, access: DirectoryAccess, lines: readonly number[]): string {
    const directory = this.directory(location, access, lines);
    if (filename === null || filename === '') throw failure(ORACLE_ERRORS.ORA_29288, lines);
    return `${directory.replace(/\/+$/, '')}/${filename.slice(filename.lastIndexOf('/') + 1)}`;
  }

  private directory(location: string | null, access: DirectoryAccess, lines: readonly number[]): string {
    try {
      return this.host.directoryPath(location ?? '', access);
    } catch (refusal) {
      throw failure((refusal as Error).message, lines);
    }
  }

  private nextId(): number {
    this.opened += 1;
    return Math.imul(this.opened, 0x9e3779b1) & 0x7fffffff;
  }
}
