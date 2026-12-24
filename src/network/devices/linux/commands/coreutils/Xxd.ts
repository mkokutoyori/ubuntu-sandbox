import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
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

function parseXxd(args: readonly string[]): ParsedXxd | { readonly refusal: string } {
  const options: XxdOptions = {
    style: 'normal', revert: false, upper: false, capitalize: false, autoskip: false, decimalOffset: false,
    columns: 0, group: -1, length: -1, seek: 0, displayOffset: 0,
  };
  let index = 0;
  for (; index < args.length; index++) {
    const word = args[index].startsWith('--') && args[index].length > 2 ? args[index].slice(1) : args[index];
    if (word === '--') { index++; break; }
    if (!word.startsWith('-') || word === '-') break;
    const head = word.slice(0, 2);
    const tail = word.slice(2);
    if (word.startsWith('-capitalize')) { options.capitalize = true; continue; }
    if (head === '-v') return { refusal: VERSION };
    if (head === '-E') return { refusal: "xxd: '-E' is not implemented in this simulator" };
    const valued = VALUED_OPTIONS.find((option) => option.flag === head);
    if (valued !== undefined) {
      const separate = tail === '' || tail.startsWith(valued.longTail) || (head === '-s' && tail.startsWith('kip'));
      if (separate && args[index + 1] === undefined) return { refusal: USAGE };
      valued.set(options, cInteger(separate ? args[++index] : tail));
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
    const text = [...chunk].map((byte) => (byte > 31 && byte < 127 ? String.fromCharCode(byte) : '.')).join('');
    lines.push(`${(options.decimalOffset ? String(position) : position.toString(16)).padStart(8, '0')}: ${row.join('')}${text}`);
  }
  const isNull = (index: number): boolean => bytes.subarray(index * columns, (index + 1) * columns).every((byte) => byte === 0);
  return (options.autoskip ? skipNullLines(lines, isNull) : lines).join('\n');
}

function plainReverse(text: string): Uint8Array {
  const bytes: number[] = [];
  let high = -1;
  for (const character of text) {
    if (/\s/.test(character)) continue;
    const digit = /[0-9a-fA-F]/.test(character) ? parseInt(character, 16) : -1;
    if (high >= 0 && digit >= 0) {
      bytes.push((high << 4) | digit);
      high = -1;
    } else high = digit;
  }
  return Uint8Array.from(bytes);
}

/**
 * Reverse of `xxdDump` (backs `xxd -r`): parse an xxd-style
 * `OFFSET: HEXBYTES  ASCII` dump back into the raw bytes it describes.
 * The ASCII column is ignored — only the offset and hex column matter,
 * exactly like real `xxd -r`, so editing hex text (e.g. deleting a "00"
 * byte pair to strip an embedded NUL) round-trips losslessly.
 */
function xxdReverse(dumpText: string): Uint8Array {
  const bytes: number[] = [];
  for (const line of dumpText.split('\n')) {
    if (!line.trim()) continue;
    const m = line.match(/^([0-9a-fA-F]+):\s*(.*)$/);
    if (!m) continue;
    const offset = parseInt(m[1], 16);
    const hexPart = m[2].split(/ {2,}/)[0] ?? '';
    const hexDigits = hexPart.replace(/\s+/g, '');
    for (let i = 0; i + 1 < hexDigits.length; i += 2) {
      bytes[offset + i / 2] = parseInt(hexDigits.slice(i, i + 2), 16);
    }
  }
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i] ?? 0;
  return out;
}

export const xxdCommand: LinuxCommand = {
  name: 'xxd',
  package: 'xxd',
  // Despite the name, `needsNetworkContext: true` is this codebase's
  // actual convention for "dispatch through the LinuxCommand registry"
  // (see LinuxMachine.containsNetworkCommand / hasNetworkCommandIn) —
  // matches sibling non-networking utilities like `date`/`uname`/`chage`.
  needsNetworkContext: true,
  readsStdin: true,
  usage: 'xxd [options] [infile [outfile]]',
  help: 'Show a hex dump of a file or of the standard input, or reverse one back to raw bytes with -r.',
  run(ctx: LinuxCommandContext, args: string[], stdin?: string): string {
    const parsed = parseXxd(args);
    if ('refusal' in parsed) return parsed.refusal;
    const { options, files } = parsed;
    const vfs = ctx.executor.vfs;
    const named = files[0] === undefined || files[0] === '-' ? undefined : files[0];
    let content = stdin ?? '';
    if (named !== undefined) {
      const path = vfs.normalizePath(named, ctx.executor.getCwd());
      const read = vfs.readFile(path);
      if (read === null) return `xxd: ${named}: ${vfs.readRefusal(path) ?? 'No such file or directory'}`;
      content = read;
    }
    const deliver = (output: string, lineEnd: string): string => {
      if (files[1] === undefined || files[1] === '-') return output;
      const { currentUid, currentGid } = ctx.executor.userMgr;
      const path = vfs.normalizePath(files[1], ctx.executor.getCwd());
      const refusal = ctx.executor.writeRefusal(path);
      if (refusal !== null) return `xxd: ${files[1]}: ${refusal}`;
      vfs.writeFile(path, `${output}${output === '' ? '' : lineEnd}`, currentUid, currentGid, 0o022);
      return '';
    };
    if (options.revert) {
      if (options.style !== 'normal' && options.style !== 'plain') return 'xxd: Sorry, cannot revert this type of hexdump';
      return deliver(bytesToFileText(options.style === 'plain' ? plainReverse(content) : xxdReverse(content)), '');
    }
    const all = fileTextToBytes(content);
    if (options.seek < 0) options.seek = Math.max(0, all.length + options.seek);
    const bytes = all.subarray(Math.min(options.seek, all.length), options.length < 0 ? all.length : Math.min(options.seek + options.length, all.length));
    if (options.style === 'plain') return deliver(plainDump(bytes, options), '\n');
    if (options.style === 'c-include') return deliver(cInclude(bytes, options, named), '\n');
    return deliver(xxdDump(bytes, options), '\n');
  },
};
