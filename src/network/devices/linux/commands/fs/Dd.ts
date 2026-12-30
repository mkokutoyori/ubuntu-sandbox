import { strerror } from '@/network/core/Errno';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandExecutor } from '../../LinuxCommandExecutor';
import { quoteShell, scanSuffixedNumber } from '../../coreutils/CoreutilsKit';
import { bytesToFileText, concatBytes, fileTextToBytes } from '@/crypto/encoding';
import { MATERIALIZED_FILE_LIMIT } from '../../VirtualFileSystem';

const ZERO_SOURCES = new Set(['/dev/zero', '/dev/urandom', '/dev/random']);
const SINKS = new Set(['/dev/null']);
const STANDARD_OUTPUTS = new Set(['/dev/stdout', '/dev/fd/1', '/proc/self/fd/1']);
const DEFAULT_BLOCK = 512;

const DD_SUFFIXES = 'bcEGkKMPQRTwYZ0';
const INTMAX_MAX = (1n << 63n) - 1n;

interface DdInteger {
  readonly value: bigint;
  readonly invalid: boolean;
  readonly invalidSuffix: boolean;
  readonly overflow: boolean;
  readonly warnings: readonly string[];
}

export function parseDdInteger(text: string): DdInteger {
  const scanned = scanSuffixedNumber(text, DD_SUFFIXES);
  let invalidSuffix = scanned.invalidSuffix;
  let rest = scanned.rest;
  if (!scanned.invalid && invalidSuffix && rest.startsWith('B') && scanned.consumed > 0 && text[scanned.consumed - 1] !== 'B') {
    rest = rest.slice(1);
    if (rest === '') invalidSuffix = false;
  }
  if (!scanned.invalid && invalidSuffix && rest.startsWith('x')) {
    const right = parseDdInteger(rest.slice(1));
    if (right.invalid || right.invalidSuffix) return { ...right, value: 0n };
    const product = scanned.value * right.value;
    if (product > INTMAX_MAX || (product !== 0n && (scanned.overflow || right.overflow))) {
      return { value: INTMAX_MAX, invalid: false, invalidSuffix: false, overflow: true, warnings: right.warnings };
    }
    const warnings = product === 0n && text.startsWith('0x')
      ? ["dd: warning: '0x' is a zero multiplier; use '00x' if that is intended", ...right.warnings]
      : right.warnings;
    return { value: product, invalid: false, invalidSuffix: false, overflow: false, warnings };
  }
  if (scanned.value > INTMAX_MAX) return { value: INTMAX_MAX, invalid: scanned.invalid, invalidSuffix, overflow: true, warnings: [] };
  return { value: scanned.value, invalid: scanned.invalid, invalidSuffix, overflow: scanned.overflow, warnings: [] };
}

/**
 * Les deux formes lisibles que coreutils accole au compte d'octets. Le
 * seuil de chacune est RELEVE sur `dd (coreutils) 9.4` : la forme SI
 * parait a 1000 octets, la forme IEC seulement a 1024 — d'ou
 * `1000 bytes (1.0 kB)` mais `1024 bytes (1.0 kB, 1.0 KiB)`.
 */
const SI_UNITS = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
const IEC_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];

function scaled(bytes: number, base: number, units: readonly string[], decimalBelow: number): string {
  let value = bytes;
  let index = 0;
  while (value >= 1000 && index < units.length - 1) { value /= base; index++; }
  const rendered = value < decimalBelow ? value.toFixed(1) : String(Math.round(value));
  return `${rendered} ${units[index]}`;
}

export function ddByteCount(bytes: number): string {
  const parts: string[] = [];
  if (bytes >= 1000) parts.push(scaled(bytes, 1000, SI_UNITS, 10));
  if (bytes >= 1024) parts.push(scaled(bytes, 1024, IEC_UNITS, 10));
  return parts.length === 0 ? `${bytes} bytes` : `${bytes} bytes (${parts.join(', ')})`;
}

