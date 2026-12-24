import { hexPrintLines } from './TcpdumpHex';

const TRUNCATED = ' [|forces]';
const HEADER_BYTES = 24;
const TLV_HEADER_BYTES = 4;
const ILV_HEADER_BYTES = 8;
const ALIGNMENT = 4;
const OPERATION_MINIMUM_SIZE = 8;
const PATH_DESCRIPTION_SIZE = 12;
const RESULT_BYTES = 4;
const REDIRECT_MINIMUM = 8;
const LFB_SELECTOR_MINIMUM = 12;
const LFB_SELECTOR_OFFSET = 8;
const TEARDOWN_BYTES = 4;
const TEARDOWN_MAXIMUM = 255;
const RESPONSE_BYTES = 4;
const RESPONSE_MAXIMUM = 3;

const ZERO_TTLV = 0x01;
const ZERO_MORE_TTLV = 0x02;
const ONE_MORE_TTLV = 0x04;
const ONE_TLV = 0x10;
const TWO_TLV = 0x20;
const MAX_TLV = 0xf0;
const TTLV_T1 = ONE_MORE_TTLV | ONE_TLV;
const TTLV_T2 = ONE_MORE_TTLV | MAX_TLV;

const B_FULLD = 0x1;
const B_SPARD = 0x2;
const B_RESTV = 0x4;
const B_KEYIN = 0x8;
const B_APPND = 0x10;
const B_TRNG = 0x20;

const OP_SET = 1;
const OP_SETPROP = 2;
const OP_SETRESP = 3;
const OP_SETPRESP = 4;
const OP_DEL = 5;
const OP_DELRESP = 6;
const OP_GET = 7;
const OP_GETPROP = 8;
const OP_GETRESP = 9;
const OP_GETPRESP = 10;
const OP_REPORT = 11;
const OP_COMMIT = 12;
const OP_RCOMMIT = 13;
const OP_RTRCOMP = 14;
const OP_MAX = 14;
const bit = (operation: number): number => 1 << (operation - 1);

const ASSOCIATION_OPERATIONS = bit(OP_REPORT);
const CONFIG_OPERATIONS = bit(OP_SET) | bit(OP_SETPROP) | bit(OP_DEL) | bit(OP_COMMIT) | bit(OP_RTRCOMP);
const CONFIG_RESPONSE_OPERATIONS = bit(OP_SETRESP) | bit(OP_SETPRESP) | bit(OP_DELRESP) | bit(OP_RCOMMIT);
const QUERY_OPERATIONS = bit(OP_GET) | bit(OP_GETPROP);
const QUERY_RESPONSE_OPERATIONS = bit(OP_GETRESP) | bit(OP_GETPRESP);
const EVENT_OPERATIONS = bit(OP_REPORT);

const TLV_REDIRECT = 0x0001;
const TLV_PATH_DATA = 0x0110;
const TLV_KEY_INFO = 0x0111;
const TLV_FULL_DATA = 0x0112;
const TLV_SPARSE_DATA = 0x0113;
const TLV_RESULT = 0x0114;
const TLV_METADATA = 0x0115;
const TLV_REDIRECT_DATA = 0x0116;

const INVALID_RLEN = 1;
const INVALID_STLN = 2;
const INVALID_LTLN = 3;
const INVALID_ALEN = 4;

const SELECT_KEY = 1;
const SELECT_TABLE_RANGE = 2;
const TABLE_APPEND = 4;

type Table = Readonly<Record<number, string>>;

const ACKS: Table = { 0: 'NoACK', 1: 'SuccessACK', 2: 'FailureACK', 3: 'AlwaysACK' };
const EXECUTION_MODES: Table = { 0: 'EMReserved', 1: 'execute-all-or-none', 2: 'execute-until-failure', 3: 'continue-execute-on-failure' };
const ATOMICITY: Table = { 0: 'Standalone', 1: '2PCtransaction' };
const TRANSACTION_PHASES: Table = { 0: 'StartofTransaction', 1: 'MiddleofTransaction', 2: 'EndofTransaction', 3: 'abort' };
const LFBS: Table = { 0: 'Invalid TLV', 1: 'FEObj LFB', 2: 'FEProtoObj LFB' };
const TLV_NAMES: Table = {
  0x0000: 'Invalid TLV', 0x0001: 'REDIRECT TLV', 0x0010: 'ASResult TLV', 0x0011: 'ASTreason TLV', 0x1000: 'LFBselect TLV', 0x0110: 'PATH-DATA TLV',
  0x0111: 'KEYINFO TLV', 0x0112: 'FULLDATA TLV', 0x0113: 'SPARSEDATA TLV', 0x0114: 'RESULT TLV', 0x0115: 'METADATA TLV', 0x0116: 'REDIRECTDATA TLV',
};
const TLV_ERRORS: Table = { 1: 'Invalid total length', 2: 'xLV too short', 3: 'xLV too long', 4: 'data padding missing' };
const RESULT_CODES: Table = {
  0: 'SUCCESS', 1: 'INVALID HEADER', 2: 'LENGTH MISMATCH', 3: 'VERSION MISMATCH', 4: 'INVALID DESTINATION PID', 5: 'LFB UNKNOWN', 6: 'LFB NOT FOUND',
  7: 'LFB INSTANCE ID NOT FOUND', 8: 'INVALID PATH', 9: 'COMPONENT DOES NOT EXIST', 10: 'EXISTS ALREADY', 11: 'NOT FOUND', 12: 'READ ONLY',
  13: 'INVALID ARRAY CREATION', 14: 'VALUE OUT OF RANGE', 15: 'CONTENTS TOO LONG', 16: 'INVALID PARAMETERS', 17: 'INVALID MESSAGE TYPE', 18: 'INVALID FLAGS',
  19: 'INVALID TLV', 20: 'EVENT ERROR', 21: 'NOT SUPPORTED', 22: 'MEMORY ERROR', 23: 'INTERNAL ERROR', 255: 'UNSPECIFIED ERROR',
};

