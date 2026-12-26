import { withOwnObjects } from '@/network/pki/der/objectIdentifiers';
import { openSslCommandNamed, type OpenSslCommand } from './OpenSslCommandRegistry';
import { AEAD_CIPHER_NAMES, opensslCipherNamed, XTS_CIPHER_NAMES } from './OpenSslCiphers';
import { digestTable, runDgst } from './OpenSslDgst';
import { DIGEST_COMMANDS, legacyDigestErrors } from './OpenSslDigests';
import { ENC_OPTIONS, runEnc } from './OpenSslEnc';
import { opensslHelpLines, STANDARD_COMMANDS } from './OpenSslHelp';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { withLibraryContext } from './OpenSslLibraryContext';
import { parseCommandLine, type OptionTable } from './OpenSslOptions';
import { HELP_OPTIONS } from './UtilityOptionTables';
import type { TlsToolOptions } from './OpenSslTlsTools';

const HELP_WORDS: ReadonlySet<string> = new Set(['-help', '--help', '-h', '--h']);

const terminated = (text: string): string => (text === '' || text.endsWith('\n') ? text : `${text}\n`);

export function runOpenSsl(host: OpenSslHost, argv: readonly string[], options: TlsToolOptions = {}): OpenSslResult {
  const result = dispatched(host, argv, options);
  return {
    ...result, output: result.raw === true ? result.output : terminated(result.output), stderr: terminated(result.stderr),
    ...(result.interleaved === undefined ? {} : { interleaved: terminated(result.interleaved) }),
  };
}

function commandNamed(name: string): OpenSslCommand | undefined {
  const command = openSslCommandNamed(name);
  if (command !== undefined) return command;
  if (DIGEST_COMMANDS.has(name) || legacyDigestErrors(name) !== null) return { table: digestTable(name), run: (host, argv) => runDgst(host, argv, name) };
  if (opensslCipherNamed(name) === undefined && !AEAD_CIPHER_NAMES.has(name) && !XTS_CIPHER_NAMES.has(name)) return undefined;
  const table: OptionTable = { ...ENC_OPTIONS, prog: name };
  return { table, run: (host, argv) => runEnc(host, argv, name) };
}

function dispatched(host: OpenSslHost, argv: readonly string[], options: TlsToolOptions): OpenSslResult {
  const [name, ...rest] = argv;
  if (name === undefined || HELP_WORDS.has(name)) return help(host, [], options);
  if (name === 'help') return help(host, rest, options);
  const command = commandNamed(name);
  if (command !== undefined) {
    const run = (): OpenSslResult => withOwnObjects(() => command.run(host, rest, options));
    return command.table === null ? run() : withLibraryContext(host, command.table, rest, run);
  }
  if (STANDARD_COMMANDS.includes(name)) return fail(`openssl: '${name}' is not implemented in this simulator`);
  if (name.startsWith('no-')) return absence(name.slice(3));
  return fail(`Invalid command '${name}'; type "help" for a list.`);
}

function absence(name: string): OpenSslResult {
  const known = commandNamed(name) !== undefined || STANDARD_COMMANDS.includes(name);
  return { output: known ? name : `no-${name}`, stderr: '', exitCode: known ? 1 : 0 };
}

function help(host: OpenSslHost, argv: readonly string[], options: TlsToolOptions): OpenSslResult {
  const parsed = parseCommandLine(HELP_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { rest } = parsed.line;
  if (rest.length === 1) return dispatched(host, [rest[0], '--help'], options);
  if (rest.length > 1) return fail('Usage: help');
  return { output: '', stderr: opensslHelpLines().join('\n'), exitCode: 0 };
}
