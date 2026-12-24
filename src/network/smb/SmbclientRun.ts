import type { SmbConnectFailureReason, SmbConnection } from '@/network/devices/windows/server/smb/SmbClient';
import { SMB_STATUS_MESSAGE } from '@/network/devices/windows/server/smb/SmbStatus';
import type { SmbEnumeratedShare, SmbListEntry } from '@/network/devices/windows/server/smb/SmbTypes';
import {
  parseSmbProtocol, protocolRank, protocolsBetween, sambaProtocolName,
  SAMBA_CLIENT_MAX_PROTOCOL, SAMBA_CLIENT_MIN_PROTOCOL, type SmbProtocol,
} from '@/network/devices/windows/server/smb/SmbDialect';

export interface SmbclientTransport { dialects: SmbProtocol[]; encrypt: boolean; sign: boolean; port?: number; ntlmV1?: boolean }

interface SmbclientFailure { connectFailure?: SmbConnectFailureReason; logonFailed?: boolean; lockedOut?: boolean; accountDisabled?: boolean; logonTypeNotGranted?: boolean; badShare?: boolean; denied?: boolean; negotiationFailed?: boolean; encryptionUnsupported?: boolean }

export interface SmbclientHost {
  resolveHost(name: string): Promise<string | null>;
  list(ip: string, username: string, password: string, transport: SmbclientTransport): { ok: boolean; shares?: SmbEnumeratedShare[] } & SmbclientFailure;
  connect(ip: string, share: string, username: string, password: string, transport: SmbclientTransport): { ok: boolean; connection?: SmbConnection } & SmbclientFailure;
  readLocal(path: string): { content: string; size: number } | null;
  writeLocal(path: string, content: string): boolean;
  isLocalDirectory(path: string): boolean;
  makeLocalDirectory(path: string): boolean;
  resolveLocal(directory: string, path: string): string;
  nowMs(): number;
}

export interface SmbclientOutcome { output: string; exitCode: number }

interface ParsedSmbclient {
  list: string | null;
  service: string | null;
  user: string;
  password: string | null;
  noPass: boolean;
  credentialsFile: string | null;
  commands: string | null;
  ip: string | null;
  grepable: boolean;
  minProtocol: SmbProtocol;
  maxProtocol: SmbProtocol;
  encrypt: boolean;
  sign: boolean;
  ntlmV1: boolean;
  port: number;
  directory: string | null;
  warnings: string[];
}

const CLIENT_PROTECTIONS = ['off', 'sign', 'encrypt'] as const;

const USAGE = 'Usage: smbclient [-?EgBVNkPeC] [-?|--help] [--usage] [-M|--message=HOST] [-I|--ip-address=IP] [-E|--stderr] [-L|--list=HOST] [-T|--tar=<c|x>IXFvgbNan] [-D|--directory=DIR] [-c|--command=STRING] [-b|--send-buffer=BYTES] [-t|--timeout=SECONDS] [-p|--port=PORT] [-g|--grepable] [-q|--quiet] [-B|--browse] [-d|--debuglevel=DEBUGLEVEL] [-U|--user=USERNAME] [-N|--no-pass] [service <password>]';

function invalidOption(option: string, reason: string): string {
  return `\nInvalid option ${option}: ${reason}\n\n${USAGE}`;
}