type PrintFunction = (printer: Printer, pptr: number, len: number, opMask: number, indent: number) => number;

interface MessageType {
  readonly value: number;
  readonly flags: number;
  readonly opMask: number;
  readonly name: string;
  readonly print: PrintFunction | null;
}

interface OperationType {
  readonly flags: number;
  readonly opMask: number;
  readonly name: string;
  readonly print: PrintFunction | null;
}

class Hard extends Error {}

function u32(value: number): number {
  return value >>> 0;
}

function align(length: number): number {
  return u32((length + ALIGNMENT - 1) & ~(ALIGNMENT - 1));
}

function name(table: Table, value: number): string {
  return table[value] ?? `#${value | 0}`;
}

function hex(value: number | bigint): string {
  return value.toString(16);
}

function indentText(indent: number, newlinePrefix: boolean): string {
  let count = Math.min(indent, 255);
  let text = '';
  if (newlinePrefix) {
    text = '\n';
    count--;
  }
  return text + ' '.repeat(Math.max(0, count));
}

function tlvValid(tlvLength: number, remaining: number): number {
  if (remaining < TLV_HEADER_BYTES) return INVALID_RLEN;
  if (tlvLength < TLV_HEADER_BYTES) return INVALID_STLN;
  if (tlvLength > remaining) return INVALID_LTLN;
  if (remaining < align(tlvLength)) return INVALID_ALEN;
  return 0;
}

function topTlvValid(type: number): boolean {
  if (type > 0) {
    if (type === 1 || type === 0x1000) return true;
    if (type >= 0x10 && type <= 0x11) return true;
    if (type >= 0x110 && type <= 0x116) return true;
  }
  return false;
}

function messageValid(type: number): boolean {
  if (type > 0) {
    if (type >= 0x7 && type <= 0xe) return false;
    if (type === 0x10) return false;
    if (type > 0x14) return false;
    return true;
  }
  return false;
}

function nodeName(node: number): string {
  if (node <= 0x3fffffff) return 'FE';
  if (node >= 0x40000000 && node <= 0x7fffffff) return 'CE';
  if (node >= 0xc0000000 && node <= 0xffffffef) return 'AllMulticast';
  if (node === 0xfffffffd) return 'AllCEsBroadcast';
  if (node === 0xfffffffe) return 'AllFEsBroadcast';
  if (node === 0xffffffff) return 'AllBroadcast';
  return 'ForCESreserved';
}

function operationValid(operation: number, mask: number): boolean {
  if (operation === 0) return false;
  if (operation <= OP_MAX) return ((1 << (operation - 1)) & mask) !== 0;
  return operation >= 0x8000;
}

function pathDataValid(type: number): boolean {
  return type >= TLV_PATH_DATA && type <= TLV_RESULT;
}

class Printer {
  out = '';

  constructor(readonly bytes: readonly number[], readonly verbose: number) {}

  u8(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Hard();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return u32((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3));
  }

  u64(at: number): bigint {
    return (BigInt(this.u32(at)) << 32n) | BigInt(this.u32(at + 4));
  }

  fits(at: number, size: number): boolean {
    return at + size <= this.bytes.length;
  }

  emit(text: string): void {
    this.out += text;
  }

  trunc(): number {
    this.out += TRUNCATED;
    return -1;
  }

  hexPrint(ident: string, at: number, length: number): void {
    const available = Math.max(0, this.bytes.length - at);
    this.out += hexPrintLines(this.bytes.slice(at, at + Math.min(length, available)), ident);
    if (length > available) throw new Hard();
  }
}

function result(p: Printer, pptr: number, len: number, _mask: number, indent: number): number {
  const tdp = pptr + TLV_HEADER_BYTES;
  const dataLength = u32(len - TLV_HEADER_BYTES);
  if (dataLength !== RESULT_BYTES) {
    p.emit(`illegal RESULT-TLV: ${dataLength} bytes!\n`);
    return -1;
  }
  if (!p.fits(tdp, 4)) return p.trunc();
  const code = p.u8(tdp);
  if (code >= 0x18 && code <= 0xfe) {
    p.emit(`illegal reserved result code: 0x${hex(code)}!\n`);
    return -1;
  }
  if (p.verbose >= 3) p.emit(`${indentText(indent, false)}  Result: ${name(RESULT_CODES, code)} (code 0x${hex(code)})\n`);
  return 0;
}

