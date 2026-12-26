import { bytesToFileText, fileTextToBytes, hexToBytes } from '@/crypto/encoding';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

type DumpStyle = 'normal' | 'plain' | 'c-include' | 'bits' | 'little-endian';

interface XxdOptions {
  style: DumpStyle;
  revert: boolean;
  upper: boolean;
  capitalize: boolean;
  autoskip: boolean;
  decimalOffset: boolean;
  columns: number;
  group: number;
  length: number;
  seek: number;
  displayOffset: number;
  ebcdic: boolean;
  fromEnd: boolean;
}

const MAXIMUM_COLUMNS = 256;
const VERSION = 'xxd 2021-10-22 by Juergen Weigert et al.';
const DEFAULT_COLUMNS: Readonly<Record<DumpStyle, number>> = { normal: 16, plain: 30, 'c-include': 12, bits: 6, 'little-endian': 16 };
const DEFAULT_GROUP: Readonly<Record<DumpStyle, number>> = { normal: 2, plain: 0, 'c-include': 0, bits: 1, 'little-endian': 4 };

const USAGE = `Usage:
       xxd [options] [infile [outfile]]
    or
       xxd -r [-s [-]offset] [-c cols] [-ps] [infile [outfile]]
Options:
    -a          toggle autoskip: A single '*' replaces nul-lines. Default off.
    -b          binary digit dump (incompatible with -ps,-i,-r). Default hex.
    -C          capitalize variable names in C include file style (-i).
    -c cols     format <cols> octets per line. Default 16 (-i: 12, -ps: 30).
    -E          show characters in EBCDIC. Default ASCII.
    -e          little-endian dump (incompatible with -ps,-i,-r).
    -g bytes    number of octets per group in normal output. Default 2 (-e: 4).
    -h          print this summary.
    -i          output in C include file style.
    -l len      stop after <len> octets.
    -o off      add <off> to the displayed file position.
    -ps         output in postscript plain hexdump style.
    -r          reverse operation: convert (or patch) hexdump into binary.
    -r -s off   revert with <off> added to file positions found in hexdump.
    -d          show offset in decimal instead of hex.
    -s [+][-]seek  start at <seek> bytes abs. (or +: rel.) infile offset.
    -u          use upper case hex letters.
    -v          show version: "${VERSION}".`;

const VALUED_OPTIONS: ReadonlyArray<{ readonly flag: string; readonly longTail: string; readonly set: (options: XxdOptions, value: number) => void }> = [
  { flag: '-c', longTail: 'ols', set: (options, value) => { options.columns = value; } },
  { flag: '-g', longTail: 'roup', set: (options, value) => { options.group = value; } },
  { flag: '-o', longTail: 'ffset', set: (options, value) => { options.displayOffset = value; } },
  { flag: '-s', longTail: 'eek', set: (options, value) => { options.seek = value; } },
  { flag: '-l', longTail: 'en', set: (options, value) => { options.length = value; } },
];

const FLAGS: Readonly<Record<string, (options: XxdOptions) => void>> = {
  '-a': (options) => { options.autoskip = !options.autoskip; },
  '-b': (options) => { options.style = 'bits'; },
  '-e': (options) => { options.style = 'little-endian'; },
  '-u': (options) => { options.upper = true; },
  '-p': (options) => { options.style = 'plain'; },
  '-i': (options) => { options.style = 'c-include'; },
  '-C': (options) => { options.capitalize = true; },
  '-d': (options) => { options.decimalOffset = true; },
  '-E': (options) => { options.ebcdic = true; },
  '-r': (options) => { options.revert = true; },
};

interface ParsedXxd {
  readonly options: XxdOptions;
  readonly files: readonly string[];
}

function cInteger(text: string): number {
  const match = /^\s*([+-]?)(0[xX][0-9a-fA-F]+|\d+)/.exec(text);
  if (match === null) return 0;
  const digits = match[2];
  const value = /^0[0-7]+$/.test(digits) ? parseInt(digits, 8) : Number(digits);
  return match[1] === '-' ? -value : value;
}