function parse(args: string[]): ParsedSmbclient | string {
  const parsed: ParsedSmbclient = {
    list: null, service: null, user: 'root', password: null, noPass: false, credentialsFile: null, commands: null, ip: null, grepable: false,
    minProtocol: SAMBA_CLIENT_MIN_PROTOCOL, maxProtocol: SAMBA_CLIENT_MAX_PROTOCOL, encrypt: false, sign: false, ntlmV1: false, port: 0, directory: null, warnings: [],
  };
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = (): string | null => (i + 1 < args.length ? args[++i] : null);
    if (arg === '-N' || arg === '--no-pass') parsed.noPass = true;
    else if (arg === '-g' || arg === '--grepable') parsed.grepable = true;
    else if (arg === '-L' || arg === '--list') parsed.list = value();
    else if (arg.startsWith('--list=')) parsed.list = arg.slice(7);
    else if (arg.startsWith('-L') && arg.length > 2) parsed.list = arg.slice(2);
    else if (arg === '-c' || arg === '--command') parsed.commands = value();
    else if (arg.startsWith('--command=')) parsed.commands = arg.slice(10);
    else if (arg === '-I' || arg === '--ip-address') parsed.ip = value();
    else if (arg.startsWith('--ip-address=')) parsed.ip = arg.slice(13);
    else if (arg === '-U' || arg === '--user') applyUser(parsed, value() ?? '');
    else if (arg.startsWith('--user=')) applyUser(parsed, arg.slice(7));
    else if (arg.startsWith('-U') && arg.length > 2) applyUser(parsed, arg.slice(2));
    else if (arg === '-A' || arg === '--authentication-file') parsed.credentialsFile = value();
    else if (arg.startsWith('--authentication-file=')) parsed.credentialsFile = arg.slice(22);
    else if (arg.startsWith('-A') && arg.length > 2) parsed.credentialsFile = arg.slice(2);
    else if (arg === '-m' || arg === '--max-protocol') setProtocol(parsed, 'client max protocol', value() ?? '');
    else if (arg.startsWith('--max-protocol=')) setProtocol(parsed, 'client max protocol', arg.slice(15));
    else if (arg.startsWith('-m') && arg.length > 2) setProtocol(parsed, 'client max protocol', arg.slice(2));
    else if (arg === '--option' || arg.startsWith('--option=')) {
      const option = arg === '--option' ? (value() ?? '') : arg.slice(9);
      if (!applyOption(parsed, option)) return `Error setting option '${option}'`;
    } else if (arg === '--client-protection' || arg.startsWith('--client-protection=')) {
      const protection = arg === '--client-protection' ? value() : arg.slice(20);
      if (protection === null) return 'Failed to parse --client-protection=sign|encrypt|off: Missing argument';
      const known = CLIENT_PROTECTIONS.find((name) => name === protection.toLowerCase());
      if (known === undefined) return 'Failed to parse --client-protection';
      parsed.encrypt = known === 'encrypt';
      parsed.sign = known !== 'off';
    } else if (/^(-p|--port$|--port=)/.test(arg)) {
      const text = arg === '-p' || arg === '--port' ? value() : arg.replace(/^(-p|--port=)/, '');
      if (text === null) return invalidOption(arg, 'missing argument');
      if (!/^\d+$/.test(text)) return invalidOption(arg, 'invalid numeric value');
      parsed.port = Number(text) & 0xffff;
    } else if (arg === '-D' || arg === '--directory') parsed.directory = value();
    else if (arg.startsWith('--directory=')) parsed.directory = arg.slice(12);
    else if (arg === '-d' || arg === '-t' || arg === '-s' || arg === '-W' || arg === '-b') value();
    else if (arg === '-q' || arg === '--quiet' || arg === '-k' || arg === '-P') continue;
    else if (arg.startsWith('-') && arg.length > 1) return invalidOption(arg, 'unknown option');
    else positional.push(arg);
  }
  if (positional.length > 0) parsed.service = positional[0];
  if (positional.length > 1 && parsed.password === null) parsed.password = positional[1];
  return parsed;
}

const PROTOCOL_PARAMETERS = { 'client min protocol': 'minProtocol', 'client max protocol': 'maxProtocol' } as const;

function setProtocol(parsed: ParsedSmbclient, parameter: keyof typeof PROTOCOL_PARAMETERS, text: string): boolean {
  const protocol = parseSmbProtocol(text);
  if (protocol === null) {
    parsed.warnings.push(`WARNING: Ignoring invalid value '${text}' for parameter '${parameter}'`);
    return false;
  }
  parsed[PROTOCOL_PARAMETERS[parameter]] = protocol;
  return true;
}