function fullData(p: Printer, pptr: number, len: number, _mask: number, indent: number): number {
  const tdp = pptr + TLV_HEADER_BYTES;
  const remaining = u32(len - TLV_HEADER_BYTES);
  if (!p.fits(pptr, 4)) return p.trunc();
  if (p.u16(pptr) !== TLV_FULL_DATA) {
    p.emit('Error: expecting FULLDATA!\n');
    return -1;
  }
  if (p.verbose >= 3) {
    const ib = indentText(indent + 2, true);
    p.emit(`${ib.slice(1)}[`);
    p.hexPrint(ib, tdp, remaining);
    p.emit(`\n${ib.slice(1)}]`);
  }
  return 0;
}

function sparseDataIlv(p: Printer, pptr: number, len: number, _mask: number, indentIn: number): number {
  if (len < ILV_HEADER_BYTES) {
    p.emit('Error: BAD SPARSEDATA-TLV!\n');
    return -1;
  }
  let remaining = len;
  let ilv = pptr;
  const indent = indentIn + 1;
  while (remaining !== 0) {
    const ib = indentText(indent, true);
    const tdp = ilv + ILV_HEADER_BYTES;
    const invalid = ilvValid(p, ilv, remaining);
    if (invalid) {
      p.emit(`Error: ${name(TLV_ERRORS, invalid)}, rlen ${remaining}\n`);
      return -1;
    }
    if (p.verbose >= 3) {
      const ilvLength = p.u32(ilv + 4);
      p.emit(`\n${ib.slice(1)} ILV: type ${hex(p.u32(ilv))} length ${ilvLength}\n`);
      p.hexPrint('\t\t[', tdp, u32(ilvLength - ILV_HEADER_BYTES));
    }
    const step = align(p.u32(ilv + 4));
    remaining = u32(remaining - step);
    ilv += step;
  }
  return 0;
}

function sparseData(p: Printer, pptr: number, len: number, mask: number, indent: number): number {
  const tdp = pptr + TLV_HEADER_BYTES;
  const remaining = u32(len - TLV_HEADER_BYTES);
  if (!p.fits(pptr, 4)) return p.trunc();
  if (p.u16(pptr) !== TLV_SPARSE_DATA) {
    p.emit('Error: expecting SPARSEDATA!\n');
    return -1;
  }
  return sparseDataIlv(p, tdp, remaining, mask, indent);
}

function ilvValid(p: Printer, ilv: number, remaining: number): number {
  if (remaining < ILV_HEADER_BYTES) return INVALID_RLEN;
  const length = p.u32(ilv + 4);
  if (length < ILV_HEADER_BYTES) return INVALID_STLN;
  if (length > remaining) return INVALID_LTLN;
  if (remaining < align(length)) return INVALID_ALEN;
  return 0;
}

function keyInfo(p: Printer, pptr: number, len: number, mask: number, indent: number): number {
  const tdp = pptr + TLV_HEADER_BYTES;
  const keyTlv = tdp + 4;
  const id = p.u32(tdp);
  p.emit(`${indentText(indent, false)}Keyinfo: Key 0x${hex(id)}\n`);
  const type = p.u16(keyTlv);
  let tll = p.u16(keyTlv + 2);
  const invalid = tlvValid(tll, len);
  if (invalid) {
    p.emit(`${name(TLV_ERRORS, invalid)} TLV type 0x${hex(type)} len ${tll}\n`);
    return -1;
  }
  tll = p.u16(keyTlv + 2);
  return fullData(p, keyTlv + TLV_HEADER_BYTES, tll, mask, indent);
}

const PATH_DATA_OPS: readonly { readonly value: number; readonly opMask: number; readonly name: string; readonly print: PrintFunction }[] = [
  { value: TLV_KEY_INFO, opMask: 0, name: 'KEYINFO TLV', print: keyInfo },
  { value: TLV_FULL_DATA, opMask: B_FULLD, name: 'FULLDATA TLV', print: fullData },
  { value: TLV_SPARSE_DATA, opMask: B_SPARD, name: 'SPARSEDATA TLV', print: sparseData },
  { value: TLV_RESULT, opMask: B_RESTV, name: 'RESULT TLV', print: result },
  { value: TLV_PATH_DATA, opMask: 0, name: 'Inner PATH-DATA TLV', print: (p, pptr, len, mask, indent) => recursivePathData(p, pptr, len, mask, indent) },
];

