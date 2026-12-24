import type { CallArg, TypeRef } from './PlsqlAst';
import { PlsqlRecord, type PlsqlValue, type UtlFileApi, type UtlFileCharset, type UtlFileOpened } from './PlsqlValue';
import { PlsqlException } from './PlsqlException';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { bytesToHex } from '@/crypto/encoding';
import { PackageArguments, answered, type PackageCallSite, type PackageOutcome } from './PackageArguments';
import { RawValue } from '../functions/RawValue';

const FILE = 'FILE';
const LINE_ARGUMENTS = ['ARG1', 'ARG2', 'ARG3', 'ARG4', 'ARG5'];

const PARAMETERS: ReadonlyMap<string, readonly string[]> = new Map(Object.entries({
  FOPEN: ['LOCATION', 'FILENAME', 'OPEN_MODE', 'MAX_LINESIZE'],
  IS_OPEN: [FILE],
  FCLOSE: [FILE],
  FCLOSE_ALL: [],
  GET_LINE: [FILE, 'BUFFER', 'LEN'],
  PUT: [FILE, 'BUFFER'],
  NEW_LINE: [FILE, 'LINES'],
  PUT_LINE: [FILE, 'BUFFER', 'AUTOFLUSH'],
  PUTF: [FILE, 'FORMAT', ...LINE_ARGUMENTS],
  FFLUSH: [FILE],
  PUT_RAW: [FILE, 'BUFFER', 'AUTOFLUSH'],
  GET_RAW: [FILE, 'BUFFER', 'LEN'],
  FSEEK: [FILE, 'ABSOLUTE_OFFSET', 'RELATIVE_OFFSET'],
  FREMOVE: ['LOCATION', 'FILENAME'],
  FCOPY: ['SRC_LOCATION', 'SRC_FILENAME', 'DEST_LOCATION', 'DEST_FILENAME', 'START_LINE', 'END_LINE'],
  FGETATTR: ['LOCATION', 'FILENAME', 'FEXISTS', 'FILE_LENGTH', 'BLOCK_SIZE'],
  FGETPOS: [FILE],
  FRENAME: ['SRC_LOCATION', 'SRC_FILENAME', 'DEST_LOCATION', 'DEST_FILENAME', 'OVERWRITE'],
}));

const NATIONAL = '_NCHAR';
const NATIONAL_ROUTINES = new Set(['FOPEN', 'GET_LINE', 'PUT', 'PUT_LINE', 'PUTF']);

const field = (name: string): TypeRef => ({ name, args: [] });

function fileRecord(opened: UtlFileOpened | null): PlsqlRecord {
  const record = new PlsqlRecord('UTL_FILE.FILE_TYPE');
  record.fields.set('ID', { type: field('BINARY_INTEGER'), value: opened?.id ?? null, constant: false });
  record.fields.set('DATATYPE', { type: field('BINARY_INTEGER'), value: opened?.datatype ?? null, constant: false });
  record.fields.set('BYTE_MODE', { type: field('BOOLEAN'), value: opened?.byteMode ?? null, constant: false });
  return record;
}

const hexToBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], pair => parseInt(pair, 16));

function formatted(format: string, values: readonly string[]): string {
  let next = 0;
  return format.replace(/%s|\\n/g, marker => (marker === '%s' ? values[next++] ?? '' : '\n'));
}

export class UtlFilePackage {
  constructor(private readonly api: UtlFileApi) {}

  call(member: string, args: readonly CallArg[], site: PackageCallSite): PackageOutcome {
    const national = member.endsWith(NATIONAL) && NATIONAL_ROUTINES.has(member.slice(0, -NATIONAL.length));
    const routine = national ? member.slice(0, -NATIONAL.length) : member;
    const parameters = PARAMETERS.get(routine);
    if (parameters === undefined) throw new PlsqlException('USER_DEFINED', 6550, oracleError(ORACLE_ERRORS.PLS_00302, member));
    const charset: UtlFileCharset = national ? 'NCHAR' : 'CHAR';
    const given = new PackageArguments(parameters, args, site);
    const text = (name: string): string | null => given.text(name);
    const number = (name: string): number | null => given.number(name);
    const flag = (name: string): boolean => given.flag(name);
    const assign = (name: string, result: PlsqlValue): void => given.assign(name, result);
    const file = (): number | null => {
      const handle = given.value(FILE);
      const id = handle instanceof PlsqlRecord ? handle.fields.get('ID')?.value ?? null : null;
      return id === null ? null : Number(id);
    };
    const done = answered;

    switch (routine) {
      case 'FOPEN': return done(fileRecord(this.api.fopen(text('LOCATION'), text('FILENAME'), text('OPEN_MODE'), number('MAX_LINESIZE'), charset)));
      case 'IS_OPEN': return done(file() !== null);
      case 'FCLOSE': this.api.fclose(file()); assign(FILE, fileRecord(null)); return done();
      case 'FCLOSE_ALL': this.api.fcloseAll(); return done();
      case 'GET_LINE': assign('BUFFER', this.api.getLine(file(), number('LEN'), charset) || null); return done();
      case 'PUT': this.api.put(file(), text('BUFFER') ?? '', charset); return done();
      case 'NEW_LINE': this.api.newLine(file(), !given.has('LINES') ? 1 : number('LINES') ?? 0); return done();
      case 'PUT_LINE': this.api.putLine(file(), text('BUFFER') ?? '', flag('AUTOFLUSH'), charset); return done();
      case 'PUTF': this.api.putf(file(), formatted(text('FORMAT') ?? '', LINE_ARGUMENTS.map(name => text(name) ?? '')), charset); return done();
      case 'FFLUSH': this.api.fflush(file()); return done();
      case 'PUT_RAW': this.api.putRaw(file(), hexToBytes(text('BUFFER') ?? ''), flag('AUTOFLUSH')); return done();
      case 'GET_RAW': {
        const taken = this.api.getRaw(file(), number('LEN'));
        assign('BUFFER', taken.length === 0 ? null : new RawValue(bytesToHex(taken)) as unknown as PlsqlValue);
        return done();
      }
      case 'FSEEK': this.api.fseek(file(), number('ABSOLUTE_OFFSET'), number('RELATIVE_OFFSET')); return done();
      case 'FREMOVE': this.api.fremove(text('LOCATION'), text('FILENAME')); return done();
      case 'FCOPY':
        this.api.fcopy(text('SRC_LOCATION'), text('SRC_FILENAME'), text('DEST_LOCATION'), text('DEST_FILENAME'), number('START_LINE'), number('END_LINE'));
        return done();
      case 'FGETATTR': {
        const { exists, length, blockSize } = this.api.fgetattr(text('LOCATION'), text('FILENAME'));
        assign('FEXISTS', exists);
        assign('FILE_LENGTH', length);
        assign('BLOCK_SIZE', blockSize);
        return done();
      }
      case 'FGETPOS': return done(this.api.fgetpos(file()));
      case 'FRENAME':
        this.api.frename(text('SRC_LOCATION'), text('SRC_FILENAME'), text('DEST_LOCATION'), text('DEST_FILENAME'), flag('OVERWRITE'));
        return done();
      default: return { handled: false };
    }
  }
}
