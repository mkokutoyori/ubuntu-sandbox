import type { SshSession } from '../ssh/session/SshSession';
import { memoryPipe } from '../ssh/scp/ScpPeer';
import { RERR, RsyncExit, exitLine, systemError, type RsyncRole } from './RsyncErrors';
import { RsyncSettings, parseRsyncArguments, serverArguments } from './RsyncOptions';
import { ClientOutput, PeerOutput, type OutputChunk } from './RsyncOutput';
import { RsyncPeer, type RsyncTransport } from './RsyncPeer';
import { strerror } from '@/network/core/Errno';
import { absenceAt, type RsyncStation } from './RsyncEntry';
import { clientFilters, greet, runEnd, tellPeerOfExit, type RsyncEnd } from './RsyncSession';
import { daemonHash } from './RsyncAuthentication';
import { FilterRules } from './RsyncFilter';
import { RSYNC_USAGE, RSYNC_VERSION_TEXT } from './RsyncUsage';

const RSYNC_PORT = 873;
const DIAL_REASONS: Readonly<Record<string, string>> = { refused: 'Connection refused', timeout: 'Connection timed out', unreachable: 'No route to host' };

export type RemoteShell =
  | { readonly kind: 'connected'; readonly session: Pick<SshSession, 'openExecStream'>; readonly release: () => void }
  | { readonly kind: 'refused'; readonly lines: readonly string[]; readonly exitCode: number };

export type DialedDaemon = { readonly transport: RsyncTransport } | { readonly address: string | null; readonly reason: string };

export interface RsyncClientHost {
  readonly station: RsyncStation;
  readonly pid: number;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly standardInput: string | undefined;
  timestamp(seconds: number): string;
  remoteShell(shellArguments: readonly string[], user: string | null, host: string, command: string): Promise<RemoteShell>;
  dial(host: string, port: number): Promise<DialedDaemon>;
  askPassword(): Promise<string>;
}

export interface RsyncOutcome {
  readonly chunks: readonly OutputChunk[];
  readonly exitCode: number;
}

interface HostSpecification {
  readonly user: string | null;
  readonly host: string;
  readonly path: string;
  readonly port: number | null;
}

export function hostSpecificationOf(argument: string): HostSpecification | null {
  const url = /^rsync:\/\/(?:([^@/]*)@)?(\[[^\]]+\]|[^:/]*)(?::(\d+))?(?:\/(.*))?$/i.exec(argument);
  if (url !== null) return { user: url[1] ?? null, host: url[2].replace(/^\[|\]$/g, ''), port: Number(url[3] ?? RSYNC_PORT), path: url[4] ?? '' };
  const typed = /^(?:([^/:]*)@)?(\[[^\]/]+\]|[^/:[\]]+)(::?)(.*)$/s.exec(argument);
  if (typed === null) return null;
  return { user: typed[1] ?? null, host: typed[2].replace(/^\[|\]$/g, ''), port: typed[3] === '::' ? RSYNC_PORT : null, path: typed[4] };
}

const syntax = (...lines: string[]): RsyncExit => new RsyncExit(RERR.SYNTAX, 'main.c(1492)', lines);

class ProgramRole {
  current: RsyncRole = 'client';
}

interface Route {
  readonly settings: RsyncSettings;
  readonly remote: HostSpecification | null;
  readonly sends: boolean;
  readonly remotePaths: readonly string[];
  readonly localPaths: readonly string[];
}

function routeOf(settings: RsyncSettings, role: ProgramRole): Route {
  const args = settings.arguments;
  role.current = 'Receiver';
  if (args.some((argument, index) => argument === '' && index < args.length - 1)) throw syntax('Empty source arg specified.');
  const source = hostSpecificationOf(args[0]);
  if (source !== null) {
    const last = args.length > 1 ? args[args.length - 1] : null;
    const continues = last !== null && last.startsWith(':');
    if (last !== null && !continues && hostSpecificationOf(last) !== null) throw syntax('The source and destination cannot both be remote.');
    const sources = args.slice(1, last === null || continues ? undefined : -1).map((typed) => {
      const specification = typed.startsWith(':') ? { ...source, path: typed.replace(/^::?/, '') } : hostSpecificationOf(typed);
      if (specification === null) throw syntax(`Unexpected local arg: ${typed}`, 'If arg is a remote file/dir, prefix it with a colon (:).');
      if (specification.host !== source.host) throw syntax('All source args must come from the same machine.');
      return specification.path;
    });
    if (last === null || continues) settings.listOnly = true;
    return { settings, remote: source, sends: false, remotePaths: [source.path, ...sources], localPaths: last === null || continues ? [] : [last] };
  }
  role.current = 'sender';
  const extra = args.slice(1, -1).find((typed) => hostSpecificationOf(typed) !== null);
  if (extra !== undefined) throw syntax(`Unexpected remote arg: ${extra}`);
  const target = args.length > 1 ? args[args.length - 1] : '.';
  if (args.length === 1) settings.listOnly = true;
  const remote = hostSpecificationOf(target);
  return { settings, remote, sends: true, remotePaths: [remote?.path ?? target], localPaths: args.length > 1 ? args.slice(0, -1) : args };
}

