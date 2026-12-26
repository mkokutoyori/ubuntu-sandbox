import { fnmatch, globPaths, hasMagic } from '@/network/devices/linux/fs/Glob';
import { IPAddress, SubnetMask } from '@/network/core/types';
import type { ISftpFileSystem } from '../ssh/sftp/ISftpFileSystem';
import { daemonHash } from './RsyncAuthentication';
import { serveEnd } from './RsyncClient';
import { formattedItem } from './ItemLog';
import { humanNumber } from './RsyncOutput';
import type { RsyncAccounts, RsyncStation } from './RsyncEntry';
import { RERR, RsyncExit, exitLine } from './RsyncErrors';
import { parseRsyncArguments, type RsyncSettings } from './RsyncOptions';
import { RsyncPeer, type RsyncTransport } from './RsyncPeer';
import { parseRsyncdConf, type RsyncDaemonConfig, type RsyncModule } from './RsyncDaemonConfig';

const NOBODY_USER = 'nobody';
const NOBODY_GROUP = 'nogroup';

export interface DaemonIdentity {
  readonly uid: number;
  readonly gids: readonly number[];
}

export interface RsyncDaemonHost {
  readonly accounts: RsyncAccounts;
  readonly umask: number;
  readonly pid: number;
  readRootFile(path: string): { readonly text: string; readonly mode: number; readonly uid: number } | null;
  isDirectory(path: string): boolean;
  fileSystem(identity: DaemonIdentity, root: string): ISftpFileSystem;
  groupNamesOf(user: string): readonly string[];
  hostNameOf(address: string): string | null;
  nowSeconds(): number;
  timestamp(seconds: number): string;
  log(module: RsyncModule, line: string): void;
  runHook(command: string, environment: Readonly<Record<string, string>>): number;
}

export class RsyncDaemon {
  private readonly connections = new Map<string, number>();

  constructor(private readonly host: RsyncDaemonHost, private readonly configPath: string) {}

  config(): RsyncDaemonConfig | null {
    const found = this.host.readRootFile(this.configPath);
    return found === null ? null : parseRsyncdConf(found.text);
  }

  async serve(transport: RsyncTransport, address: string): Promise<void> {
    const peer = new RsyncPeer(transport);
    const config = this.config();
    if (config === null) { peer.close(); return; }
    const host = config.globals.flag('reverse lookup') ? this.host.hostNameOf(address) ?? 'UNKNOWN' : 'UNDETERMINED';
    this.host.log(config.globals, `connect from ${host} (${address})`);
    try {
      await this.converse(peer, config, address, host);
    } finally {
      peer.close();
    }
  }

  private async converse(peer: RsyncPeer, config: RsyncDaemonConfig, address: string, host: string): Promise<void> {
    peer.line('@RSYNCD: 31.0');
    const motd = config.globals.text('motd file');
    const greeting = motd === '' ? null : this.host.readRootFile(motd);
    if (greeting !== null) peer.line(greeting.text);
    const hello = await peer.readRawLine();
    if (hello === null) return;
    if (!/^@RSYNCD: \d+/.test(hello)) { peer.line('@ERROR: protocol startup error'); return; }
    const asked = await peer.readRawLine();
    if (asked === null) return;
    if (asked === '' || asked === '#list') {
      this.host.log(config.globals, `module-list request from ${host} (${address})`);
      for (const module of config.modules) if (module.flag('list')) peer.line(`${module.name.padEnd(15)}\t${module.text('comment')}`);
      peer.line('@RSYNCD: EXIT');
      return;
    }
    if (asked.startsWith('#')) { peer.line(`@ERROR: Unknown command '${asked}'`); return; }
    const module = config.modules.find(({ name }) => name === asked);
    if (module === undefined) {
      this.host.log(config.globals, `unknown module '${asked}' tried from ${host} (${address})`);
      peer.line(`@ERROR: Unknown module '${asked}'`);
      return;
    }
    await this.enter(peer, module, address, host);
  }

  private async enter(peer: RsyncPeer, module: RsyncModule, address: string, host: string): Promise<void> {
    const { name } = module;
    if (!this.isAllowed(module, address, host)) {
      this.host.log(module, `rsync denied on module ${name} from ${host} (${address})`);
      peer.line(module.flag('list') ? `@ERROR: access denied to ${name} from ${host} (${address})` : `@ERROR: Unknown module '${name}'`);
      return;
    }
    this.host.log(module, `rsync allowed access on module ${name} from ${host} (${address})`);
    const maximum = module.number('max connections');
    const current = this.connections.get(name) ?? 0;
    if (maximum !== 0 && current >= maximum) {
      this.host.log(module, `max connections (${maximum}) reached`);
      peer.line(`@ERROR: max connections (${maximum}) reached -- try again later`);
      return;
    }
    this.connections.set(name, current + 1);
    try {
      await this.transfer(peer, module, address, host);
    } finally {
      this.connections.set(name, (this.connections.get(name) ?? 1) - 1);
    }
  }