const SAMBA_BOOLEANS: Readonly<Record<string, boolean>> = {
  yes: true, true: true, on: true, 1: true, no: false, false: false, off: false, 0: false,
};

function setNtlmV2(parsed: ParsedSmbclient, name: string, text: string): boolean {
  parsed.warnings.push(`WARNING: The "${name}" option is deprecated`);
  const wanted = SAMBA_BOOLEANS[text.toLowerCase()];
  if (wanted === undefined) return false;
  parsed.ntlmV1 = !wanted;
  return true;
}

function applyOption(parsed: ParsedSmbclient, option: string): boolean {
  const equals = option.indexOf('=');
  if (equals === -1) return false;
  const name = option.slice(0, equals).trim().toLowerCase().replace(/\s+/g, ' ');
  if (name === 'client ntlmv2 auth') return setNtlmV2(parsed, option.slice(0, equals).trim(), option.slice(equals + 1).trim());
  if (name !== 'client min protocol' && name !== 'client max protocol') return false;
  return setProtocol(parsed, name, option.slice(equals + 1).trim());
}

function transportOf(parsed: ParsedSmbclient): SmbclientTransport {
  return { dialects: protocolsBetween(parsed.minProtocol, parsed.maxProtocol), encrypt: parsed.encrypt, sign: parsed.sign, ntlmV1: parsed.ntlmV1, ...(parsed.port === 0 ? {} : { port: parsed.port }) };
}

function negotiationFailure(server: string, parsed: ParsedSmbclient, status: string): string {
  return `Protocol negotiation to server ${server} (for a protocol between ${sambaProtocolName(parsed.minProtocol)} and ${sambaProtocolName(parsed.maxProtocol)}) failed: ${status}`;
}

function protocolMixInvalid(parsed: ParsedSmbclient): boolean {
  return protocolRank(parsed.minProtocol) > protocolRank(parsed.maxProtocol);
}

const ENCRYPTION_UNSUPPORTED = "Encryption required and server doesn't support SMB3 encryption - failing connect";

function applyUser(parsed: ParsedSmbclient, text: string): void {
  const percent = text.indexOf('%');
  if (percent === -1) parsed.user = text;
  else {
    parsed.user = text.slice(0, percent);
    parsed.password = text.slice(percent + 1);
  }
}

function applyCredentials(parsed: ParsedSmbclient, text: string): void {
  let password: string | null = null;
  let username: string | null = null;
  for (const line of text.split('\n')) {
    const equals = line.indexOf('=');
    if (equals === -1) continue;
    const value = line.slice(equals + 1).replace(/^[ \t]+/, '');
    const name = line.slice(0, equals).trim().toLowerCase();
    if (name === 'password') password = value;
    else if (name === 'username') username = value;
  }
  if (password !== null) parsed.password = password;
  if (username !== null) applyUser(parsed, username);
}

function serviceParts(service: string): { host: string; share: string } | null {
  const match = /^(?:\/\/|\\\\)([^/\\]+)[/\\]([^/\\]+)$/.exec(service);
  return match === null ? null : { host: match[1], share: match[2] };
}

const STYPE: Record<string, string> = { Disk: 'Disk', IPC: 'IPC' };