function checkOperationType(p: Printer, type: number, mask: number, operationMask: number): void {
  if (type === TLV_PATH_DATA) return;
  if (mask & B_KEYIN) {
    if (type !== TLV_KEY_INFO) p.emit('Based on flags expected KEYINFO TLV!\n');
  } else if (!(mask & operationMask)) {
    p.emit(`Illegal DATA encoding for type 0x${hex(type)} programmed ${hex(operationMask)} got ${hex(mask)}\n`);
  }
}

function pathDataContent(p: Printer, startPptr: number, startLen: number, idCount: number, maskIn: number, indent: number): number {
  let pptr = startPptr;
  let len = startLen;
  const mask = maskIn;
  const ib = indentText(indent, false);
  if (mask & B_APPND && p.verbose >= 3) p.emit(`${ib}TABLE APPEND\n`);
  for (let i = 0; i < idCount; i++) {
    if (!p.fits(pptr, 4)) return p.trunc();
    if (len < 4) return p.trunc();
    const id = p.u32(pptr);
    if (p.verbose >= 3) p.emit(`${ib}ID#${String(i + 1).padStart(2, '0')}: ${id}\n`);
    len = u32(len - 4);
    pptr += 4;
  }
  if (mask & (B_TRNG | B_KEYIN)) {
    if (mask & B_TRNG) {
      if (len < PATH_DESCRIPTION_SIZE) {
        p.emit(`pathlength ${len} with key/range too short ${PATH_DESCRIPTION_SIZE}\n`);
        return -1;
      }
      pptr += TLV_HEADER_BYTES;
      len = u32(len - TLV_HEADER_BYTES);
      const start = p.u32(pptr);
      pptr += 4;
      len = u32(len - 4);
      const end = p.u32(pptr);
      pptr += 4;
      len = u32(len - 4);
      if (p.verbose >= 3) p.emit(`${ib}Table range: [${start},${end}]\n`);
    }
    if (mask & B_KEYIN) {
      if (len < PATH_DESCRIPTION_SIZE) {
        p.emit(`pathlength ${len} with key/range too short ${PATH_DESCRIPTION_SIZE}\n`);
        return -1;
      }
      pptr += 4;
      len = u32(len - 4);
      const keyTlv = pptr;
      pptr += TLV_HEADER_BYTES;
      len = u32(len - TLV_HEADER_BYTES);
      let keyLength = p.u16(keyTlv + 2);
      if (keyLength < TLV_HEADER_BYTES) {
        p.emit(`key content length ${keyLength} < ${TLV_HEADER_BYTES}\n`);
        return -1;
      }
      keyLength -= TLV_HEADER_BYTES;
      if (len < keyLength) {
        p.emit('key content too short\n');
        return -1;
      }
      pptr += keyLength;
      len = u32(len - keyLength);
    }
  }
  if (len) {
    const pdTlv = pptr;
    const type = p.u16(pdTlv);
    const tlvLength = p.u16(pdTlv + 2);
    const invalid = tlvValid(tlvLength, len);
    let pad = 0;
    let bad = false;
    if (invalid) {
      p.emit(`${name(TLV_ERRORS, invalid)} Outstanding bytes ${len} for TLV type 0x${hex(type)} TLV len ${tlvLength}\n`);
      bad = true;
    } else {
      const tll = tlvLength - TLV_HEADER_BYTES;
      const aligned = align(tlvLength);
      if (aligned > tlvLength) {
        if (aligned > len) p.emit(`Invalid padded pathdata TLV type 0x${hex(type)} len ${tlvLength} missing ${aligned - len} pad bytes\n`);
        else pad = aligned - tlvLength;
      }
      if (pathDataValid(type)) {
        const ops = PATH_DATA_OPS.find((candidate) => candidate.value === type)!;
        if (p.verbose >= 3 && ops.value !== TLV_PATH_DATA) {
          if (pad) p.emit(`${ib}  ${ops.name} (Length ${tlvLength} DataLen ${tll} pad ${pad} Bytes)\n`);
          else p.emit(`${ib}  ${ops.name} (Length ${tlvLength} DataLen ${tll} Bytes)\n`);
        }
        checkOperationType(p, type, mask, ops.opMask);
        if (ops.print(p, pdTlv, tll + pad + TLV_HEADER_BYTES, mask, indent + 2) === -1) return -1;
        len = u32(len - (TLV_HEADER_BYTES + pad + tll));
      } else {
        p.emit(`Invalid path data content type 0x${hex(type)} len ${tlvLength}\n`);
        bad = true;
      }
    }
    if (bad && tlvLength) {
      p.hexPrint('Bad Data val\n\t  [', pptr, len);
      p.emit(']\n');
      return -1;
    }
  }
  return len;
}