  private isAllowed(module: RsyncModule, address: string, host: string): boolean {
    const allowed = module.words('hosts allow');
    const denied = module.words('hosts deny');
    const matches = (patterns: readonly string[]): boolean => patterns.some((pattern) => this.matchesHost(pattern.toLowerCase(), address, host));
    if (allowed.length > 0 && matches(allowed)) return true;
    if (allowed.length > 0 && denied.length === 0) return false;
    return !matches(denied);
  }

  private matchesHost(pattern: string, address: string, host: string): boolean {
    if (pattern === address || fnmatch(pattern, host.toLowerCase())) return true;
    const [network, mask] = pattern.split('/');
    const base = IPAddress.tryParse(network);
    const from = IPAddress.tryParse(address);
    if (mask === undefined || base === null || from === null) return false;
    try {
      return base.isInSameSubnet(from, /^\d+$/.test(mask) ? SubnetMask.fromCIDR(Number(mask)) : new SubnetMask(mask));
    } catch {
      return false;
    }
  }

  private async authenticated(peer: RsyncPeer, module: RsyncModule, address: string, host: string): Promise<{ user: string; readOnly: boolean } | null> {
    const rules = module.words('auth users');
    const readOnly = module.flag('read only');
    if (rules.length === 0) return { user: '', readOnly };
    const challenge = daemonHash(`${address}${this.host.nowSeconds()}`, String(Math.random()));
    peer.line(`@RSYNCD: AUTHREQD ${challenge}`);
    const answer = /^(\S+) (.*)$/.exec(await peer.readRawLine() ?? '');
    const failed = (reason: string): null => {
      this.host.log(module, `auth failed on module ${module.name} from ${host} (${address})${reason}`);
      return null;
    };
    if (answer === null) return failed(': invalid challenge response');
    const [, user, response] = answer;
    const groups = this.host.groupNamesOf(user);
    let rule: string | undefined;
    let group: string | null = null;
    for (const candidate of rules) {
      const pattern = candidate.split(':')[0];
      if (pattern.startsWith('@')) {
        group = groups.find((name) => fnmatch(pattern.slice(1), name)) ?? null;
        if (group === null) continue;
      } else if (!fnmatch(pattern, user)) continue;
      rule = candidate;
      break;
    }
    if (rule === undefined) return failed(` for ${user}: no matching rule`);
    const option = rule.split(':')[1]?.toLowerCase() ?? '';
    if (option.startsWith('d')) return failed(` for ${user}: denied by rule`);
    const refusal = this.secretRefusal(module, user, group, challenge, response);
    if (refusal !== null) return failed(` for ${user}: ${refusal}`);
    return { user, readOnly: option === 'ro' ? true : option === 'rw' ? false : readOnly };
  }

  private secretRefusal(module: RsyncModule, user: string, group: string | null, challenge: string, response: string): string | null {
    const file = module.text('secrets file') === '' ? null : this.host.readRootFile(module.text('secrets file'));
    if (file === null) return 'no secrets file';
    if (module.flag('strict modes')) {
      const unsafe = (file.mode & 0o006) !== 0 ? 'secrets file must not be other-accessible (see strict modes option)'
        : file.uid !== 0 ? 'secrets file must be owned by root when running as root (see strict modes)' : null;
      if (unsafe !== null) {
        this.host.log(module, unsafe);
        return 'ignoring secrets file';
      }
    }
    if (user.startsWith('#')) return 'invalid username';
    let reason = 'secret not found';
    for (const line of file.text.split(/[\r\n]+/)) {
      const names = group === null ? [user] : [user, `@${group}`];
      const named = names.find((name) => line.startsWith(`${name}:`));
      if (named === undefined) continue;
      if (daemonHash(line.slice(named.length + 1), challenge) === response) return null;
      reason = 'password mismatch';
    }
    return reason;
  }