function parseXxd(args: readonly string[]): ParsedXxd | { readonly refusal: string; readonly status?: number } {
  const options: XxdOptions = {
    style: 'normal', revert: false, upper: false, capitalize: false, autoskip: false, decimalOffset: false,
    columns: 0, group: -1, length: -1, seek: 0, displayOffset: 0, ebcdic: false, fromEnd: false,
  };
  let index = 0;
  for (; index < args.length; index++) {
    const word = args[index].startsWith('--') && args[index].length > 2 ? args[index].slice(1) : args[index];
    if (word === '--') { index++; break; }
    if (!word.startsWith('-') || word === '-') break;
    const head = word.slice(0, 2);
    const tail = word.slice(2);
    if (word.startsWith('-capitalize')) { options.capitalize = true; continue; }
    if (head === '-v') return { refusal: VERSION, status: 0 };
    const valued = VALUED_OPTIONS.find((option) => option.flag === head);
    if (valued !== undefined) {
      const separate = tail === '' || tail.startsWith(valued.longTail) || (head === '-s' && tail.startsWith('kip'));
      if (separate && args[index + 1] === undefined) return { refusal: USAGE };
      const value = separate ? args[++index] : tail;
      valued.set(options, cInteger(value));
      if (head === '-s') options.fromEnd = value.startsWith('-');
      continue;
    }
    const flag = FLAGS[head];
    if (flag === undefined) return { refusal: USAGE };
    flag(options);
  }
  const files = args.slice(index);
  if (files.length > 2) return { refusal: USAGE };
  if (options.columns === 0) options.columns = DEFAULT_COLUMNS[options.style];
  if (options.group < 0) options.group = DEFAULT_GROUP[options.style];
  const framed = options.style !== 'plain' && options.style !== 'c-include';
  if (options.columns < 1 || (framed && options.columns > MAXIMUM_COLUMNS)) return { refusal: `xxd: invalid number of columns (max. ${MAXIMUM_COLUMNS}).` };
  if (options.group < 1 || options.group > options.columns) options.group = options.columns;
  else if (options.style === 'little-endian' && (options.group & (options.group - 1)) !== 0) {
    return { refusal: 'xxd: number of octets per group must be a power of 2 with -e.' };
  }
  return { options, files };
}

const EBCDIC_TO_ASCII = hexToBytes(
  '20a0a1a2a3a4a5a6a7a8d52e3c282b7c26a9aaabacadaeafb0b121242a293b7e2d2fb2b3b4b5b6b7b8b9cb2c255f3e3fbabbbcbdbebfc0c1c2603a2340273d22c3616263646566676869c4c5c6c7c8c9ca6a6b6c6d6e6f7071725ecccdcecfd0'
  + 'd1e5737475767778797ad2d3d45bd6d7d8d9dadbdcdddedfe0e1e2e3e45de6e77b414243444546474849e8e9eaebeced7d4a4b4c4d4e4f505152eeeff0f1f2f35c9f535455565758595af4f5f6f7f8f930313233343536373839fafbfcfdfeff',
);

function hexOf(byte: number, upper: boolean): string {
  const digits = byte.toString(16).padStart(2, '0');
  return upper ? digits.toUpperCase() : digits;
}

function plainDump(bytes: Uint8Array, options: XxdOptions): string {
  const lines: string[] = [];
  for (let at = 0; at < bytes.length; at += options.columns) {
    lines.push([...bytes.subarray(at, at + options.columns)].map((byte) => hexOf(byte, options.upper)).join(''));
  }
  return lines.join('\n');
}

