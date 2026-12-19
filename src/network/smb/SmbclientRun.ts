import type { SmbConnection } from '@/network/devices/windows/server/smb/SmbClient';
import type { SmbEnumeratedShare, SmbListEntry } from '@/network/devices/windows/server/smb/SmbTypes';

export interface SmbclientHost {
  resolveHost(name: string): Promise<string | null>;
  list(ip: string, username: string, password: string): { ok: boolean; shares?: SmbEnumeratedShare[]; refused?: boolean; logonFailed?: boolean; lockedOut?: boolean; denied?: boolean };
  connect(ip: string, share: string, username: string, password: string): { ok: boolean; connection?: SmbConnection; refused?: boolean; logonFailed?: boolean; lockedOut?: boolean; unreachable?: boolean; badShare?: boolean; denied?: boolean };
  readLocal(path: string): { content: string; size: number } | null;
  writeLocal(path: string, content: string): boolean;
  nowMs(): number;
}

export interface SmbclientOutcome { output: string; exitCode: number }

interface ParsedSmbclient {
  list: string | null;
  service: string | null;
  user: string;
  password: string | null;
  noPass: boolean;
  commands: string | null;
  ip: string | null;
  grepable: boolean;
}

const USAGE = 'Usage: smbclient [-?EgBVNkPeC] [-?|--help] [--usage] [-M|--message=HOST] [-I|--ip-address=IP] [-E|--stderr] [-L|--list=HOST] [-T|--tar=<c|x>IXFvgbNan] [-D|--directory=DIR] [-c|--command=STRING] [-b|--send-buffer=BYTES] [-t|--timeout=SECONDS] [-p|--port=PORT] [-g|--grepable] [-q|--quiet] [-B|--browse] [-d|--debuglevel=DEBUGLEVEL] [-U|--user=USERNAME] [-N|--no-pass] [service <password>]';

function parse(args: string[]): ParsedSmbclient | string {
  const parsed: ParsedSmbclient = { list: null, service: null, user: 'root', password: null, noPass: false, commands: null, ip: null, grepable: false };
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
    else if (arg === '-p' || arg === '-d' || arg === '-t' || arg === '-m' || arg === '-s' || arg === '-W' || arg === '-D' || arg === '-b') value();
    else if (arg === '-q' || arg === '--quiet' || arg === '-k' || arg === '-P') continue;
    else if (arg.startsWith('-') && arg.length > 1) return `smbclient: invalid option -- '${arg.replace(/^-+/, '')}'\n${USAGE}`;
    else positional.push(arg);
  }
  if (positional.length > 0) parsed.service = positional[0];
  if (positional.length > 1 && parsed.password === null) parsed.password = positional[1];
  return parsed;
}

function applyUser(parsed: ParsedSmbclient, text: string): void {
  const percent = text.indexOf('%');
  if (percent === -1) parsed.user = text;
  else {
    parsed.user = text.slice(0, percent);
    parsed.password = text.slice(percent + 1);
  }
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
  const password = parsed.noPass ? '' : (parsed.password ?? '');
  if (parsed.list !== null) return listShares(host, parsed, parsed.list.replace(/^(\/\/|\\\\)/, ''), password);
  if (parsed.service === null) return { output: USAGE, exitCode: 1 };
  const parts = serviceParts(parsed.service);
  if (parts === null) return { output: `Bad service name: ${parsed.service}\n${USAGE}`, exitCode: 1 };
  const ip = parsed.ip ?? await host.resolveHost(parts.host);
  if (ip === null) return { output: `Connection to ${parts.host} failed (Error NT_STATUS_BAD_NETWORK_NAME)`, exitCode: 1 };
  const dialed = host.connect(ip, parts.share, parsed.user, password);
  if (!dialed.ok || dialed.connection === undefined) return { output: connectFailure(parts.host, dialed, true), exitCode: 1 };
  const output = shellSession(host, dialed.connection, parts.share, parsed.commands);
  dialed.connection.disconnect();
  return output;
}

function connectFailure(name: string, dialed: { refused?: boolean; logonFailed?: boolean; lockedOut?: boolean; unreachable?: boolean; badShare?: boolean; denied?: boolean }, tree: boolean): string {
  if (dialed.lockedOut === true) return 'session setup failed: NT_STATUS_ACCOUNT_LOCKED_OUT';
  if (dialed.logonFailed === true) return 'session setup failed: NT_STATUS_LOGON_FAILURE';
  if (dialed.refused === true) return `Connection to ${name} failed (Error NT_STATUS_CONNECTION_REFUSED)`;
  if (dialed.badShare === true) return 'tree connect failed: NT_STATUS_BAD_NETWORK_NAME';
  if (dialed.denied === true) return tree ? 'tree connect failed: NT_STATUS_ACCESS_DENIED' : 'session setup failed: NT_STATUS_ACCESS_DENIED';
  return `Connection to ${name} failed (Error NT_STATUS_HOST_UNREACHABLE)`;
}

async function listShares(host: SmbclientHost, parsed: ParsedSmbclient, name: string, password: string): Promise<SmbclientOutcome> {
  const ip = parsed.ip ?? await host.resolveHost(name);
  if (ip === null) return { output: `Connection to ${name} failed (Error NT_STATUS_BAD_NETWORK_NAME)`, exitCode: 1 };
  const answer = host.list(ip, parsed.user, password);
  if (!answer.ok || answer.shares === undefined) {
    const text = answer.denied === true ? 'tree connect failed: NT_STATUS_ACCESS_DENIED' : connectFailure(name, { refused: answer.refused, logonFailed: answer.logonFailed, lockedOut: answer.lockedOut }, false);
    return { output: text, exitCode: 1 };
  }
  if (parsed.grepable) return { output: answer.shares.map((share) => `${STYPE[share.type]}|${share.name}|${share.comment}`).join('\n'), exitCode: 0 };
  const lines = ['', '\tSharename       Type      Comment', '\t---------       ----      -------'];
  for (const share of answer.shares) lines.push(`\t${share.name.padEnd(15)} ${(STYPE[share.type] ?? '').padEnd(10).slice(0, 10)}${share.comment}`);
  return { output: lines.join('\n'), exitCode: 0 };
}

function shellSession(host: SmbclientHost, connection: SmbConnection, share: string, script: string | null): SmbclientOutcome {
  const out: string[] = [];
  let directory = '\\';
  let exitCode = 0;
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
        const pattern = new RegExp(`^${mask.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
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
        const localFile = host.readLocal(local);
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
        const started = host.nowMs();
        const result = connection.read(wire(remote));
        const elapsed = host.nowMs() - started;
        if (!result.ok || result.content === undefined) { out.push(`${ntStatusOf(result.error)} opening remote file ${remote}`); exitCode = 1; break; }
        const local = rest[1] ?? remote.split('\\').pop() ?? remote;
        if (!host.writeLocal(local, result.content)) { out.push(`Error opening local file ${local}`); exitCode = 1; break; }
        out.push(`getting file ${remote} of size ${result.content.length} as ${local} (${rate(result.content.length, elapsed, false)} KiloBytes/sec) (average ${rate(result.content.length, elapsed, true)} KiloBytes/sec)`);
        break;
      }
      default:
        out.push(`${verb}: command not found`);
        exitCode = 1;
    }
  }
  return { output: out.join('\n'), exitCode };
}