  private identity(peer: RsyncPeer, module: RsyncModule): DaemonIdentity | null {
    const { accounts } = this.host;
    const user = module.text('uid') || NOBODY_USER;
    const uid = /^\d+$/.test(user) ? Number(user) : accounts.userId(user);
    if (uid === null) {
      this.host.log(module, `Invalid uid ${user}`);
      peer.line(`@ERROR: invalid uid ${user}`);
      return null;
    }
    const gids: number[] = [];
    for (const group of module.text('gid') === '' ? [NOBODY_GROUP] : module.words('gid')) {
      const found = group === '*' ? this.host.groupNamesOf(accounts.userName(uid) ?? '').map((name) => accounts.groupId(name)) : [/^\d+$/.test(group) ? Number(group) : accounts.groupId(group)];
      if (found.includes(null)) {
        this.host.log(module, `Invalid gid ${group}`);
        peer.line(`@ERROR: invalid gid ${group}`);
        return null;
      }
      gids.push(...found.flatMap((gid) => gid ?? []));
    }
    return { uid, gids };
  }

  private async transfer(peer: RsyncPeer, module: RsyncModule, address: string, host: string): Promise<void> {
    const authentication = await this.authenticated(peer, module, address, host);
    if (authentication === null) { peer.line(`@ERROR: auth failed on module ${module.name}`); return; }
    const identity = this.identity(peer, module);
    if (identity === null) return;
    const path = module.text('path').replace(/(?<=.)\/+$/, '');
    if (path === '') {
      this.host.log(module, `No path specified for module ${module.name}`);
      peer.line('@ERROR: no path setting.');
      return;
    }
    const [root, inside = ''] = path.split('/./');
    if (!this.host.isDirectory(path)) {
      this.host.log(module, `rsync: [Receiver] ${module.flag('use chroot') ? 'chroot' : 'chdir'} ${path} failed: No such file or directory (2)`);
      peer.line(`@ERROR: ${module.flag('use chroot') ? 'chroot' : 'chdir'} failed`);
      return;
    }
    const environment = {
      RSYNC_MODULE_NAME: module.name, RSYNC_MODULE_PATH: path, RSYNC_HOST_ADDR: address, RSYNC_HOST_NAME: host, RSYNC_USER_NAME: authentication.user, RSYNC_PID: String(this.host.pid),
    };
    peer.line('@RSYNCD: OK');
    const words: string[] = [];
    for (let word = await peer.readTerminated(); word !== null && word !== ''; word = await peer.readTerminated()) words.push(word);
    const { settings, refusal } = this.parsed(words, module);
    const requests = settings.arguments.slice(1);
    const sends = settings.sender;
    this.host.log(module, `rsync ${sends ? 'on' : 'to'} ${requests.join(' ')} from ${authentication.user === '' ? '' : `${authentication.user}@`}${host} (${address})`);
    settings.verbose = Math.min(settings.verbose, module.number('max verbosity') === 0 ? 0 : Math.max(settings.verbose === 0 ? 0 : 1, module.number('max verbosity')));
    if (module.flag('ignore errors')) settings.ignoreErrors = true;
    if (module.text('numeric ids') === '' ? module.flag('use chroot') : module.flag('numeric ids')) settings.numericIds = true;
    const chmod = module.text(sends ? 'outgoing chmod' : 'incoming chmod');
    if (chmod !== '') settings.chmod = settings.chmod === null ? chmod : `${settings.chmod},${chmod}`;
    const prepared = module.text('pre-xfer exec');
    const hookStatus = prepared === '' ? 0 : this.host.runHook(prepared, { ...environment, RSYNC_REQUEST: requests.join(' ') });
    const station: RsyncStation = {
      fs: this.host.fileSystem(identity, root), cwd: `/${inside}`, isRoot: identity.uid === 0, uid: identity.uid, umask: this.host.umask, accounts: this.host.accounts,
      module: module.name, home: null, nowSeconds: () => this.host.nowSeconds(),
    };
    const operands = this.operands(requests, module.name, station);
    peer.onSaid = (text) => this.host.log(module, text);
    const { exitCode, totalSize } = await serveEnd({
      station, settings, peer, sends, serves: true, local: false, pid: this.host.pid, timestamp: (seconds) => this.host.timestamp(seconds),
      hidden: this.hiddenPaths(module), itemContext: { host, address, module: module.name, user: authentication.user, path },
    }, operands, false, () => {
      if (hookStatus !== 0) throw new RsyncExit(RERR.UNSUPPORTED, 'clientserver.c(1098)', [`pre-xfer exec returned failure (${hookStatus * 256})`]);
      if (refusal !== null) throw refusal;
      if (sends && module.flag('write only')) throw new RsyncExit(RERR.SYNTAX, 'main.c(911)', ['ERROR: module is write only']);
      if (sends && authentication.readOnly && settings.removeSourceFiles) throw new RsyncExit(RERR.SYNTAX, 'main.c(917)', ['ERROR: --remove-source-files cannot be used with a read-only module']);
      if (!sends && authentication.readOnly) throw new RsyncExit(RERR.SYNTAX, 'main.c(1142)', ['ERROR: module is read only']);
    }, (entry, flags, context) => {
      if (module.flag('transfer logging') && (flags & (1 << 15)) !== 0) this.host.log(module, formattedItem(module.text('log format'), entry, flags, context));
    });
    if (exitCode === 0 || exitCode === RERR.PARTIAL || sends) this.host.log(module, `sent ${humanNumber(peer.written, 1)} bytes  received ${humanNumber(peer.read, 1)} bytes  total size ${humanNumber(totalSize, 1)}`);
    if (exitCode === RERR.PARTIAL) this.host.log(module, exitLine(RERR.PARTIAL, sends ? 'main.c(959)' : 'main.c(1254)', sends ? 'sender' : 'generator'));
    const finished = module.text('post-xfer exec');
    if (finished !== '') this.host.runHook(finished, { ...environment, RSYNC_REQUEST: requests.join(' '), RSYNC_EXIT_STATUS: String(exitCode), RSYNC_RAW_STATUS: String(exitCode * 256) });
  }