/**
 * Le debit suit la meme echelle SI que le compte d'octets, mais garde
 * sa decimale jusqu'a 100 (`87.0 MB/s`, `511 kB/s`) — releve sur la
 * machine reelle, comme le `0.0 kB/s` d'une copie vide.
 */
export function ddRate(bytes: number, seconds: number): string {
  const perSecond = seconds > 0 ? bytes / seconds : 0;
  if (perSecond === 0) return '0.0 kB/s';
  return `${scaled(perSecond, 1000, SI_UNITS, 100)}/s`;
}

/** `%g` a six chiffres significatifs, la mise en forme de `printf` que dd emploie. */
export function formatSeconds(x: number): string {
  const exponent = x === 0 ? 0 : Math.floor(Math.log10(Math.abs(x)));
  if (exponent >= -4 && exponent < 6) return String(Number(x.toPrecision(6)));
  const [mantissa, e] = x.toExponential(5).split('e');
  const sign = e.startsWith('-') ? '-' : '+';
  return `${mantissa.replace(/\.?0+$/, '')}e${sign}${e.replace(/[+-]/, '').padStart(2, '0')}`;
}

function elapsedSeconds(startMs: number): number {
  const seconds = (performance.now() - startMs) / 1000;
  return seconds > 0 ? seconds : 1e-6;
}

interface Operands {
  input: string;
  output: string;
  blockSize: number;
  outBlockSize: number;
  copiesInBlocks: boolean;
  count: number | null;
  seek: number;
  skip: number;
  countInBytes: boolean;
  seekInBytes: boolean;
  skipInBytes: boolean;
  warnings: string[];
  status: 'default' | 'none' | 'noxfer' | 'progress';
  notrunc: boolean;
}

type Refusal = { output: string; exitCode: number };

const CONVERSIONS = new Set(['notrunc', 'sync', 'noerror', 'fsync']);
const STATUS_LEVELS = new Set(['none', 'noxfer', 'progress']);

function tryHelp(message: string): Refusal {
  return { output: `${message}\nTry 'dd --help' for more information.`, exitCode: 1 };
}

function parseOperands(args: string[]): Operands | Refusal {
  const o: Operands = {
    input: '', output: '', blockSize: DEFAULT_BLOCK, outBlockSize: DEFAULT_BLOCK, copiesInBlocks: false,
    count: null, seek: 0, skip: 0, countInBytes: false, seekInBytes: false, skipInBytes: false,
    warnings: [], status: 'default', notrunc: false,
  };
  let blockSizeSet = false;
  for (const arg of args) {
    const eq = arg.indexOf('=');
    if (eq <= 0) return tryHelp(`dd: unrecognized operand '${arg}'`);
    const key = arg.slice(0, eq);
    const value = arg.slice(eq + 1);
    const number = (minimum: bigint): number | Refusal => {
      const parsed = parseDdInteger(value);
      o.warnings.push(...parsed.warnings);
      const tooSmall = parsed.value < minimum;
      const failed = tooSmall || parsed.invalid || parsed.invalidSuffix || parsed.overflow;
      if (!failed) return Number(parsed.value);
      const onlyOverflow = !tooSmall && !parsed.invalid && !parsed.invalidSuffix;
      const reason = onlyOverflow ? ': Value too large for defined data type' : '';
      return { output: [...o.warnings, `dd: invalid number: ${quoteShell(value)}${reason}`].join('\n'), exitCode: 1 };
    };
    switch (key) {
      case 'if': o.input = value; break;
      case 'of': o.output = value; break;
      case 'bs': {
        const n = number(1n);
        if (typeof n !== 'number') return n;
        o.blockSize = n; o.outBlockSize = n; blockSizeSet = true; o.copiesInBlocks = true;
        break;
      }
      case 'ibs': case 'obs': {
        const n = number(1n);
        if (typeof n !== 'number') return n;
        if (!blockSizeSet) { if (key === 'ibs') o.blockSize = n; else o.outBlockSize = n; }
        break;
      }
      case 'count': case 'seek': case 'oseek': case 'skip': case 'iseek': {
        const n = number(0n);
        if (typeof n !== 'number') return n;
        const inBytes = value.includes('B');
        if (key === 'count') { o.count = n; o.countInBytes = inBytes; }
        else if (key === 'seek' || key === 'oseek') { o.seek = n; o.seekInBytes = inBytes; }
        else { o.skip = n; o.skipInBytes = inBytes; }
        break;
      }
      case 'status':
        if (!STATUS_LEVELS.has(value)) return tryHelp(`dd: invalid status level: '${value}'`);
        o.status = value as Operands['status'];
        break;
      case 'conv':
        for (const c of value.split(',')) {
          if (!CONVERSIONS.has(c)) return tryHelp(`dd: invalid conversion: '${c}'`);
          if (c === 'notrunc') o.notrunc = true;
        }
        break;
      default:
        return tryHelp(`dd: unrecognized operand '${arg}'`);
    }
  }
  return o;
}