function pathData(p: Printer, startPptr: number, startLen: number, maskIn: number, indent: number): number {
  let mask = maskIn;
  const ib = indentText(indent, false);
  if (!p.fits(startPptr, 4)) return p.trunc();
  if (startLen < 4) return p.trunc();
  if (p.verbose >= 3) p.emit(`\n${ib}Pathdata: Flags 0x${hex(p.u16(startPptr))} ID count ${p.u16(startPptr + 2)}\n`);
  const flags = p.u16(startPptr);
  if (flags & SELECT_KEY) mask |= B_KEYIN;
  if (flags & SELECT_TABLE_RANGE) mask |= B_TRNG;
  if (flags & TABLE_APPEND) mask |= B_APPND;
  let pptr = startPptr + 4;
  let len = u32(startLen - 4);
  const idCount = p.u16(startPptr + 2);
  const minimum = idCount * 4;
  if (len < minimum) {
    p.emit(`\t\t\ttruncated IDs expected ${minimum}B got ${len}B\n`);
    p.hexPrint('\t\t\tID Data[', pptr, len);
    p.emit(']\n');
    return -1;
  }
  if (mask & B_TRNG && mask & B_KEYIN) {
    p.emit('\t\t\tIllegal to have both Table ranges and keys\n');
    return -1;
  }
  const more = pathDataContent(p, pptr, len, idCount, mask, indent);
  if (more > 0) {
    const consumed = len - more;
    pptr += consumed;
    len = more;
    return recursivePathData(p, pptr, len, mask, indent + 1);
  }
  return 0;
}

function generalOperation(p: Printer, pptr: number, len: number, mask: number, indent: number): number {
  const type = p.u16(pptr);
  const tlvLength = p.u16(pptr + 2);
  const invalid = tlvValid(tlvLength, len);
  p.emit(`genoptlvprint - ${name(TLV_NAMES, type)} TLV type 0x${hex(type)} len ${tlvLength}\n`);
  if (!invalid) {
    if (!topTlvValid(type)) {
      p.emit(`${name(TLV_ERRORS, invalid)} TLV type 0x${hex(type)} len ${tlvLength}\n`);
      return -1;
    }
    if (p.verbose >= 3) p.emit(`${indentText(indent, false)}${name(TLV_NAMES, type)}, length ${tlvLength} (data length ${tlvLength - TLV_HEADER_BYTES} Bytes)`);
    return pathData(p, pptr + TLV_HEADER_BYTES, tlvLength - TLV_HEADER_BYTES, mask, indent + 1);
  }
  p.emit(`\t\t\tInvalid ForCES TLV type=${hex(type)}`);
  return -1;
}

function recursivePathData(p: Printer, pptr: number, len: number, mask: number, indent: number): number {
  let tlv = pptr;
  let remaining = len;
  while (remaining !== 0) {
    const tlvLength = p.u16(tlv + 2);
    if (tlvValid(tlvLength, remaining)) break;
    const ib = indentText(indent, false);
    const type = p.u16(tlv);
    if (p.verbose >= 3) p.emit(`${ib}${name(TLV_NAMES, type)}, length ${tlvLength} (data encapsulated ${tlvLength - TLV_HEADER_BYTES} Bytes)`);
    if (pathData(p, tlv + TLV_HEADER_BYTES, tlvLength - TLV_HEADER_BYTES, mask, indent + 1) === -1) return -1;
    const step = align(p.u16(tlv + 2));
    remaining = u32(remaining - step);
    tlv += step;
  }
  if (remaining) {
    p.emit(`\n\t\tMessy PATHDATA TLV header, type (0x${hex(p.u16(tlv))})\n\t\texcess of ${u32(remaining - p.u16(tlv + 2))} Bytes `);
    return -1;
  }
  return 0;
}

function invalidOperation(p: Printer, pptr: number, len: number, _mask: number, indent: number): number {
  const ib = indentText(indent, true);
  if (p.verbose >= 3) {
    p.emit(`${ib.slice(1)}Data[`);
    p.hexPrint(ib, pptr, len);
    p.emit(`${ib}]\n`);
  }
  return -1;
}

const OPERATIONS: readonly OperationType[] = [
  { flags: ZERO_TTLV, opMask: 0, name: 'Invalid OPTLV', print: invalidOperation },
  { flags: TTLV_T2, opMask: B_FULLD | B_SPARD, name: ' Set', print: recursivePathData },
  { flags: TTLV_T2, opMask: B_FULLD | B_SPARD, name: ' SetProp', print: recursivePathData },
  { flags: TTLV_T2, opMask: B_RESTV, name: ' SetResp', print: recursivePathData },
  { flags: TTLV_T2, opMask: B_RESTV, name: ' SetPropResp', print: recursivePathData },
  { flags: ZERO_TTLV, opMask: 0, name: ' Del', print: recursivePathData },
  { flags: TTLV_T2, opMask: B_RESTV, name: ' DelResp', print: recursivePathData },
  { flags: ZERO_TTLV, opMask: 0, name: ' Get', print: recursivePathData },
  { flags: ZERO_TTLV, opMask: 0, name: ' GetProp', print: recursivePathData },
  { flags: TTLV_T2, opMask: B_FULLD | B_SPARD | B_RESTV, name: ' GetResp', print: recursivePathData },
  { flags: TTLV_T2, opMask: B_FULLD | B_RESTV, name: ' GetPropResp', print: recursivePathData },
  { flags: TTLV_T2, opMask: B_FULLD | B_SPARD, name: ' Report', print: recursivePathData },
  { flags: ZERO_TTLV, opMask: 0, name: ' Commit', print: null },
  { flags: TTLV_T1, opMask: B_RESTV, name: ' RCommit', print: generalOperation },
  { flags: ZERO_TTLV, opMask: 0, name: ' RTRCOMP', print: null },
];

