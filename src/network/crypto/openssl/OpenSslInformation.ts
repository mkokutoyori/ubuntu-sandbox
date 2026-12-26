import { errnoName, strerrorByNumber } from '@/network/core/Errno';
import { COMMON_REASONS, LIBRARY_NAMES, LIBRARY_REASONS } from './errorReasons';
import { ok, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import {
  cpuSettings, DIRECTORY_FILENAME_SEPARATOR, LIST_SEPARATOR, MODULE_EXTENSION, OPENSSL_BIGNUM_OPTIONS, OPENSSL_BUILD_DATE, OPENSSL_COMPILER,
  OPENSSL_CONFIGURATION_DIRECTORY, OPENSSL_ENGINES_DIRECTORY, OPENSSL_MODULES_DIRECTORY, OPENSSL_PLATFORM, OPENSSL_SEED_SOURCE,
} from './OpenSslInstallation';
import { parseCommandLine } from './OpenSslOptions';
import { OPENSSL_VERSION_TEXT } from './opensslVersion';
import { ERRSTR_OPTIONS, INFO_OPTIONS, VERSION_OPTIONS } from './UtilityOptionTables';

const NOT_AVAILABLE = 'N/A';

function processorSettings(host: OpenSslHost): string | null {
  const processor = host.processor?.();
  return processor === undefined ? null : cpuSettings(processor, host.environmentVariable?.('OPENSSL_ia32cap') ?? null);
}

export function runVersion(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(VERSION_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const all = line.has('a');
  const views: readonly (readonly [string, () => string])[] = [
    ['v', () => `${OPENSSL_VERSION_TEXT} (Library: ${OPENSSL_VERSION_TEXT})`],
    ['b', () => `built on: ${OPENSSL_BUILD_DATE}`],
    ['p', () => `platform: ${OPENSSL_PLATFORM}`],
    ['o', () => `options:  ${OPENSSL_BIGNUM_OPTIONS}`],
    ['f', () => `compiler: ${OPENSSL_COMPILER}`],
    ['d', () => `OPENSSLDIR: "${OPENSSL_CONFIGURATION_DIRECTORY}"`],
    ['e', () => `ENGINESDIR: "${OPENSSL_ENGINES_DIRECTORY}"`],
    ['m', () => `MODULESDIR: "${OPENSSL_MODULES_DIRECTORY}"`],
    ['r', () => `Seeding source: ${OPENSSL_SEED_SOURCE}`],
    ['c', () => `CPUINFO: ${processorSettings(host) ?? NOT_AVAILABLE}`],
  ];
  const chosen = views.filter(([flag]) => all || line.has(flag));
  return ok((chosen.length === 0 ? [views[0]] : chosen).map(([, view]) => view()).join('\n'));
}

export function runInfo(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(INFO_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const items = line.inOrder().map(([name]) => name);
  if (items.length > 1) return line.usageError('info: Only one item allowed');
  if (items.length === 0) return line.usageError('info: No items chosen');
  const values: Readonly<Record<string, () => string | null>> = {
    configdir: () => OPENSSL_CONFIGURATION_DIRECTORY, enginesdir: () => OPENSSL_ENGINES_DIRECTORY, modulesdir: () => OPENSSL_MODULES_DIRECTORY,
    dsoext: () => MODULE_EXTENSION, dirnamesep: () => DIRECTORY_FILENAME_SEPARATOR, listsep: () => LIST_SEPARATOR, seeds: () => OPENSSL_SEED_SOURCE,
    cpusettings: () => processorSettings(host),
  };
  return ok(values[items[0]]() ?? '(null)');
}

const SYSTEM_LIBRARY = 2;
const SYSTEM_FLAG = 0x80000000n;
const LIBRARY_SHIFT = 23n;
const REASON_MASK = 0x7fffffn;
const LONGEST_UNSIGNED = 0xffffffffffffffffn;

function errorText(code: bigint): string {
  const system = (code & SYSTEM_FLAG) !== 0n;
  const library = system ? SYSTEM_LIBRARY : Number((code >> LIBRARY_SHIFT) & 0xffn);
  const reason = Number(code & (system ? SYSTEM_FLAG - 1n : REASON_MASK));
  const known = system
    ? (errnoName(reason) === null ? undefined : strerrorByNumber(reason)) : LIBRARY_REASONS.get(library)?.get(reason) ?? COMMON_REASONS.get(reason);
  return `error:${code.toString(16).toUpperCase().padStart(8, '0')}:${LIBRARY_NAMES.get(library) ?? `lib(${library})`}::${known ?? `reason(${reason})`}`;
}

function scannedHexadecimal(text: string): bigint | null {
  const match = /^\s*([+-]?)(?:0[xX](?=[0-9a-fA-F]))?([0-9a-fA-F]+)/.exec(text);
  if (match === null) return null;
  const magnitude = BigInt(`0x${match[2]}`);
  const value = magnitude > LONGEST_UNSIGNED ? LONGEST_UNSIGNED : magnitude;
  return match[1] === '-' ? BigInt.asUintN(64, -value) : value;
}

export function runErrstr(argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(ERRSTR_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const codes = parsed.line.rest.map(scannedHexadecimal);
  const known = codes.filter((code): code is bigint => code !== null);
  return { output: known.map(errorText).join('\n'), stderr: '', exitCode: (codes.length - known.length) % 256 };
}