function report(o: Operands, full: number, partial: number, bytes: number, startMs: number, read = `${full}+${partial}`): string {
  return [...o.warnings, ...statistics(o, full, partial, bytes, startMs, read)].join('\n');
}

function statistics(o: Operands, full: number, partial: number, bytes: number, startMs: number, read = `${full}+${partial}`): string[] {
  if (o.status === 'none') return [];
  const records = [`${read} records in`, `${full}+${partial} records out`];
  if (o.status === 'noxfer') return records;
  const seconds = elapsedSeconds(startMs);
  return [...records, `${ddByteCount(bytes)} copied, ${formatSeconds(seconds)} s, ${ddRate(bytes, seconds)}`];
}

/**
 * `dd` sans contenu materialise quand la source est `/dev/zero` : la
 * taille est portee par `declaredSizeBytes`, le meme joint que
 * `truncate` emprunte, si bien que `ls -l`, `du`, `stat` et `df` lisent
 * un seul nombre. Une source qui est un VRAI fichier est copiee pour de
 * bon, sans quoi `dd if=a of=b` rendrait un fichier vide de la bonne
 * taille.
 */
export function runDd(
  exec: LinuxCommandExecutor, args: string[], stdin?: string,
): { output: string; exitCode: number; stderr?: string; interleaved?: string } {
  const result = runDdMerged(exec, args, stdin);
  const data = result.data ?? '';
  if (result.output === '') return { output: data, exitCode: result.exitCode };
  const text = result.output.endsWith('\n') ? result.output : `${result.output}\n`;
  return { output: data, exitCode: result.exitCode, stderr: text, interleaved: data + text };
}

interface OpenedOutput {
  readonly content: Uint8Array;
  readonly size: number;
  readonly zerosBeyondContent: boolean;
  readonly standsForLargerFile?: boolean;
}

function openedOutput(exec: LinuxCommandExecutor, abs: string, mode: 'keep' | 'empty' | 'cut', offset: number): OpenedOutput {
  if (mode === 'empty') return { content: new Uint8Array(0), size: 0, zerosBeyondContent: true };
  const content = fileTextToBytes(exec.vfs.readFile(abs) ?? '');
  const size = Math.max(exec.vfs.resolveInode(abs)?.size ?? 0, content.length);
  const materialised = size <= content.length;
  if (mode === 'keep') return { content, size, zerosBeyondContent: materialised, standsForLargerFile: !materialised && content.length > 0 && size > MATERIALIZED_FILE_LIMIT };
  if (offset <= content.length) return { content: content.subarray(0, offset), size: offset, zerosBeyondContent: true };
  return { content, size: offset, zerosBeyondContent: materialised };
}

function materialisedContent(opened: OpenedOutput, size: number, offset: number, payload: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(opened.content.subarray(0, size));
  bytes.set(payload, offset);
  return bytes;
}