function operationType(operation: number): OperationType {
  return operation > OP_MAX || operation === 0 ? OPERATIONS[0] : OPERATIONS[operation];
}

function operationTlv(p: Printer, otlv: number, indent: number): number {
  const dp = otlv + TLV_HEADER_BYTES;
  const type = p.u16(otlv);
  const tll = u32(p.u16(otlv + 2) - TLV_HEADER_BYTES);
  const ops = operationType(type);
  if (p.verbose >= 3) p.emit(`${indentText(indent, false)}Oper TLV ${ops.name}(0x${hex(type)}) length ${p.u16(otlv + 2)}\n`);
  if (tll < OPERATION_MINIMUM_SIZE) {
    p.emit(`\t\tOper TLV ${ops.name}(0x${hex(type)}) length ${p.u16(otlv + 2)}\n`);
    p.emit(`\t\tTruncated data size ${tll} minimum required ${OPERATION_MINIMUM_SIZE}\n`);
    return invalidOperation(p, dp, tll, ops.opMask, indent);
  }
  return ops.print === null ? 0 : ops.print(p, dp, tll, ops.opMask, indent + 1);
}

function teardown(p: Printer, pptr: number, len: number, _mask: number, indent: number): number {
  const ib = indentText(indent, false);
  const dataLength = u32(len - TLV_HEADER_BYTES);
  if (dataLength !== TEARDOWN_BYTES) {
    p.emit(`illegal ASTresult-TLV: ${dataLength} bytes!\n`);
    return -1;
  }
  const code = p.u32(pptr);
  if (code > TEARDOWN_MAXIMUM) {
    p.emit(`illegal ASTresult result code: ${code}!\n`);
    return -1;
  }
  if (p.verbose >= 3) {
    const reasons: Table = { 0: 'Normal Teardown', 1: 'Loss of Heartbeats', 2: 'Out of bandwidth', 3: 'Out of Memory', 4: 'Application Crash' };
    p.emit(`Teardown reason:\n${ib}${reasons[code] ?? 'Unknown Teardown reason'}(${hex(code)})\n${ib}`);
  }
  return 0;
}

function associationResponse(p: Printer, pptr: number, len: number, _mask: number, indent: number): number {
  const ib = indentText(indent, false);
  const dataLength = u32(len - TLV_HEADER_BYTES);
  if (dataLength !== RESPONSE_BYTES) {
    p.emit(`illegal ASRresult-TLV: ${dataLength} bytes!\n`);
    return -1;
  }
  const code = p.u32(pptr);
  if (code > RESPONSE_MAXIMUM) {
    p.emit(`illegal ASRresult result code: ${code}!\n`);
    return -1;
  }
  if (p.verbose >= 3) {
    const reasons: Table = { 0: 'Success ', 1: 'FE ID invalid ', 2: 'permission denied ' };
    p.emit(`\n${ib}${reasons[code] ?? 'Unknown '}(${hex(code)})\n${ib}`);
  }
  return 0;
}

function metadataIlv(p: Printer, pptr: number, indent: number): void {
  const ib = indentText(indent, false);
  const remaining = u32(p.u32(pptr + 4) - ILV_HEADER_BYTES);
  p.emit(`${ib}MetaID 0x${hex(p.u32(pptr))} length ${p.u32(pptr + 4)}\n`);
  if (p.verbose >= 3) {
    p.hexPrint('\t\t[', pptr + ILV_HEADER_BYTES, remaining);
    p.emit(' ]\n');
  }
}

function metadataTlv(p: Printer, pptr: number, len: number, indent: number): void {
  const ib = indentText(indent, false);
  let remaining = u32(len - TLV_HEADER_BYTES);
  let ilv = pptr;
  p.emit(`\n${ib} METADATA length ${remaining}\n`);
  while (remaining !== 0) {
    if (ilvValid(p, ilv, remaining)) break;
    metadataIlv(p, ilv, indent + 1);
    const step = align(p.u32(ilv + 4));
    remaining = u32(remaining - step);
    ilv += step;
  }
}

function redirectData(p: Printer, pptr: number, len: number, indent: number): void {
  const ib = indentText(indent, false);
  const remaining = u32(len - TLV_HEADER_BYTES);
  p.emit(`\n${ib} Redirect Data length ${remaining}\n`);
  if (p.verbose >= 3) {
    p.emit('\t\t[');
    p.hexPrint('\n\t\t', pptr, remaining);
    p.emit('\n\t\t]');
  }
}