function ctime(ms: number): string {
  const date = new Date(ms);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()];
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getUTCMonth()];
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${day} ${month} ${String(date.getUTCDate()).padStart(2, ' ')} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())} ${date.getUTCFullYear()}`;
}

function attributeLetters(entry: SmbListEntry): string {
  const attributes = new Set(entry.attributes.map((name) => name.toLowerCase()));
  let letters = '';
  if (entry.isDirectory) letters += 'D';
  if (attributes.has('archive')) letters += 'A';
  if (attributes.has('hidden')) letters += 'H';
  if (attributes.has('system')) letters += 'S';
  if (attributes.has('readonly')) letters += 'R';
  return letters === '' ? 'N' : letters;
}

function ntStatusOf(error: string | undefined): string {
  if (error === undefined) return 'NT_STATUS_UNSUCCESSFUL';
  if (/cannot find|not found|does not exist/i.test(error)) return 'NT_STATUS_OBJECT_NAME_NOT_FOUND';
  if (/access is denied/i.test(error)) return 'NT_STATUS_ACCESS_DENIED';
  if (error === SMB_STATUS_MESSAGE.STATUS_VIRUS_INFECTED) return 'NT_STATUS_VIRUS_INFECTED';
  if (/already exists/i.test(error)) return 'NT_STATUS_OBJECT_NAME_COLLISION';
  if (/not empty/i.test(error)) return 'NT_STATUS_DIRECTORY_NOT_EMPTY';
  if (/no longer available/i.test(error)) return 'NT_STATUS_NETWORK_NAME_DELETED';
  return 'NT_STATUS_UNSUCCESSFUL';
}

function remotePath(directory: string, name: string): string {
  const cleaned = name.replace(/\//g, '\\');
  if (cleaned.startsWith('\\')) return cleaned;
  return directory === '\\' ? `\\${cleaned}` : `${directory}\\${cleaned}`;
}

function wire(path: string): string {
  return path.replace(/^[\\/]+/, '');
}

function splitCommands(text: string): string[] {
  return text.split(';').map((entry) => entry.trim()).filter((entry) => entry !== '');
}

function tokens(line: string): string[] {
  const found: string[] = [];
  const pattern = /"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) found.push(match[1] ?? match[2]);
  return found;
}

function rate(bytes: number, elapsedMs: number, average: boolean): string {
  const value = average ? bytes / (1.024 * elapsedMs) : bytes / (1.024 * elapsedMs + 1.0e-4);
  return Number.isFinite(value) ? value.toFixed(1) : value > 0 ? 'inf' : 'nan';
}

export async function runSmbclient(host: SmbclientHost, args: string[]): Promise<SmbclientOutcome> {
  const parsed = parse(args);
  if (typeof parsed === 'string') return { output: parsed, exitCode: 1 };
  if (parsed.credentialsFile !== null) {
    const file = host.readLocal(parsed.credentialsFile);
    if (file === null) return { output: 'ERROR: Unable to open credentials file!\nFailed to set parse authentication file!', exitCode: 1 };
    applyCredentials(parsed, file.content);
  }
  const outcome = await runParsed(host, parsed);
  if (parsed.warnings.length === 0) return outcome;
  return { output: [...parsed.warnings, outcome.output].filter((line) => line !== '').join('\n'), exitCode: outcome.exitCode };
}

async function runParsed(host: SmbclientHost, parsed: ParsedSmbclient): Promise<SmbclientOutcome> {
  const password = parsed.noPass ? '' : (parsed.password ?? '');
  if (parsed.list !== null) return listShares(host, parsed, parsed.list.replace(/^(\/\/|\\\\)/, ''), password);
  if (parsed.service === null) return { output: USAGE, exitCode: 1 };
  const parts = serviceParts(parsed.service);
  if (parts === null) return { output: `Bad service name: ${parsed.service}\n${USAGE}`, exitCode: 1 };
  const ip = parsed.ip ?? await host.resolveHost(parts.host);
  if (ip === null) return { output: connectionFailed(parts.host, 'NT_STATUS_NOT_FOUND'), exitCode: 1 };
  if (protocolMixInvalid(parsed)) return { output: negotiationFailure(parts.host, parsed, 'NT_STATUS_INVALID_PARAMETER_MIX'), exitCode: 1 };
  const dialed = host.connect(ip, parts.share, parsed.user, password, transportOf(parsed));
  if (!dialed.ok || dialed.connection === undefined) return { output: connectFailure(parts.host, parsed, dialed, true), exitCode: 1 };
  const start = parsed.directory === null || parsed.directory === '' ? null : `cd "${parsed.directory}"`;
  const started = start === null ? null : shellSession(host, dialed.connection, parts.share, start);
  const output = started !== null && started.exitCode !== 0 ? started
    : shellSession(host, dialed.connection, parts.share, start === null || parsed.commands === null ? parsed.commands : `${start};${parsed.commands}`);
  dialed.connection.disconnect();
  return output;
}

function connectFailure(name: string, parsed: ParsedSmbclient, dialed: SmbclientFailure, tree: boolean): string {
  if (dialed.negotiationFailed === true) return negotiationFailure(name, parsed, 'NT_STATUS_CONNECTION_RESET');
  if (dialed.encryptionUnsupported === true) return ENCRYPTION_UNSUPPORTED;
  if (dialed.lockedOut === true) return 'session setup failed: NT_STATUS_ACCOUNT_LOCKED_OUT';
  if (dialed.accountDisabled === true) return 'session setup failed: NT_STATUS_ACCOUNT_DISABLED';
  if (dialed.logonTypeNotGranted === true) return 'session setup failed: NT_STATUS_LOGON_TYPE_NOT_GRANTED';
  if (dialed.logonFailed === true) return 'session setup failed: NT_STATUS_LOGON_FAILURE';
  if (dialed.badShare === true) return 'tree connect failed: NT_STATUS_BAD_NETWORK_NAME';
  if (dialed.denied === true) return tree ? 'tree connect failed: NT_STATUS_ACCESS_DENIED' : 'session setup failed: NT_STATUS_ACCESS_DENIED';
  return connectionFailed(name, CONNECT_STATUS[dialed.connectFailure ?? 'timeout']);
}

const CONNECT_STATUS: Readonly<Record<SmbConnectFailureReason, string>> = {
  refused: 'NT_STATUS_CONNECTION_REFUSED',
  timeout: 'NT_STATUS_IO_TIMEOUT',
  unreachable: 'NT_STATUS_NETWORK_UNREACHABLE',
  'host-unreachable': 'NT_STATUS_HOST_UNREACHABLE',
};

function connectionFailed(name: string, status: string): string {
  return `do_connect: Connection to ${name} failed (Error ${status})`;
}

async function listShares(host: SmbclientHost, parsed: ParsedSmbclient, name: string, password: string): Promise<SmbclientOutcome> {
  const ip = parsed.ip ?? await host.resolveHost(name);
  if (ip === null) return { output: connectionFailed(name, 'NT_STATUS_NOT_FOUND'), exitCode: 1 };
  if (protocolMixInvalid(parsed)) return { output: negotiationFailure(name, parsed, 'NT_STATUS_INVALID_PARAMETER_MIX'), exitCode: 1 };
  const answer = host.list(ip, parsed.user, password, transportOf(parsed));
  if (!answer.ok || answer.shares === undefined) {
    const text = answer.denied === true && answer.encryptionUnsupported !== true ? 'tree connect failed: NT_STATUS_ACCESS_DENIED' : connectFailure(name, parsed, answer, false);
    return { output: text, exitCode: 1 };
  }
  const workgroup = protocolRank(parsed.minProtocol) > protocolRank('NT1') ? ['SMB1 disabled -- no workgroup available'] : [];
  if (parsed.grepable) return { output: [...answer.shares.map((share) => `${STYPE[share.type]}|${share.name}|${share.comment}`), ...workgroup].join('\n'), exitCode: 0 };
  const lines = ['', '\tSharename       Type      Comment', '\t---------       ----      -------'];
  for (const share of answer.shares) lines.push(`\t${share.name.padEnd(15)} ${(STYPE[share.type] ?? '').padEnd(10).slice(0, 10)}${share.comment}`);
  return { output: [...lines, ...workgroup].join('\n'), exitCode: 0 };
}

const maskPattern = (mask: string): RegExp =>
  new RegExp(`^${mask.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');

function shellSession(host: SmbclientHost, connection: SmbConnection, share: string, script: string | null): SmbclientOutcome {
  const out: string[] = [];
  let directory = '\\';
  let localDirectory = '';
  let recurse = false;
  let prompt = true;
  let exitCode = 0;
  const received = { bytes: 0, elapsedMs: 0 };
  const localPath = (path: string): string => host.resolveLocal(localDirectory, path);

  const download = (remote: string, local: string): boolean => {
    const started = host.nowMs();
    const result = connection.read(wire(remote));
    const elapsed = host.nowMs() - started;
    if (!result.ok || result.content === undefined) { out.push(`${ntStatusOf(result.error)} opening remote file ${remote}`); return false; }
    if (!host.writeLocal(localPath(local), result.content)) { out.push(`Error opening local file ${local}`); return false; }
    received.bytes += result.content.length;
    received.elapsedMs += elapsed;
    out.push(`getting file ${remote} of size ${result.content.length} as ${local} (${rate(result.content.length, elapsed, false)} KiloBytes/sec) (average ${rate(received.bytes, received.elapsedMs, true)} KiloBytes/sec)`);
    return true;
  };

  const downloadMatching = (mask: string): boolean => {
    const inside = directory === '\\' ? 1 : directory.length + 1;
    const queue = [remotePath(directory, mask)];
    let complete = true;
    for (let position = 0; position < queue.length; position++) {
      const cut = queue[position].lastIndexOf('\\');
      const folder = queue[position].slice(0, cut);
      const listed = connection.list(wire(folder));
      if (!listed.ok || listed.entries === undefined) { out.push(`${ntStatusOf(listed.error)} listing ${queue[position]}`); complete = false; continue; }
      const pattern = maskPattern(queue[position].slice(cut + 1));
      const matching = listed.entries.filter((entry) => pattern.test(entry.name) && (recurse || !entry.isDirectory));
      if (matching.length === 0 && position === 0) { out.push(`NT_STATUS_NO_SUCH_FILE listing ${queue[position]}`); complete = false; }
      for (const entry of matching) {
        const remote = `${folder}\\${entry.name}`;
        const local = remote.slice(inside).replace(/\\/g, '/');
        if (entry.isDirectory) queue.push(`${remote}\\*`);
        if (prompt) { out.push(`Get ${entry.isDirectory ? 'directory' : 'file'} ${entry.name}? `); continue; }
        if (entry.isDirectory) host.makeLocalDirectory(localPath(local));
        else download(remote, local);
      }
    }
    return complete;
  };

  if (script === null) return { output: `Try "help" to get a list of possible commands.`, exitCode: 0 };
  for (const line of splitCommands(script)) {
    const [verb, ...rest] = tokens(line);
    switch ((verb ?? '').toLowerCase()) {
      case 'exit':
      case 'quit':
      case 'q':
        return { output: out.join('\n'), exitCode };
      case 'pwd':
        out.push(`Current directory is \\\\${share}${directory}`);
        break;
      case 'cd': {
        if (rest.length === 0) { out.push(`Current directory is \\\\${share}${directory}`); break; }
        const target = remotePath(directory, rest[0]);
        const stat = connection.stat(wire(target));
        if (!stat.ok || stat.node === undefined || !stat.node.isDirectory) {
          out.push(`cd ${target}: ${stat.ok ? 'NT_STATUS_NOT_A_DIRECTORY' : ntStatusOf(stat.error)}`);
          exitCode = 1;
        } else directory = target.length > 1 ? target.replace(/\\+$/, '') : target;
        break;
      }
      case 'ls':
      case 'dir':
      case 'l': {
        const mask = rest[0] ?? '*';
        const listed = connection.list(wire(directory));
        if (!listed.ok || listed.entries === undefined) { out.push(`${remotePath(directory, mask)} ${ntStatusOf(listed.error)}`); exitCode = 1; break; }
        const pattern = maskPattern(mask);
        const entries = [{ name: '.', isDirectory: true, size: 0, modified: host.nowMs(), created: host.nowMs(), attributes: [] } as SmbListEntry,
          { name: '..', isDirectory: true, size: 0, modified: host.nowMs(), created: host.nowMs(), attributes: [] } as SmbListEntry, ...listed.entries]
          .filter((entry) => pattern.test(entry.name));
        for (const entry of entries) out.push(`  ${entry.name.padEnd(30)}${attributeLetters(entry).padStart(7)} ${String(entry.size).padStart(8)}  ${ctime(entry.modified)}`);
        const volume = connection.volumeInfo();
        out.push('');
        if (volume.ok && volume.volume !== undefined) {
          const blockSize = 4096;
          out.push(`\t\t${Math.floor(volume.volume.capacity / blockSize)} blocks of size ${blockSize}. ${Math.floor(volume.volume.free / blockSize)} blocks available`);
        }
        break;
      }
      case 'mkdir':
      case 'md': {
        const result = connection.mkdir(wire(remotePath(directory, rest[0] ?? '')));
        if (!result.ok) { out.push(`${remotePath(directory, rest[0] ?? '')}: ${ntStatusOf(result.error)} making remote directory ${remotePath(directory, rest[0] ?? '')}`); exitCode = 1; }
        break;
      }
      case 'rmdir':
      case 'rd': {
        const result = connection.removeDirectory(wire(remotePath(directory, rest[0] ?? '')));
        if (!result.ok) { out.push(`${ntStatusOf(result.error)} removing remote directory file ${remotePath(directory, rest[0] ?? '')}`); exitCode = 1; }
        break;
      }
      case 'rm':
      case 'del': {
        const result = connection.remove(wire(remotePath(directory, rest[0] ?? '')));
        if (!result.ok) { out.push(`${remotePath(directory, rest[0] ?? '')} ${ntStatusOf(result.error)}`); exitCode = 1; }
        break;
      }
      case 'put': {
        const local = rest[0] ?? '';
        const localFile = host.readLocal(localPath(local));
        if (localFile === null) { out.push(`${local} does not exist`); exitCode = 1; break; }
        const remote = remotePath(directory, rest[1] ?? local.split('/').pop() ?? local);
        const started = host.nowMs();
        const result = connection.write(wire(remote), localFile.content, localFile.size);
        const elapsed = host.nowMs() - started;
        if (!result.ok) { out.push(`${ntStatusOf(result.error)} opening remote file ${remote}`); exitCode = 1; break; }
        out.push(`putting file ${local} as ${remote} (${rate(localFile.size, elapsed, false)} kb/s) (average ${rate(localFile.size, elapsed, true)} kb/s)`);
        break;
      }
      case 'get': {
        const remote = remotePath(directory, rest[0] ?? '');
        if (!download(remote, rest[1] ?? remote.split('\\').pop() ?? remote)) exitCode = 1;
        break;
      }
      case 'mget':
        for (const mask of rest.length === 0 ? ['*'] : rest) if (!downloadMatching(mask)) exitCode = 1;
        break;
      case 'recurse':
        recurse = !recurse;
        break;
      case 'prompt':
        prompt = !prompt;
        break;
      case 'lcd': {
        if (rest.length === 0) break;
        const target = localPath(rest[0]);
        if (host.isLocalDirectory(target)) localDirectory = target;
        else out.push(`chdir to ${rest[0]} failed (No such file or directory)`);
        break;
      }
      default:
        out.push(`${verb}: command not found`);
        exitCode = 1;
    }
  }
  return { output: out.join('\n'), exitCode };
}
