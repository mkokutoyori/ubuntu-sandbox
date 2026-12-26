import { bytesToFileText } from '@/crypto/encoding';
import { readInputText } from './OpenSslIo';
import { withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { LIST_SEPARATOR, LOADABLE_ENGINES, LOADABLE_PROVIDERS, MODULE_EXTENSION, OPENSSL_ENGINES_DIRECTORY, OPENSSL_MODULES_DIRECTORY } from './OpenSslInstallation';
import { withProviders } from './OpenSslProviders';
import type { OptionTable } from './OpenSslOptions';

const RANDOM_FILE_LENGTH = 1024;
const DSO_FILE = '../crypto/dso/dso_dlfcn.c';

export function sharedLibraryMissing(path: string): readonly QueuedError[] {
  const failure = { code: 0x12800067, library: 'DSO support routines', reason: 'could not load the shared library' };
  return [
    { ...failure, routine: 'dlfcn_load', file: DSO_FILE, line: 118, data: `filename(${path}): ${path}: cannot open shared object file: No such file or directory` },
    { ...failure, routine: 'DSO_load', file: '../crypto/dso/dso_lib.c', line: 162 },
  ];
}

const engineError = (code: number, routine: string, reason: string, file: string, line: number, data?: string): QueuedError =>
  ({ code: 0x13000000 + code, library: 'engine routines', routine, reason, file: `../crypto/engine/${file}`, line, data });

const DYNAMIC_ENGINE_MISSING = engineError(0x84, 'dynamic_load', 'dso not found', 'eng_dyn.c', 442);

export function engineNotFound(id: string): readonly QueuedError[] {
  return [
    ...sharedLibraryMissing(`${OPENSSL_ENGINES_DIRECTORY}/${id}${MODULE_EXTENSION}`), DYNAMIC_ENGINE_MISSING,
    engineError(0x74, 'ENGINE_by_id', 'no such engine', 'eng_list.c', 430, `id=${id}`),
  ];
}

export function engineMessage(host: OpenSslHost, id: string): string {
  if (id === 'auto') return 'Enabling auto ENGINE support';
  if (LOADABLE_ENGINES.has(id)) return `Engine "${id}" set.`;
  const library = id.includes('/') ? id : `lib${id}${MODULE_EXTENSION}`;
  return withErrors(host, `Invalid engine "${id}"`, [...engineNotFound(id), ...sharedLibraryMissing(library), DYNAMIC_ENGINE_MISSING]);
}

function providerRefusal(host: OpenSslHost, command: string, name: string, directory: string): string {
  const summary = `${command}: unable to load provider ${name}\nHint: use -provider-path option or OPENSSL_MODULES environment variable.`;
  return withErrors(host, summary, [
    ...sharedLibraryMissing(`${directory}/${name}${MODULE_EXTENSION}`),
    { code: 0x078c0105, library: 'common libcrypto routines', routine: 'provider_init', reason: 'init fail', file: '../crypto/provider_core.c', line: 903, data: `name=${name}` },
  ]);
}

function seedRefusal(host: OpenSslHost, path: string): string | null {
  if (host.readErrno(path) === null || readInputText(host, path, 'binary').ok) return null;
  return withErrors(host, `Can't load ${path} into RNG`, [{
    code: 0x12000079, library: 'random number generator', routine: 'RAND_load_file', reason: 'Cannot open file', file: '../crypto/rand/randfile.c', line: 106,
    data: `Filename=${path}`,
  }]);
}

function writtenSeed(host: OpenSslHost, path: string): string {
  if (host.writeFile(path, bytesToFileText(host.randomBytes(RANDOM_FILE_LENGTH)), true)) return '';
  return withErrors(host, 'Cannot write random bytes:', [{
    code: 0x12000079, library: 'random number generator', routine: 'RAND_write_file', reason: 'Cannot open file', file: '../crypto/rand/randfile.c', line: 240,
    data: `Filename=${path}`,
  }]);
}

function libraryOptions(table: OptionTable, argv: readonly string[]): readonly (readonly [string, string])[] {
  const chosen: [string, string][] = [];
  const valued = new Map(table.entries.flatMap((entry) => (entry.kind === 'option' ? [[entry.name, entry.valtype !== '-' && entry.valtype !== ''] as const] : [])));
  for (let i = 0; i < argv.length && argv[i].startsWith('-') && argv[i] !== '--'; i++) {
    const [name, inline] = argv[i].replace(/^--?/, '').split(/=(.*)/s);
    if (valued.get(name) !== true) continue;
    const value = inline ?? argv[++i];
    if (value !== undefined && ['engine', 'provider', 'provider-path', 'rand', 'writerand'].includes(name)) chosen.push([name, value]);
  }
  return chosen;
}

const joined = (...texts: readonly string[]): string => texts.filter((text) => text !== '').map((text) => (text.endsWith('\n') ? text : `${text}\n`)).join('');

export function withLibraryContext(host: OpenSslHost, table: OptionTable, argv: readonly string[], run: () => OpenSslResult): OpenSslResult {
  const options = libraryOptions(table, argv);
  const requested = options.filter(([name]) => name === 'provider').map(([, value]) => value);
  const provided = (): OpenSslResult => withProviders(host, requested, run);
  if (options.length === 0) return provided();
  const before: string[] = [];
  let modules = host.environmentVariable?.('OPENSSL_MODULES') ?? OPENSSL_MODULES_DIRECTORY;
  for (const [name, value] of options) {
    if (name === 'provider-path') modules = value === '' ? OPENSSL_MODULES_DIRECTORY : value;
    else if (name === 'provider' && !LOADABLE_PROVIDERS.has(value)) return fail(joined(...before, providerRefusal(host, table.prog, value, modules)));
    else if (name === 'engine') before.push(engineMessage(host, value));
  }
  const refusals = options.filter(([name]) => name === 'rand')
    .flatMap(([, list]) => list.split(LIST_SEPARATOR).map((path) => seedRefusal(host, path)).filter((refusal): refusal is string => refusal !== null));
  if (refusals.length > 0) return fail(joined(...before, ...refusals));
  const result = provided();
  const destination = options.filter(([name]) => name === 'writerand').at(-1)?.[1];
  const after = destination === undefined ? '' : writtenSeed(host, destination);
  if (before.length === 0 && after === '') return result;
  return {
    ...result, stderr: joined(...before, result.stderr, after), exitCode: after === '' ? result.exitCode : 1,
    ...(result.interleaved === undefined ? {} : { interleaved: joined(...before, result.interleaved, after) }),
  };
}