function redirect(p: Printer, pptr: number, len: number, _mask: number, indentIn: number): number {
  const dataLength = u32(len - TLV_HEADER_BYTES);
  if (dataLength <= REDIRECT_MINIMUM) {
    p.emit(`\n\t\ttruncated Redirect TLV: ${u32(REDIRECT_MINIMUM - dataLength)} bytes missing! `);
    return -1;
  }
  let remaining = dataLength;
  let tlv = pptr;
  const indent = indentIn + 1;
  while (remaining !== 0) {
    const type = p.u16(tlv);
    const tlvLength = p.u16(tlv + 2);
    if (tlvValid(tlvLength, remaining)) {
      p.emit('Bad Redirect data\n');
      break;
    }
    if (type === TLV_METADATA) metadataTlv(p, tlv + TLV_HEADER_BYTES, tlvLength, indent);
    else if (type === TLV_REDIRECT_DATA) redirectData(p, tlv + TLV_HEADER_BYTES, tlvLength, indent);
    else p.emit(`Unknown REDIRECT TLV 0x${hex(type)} len ${tlvLength}\n`);
    const step = align(p.u16(tlv + 2));
    remaining = u32(remaining - step);
    tlv += step;
  }
  if (remaining) {
    p.emit(`\n\t\tMessy Redirect TLV header, type (0x${hex(p.u16(tlv))})\n\t\texcess of ${u32(remaining - p.u16(tlv + 2))} Bytes `);
    return -1;
  }
  return 0;
}

function lfbSelect(p: Printer, pptr: number, len: number, mask: number, indentIn: number): number {
  const ib = indentText(indentIn, false);
  const dataLength = u32(len - TLV_HEADER_BYTES);
  if (dataLength <= LFB_SELECTOR_MINIMUM) {
    p.emit(`\n\t\ttruncated lfb selector: ${u32(LFB_SELECTOR_MINIMUM - dataLength)} bytes missing! `);
    return -1;
  }
  let remaining = u32(dataLength - LFB_SELECTOR_OFFSET);
  if (!p.fits(pptr, 8)) return p.trunc();
  if (p.verbose >= 3) p.emit(`\n${ib}${name(LFBS, p.u32(pptr))}(Classid ${hex(p.u32(pptr))}) instance ${hex(p.u32(pptr + 4))}\n`);
  let otlv = pptr + LFB_SELECTOR_OFFSET;
  const indent = indentIn + 1;
  while (remaining !== 0) {
    const type = p.u16(otlv);
    const tlvLength = p.u16(otlv + 2);
    if (tlvValid(tlvLength, remaining)) break;
    if (operationValid(type, mask)) {
      operationTlv(p, otlv, indent);
    } else {
      if (p.verbose < 3) p.emit('\n');
      p.emit(`\t\tINValid oper-TLV type 0x${hex(type)} length ${tlvLength} for this ForCES message\n`);
      invalidOperation(p, otlv, remaining, 0, indent);
    }
    const step = align(p.u16(otlv + 2));
    remaining = u32(remaining - step);
    otlv += step;
  }
  if (remaining) {
    p.emit(`\n\t\tMessy oper TLV header, type (0x${hex(p.u16(otlv))})\n\t\texcess of ${u32(remaining - p.u16(otlv + 2))} Bytes `);
    return -1;
  }
  return 0;
}

const MESSAGES: readonly MessageType[] = [
  { value: 0x0, flags: ZERO_TTLV, opMask: 0, name: 'Invalid message', print: null },
  { value: 0x1, flags: ZERO_MORE_TTLV | TWO_TLV, opMask: ASSOCIATION_OPERATIONS, name: 'Association Setup', print: lfbSelect },
  { value: 0x2, flags: TTLV_T1, opMask: 0, name: 'Association TearDown', print: teardown },
  { value: 0x3, flags: TTLV_T2, opMask: CONFIG_OPERATIONS, name: 'Config', print: lfbSelect },
  { value: 0x4, flags: TTLV_T2, opMask: QUERY_OPERATIONS, name: 'Query', print: lfbSelect },
  { value: 0x5, flags: TTLV_T1, opMask: EVENT_OPERATIONS, name: 'Event Notification', print: lfbSelect },
  { value: 0x6, flags: TTLV_T2, opMask: 0, name: 'Packet Redirect', print: redirect },
  { value: 0x0f, flags: ZERO_TTLV, opMask: 0, name: 'HeartBeat', print: null },
  { value: 0x11, flags: TTLV_T1, opMask: 0, name: 'Association Response', print: associationResponse },
  { value: 0x13, flags: TTLV_T2, opMask: CONFIG_RESPONSE_OPERATIONS, name: 'Config Response', print: lfbSelect },
  { value: 0x14, flags: TTLV_T2, opMask: QUERY_RESPONSE_OPERATIONS, name: 'Query Response', print: lfbSelect },
];

function messageType(type: number): MessageType {
  return MESSAGES.find((candidate) => candidate.value === type) ?? MESSAGES[0];
}