function writtenContent(opened: OpenedOutput, offset: number, end: number, payload: Uint8Array): Uint8Array {
  const { content } = opened;
  if (offset <= content.length) return concatBytes([content.subarray(0, offset), payload, content.subarray(Math.min(end, content.length))]);
  if (!opened.zerosBeyondContent || payload.length === 0) return content;
  return concatBytes([content, new Uint8Array(offset - content.length), payload]);
}

function fillingUp(exec: LinuxCommandExecutor, o: Operands, asked: number): { readonly written: number } | null {
  const abs = exec.vfs.normalizePath(o.output, exec.getCwd());
  const existing = exec.vfs.resolveInode(abs);
  if (existing !== null && existing.type !== 'file') return null;
  const offset = o.seekInBytes ? o.seek : o.seek * o.outBlockSize;
  const before = existing?.size ?? 0;
  const kept = o.notrunc ? before : Math.min(before, offset);
  const free = exec.vfs.freeBytes(abs) + before - kept;
  const overwritten = Math.max(0, kept - offset);
  const room = Math.max(0, free - Math.max(0, offset - kept)) + overwritten;
  return asked > room ? { written: room } : null;
}

function runDdMerged(
  exec: LinuxCommandExecutor, args: string[], stdin?: string,
): { output: string; exitCode: number; data?: string } {
  const parsed = parseOperands(args);
  if ('exitCode' in parsed) return parsed;
  const o = parsed;
  const startMs = performance.now();

  const cwd = exec.getCwd();
  let source: Uint8Array | null = o.input === '' && stdin !== undefined ? fileTextToBytes(stdin) : null;
  if (o.input && !ZERO_SOURCES.has(o.input)) {
    const abs = exec.vfs.normalizePath(o.input, cwd);
    const text = exec.vfs.readFile(abs);
    source = text === null ? null : fileTextToBytes(text);
    if (source === null) {
      return {
        output: `dd: failed to open '${o.input}': ${exec.vfs.readRefusal(abs) ?? 'No such file or directory'}`,
        exitCode: 1,
      };
    }
    exec.publishAuditFsAccess(abs, 'r', 'dd');
  }

  const skipOffset = o.skipInBytes ? o.skip : o.skip * o.blockSize;
  const countLimit = o.count === null ? null : o.countInBytes ? o.count : o.count * o.blockSize;
  const available = source === null
    ? (countLimit ?? 0)
    : Math.max(0, source.length - skipOffset);
  const endless = source === null && ZERO_SOURCES.has(o.input) && countLimit === null;
  const sink = !o.output || STANDARD_OUTPUTS.has(o.output) || SINKS.has(o.output);
  const asked = countLimit === null ? available : Math.min(available, countLimit);
  const fill = sink ? null : fillingUp(exec, o, endless ? Infinity : asked);
  const wanted = fill?.written ?? asked;

  const full = Math.floor(wanted / o.blockSize);
  const partial = wanted % o.blockSize === 0 ? 0 : 1;
  const done = (): { output: string; exitCode: number } => fill === null
    ? { output: report(o, full, partial, wanted, startMs), exitCode: 0 }
    : {
      output: [
        `dd: error writing ${quoteShell(o.output)}: No space left on device`,
        report(o, full, partial === 1 && !o.copiesInBlocks ? 1 : 0, wanted, startMs, `${full + 1}+0`),
      ].filter((line) => line !== '').join('\n'),
      exitCode: 1,
    };

  if (!o.output || STANDARD_OUTPUTS.has(o.output)) {
    const bytes = source === null ? exec.vfs.readFileBytes(o.input, wanted) : bytesToFileText(source.subarray(skipOffset, skipOffset + wanted));
    return { data: bytes, output: report(o, full, partial, wanted, startMs), exitCode: 0 };
  }
  if (SINKS.has(o.output)) {
    return { output: report(o, full, partial, wanted, startMs), exitCode: 0 };
  }

  const abs = exec.vfs.normalizePath(o.output, cwd);
  const refusal = exec.writeRefusal(exec.vfs.path(o.output, cwd).named);
  if (refusal !== null) return { output: `dd: failed to open '${o.output}': ${refusal}`, exitCode: 1 };
  const offset = o.seekInBytes ? o.seek : o.seek * o.outBlockSize;
  const seekRecords = Math.floor(offset / o.outBlockSize);
  const opened = openedOutput(exec, abs, o.notrunc ? 'keep' : seekRecords === 0 ? 'empty' : 'cut', offset);
  const end = offset + wanted;
  const size = Math.max(opened.size, end);
  if (opened.standsForLargerFile === true && offset > 0) {
    exec.publishAuditFsAccess(abs, 'w', 'dd');
    exec.publishAuditSyscall('write', abs);
    const zeros = o.input === '/dev/zero' || (source !== null && source.subarray(skipOffset, skipOffset + wanted).every((byte) => byte === 0));
    const ranges = [...exec.vfs.overwrittenRanges(abs), ...(wanted > 0 ? [{ offset, length: wanted, ...(zeros ? { zeros } : {}) }] : [])];
    exec.vfs.writeFile(abs, bytesToFileText(opened.content), exec.userMgr.currentUid, exec.userMgr.currentGid, exec.getUmask(), false, size);
    exec.vfs.setOverwrittenRanges(abs, ranges);
    return done();
  }
  const payload = (length: number): Uint8Array => source === null
    ? fileTextToBytes(exec.vfs.readFileBytes(o.input, length))
    : source.subarray(skipOffset, skipOffset + wanted);
  const materialised = size <= MATERIALIZED_FILE_LIMIT;
  const content = materialised
    ? materialisedContent(opened, size, offset, payload(wanted))
    : writtenContent(opened, offset, end, payload(Math.max(0, Math.min(wanted, opened.content.length - offset))));

  exec.publishAuditFsAccess(abs, 'w', 'dd');
  exec.publishAuditSyscall('write', abs);
  const ok = exec.vfs.writeFile(
    abs, bytesToFileText(content), exec.userMgr.currentUid, exec.userMgr.currentGid, exec.getUmask(),
    false, materialised ? undefined : Math.max(size, content.length),
  );
  if (!ok && exec.vfs.writeErrno === 'EFBIG') {
    const written = Math.max(0, (exec.vfs.resolveInode(abs)?.size ?? 0) - offset);
    const blocks = Math.floor(written / o.blockSize);
    return {
      output: [
        `dd: error writing ${quoteShell(o.output)}: ${strerror('EFBIG')}`,
        report(o, blocks, written % o.blockSize === 0 ? 0 : 1, written, startMs, `${blocks + 1}+0`),
      ].filter((line) => line !== '').join('\n'),
      exitCode: 1,
    };
  }
  if (!ok) {
    return {
      output: [
        `dd: error writing '${o.output}': ${strerror(exec.vfs.writeErrno)}`,
        exec.vfs.resolveInode(abs)?.deviceType === 'full' ? report(o, 0, 0, 0, startMs, full > 0 ? '1+0' : '0+1') : report(o, full, 0, 0, startMs),
      ].filter((l) => l.length > 0).join('\n'),
      exitCode: 1,
    };
  }
  return done();
}

export const ddCommand: LinuxCommand = {
  name: 'dd',
  package: 'coreutils',
  needsNetworkContext: false,
  usage: 'dd [if=FILE] [of=FILE] [bs=BYTES] [count=N] [seek=N] [skip=N] [status=LEVEL] [conv=CONVS]',
  help: 'Convert and copy a file.',
  readsStdin: true,
  run: (ctx, args, stdin) => runDd(ctx.executor, args, stdin).output,
  runWithStatusSync: (ctx, args, stdin) => runDd(ctx.executor, args, stdin),
  runWithStatus: (ctx, args, stdin) => Promise.resolve(runDd(ctx.executor, args, stdin)),
};