function cInclude(bytes: Uint8Array, options: XxdOptions, file: string | undefined): string {
  const rows: string[] = [];
  for (let at = 0; at < bytes.length; at += options.columns) {
    rows.push(`  ${[...bytes.subarray(at, at + options.columns)].map((byte) => (options.upper ? `0X${hexOf(byte, true)}` : `0x${hexOf(byte, false)}`)).join(', ')}`);
  }
  const body = rows.join(',\n');
  if (file === undefined) return body;
  const variable = `${/^\d/.test(file) ? '__' : ''}${options.capitalize ? file.toUpperCase() : file}`.replace(/[^A-Za-z0-9]/g, '_');
  return [`unsigned char ${variable}[] = {`, ...(body === '' ? [] : [body]), '};', `unsigned int ${variable}_${options.capitalize ? 'LEN' : 'len'} = ${bytes.length};`].join('\n');
}

function skipNullLines(lines: readonly string[], isNull: (index: number) => boolean): string[] {
  const kept: string[] = [];
  let run: string[] = [];
  const flush = (): void => {
    if (run.length > 0) kept.push(run[0]);
    if (run.length === 2) kept.push(run[1]);
    if (run.length > 2) kept.push('*');
    run = [];
  };
  lines.forEach((line, index) => {
    const last = index === lines.length - 1;
    if (isNull(index) && !last) { run.push(line); return; }
    flush();
    kept.push(line);
  });
  return kept;
}

function xxdDump(bytes: Uint8Array, options: XxdOptions): string {
  const { columns, group, style } = options;
  const cell = style === 'bits' ? 8 : 2;
  const groupWidth = group * cell + 1;
  const textAt = 2 + Math.floor((groupWidth * columns - 1) / group);
  const lines: string[] = [];
  for (let at = 0; at < bytes.length; at += columns) {
    const chunk = bytes.subarray(at, at + columns);
    const position = at + options.seek + options.displayOffset;
    const row = new Array<string>(textAt).fill(' ');
    chunk.forEach((byte, index) => {
      const slot = style === 'little-endian' ? index ^ (group - 1) : index;
      const digits = style === 'bits' ? byte.toString(2).padStart(8, '0') : hexOf(byte, options.upper);
      const from = Math.floor((groupWidth * slot) / group);
      [...digits].forEach((digit, offset) => { row[from + offset] = digit; });
    });
    const text = [...chunk].map((byte) => (!options.ebcdic ? byte : byte < 64 ? 0x2e : EBCDIC_TO_ASCII[byte - 64])).map((byte) => (byte > 31 && byte < 127 ? String.fromCharCode(byte) : '.')).join('');
    lines.push(`${(options.decimalOffset ? String(position) : position.toString(16)).padStart(8, '0')}: ${row.join('')}${text}`);
  }
  const isNull = (index: number): boolean => bytes.subarray(index * columns, (index + 1) * columns).every((byte) => byte === 0);
  return (options.autoskip ? skipNullLines(lines, isNull) : lines).join('\n');
}

interface Reverted {
  readonly bytes: ReadonlyArray<number | undefined>;
  readonly complaint?: string;
}

function revert(dump: string, { columns, style, seek }: XxdOptions): Reverted {
  const plain = style === 'plain';
  const bytes: Array<number | undefined> = [];
  let ignoresGarbage = true;
  let recent = -1;
  let previous = 0;
  let column = columns;
  let wanted = 0;
  const endOfLine = (from: number): number => {
    const found = dump.indexOf('\n', from);
    return found < 0 ? dump.length : found;
  };
  for (let at = 0; at < dump.length; at++) {
    const character = dump[at];
    if (character === '\r' || (plain && /[ \n\t]/.test(character))) continue;
    const older = previous;
    previous = recent;
    recent = /[0-9a-fA-F]/.test(character) ? parseInt(character, 16) : -1;
    if (recent === -1 && ignoresGarbage) continue;
    ignoresGarbage = false;
    if (!plain && column >= columns) {
      if (recent < 0) column = 0;
      else wanted = wanted * 16 + recent;
      continue;
    }
    if (seek + wanted < bytes.length) return { bytes, complaint: 'Sorry, cannot seek backwards.' };
    bytes.length = seek + wanted;
    if (previous >= 0 && recent >= 0) {
      bytes.push((previous << 4) | recent);
      wanted += 1;
      recent = -1;
      if (!plain && ++column >= columns) at = endOfLine(at);
    } else if (recent < 0 && previous < 0 && older < 0) at = endOfLine(at);
    if (dump[at] === '\n') {
      if (!plain) wanted = 0;
      column = columns;
      ignoresGarbage = true;
    }
  }
  return { bytes };
}