function typePrint(p: Printer, pptr: number, messageLength: number, tops: MessageType): number {
  let remaining = u32(messageLength - HEADER_BYTES);
  if (remaining > TLV_HEADER_BYTES) {
    if (tops.flags & ZERO_TTLV) {
      p.emit(`<0x${hex(tops.flags)}>Illegal Top level TLV!\n`);
      return -1;
    }
  } else {
    if (tops.flags & ZERO_MORE_TTLV) return 0;
    if (tops.flags & ONE_MORE_TTLV) {
      p.emit('\tTop level TLV Data missing!\n');
      return -1;
    }
  }
  if (tops.flags & ZERO_TTLV) return 0;
  let ttlv = tops.flags >> 4;
  let tltlv = pptr + HEADER_BYTES;
  while (remaining !== 0) {
    const type = p.u16(tltlv);
    const tlvLength = p.u16(tltlv + 2);
    if (tlvValid(tlvLength, remaining)) break;
    if (!topTlvValid(type)) {
      p.emit(`\n\tInvalid ForCES Top TLV type=0x${hex(type)}`);
      return -1;
    }
    if (p.verbose >= 3) p.emit(`\t${name(TLV_NAMES, type)}, length ${tlvLength} (data length ${tlvLength - TLV_HEADER_BYTES} Bytes)`);
    const rc = tops.print === null ? 0 : tops.print(p, tltlv + TLV_HEADER_BYTES, tlvLength, tops.opMask, 9);
    if (rc < 0) return -1;
    const step = align(p.u16(tltlv + 2));
    remaining = u32(remaining - step);
    tltlv += step;
    ttlv = u32(ttlv - 1);
    if (ttlv <= 0) break;
  }
  if (remaining) {
    p.emit(`\tMess TopTLV header: min ${TLV_HEADER_BYTES}, total ${remaining} advertised ${p.u16(tltlv + 2)} `);
    return -1;
  }
  return 0;
}

function run(p: Printer, length: number): void {
  const pptr = 0;
  if (!p.fits(pptr, HEADER_BYTES)) {
    p.trunc();
    return;
  }
  const fail = (): void => {
    p.hexPrint('\n\t[', pptr, length);
    p.emit('\n\t]');
  };
  const type = p.u8(pptr + 1);
  if (!messageValid(type)) {
    p.emit(`Invalid ForCES message type ${type}\n`);
    return fail();
  }
  const messageLength = u32(p.u16(pptr + 2) << 2);
  const tops = messageType(type);
  if (tops.value === 0) {
    p.emit(`\n\tUnknown ForCES message type=0x${hex(type)}`);
    return fail();
  }
  p.emit(`\n\tForCES ${tops.name} `);
  if (!(length >= HEADER_BYTES && messageLength >= HEADER_BYTES && messageLength === length)) {
    p.emit(`Illegal ForCES pkt len - min ${HEADER_BYTES}, total recvd ${length}, advertised ${messageLength} `);
    return fail();
  }
  const flags = p.u32(pptr + 20);
  if (p.verbose >= 1) {
    p.emit(`\n\tForCES Version ${p.u8(pptr) >> 4} len ${messageLength}B flags 0x${hex(flags).padStart(8, '0')} `);
    const source = p.u32(pptr + 4);
    const destination = p.u32(pptr + 8);
    p.emit(`\n\tSrcID 0x${hex(source)}(${nodeName(source)}) DstID 0x${hex(destination)}(${nodeName(destination)}) Correlator 0x${hex(p.u64(pptr + 12))}`);
  }
  if (p.verbose >= 2) {
    const ack = (flags & 0xc0000000) >>> 30;
    const priority = (flags & 0x38000000) >>> 27;
    const mode = (flags & 0x00c00000) >>> 22;
    const atomicity = (flags & 0x00200000) >>> 21;
    const phase = (flags & 0x00180000) >>> 19;
    p.emit(`\n\tForCES flags:\n\t  ${ACKS[ack] ?? 'ACKUnknown'}(0x${hex(ack)}), prio=${priority}, ${EXECUTION_MODES[mode] ?? 'EMUnknown'}(0x${hex(mode)}),\n\t  ${ATOMICITY[atomicity] ?? 'ATUnknown'}(0x${hex(atomicity)}), ${TRANSACTION_PHASES[phase] ?? 'TPUnknown'}(0x${hex(phase)})\n`);
    p.emit(`\t  Extra flags: rsv(b5-7) 0x${hex((flags & 0x07000000) >>> 24)} rsv(b13-31) 0x${hex(flags & 0x0007ffff)}\n`);
  }
  if (typePrint(p, pptr, messageLength, tops) < 0) return fail();
  if (p.verbose >= 4) {
    p.emit('\n\t  Raw ForCES message\n\t [');
    p.hexPrint('\n\t ', pptr, length);
    p.emit('\n\t ]');
  }
}

export function forcesText(bytes: readonly number[], length: number, verbose: number): string {
  const printer = new Printer(bytes, verbose);
  try {
    run(printer, length);
  } catch (error) {
    if (error instanceof Hard) return printer.out + TRUNCATED;
    throw error;
  }
  return printer.out;
}