const shellQuoted = (word: string): string => (/^[\w@%+=:,./~*?[\]{}$-]*$/.test(word) ? word : word.replace(/([^\w@%+=:,./~*?[\]{}$-])/g, '\\$1'));

const withoutAliasedCopy = <T extends object>(value: T): T => Object.assign(Object.create(Object.getPrototypeOf(value) as object) as T, value);

class ClientRun {
  constructor(private readonly host: RsyncClientHost, private readonly route: Route, private readonly output: ClientOutput) {}

  async run(): Promise<number> {
    const { remote, settings } = this.route;
    if (settings.filesFrom !== null) this.readFilesFrom();
    if (remote === null) return this.runLocally();
    if (remote.port !== null && settings.rsh === null) return this.runAgainstDaemon(remote);
    if (settings.passwordFile !== null && remote.port === null) throw syntax('The --password-file option may only be used when accessing an rsync daemon.');
    return this.runOverShell(remote);
  }

  private files: readonly string[] | null = null;

  private readFilesFrom(): void {
    const { settings } = this.route;
    const { station, standardInput } = this.host;
    const path = settings.filesFrom ?? '';
    const read = path === '-' ? standardInput ?? '' : station.fs.readFile(station.fs.normalizePath(path, station.cwd));
    const text = typeof read === 'string' ? read : read.ok ? read.value : null;
    if (text === null) throw new RsyncExit(RERR.SYNTAX, 'main.c(1795)', [`rsync: failed to open files-from file ${path}: ${absenceAt(station, station.fs.normalizePath(path, station.cwd))}`], 'client');
    this.files = text.split(settings.nullSeparated ? '\0' : /[\r\n]/).filter((line) => line !== '' && !/^[#;]/.test(line));
  }

  private end(peer: RsyncPeer, local: boolean): RsyncEnd {
    const { station, pid } = this.host;
    const { settings, sends, localPaths } = this.route;
    const base = this.files !== null && sends ? { ...station, cwd: station.fs.normalizePath(localPaths[0] ?? '.', station.cwd) } : station;
    return { station: base, settings, peer, sends, serves: false, local, pid, timestamp: (seconds) => this.host.timestamp(seconds) };
  }

  private operands(): readonly string[] {
    const { sends, localPaths } = this.route;
    if (this.files === null) return localPaths;
    return sends ? this.files : [...this.files, localPaths[localPaths.length - 1] ?? '.'];
  }

  private async exchange(peer: RsyncPeer, local: boolean, exchangesVersion: boolean): Promise<number> {
    const started = this.host.station.nowSeconds();
    const { settings, sends } = this.route;
    const filters = clientFilters(settings, this.host.station, this.host.environment.CVSIGNORE ?? '');
    const role: RsyncRole = sends ? 'sender' : 'generator';
    try {
      await greet(peer, settings, false, exchangesVersion);
      const { stats, failed, forked } = await runEnd(this.end(peer, local), filters, this.operands(), this.output);
      for (const line of stats.lines(settings, peer.written, peer.read, this.host.station.nowSeconds() - started)) this.output.info(line);
      if (!failed) return 0;
      this.output.error(exitLine(RERR.PARTIAL, sends ? 'main.c(1330)' : 'main.c(1816)', forked || sends ? role : 'Receiver'));
      return RERR.PARTIAL;
    } catch (error) {
      if (!(error instanceof RsyncExit)) throw error;
      const shown = new RsyncExit(error.code, error.place, error.lines.map((line) => line.replace('%ROLE%', role)));
      if (error.code !== RERR.STREAMIO) tellPeerOfExit(peer, new RsyncExit(error.code, error.place === '' ? '' : error.place), role);
      if (shown.place !== '') {
        shown.lines.forEach((line) => this.output.error(line));
        this.output.error(exitLine(shown.code, shown.place, role));
      }
      return shown.code;
    } finally {
      peer.close();
    }
  }

  private async runLocally(): Promise<number> {
    const { settings, remotePaths } = this.route;
    const [near, far] = memoryPipe();
    const served = withoutAliasedCopy(settings);
    served.server = true;
    const peer = new RsyncPeer(near);
    const [exitCode] = await Promise.all([this.exchange(peer, true, true), serveEnd({
      station: this.host.station, settings: served, peer: new RsyncPeer(far), sends: false, serves: true, local: true, pid: this.host.pid, timestamp: (seconds) => this.host.timestamp(seconds),
    }, [...remotePaths], true)]);
    return exitCode;
  }

  private async runOverShell(remote: HostSpecification): Promise<number> {
    const { settings, sends, remotePaths } = this.route;
    const shellWords = (settings.rsh ?? this.host.environment.RSYNC_RSH ?? 'ssh').trim().split(/\s+/);
    const daemon = remote.port !== null;
    const paths = remotePaths.map((path) => (path === '' ? '.' : path));
    const program = settings.rsyncPath ?? 'rsync';
    const command = daemon ? `${program} --server --daemon .`
      : [program, ...serverArguments(settings, sends), ...(settings.filesFrom !== null && !sends ? ['--files-from=-', '--from0'] : []), '.', ...paths.map((path) => (path.startsWith('-') ? `./${path}` : path))].map(shellQuoted).join(' ');
    const connection = await this.host.remoteShell(shellWords, remote.user, remote.host, command);
    if (connection.kind === 'refused') {
      connection.lines.forEach((line) => this.output.error(line));
      if (connection.exitCode === RERR.CMD_NOTFOUND) throw new RsyncExit(RERR.CMD_NOTFOUND, 'main.c(1816)');
      throw new RsyncExit(RERR.UNEXPLAINED, 'io.c(228)', ['rsync: connection unexpectedly closed (0 bytes received so far) [%ROLE%]']);
    }
    const channel = await connection.session.openExecStream(command);
    const peer = new RsyncPeer(channel);
    try {
      if (daemon && !(await this.enterModule(peer, remote))) return this.moduleListed ? 0 : RERR.STARTCLIENT;
      return await this.exchange(peer, false, !daemon);
    } finally {
      connection.release();
    }
  }

  private async runAgainstDaemon(remote: HostSpecification): Promise<number> {
    if (this.route.remotePaths[0].startsWith('/')) throw new RsyncExit(RERR.STARTCLIENT, 'main.c(1816)', ['ERROR: The remote path must start with a module name']);
    const port = this.route.settings.port ?? remote.port ?? RSYNC_PORT;
    const dialed = await this.host.dial(remote.host, port);
    if (!('transport' in dialed)) {
      const line = dialed.address === null ? `rsync: getaddrinfo: ${remote.host} ${port}: ${dialed.reason}`
        : systemError(this.route.sends ? 'sender' : 'Receiver', `failed to connect to ${remote.host} (${dialed.address})`, DIAL_REASONS[dialed.reason] ?? dialed.reason);
      throw new RsyncExit(RERR.SOCKETIO, 'clientserver.c(137)', [line]);
    }
    const peer = new RsyncPeer(dialed.transport);
    if (!(await this.enterModule(peer, remote))) {
      peer.close();
      if (this.moduleListed) return 0;
      throw new RsyncExit(RERR.STARTCLIENT, 'main.c(1816)');
    }
    return this.exchange(peer, false, false);
  }

  private moduleListed = false;

  private async enterModule(peer: RsyncPeer, remote: HostSpecification): Promise<boolean> {
    const { settings, sends, remotePaths } = this.route;
    const module = remotePaths[0].split('/')[0];
    peer.line('@RSYNCD: 31.0');
    const greeting = await peer.readRawLine();
    if (greeting === null) { this.output.error('rsync: did not see server greeting'); return false; }
    if (!greeting.startsWith('@RSYNCD: ')) { this.output.error(`rsync: server sent "${greeting}" rather than greeting`); return false; }
    peer.line(module);
    for (;;) {
      const line = await peer.readRawLine();
      if (line === null) { this.output.error("rsync: didn't get server startup line"); return false; }
      if (line.startsWith('@RSYNCD: AUTHREQD ')) {
        const user = remote.user ?? this.host.environment.USER ?? this.host.environment.LOGNAME ?? 'nobody';
        peer.line(`${user} ${daemonHash(await this.password(), line.slice('@RSYNCD: AUTHREQD '.length))}`);
      } else if (line === '@RSYNCD: OK') break;
      else if (line === '@RSYNCD: EXIT') { this.moduleListed = true; return false; }
      else if (line.startsWith('@ERROR')) { this.output.error(line); return false; }
      else if (settings.motd) this.output.info(line);
    }
    const paths = remotePaths.map((path) => (path === module ? `${module}/` : path));
    for (const word of [...serverArguments(settings, sends), ...(settings.filesFrom !== null && !sends ? ['--files-from=-', '--from0'] : []), '.', ...paths, '']) peer.bytes(new TextEncoder().encode(`${word}\0`));
    peer.flush();
    return true;
  }

  private async password(): Promise<string> {
    const { station, environment, standardInput } = this.host;
    const { passwordFile } = this.route.settings;
    if (passwordFile === null) return environment.RSYNC_PASSWORD ?? this.host.askPassword();
    if (passwordFile === '-') return (standardInput ?? '').split(/[\r\n]/)[0];
    const path = station.fs.normalizePath(passwordFile, station.cwd);
    const read = station.fs.readFile(path);
    if (!read.ok) throw syntax(systemError(this.route.sends ? 'sender' : 'Receiver', `could not open password file ${passwordFile}`, station.fs.exists(path) ? 'Permission denied' : absenceAt(station, path)));
    const attributes = station.fs.stat(path);
    if (attributes.ok && (attributes.value.mode & 0o006) !== 0) throw syntax('ERROR: password file must not be other-accessible');
    if (attributes.ok && station.isRoot && attributes.value.uid !== 0) throw syntax('ERROR: password file must be owned by root when running as root');
    const password = read.value.split(/[\r\n]/)[0];
    if (password === '') throw syntax(`ERROR: failed to read a password from ${passwordFile}`);
    return password;
  }
}

export interface ServedEnding {
  readonly exitCode: number;
  readonly totalSize: number;
}

export async function serveEnd(end: RsyncEnd, operands: readonly string[], exchangesVersion: boolean, refuse?: () => void,
  logged: ConstructorParameters<typeof PeerOutput>[1] = () => undefined): Promise<ServedEnding> {
  const role: RsyncRole = end.sends ? 'sender' : 'Receiver';
  try {
    await greet(end.peer, end.settings, true, exchangesVersion);
    refuse?.();
    const output = new PeerOutput(end.peer, logged);
    const { failed, stats } = await runEnd(end, new FilterRules({ read: () => null, absence: () => strerror('ENOENT') }, end.settings.deleteExcluded), operands, output);
    return { exitCode: failed ? RERR.PARTIAL : 0, totalSize: stats.totalSize };
  } catch (error) {
    if (!(error instanceof RsyncExit)) throw error;
    if (error.code !== RERR.STREAMIO) tellPeerOfExit(end.peer, error, role);
    return { exitCode: error.code, totalSize: 0 };
  } finally {
    end.peer.close();
  }
}

export async function runRsync(args: readonly string[], host: RsyncClientHost): Promise<RsyncOutcome> {
  const plain = (fd: 1 | 2, text: string, exitCode: number): RsyncOutcome => ({ chunks: [{ fd, text: `${text}\n` }], exitCode });
  if (args.includes('--version') || args.some((word) => /^-[a-zA-Z0-9]*V/.test(word) && !word.startsWith('--'))) return plain(1, RSYNC_VERSION_TEXT, 0);
  if (args.includes('--help') || (args.length === 1 && args[0] === '-h')) return plain(1, RSYNC_USAGE, 0);
  if (args.length === 0) return plain(2, `${RSYNC_USAGE}\n${exitLine(RERR.SYNTAX, 'main.c(1732)', 'client')}`, RERR.SYNTAX);
  let output = new ClientOutput(new RsyncSettings(), true);
  const role = new ProgramRole();
  try {
    const settings = parseRsyncArguments(args);
    output = new ClientOutput(settings, true);
    if (settings.arguments.length === 0) return plain(2, `${RSYNC_USAGE}\n${exitLine(RERR.SYNTAX, 'main.c(1801)', 'Receiver')}`, RERR.SYNTAX);
    const exitCode = await new ClientRun(host, routeOf(settings, role), output).run();
    return { chunks: output.chunks, exitCode };
  } catch (error) {
    if (!(error instanceof RsyncExit)) throw error;
    error.lines.forEach((line) => output.error(line.replace('%ROLE%', role.current)));
    output.error(exitLine(error.code, error.place, error.role ?? role.current));
    return { chunks: output.chunks, exitCode: error.code };
  }
}