interface Answer { output: string; stderr?: string; exitCode: number }

const failure = (message: string, exitCode: number): Answer => ({ output: '', stderr: `${message}\n`, exitCode });

function answer(ctx: LinuxCommandContext, args: string[], stdin?: string): Answer {
  const parsed = parseXxd(args);
  if ('refusal' in parsed) return failure(parsed.refusal, parsed.status ?? 1);
  const { options, files } = parsed;
  const { vfs } = ctx.executor;
  const named = files[0] === undefined || files[0] === '-' ? undefined : files[0];
  let content = stdin ?? '';
  if (named !== undefined) {
    const path = vfs.normalizePath(named, ctx.executor.getCwd());
    const read = vfs.readFile(path);
    if (read === null) return failure(`xxd: ${named}: ${vfs.readRefusal(path) ?? 'No such file or directory'}`, 2);
    content = read;
  }
  const deliver = (text: string, lineEnd: string): Answer => {
    const output = `${text}${text === '' ? '' : lineEnd}`;
    if (files[1] === undefined || files[1] === '-') return { output, exitCode: 0 };
    const { currentUid, currentGid } = ctx.executor.userMgr;
    const path = vfs.normalizePath(files[1], ctx.executor.getCwd());
    const refusal = ctx.executor.writeRefusal(path);
    if (refusal !== null) return failure(`xxd: ${files[1]}: ${refusal}`, 3);
    vfs.writeFile(path, output, currentUid, currentGid, 0o022);
    return { output: '', exitCode: 0 };
  };
  if (options.revert) {
    if (options.style !== 'normal' && options.style !== 'plain') return failure('xxd: Sorry, cannot revert this type of hexdump', 255);
    const { bytes, complaint } = revert(content, options);
    const delivered = deliver(bytesToFileText(patched(ctx, files[1], bytes)), '');
    return complaint === undefined ? delivered : { ...delivered, stderr: `xxd: ${complaint}\n`, exitCode: 5 };
  }
  const all = fileTextToBytes(content);
  if (options.fromEnd) options.seek += all.length;
  if (options.seek < 0 || (named === undefined && options.seek > all.length)) return failure('xxd: Sorry, cannot seek.', 4);
  const bytes = all.subarray(Math.min(options.seek, all.length), options.length < 0 ? all.length : Math.min(options.seek + options.length, all.length));
  if (options.style === 'plain') return deliver(plainDump(bytes, options), '\n');
  if (options.style === 'c-include') return deliver(cInclude(bytes, options, named), '\n');
  return deliver(xxdDump(bytes, options), '\n');
}

function patched({ executor }: LinuxCommandContext, file: string | undefined, bytes: ReadonlyArray<number | undefined>): Uint8Array {
  const existing = file === undefined || file === '-' ? null : executor.vfs.readFile(executor.vfs.normalizePath(file, executor.getCwd()));
  const kept = existing === null ? new Uint8Array() : fileTextToBytes(existing);
  return Uint8Array.from({ length: Math.max(kept.length, bytes.length) }, (_, at) => bytes[at] ?? kept[at] ?? 0);
}

export const xxdCommand: LinuxCommand = {
  name: 'xxd',
  package: 'xxd',
  needsNetworkContext: true,
  readsStdin: true,
  usage: 'xxd [options] [infile [outfile]]',
  help: 'Show a hex dump of a file or of the standard input, or reverse one back to raw bytes with -r.',
  run: (ctx, args, stdin) => { const { output, stderr } = answer(ctx, args, stdin); return output === '' ? (stderr ?? '').trimEnd() : output; },
  runWithStatusSync: answer,
};