  private parsed(words: readonly string[], module: RsyncModule): { settings: RsyncSettings; refusal: RsyncExit | null } {
    const refused = module.words('refuse options').find((option) => words.some((word) => word.replace(/=.*/, '') === `--${option}`));
    const refusal = refused === undefined ? null : new RsyncExit(RERR.UNSUPPORTED, 'clientserver.c(1098)', [`rsync: The server is configured to refuse --${refused}`]);
    try {
      return { settings: parseRsyncArguments(words), refusal };
    } catch (error) {
      if (!(error instanceof RsyncExit)) throw error;
      return { settings: parseRsyncArguments(words.filter((word) => ['--server', '--sender'].includes(word) || !word.startsWith('--'))), refusal: refusal ?? new RsyncExit(RERR.UNSUPPORTED, 'clientserver.c(1098)', error.lines) };
    }
  }

  private operands(requests: readonly string[], module: string, station: RsyncStation): string[] {
    return requests.flatMap((request) => {
      const inside = request === module ? '' : request.startsWith(`${module}/`) ? request.slice(module.length + 1) : request;
      const kept = inside.split('/').reduce<string[]>((parts, part) => (part === '..' ? parts.slice(0, -1) : [...parts, part]), []).join('/');
      const path = kept === '' ? './' : kept;
      return expandedPaths(station.fs, path, station.cwd);
    });
  }

  private hiddenPaths(module: RsyncModule): (path: string, isDirectory: boolean) => boolean {
    const patterns = [
      ...module.text('exclude').split(/\s+/), ...(this.host.readRootFile(module.text('exclude from'))?.text ?? '').split(/[\r\n]+/).filter((line) => !/^[#;]/.test(line)),
    ].filter(Boolean);
    const shown = module.text('include').split(/\s+/).filter(Boolean);
    const matches = (pattern: string, path: string): boolean => {
      const plain = pattern.replace(/\/$/, '');
      const parts = path.split('/');
      return parts.some((_part, at) => {
        const prefix = parts.slice(0, at + 1).join('/');
        return plain.startsWith('/') ? fnmatch(plain.slice(1), prefix) : plain.includes('/') ? fnmatch(plain, prefix) : fnmatch(plain, parts[at]);
      });
    };
    return (path) => patterns.some((pattern) => matches(pattern, path)) && !shown.some((pattern) => matches(pattern, path));
  }
}

export function expandedPaths(fs: ISftpFileSystem, path: string, cwd: string): string[] {
  if (!hasMagic(path)) return [path];
  const pattern = fs.normalizePath(path, cwd);
  const found = globPaths({
    listNames: (directory) => {
      const listed = fs.listDirectory(directory);
      return listed.ok ? listed.value.map(({ name }) => name) : null;
    },
    existsNoFollow: (candidate) => fs.getEntryType(candidate) !== null,
    isDirectory: (candidate) => fs.getEntryType(candidate) === 'directory',
  }, pattern, { noCheck: true });
  return path.startsWith('/') ? found : found.map((name) => (name.startsWith(`${cwd === '/' ? '' : cwd}/`) ? name.slice(cwd === '/' ? 1 : cwd.length + 1) : name));
}
