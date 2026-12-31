import type { Errno } from '@/network/core/Errno';
import { binaryStringToBytes, bytesToBinaryString, bytesToFileText, fileTextByteLength, wireStringOfFileText } from '@/crypto/encoding';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { PORT_ANY } from '@/network/core/ports/PortNumber';
import type { TcpStack, TcpSocket, IpFamily } from '@/network/tcp/TcpStack';
import { connectErrno } from '@/network/tcp/types';
import { RRType } from '@/network/dns/wire/RRType';
import { formatBsdSyslog, type SyslogPacket } from '@/network/syslog/types';
import type { DnsMessage } from '@/network/dns/wire/DnsMessage';
import type {
  ChildExit, Datagram, DatagramOptions, HttpPostOutcome, HttpPostRequest, RsyslogHttp, FileChange, FileHandle, FileStat, KeepAliveOptions, OpenReadResult, ListenOptions, ListenOutcome, Listener, LocalSocketBinding, LocalSocketMessage, LocalSocketOptions,
  LocalStreamBinding, LocalStreamOptions, OpenFileOptions, OpenFileResult, PendingStream, ProcessDetails, ResourceUsage, RsyslogProcess, Resolution, RsyslogHost, SrvRecord, StreamAttempt, StreamConnection, StreamOptions, TerminalSink,
} from '@/network/rsyslog/engine/Host';
import { acceptTlsServer, openTlsClient, tlsMaterialUsable } from '@/network/rsyslog/host/TlsStreams';
import type { VirtualFileSystem, AppendCreation, AppendFailure, INode } from '../VirtualFileSystem';
import { SYSLOG_SOCKET_QUEUE_LENGTH, type SyslogForwardSocket } from './SyslogForwardSocket';
import type { HeldLog } from '../LinuxLogManager';
import type { LocalDatagramSockets, UnixStreamEnd } from './LocalDatagramSockets';
import { SuspendableProcess } from './SuspendableProcess';
import type { ClockTimers } from './ClockTimers';
import type { ProcessUsage } from '../process/ProcessUsage';
import type { LinuxNetKernel } from '../LinuxNetKernel';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { linuxCurlHost } from '../commands/net/LinuxCurlHost';
import { parseCurlArgs } from '@/network/http/curl/CurlArgs';
import { parseCurlUrl, performCurlRequest } from '@/network/http/curl/CurlTransfer';

export const JOURNAL_SYSLOG_SOCKET = '/run/systemd/journal/syslog';
const KERNEL_LOG_PATH = '/proc/kmsg';
const WILDCARDS = { IPv4: '0.0.0.0', IPv6: '::' } as const;
const KERNEL_FAMILY: Readonly<Record<'IPv4' | 'IPv6', IpFamily>> = { IPv4: 'ipv4', IPv6: 'ipv6' };

export interface RsyslogUdpEndpoint {
  udpBind(
    port: number,
    listener: (delivery: { udp: { sourcePort: number; payload: unknown }; sourceIP: { toString(): string } }) => void,
    processName?: string,
    owner?: { pid?: number; uid?: number; service?: string; families?: readonly IpFamily[] },
  ): number | false;
  udpBindAddress(
    address: string, port: number,
    listener: (delivery: { udp: { sourcePort: number; payload: unknown }; sourceIP: { toString(): string } }) => void,
    processName?: string, boundDevice?: string,
  ): number;
  udpClose(port: number, family?: IpFamily): void;
  udpCloseAddress(address: string, port: number): void;
  sendUdpDatagram(destination: IPAddress, port: number, sourcePort: number, payload: unknown, payloadBytes?: number, options?: { sourceIp?: IPAddress }): boolean;
  sendUdpDatagram6(destination: IPv6Address, port: number, sourcePort: number, payload: unknown, payloadBytes?: number, options?: { sourceIp?: IPv6Address }): boolean;
}

export interface LinuxRsyslogPlatform {
  readonly vfs: VirtualFileSystem;
  readonly vfsReader: { read(path: string): string | null };
  readonly timers: ClockTimers;
  readonly journal: SyslogForwardSocket;
  readonly localSockets: LocalDatagramSockets;
  readonly udp: RsyslogUdpEndpoint;
  tcp(): TcpStack;
  readonly http: { readonly net: LinuxNetKernel; readonly trustAnchors: () => readonly X509Certificate[] };
  holdFile(path: string, creation: AppendCreation): HeldLog | AppendFailure;
  descriptorLimitReached(): boolean;
  readonly usage: ProcessUsage;
  resourceUsage(): ResourceUsage;
  userNameOfUid(uid: number): string | null;
  supplementaryGidsOf(userName: string): number[];
  applyCredentials(uid: number, gid: number): void;
  runProgram(argv: readonly string[], uid: number, gid: number, parentPid: number, stdin?: string): ChildExit;
  setOpenFilesLimit(limit: number): { readonly errno: Errno; readonly hardLimit: number } | null;
  wallMs(): number;
  monotonicMs(): number;
  bootTimeMs(): number;
  hostname(): string;
  domainName(): string | null;
  timezone(): string | undefined;
  environment(name: string): string | undefined;
  localAddresses(): string[];
  addressesOfDevice(device: string): string[] | null;
  uidOf(name: string): number | null;
  gidOf(name: string): number | null;
  userExists(name: string): boolean;
  terminals(): { user: string; tty: string }[];
  writeTerminal(tty: string, text: string): void;
  resolveAddresses(name: string): string[];
  reverseName(address: string): string | null;
  servicePort(name: string, protocol: 'tcp' | 'udp'): number | null;
  querySrv(name: string): DnsMessage | null;
  processDetails(pid: number): ProcessDetails | null;
  isAlive(pid: number): boolean;
  daemonPid(): number;
  ipv6Enabled(): boolean;
  submitLibcSyslog(priority: number, message: string): void;
  setConsoleLogLevel(level: number): Errno | null;
  restoreConsoleLogLevel(): void;
  openKernelLog(onData: (chunk: string) => void): () => void;
}

function payloadBytes(payload: unknown): Uint8Array | null {
  if (payload instanceof Uint8Array) return payload;
  if (typeof payload === 'string') return new TextEncoder().encode(payload);
  if (typeof payload === 'object' && payload !== null && (payload as { type?: string }).type === 'syslog') {
    return new TextEncoder().encode(formatBsdSyslog(payload as SyslogPacket));
  }
  return null;
}

function parseAddress(address: string): IPAddress | IPv6Address | null {
  if (address.includes(':')) {
    try {
      return new IPv6Address(address);
    } catch {
      return null;
    }
  }
  return IPAddress.tryParse(address);
}

function releaseSocket(socket: TcpSocket): void {
  if (socket.unreadBytes > 0) socket.abort();
  else socket.close();
}

class SocketConnection implements StreamConnection {
  private data: ((bytes: Uint8Array) => void) | null = null;
  private close_: (() => void) | null = null;
  private readonly buffered: Uint8Array[] = [];
  private finished = false;
  private endRead = false;

  constructor(private readonly socket: TcpSocket, private readonly woken: () => void, readsStream: boolean) {
    if (readsStream) {
      socket.onData((chunk) => {
        this.woken();
        const bytes = binaryStringToBytes(String(chunk));
        if (this.data === null) this.buffered.push(bytes);
        else this.data(bytes);
      });
      socket.onEnd(() => {
        this.endRead = true;
        this.notifyClose();
      });
    }
    socket.onClose(() => {
      this.finished = true;
      this.notifyClose();
    });
  }

  get closedByPeer(): boolean {
    return this.endRead || this.socket.peerFinished;
  }

  get remoteIp(): string {
    return this.socket.remoteIp;
  }

  get remotePort(): number {
    return this.socket.remotePort;
  }

  write(bytes: Uint8Array): Errno | null {
    if (this.finished || this.socket.closed) return 'EPIPE';
    return this.socket.write(bytesToBinaryString(bytes)) === 'ok' ? null : 'EPIPE';
  }

  close(): void {
    releaseSocket(this.socket);
  }

  onData(handler: (bytes: Uint8Array) => void): void {
    this.data = handler;
    for (const chunk of this.buffered.splice(0)) handler(chunk);
  }

  onClose(handler: () => void): void {
    this.close_ = handler;
    if (this.finished || this.closedByPeer) handler();
  }

  private notifyClose(): void {
    this.close_?.();
  }
}

class UnixConnection implements StreamConnection {
  private data: ((bytes: Uint8Array) => void) | null = null;
  private closeHandler: (() => void) | null = null;
  private readonly buffered: Uint8Array[] = [];
  private finished = false;
  closedByPeer = false;
  readonly remoteIp = '';
  readonly remotePort = 0;

  constructor(private readonly end: UnixStreamEnd, private readonly woken: () => void) {
    end.setHandlers({
      onData: (text) => {
        this.woken();
        const bytes = binaryStringToBytes(text);
        if (this.data === null) this.buffered.push(bytes);
        else this.data(bytes);
      },
      onClose: () => {
        this.closedByPeer = true;
        this.finished = true;
        this.closeHandler?.();
      },
    });
  }

  write(bytes: Uint8Array): Errno | null {
    return this.end.write(bytesToBinaryString(bytes)) ? null : 'EPIPE';
  }

  close(): void {
    this.end.close();
  }

  onData(handler: (bytes: Uint8Array) => void): void {
    this.data = handler;
    for (const chunk of this.buffered.splice(0)) handler(chunk);
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler;
    if (this.finished) handler();
  }
}

class SuspendableConnection implements StreamConnection {
  constructor(private readonly connection: StreamConnection, private readonly execution: SuspendableProcess) {}

  get remoteIp(): string {
    return this.connection.remoteIp;
  }

  get remotePort(): number {
    return this.connection.remotePort;
  }

  get closedByPeer(): boolean {
    return this.connection.closedByPeer;
  }

  write(bytes: Uint8Array): Errno | null {
    return this.connection.write(bytes);
  }

  close(): void {
    this.connection.close();
  }

  onData(handler: (bytes: Uint8Array) => void): void {
    this.connection.onData((bytes) => this.execution.deliver(() => handler(bytes)));
  }

  onClose(handler: () => void): void {
    this.connection.onClose(() => this.execution.deliver(handler));
  }
}

const KERNEL_KEEPALIVE = { probes: 9, timeSeconds: 7200, intervalSeconds: 75 } as const;

function enableKeepAlive(socket: TcpSocket, options: KeepAliveOptions): void {
  const probes = options.probes > 0 ? options.probes : KERNEL_KEEPALIVE.probes;
  const time = options.timeSeconds > 0 ? options.timeSeconds : KERNEL_KEEPALIVE.timeSeconds;
  const interval = options.intervalSeconds > 0 ? options.intervalSeconds : KERNEL_KEEPALIVE.intervalSeconds;
  socket.enableKeepAlive(time * 1000, interval * 1000, probes);
}

class HeldHandle implements FileHandle {
  constructor(
    readonly path: string,
    private readonly held: HeldLog,
    private readonly account: (path: string, bytes: number, failed: boolean) => void,
  ) {}

  get descriptor(): number | undefined {
    return this.held.descriptor;
  }

  write(text: string): string | null {
    const failure = this.held.handle.append(text);
    this.account(this.path, text.length, failure !== null);
    return failure;
  }

  flush(): void {}

  close(): void {
    this.held.release();
  }
}

export class LinuxRsyslogHost implements RsyslogHost {
  private readonly platform: LinuxRsyslogPlatform;
  private readonly sourcePorts = new Map<'IPv4' | 'IPv6', number>();
  private readonly tcpListeners = new Set<() => void>();
  private readonly openSockets = new Map<Listener, 'udp' | 'tcp'>();

  constructor(platform: LinuxRsyslogPlatform) {
    this.platform = platform;
  }

  readonly clock = {
    wallMs: (): number => this.platform.timers.now(),
    monotonicMs: (): number => this.platform.monotonicMs() + (this.platform.timers.now() - this.platform.wallMs()),
  };

  private credentials = { uid: 0, gid: 0, groups: [0] as number[], umask: 0o022 };
  private writesNothing = false;

  readonly process: RsyslogProcess = {
    setSupplementaryGroups: (gids) => {
      if (this.credentials.uid !== 0) return 'EPERM';
      this.credentials.groups = [...gids];
      return null;
    },
    initSupplementaryGroups: (userName, gid) => {
      if (this.credentials.uid !== 0) return 'EPERM';
      this.credentials.groups = [...new Set([gid, ...this.platform.supplementaryGidsOf(userName)])];
      return null;
    },
    setGid: (gid) => {
      if (this.credentials.uid !== 0 && gid !== this.credentials.gid) return 'EPERM';
      this.credentials.gid = gid;
      this.platform.applyCredentials(this.credentials.uid, gid);
      return null;
    },
    setUid: (uid) => {
      if (this.credentials.uid !== 0 && uid !== this.credentials.uid) return 'EPERM';
      this.credentials.uid = uid;
      this.platform.applyCredentials(uid, this.credentials.gid);
      return null;
    },
    userNameOf: (uid) => this.platform.userNameOfUid(uid),
    currentGid: () => this.credentials.gid,
    setUmask: (mask) => { this.credentials.umask = mask & 0o777; },
    setOpenFilesLimit: (limit) => this.platform.setOpenFilesLimit(limit),
    run: (argv, stdin) => this.platform.runProgram(argv, this.credentials.uid, this.credentials.gid, this.platform.daemonPid(), stdin),
    executableError: (path) => {
      const allowed = this.platform.vfs.permits(path, 'x', this.credentials.uid, this.credentials.gid, this.credentials.groups);
      return allowed === null ? 'ENOENT' : allowed ? null : 'EACCES';
    },
  };

  readonly execution = new SuspendableProcess();
  private journalBacklog = 0;

  private awakened(callback: () => void): void {
    this.execution.deliver(() => {
      this.platform.usage.wake();
      callback();
    });
  }

  private readonly heldSockets = new Set<TcpSocket>();

  private holdSocket(socket: TcpSocket): void {
    const release = this.execution.holds(socket);
    this.heldSockets.add(socket);
    socket.onClose(() => {
      release();
      this.heldSockets.delete(socket);
    });
  }

  private accepted(connection: StreamConnection, onAccept: (connection: StreamConnection) => void): void {
    this.awakened(() => onAccept(new SuspendableConnection(connection, this.execution)));
  }

  private accountRead(inode: INode, offset: number, length: number, size: number): void {
    if (inode.generator || inode.type !== 'file') return;
    this.platform.usage.fileRead(inode.id, offset, length, size);
  }

  private accountAppend(path: string, bytes: number, failed: boolean): void {
    if (failed) return;
    const inode = this.platform.vfs.resolveInode(path);
    if (inode === null || inode.generator || inode.type !== 'file') return;
    this.platform.usage.fileWrite(inode.id, inode.size - bytes, bytes, Math.max(0, inode.size - bytes));
  }

  private statOf(inode: INode | null): FileStat | null {
    if (inode === null) return null;
    const kind = inode.type === 'file' || inode.type === 'directory' || inode.type === 'symlink' ? inode.type : 'other';
    return { inode: inode.id, size: inode.generator ? this.contentOf(inode).length : inode.size, mtimeMs: inode.mtime, ctimeMs: inode.ctime, kind };
  }

  private contentOf(inode: INode): string {
    return inode.generator ? inode.generator() : inode.content;
  }

  dieSuddenly(run: () => void): void {
    this.execution.suspend();
    this.writesNothing = true;
    for (const socket of [...this.heldSockets]) releaseSocket(socket);
    try {
      run();
    } finally {
      this.writesNothing = false;
    }
  }

  readonly files = {
    open: (path: string, options: OpenFileOptions): OpenFileResult => {
      if (this.writesNothing) return { error: 'Input/output error' };
      if (this.platform.descriptorLimitReached()) return { error: 'Too many open files' };
      const held = this.platform.holdFile(path, {
        mode: options.mode,
        uid: options.uid,
        gid: options.gid,
        directoryMode: options.directoryMode,
        directoryUid: options.directoryUid,
        directoryGid: options.directoryGid,
        createDirectories: options.createDirectories,
        failOnChownFailure: options.failOnChownFailure,
        followSymlinks: options.followSymlinks,
        actor: { ...this.credentials, gids: this.credentials.groups },
      });
      if ('error' in held) return held;
      return { handle: new HeldHandle(path, held, (target, bytes, failed) => this.accountAppend(target, bytes, failed)), notices: held.handle.notices };
    },
    lstat: (path: string): FileStat | null => this.statOf(this.platform.vfs.resolveInode(path, false)),
    stat: (path: string): FileStat | null => this.statOf(this.platform.vfs.resolveInode(path)),
    openRead: (path: string): OpenReadResult => {
      const inode = this.platform.vfs.resolveInode(path);
      if (inode === null) return { error: this.platform.vfs.absenceOf(path), missing: true };
      const actor = this.credentials;
      if (!this.platform.vfs.checkAccess(inode, 'r', actor.uid, actor.gid, actor.groups)) return { error: 'Permission denied', missing: false };
      let source: string | null = null;
      let bytes = '';
      const content = (): string => {
        if (inode.type === 'directory') return '';
        const current = this.contentOf(inode);
        if (current !== source) {
          source = current;
          bytes = wireStringOfFileText(current);
        }
        return bytes;
      };
      return {
        file: {
          inode: inode.id,
          read: (offset, length) => {
            const text = content();
            this.accountRead(inode, offset, length, text.length);
            return text.slice(offset, offset + length);
          },
          close: () => undefined,
        },
      };
    },
    realpath: (path: string): string | null => this.platform.vfs.realpath(path),
    remove: (path: string): boolean => !this.writesNothing && this.platform.vfs.deleteFile(path),
    observe: (listener: (change: FileChange) => void): (() => void) =>
      this.platform.vfs.onChange((change) => this.execution.deliver(() => listener(change))),
    read: (path: string): string | null => {
      const text = this.platform.vfs.readFile(path);
      const inode = text === null ? null : this.platform.vfs.resolveInode(path);
      if (text !== null && inode !== null) { const size = fileTextByteLength(text); this.accountRead(inode, 0, size, size); }
      return text;
    },
    absenceOf: (path: string): string => this.platform.vfs.absenceOf(path),
    exists: (path: string): boolean => this.platform.vfs.exists(path),
    isDirectory: (path: string): boolean => this.platform.vfs.getType(path) === 'directory',
    isSymbolicLink: (path: string): boolean => this.platform.vfs.resolveInode(path, false)?.type === 'symlink',
    list: (directory: string): string[] =>
      (this.platform.vfs.listDirectory(directory) ?? []).map((entry) => entry.name).filter((name) => name !== '.' && name !== '..').sort(),
    glob: (pattern: string): string[] => this.platform.vfs.globExpand(pattern, '/'),
    statSize: (path: string): number | null => {
      const inode = this.platform.vfs.resolveInode(path);
      return inode === null || inode.type !== 'file' ? null : inode.size;
    },
    write: (path: string, text: string, mode: number): boolean => {
      if (this.writesNothing) return false;
      const before = this.platform.vfs.resolveInode(path);
      const sizeBefore = before === null ? 0 : before.size;
      const { uid, gid, groups, umask } = this.credentials;
      const written = this.platform.vfs.writeFile(path, text, uid, gid, 0o777 & ~(mode & ~umask), false, undefined, true, groups);
      const after = written ? this.platform.vfs.resolveInode(path) : null;
      if (after !== null) this.platform.usage.fileWrite(after.id, 0, text.length, sizeBefore);
      return written;
    },
    mkdir: (path: string, mode: number): boolean => !this.writesNothing && this.platform.vfs.mkdir(path, mode, this.credentials.uid, this.credentials.gid),
    rmdir: (path: string): boolean => !this.writesNothing && this.platform.vfs.rmdir(path),
    rename: (from: string, to: string): boolean => !this.writesNothing && this.platform.vfs.rename(from, to),
    watch: (path: string, onEvent: () => void): (() => void) | null => {
      const slash = path.lastIndexOf('/');
      const directory = slash < 0 ? '/' : slash === 0 ? '/' : path.slice(0, slash);
      const name = path.slice(slash + 1);
      return this.platform.vfs.onDirectoryEvent(directory, (changed) => {
        if (changed === name) this.execution.deliver(onEvent);
      });
    },
  };

  readonly users = {
    uidOf: (name: string): number | null => this.platform.uidOf(name),
    gidOf: (name: string): number | null => this.platform.gidOf(name),
    userExists: (name: string): boolean => this.platform.userExists(name),
    loggedInTerminals: (user: string): TerminalSink[] =>
      this.platform.terminals().filter((terminal) => terminal.user === user).map((terminal) => this.terminalSink(terminal.tty)),
    allLoggedInTerminals: (): { user: string; sink: TerminalSink }[] =>
      this.platform.terminals().map((terminal) => ({ user: terminal.user, sink: this.terminalSink(terminal.tty) })),
  };

  private terminalSink(tty: string): TerminalSink {
    return { write: (text: string) => this.platform.writeTerminal(tty, text) };
  }

  private readAsDaemon(path: string): string | null {
    const opened = this.files.openRead(path);
    return 'error' in opened ? null : opened.file.read(0, Number.MAX_SAFE_INTEGER);
  }

  readonly http: RsyslogHttp = {
    post: async (request: HttpPostRequest): Promise<HttpPostOutcome> => {
      const { tls } = request;
      const parsed = parseCurlArgs([
        '-X', 'POST', '-A', request.userAgent, '-m', String(request.timeoutMs / 1000),
        ...request.headers.flatMap((header) => ['-H', header]),
        ...(tls.caFile === null ? [] : ['--cacert', tls.caFile]),
        ...(tls.certFile === null ? [] : ['--cert', tls.certFile]),
        ...(tls.keyFile === null ? [] : ['--key', tls.keyFile]),
        ...(tls.insecure ? ['-k'] : []),
        request.url,
      ]);
      if (parsed.ok === false) return { curlCode: parsed.exitCode };
      const url = parseCurlUrl(request.url);
      if (url.ok === false) return { curlCode: url.code };
      const options = { ...parsed.options, data: [bytesToFileText(request.body)] };
      const host = linuxCurlHost({
        net: this.platform.http.net,
        trustAnchors: this.platform.http.trustAnchors,
        readFile: (path) => this.readAsDaemon(path),
        writeFile: () => false,
      });
      const outcome = await performCurlRequest(host, url.url, options);
      return outcome.ok === false ? { curlCode: outcome.code } : { status: outcome.statusCode };
    },
  };

  readonly network = {
    resolve: (name: string): Resolution => {
      const literal = parseAddress(name);
      if (literal !== null) return { addresses: [literal.toString()] };
      const addresses = this.platform.resolveAddresses(name);
      return addresses.length === 0 ? { error: 'Name or service not known' } : { addresses };
    },
    reverse: (address: string): string | null => this.platform.reverseName(address),
    service: (name: string, protocol: 'tcp' | 'udp'): number | null => this.platform.servicePort(name, protocol),
    resolveSrv: (name: string): SrvRecord[] | { readonly error: string } => {
      const reply = this.platform.querySrv(name);
      if (reply === null) return { error: 'SRV lookup failed' };
      const records: SrvRecord[] = [];
      for (const answer of reply.answers) {
        const data = answer.data;
        if (data.type === RRType.SRV) records.push({ host: data.target, port: data.port, priority: data.priority, weight: data.weight });
      }
      return records.length === 0 ? { error: 'no SRV records' } : records;
    },
    sendDatagram: (address: string, port: number, payload: Uint8Array, options?: DatagramOptions): Errno | null =>
      this.sendDatagram(address, port, payload, options),
    connectStream: (address: string, port: number, options?: StreamOptions): StreamAttempt | PendingStream =>
      this.connectStream(address, port, options),
    listenDatagram: (port: number, address: string | null, options: ListenOptions, onDatagram: (datagram: Datagram) => void): ListenOutcome =>
      this.listenDatagram(port, address, options, onDatagram),
    listenStream: (port: number, address: string | null, options: ListenOptions, onAccept: (connection: StreamConnection) => void): ListenOutcome =>
      this.listenStream(port, address, options, onAccept),
    streamListenerOwner: (port: number): { readonly pid: number; readonly comm: string | null } | null => {
      const owners = this.platform.tcp().listListeners()
        .filter((listener) => listener.localPort === port && listener.identity.pid !== undefined)
        .map((listener) => listener.identity.pid as number)
        .sort((first, second) => first - second);
      if (owners.length === 0) return null;
      return { pid: owners[0], comm: this.platform.processDetails(owners[0])?.comm ?? null };
    },
  };

  readonly sockets = {
    listen: (path: string, options: LocalSocketOptions, onMessage: (message: LocalSocketMessage) => void): LocalSocketBinding => {
      if (path === JOURNAL_SYSLOG_SOCKET) {
        const detach = this.platform.journal.attach((message) => {
          if (this.journalBacklog >= SYSLOG_SOCKET_QUEUE_LENGTH) return;
          this.journalBacklog++;
          this.execution.deliver(() => {
            this.journalBacklog--;
            onMessage({ text: message.text, pid: message.pid, uid: message.uid, gid: message.gid, receivedAtMs: message.receivedAtMs });
          });
        });
        return { close: detach, acquiredFromSupervisor: true };
      }
      const outcome = this.platform.localSockets.bind(path, { unlink: options.unlink, createPath: options.createPath }, (datagram) => this.execution.deliver(() => onMessage({
        text: datagram.text, pid: datagram.pid, uid: datagram.uid, gid: datagram.gid, receivedAtMs: datagram.receivedAtMs,
      })));
      if ('errno' in outcome) return { errno: outcome.errno };
      return { close: outcome.close, acquiredFromSupervisor: false };
    },
    listenStream: (path: string, options: LocalStreamOptions, onAccept: (connection: StreamConnection) => void): LocalStreamBinding => {
      const owner = options.uid ?? this.credentials.uid;
      const group = options.gid ?? this.credentials.gid;
      if (this.credentials.uid !== 0 && (owner !== this.credentials.uid || group !== this.credentials.gid)) return { errno: 'EPERM', stage: 'chown' };
      const outcome = this.platform.localSockets.listenStream(
        path, { mode: options.mode, uid: owner, gid: group, unlink: options.unlink },
        (end) => this.accepted(new UnixConnection(end, () => this.platform.usage.wake()), onAccept),
      );
      return 'errno' in outcome ? { errno: outcome.errno, stage: 'bind' } : { close: outcome.close };
    },
    isSocket: (path: string): boolean => path === JOURNAL_SYSLOG_SOCKET || this.platform.localSockets.isBound(path),
    systemdBooted: (): boolean => true,
    processDetails: (pid: number): ProcessDetails | null => this.platform.processDetails(pid),
    isAlive: (pid: number): boolean => this.platform.isAlive(pid),
    ownPid: (): number => this.platform.daemonPid(),
  };

  readonly kernelLog = {
    open: (path: string, onData: (chunk: string) => void): { readonly close: () => void } | { readonly errno: Errno } =>
      path === KERNEL_LOG_PATH ? { close: this.platform.openKernelLog((chunk) => this.execution.deliver(() => onData(chunk))) } : { errno: 'ENOENT' },
    setConsoleLogLevel: (level: number): Errno | null => this.platform.setConsoleLogLevel(level),
    restoreConsoleLogLevel: (): void => this.platform.restoreConsoleLogLevel(),
  };

  hostname(): string {
    return this.platform.hostname();
  }

  domainName(): string | null {
    return this.platform.domainName();
  }

  timezone(): string | undefined {
    return this.platform.timezone();
  }

  environment(name: string): string | undefined {
    return this.platform.environment(name);
  }

  random(): number {
    return Math.random();
  }

  localAddresses(): string[] {
    return this.platform.localAddresses();
  }

  bootTimeMs(): number {
    return this.platform.bootTimeMs();
  }

  resourceUsage(): ResourceUsage {
    return this.platform.resourceUsage();
  }

  schedule(callback: () => void, delayMs: number): () => void {
    return this.platform.timers.schedule(() => this.awakened(callback), delayMs);
  }

  scheduleEvery(callback: () => void, periodMs: number): () => void {
    let overdue = false;
    return this.platform.timers.scheduleEvery(() => {
      if (overdue) return;
      overdue = true;
      this.awakened(() => {
        overdue = false;
        callback();
      });
    }, periodMs);
  }

  syslog(priority: number, message: string): void {
    this.platform.submitLibcSyslog(priority, message);
  }

  dispose(): void {
    for (const [family, port] of this.sourcePorts) this.platform.udp.udpClose(port, KERNEL_FAMILY[family]);
    this.sourcePorts.clear();
    for (const close of [...this.tcpListeners]) close();
    this.tcpListeners.clear();
    this.openSockets.clear();
    this.execution.forget();
    this.journalBacklog = 0;
    this.credentials = { uid: 0, gid: 0, groups: [0], umask: 0o022 };
  }

  boundSockets(): Array<{ port: number; protocol: 'udp' | 'tcp' }> {
    const seen = new Map<string, { port: number; protocol: 'udp' | 'tcp' }>();
    for (const [listener, protocol] of this.openSockets) seen.set(`${protocol}:${listener.port}`, { port: listener.port, protocol });
    return [...seen.values()].sort((left, right) => left.port - right.port || left.protocol.localeCompare(right.protocol));
  }

  private sourcePort(family: 'IPv4' | 'IPv6'): number | null {
    const known = this.sourcePorts.get(family);
    if (known !== undefined) return known;
    const bound = this.platform.udp.udpBind(PORT_ANY, () => undefined, 'rsyslogd', {
      pid: this.platform.daemonPid(), uid: 0, families: [KERNEL_FAMILY[family]],
    });
    if (bound === false) return null;
    this.sourcePorts.set(family, bound);
    return bound;
  }

  private sendDatagram(address: string, port: number, payload: Uint8Array, options?: DatagramOptions): Errno | null {
    const destination = parseAddress(address);
    if (destination === null) return 'EINVAL';
    const family = destination instanceof IPv6Address ? 'IPv6' : 'IPv4';
    const sourcePort = this.sourcePort(family);
    if (sourcePort === null) return 'EADDRINUSE';
    let sourceAddress = options?.sourceAddress;
    if (sourceAddress === undefined && options?.device !== undefined) {
      const bound = (this.platform.addressesOfDevice(options.device) ?? []).find((candidate) => candidate.includes(':') === (family === 'IPv6'));
      if (bound === undefined) return 'ENODEV';
      sourceAddress = bound;
    }
    const source = sourceAddress === undefined ? undefined : parseAddress(sourceAddress);
    if (sourceAddress !== undefined && (source === null || (source instanceof IPv6Address) !== (destination instanceof IPv6Address))) return 'EAFNOSUPPORT';
    const sent = destination instanceof IPv6Address
      ? this.platform.udp.sendUdpDatagram6(destination, port, sourcePort, payload, payload.length, source instanceof IPv6Address ? { sourceIp: source } : {})
      : this.platform.udp.sendUdpDatagram(destination, port, sourcePort, payload, payload.length, source instanceof IPAddress ? { sourceIp: source } : {});
    return sent ? null : 'ENETUNREACH';
  }

  private connectStream(address: string, port: number, options?: StreamOptions): StreamAttempt | PendingStream {
    const destination = parseAddress(address);
    if (destination === null) return { errno: 'EINVAL' };
    const stack = this.platform.tcp();
    let localIp: string | undefined;
    if (options?.device !== undefined) {
      const bound = (this.platform.addressesOfDevice(options.device) ?? []).find((candidate) => candidate.includes(':') === address.includes(':'));
      if (bound === undefined) return { errno: 'ENODEV' };
      localIp = bound;
    } else if (options?.sourceAddress !== undefined) {
      if (!this.localAddresses().includes(options.sourceAddress)) return { errno: 'EADDRNOTAVAIL' };
      localIp = options.sourceAddress;
    }
    let halfOpen: TcpSocket | undefined;
    const settle = (): StreamAttempt | null => {
      const attempt = stack.open(destination.toString(), port, { allowHalfOpen: true, keepHalfOpen: true, localIp, halfOpen });
      if (attempt.outcome === 'open') return attempt.socket === null ? { errno: 'ETIMEDOUT' } : this.openedStream(attempt.socket, options);
      halfOpen = attempt.halfOpen;
      return halfOpen === undefined || halfOpen.closed ? { errno: connectErrno(attempt.outcome) } : null;
    };
    return settle() ?? { poll: settle, abandon: () => halfOpen?.close() };
  }

  private openedStream(socket: TcpSocket, options?: StreamOptions): StreamAttempt {
    const stack = this.platform.tcp();
    stack.setSocketOwner(socket, this.platform.daemonPid(), 'rsyslogd');
    if (options?.userTimeoutMs !== undefined && options.userTimeoutMs > 0) socket.setUserTimeout(options.userTimeoutMs);
    if (options?.keepAlive !== undefined) enableKeepAlive(socket, options.keepAlive);
    this.holdSocket(socket);
    if (options?.tls !== undefined) return openTlsClient(socket, options.tls, this.platform.vfsReader, { nowMs: () => this.clock.wallMs() });
    return new SuspendableConnection(new SocketConnection(socket, () => this.platform.usage.wake(), options?.readsReplies === true), this.execution);
  }

  private familiesFor(address: string | null, options: ListenOptions): ('IPv4' | 'IPv6')[] {
    if (address !== null) return [address.includes(':') ? 'IPv6' : 'IPv4'];
    const families: ('IPv4' | 'IPv6')[] = [];
    if (options.family !== 'ipv6-only') families.push('IPv4');
    if (options.family !== 'ipv4-only' && this.platform.ipv6Enabled()) families.push('IPv6');
    return families;
  }

  private errnoOf(error: unknown): Errno {
    const text = error instanceof Error ? error.message : String(error);
    if (text.includes('EADDRINUSE')) return 'EADDRINUSE';
    if (text.includes('EACCES')) return 'EACCES';
    if (text.includes('EADDRNOTAVAIL')) return 'EADDRNOTAVAIL';
    return 'EINVAL';
  }

  private listenDatagram(port: number, address: string | null, options: ListenOptions, onDatagram: (datagram: Datagram) => void): ListenOutcome {
    const listeners: Listener[] = [];
    const failures: ListenOutcome['failures'] = [];
    const receive = (delivery: { udp: { sourcePort: number; payload: unknown }; sourceIP: { toString(): string } }): void => {
      const bytes = payloadBytes(delivery.udp.payload);
      if (bytes === null) return;
      this.awakened(() => onDatagram({ sourceIp: delivery.sourceIP.toString(), sourcePort: delivery.udp.sourcePort, payload: bytes }));
    };
    const udp = this.platform.udp;
    const pid = this.platform.daemonPid();
    for (const family of this.familiesFor(address, options)) {
      try {
        if (address !== null) {
          const bound = udp.udpBindAddress(address, port, receive, 'rsyslogd', options.device);
          listeners.push({ family, address, port: bound, close: () => udp.udpCloseAddress(address, bound) });
        } else if (options.device !== undefined) {
          const bound = (this.platform.addressesOfDevice(options.device) ?? []).filter((candidate) => candidate.includes(':') === (family === 'IPv6'));
          if (bound.length === 0) {
            failures.push({ family, errno: 'ENODEV' });
            continue;
          }
          for (const each of bound) {
            const boundPort = udp.udpBindAddress(each, port, receive, 'rsyslogd', options.device);
            listeners.push({ family, address: each, port: boundPort, close: () => udp.udpCloseAddress(each, boundPort) });
          }
        } else {
          const result = udp.udpBind(port, receive, 'rsyslogd', { pid, uid: 0, families: [KERNEL_FAMILY[family]] });
          if (result === false) {
            failures.push({ family, errno: 'EADDRINUSE' });
            continue;
          }
          listeners.push({ family, address: WILDCARDS[family], port: result, close: () => udp.udpClose(result, KERNEL_FAMILY[family]) });
        }
      } catch (error) {
        failures.push({ family, errno: this.errnoOf(error) });
      }
    }
    this.track(listeners, 'udp');
    return { listeners, failures };
  }

  private track(listeners: Listener[], protocol: 'udp' | 'tcp'): void {
    for (const listener of listeners) {
      this.openSockets.set(listener, protocol);
      const close = listener.close.bind(listener);
      (listener as { close: () => void }).close = () => {
        this.openSockets.delete(listener);
        close();
      };
    }
  }

  private listenStream(port: number, address: string | null, options: ListenOptions, onAccept: (connection: StreamConnection) => void): ListenOutcome {
    const listeners: Listener[] = [];
    const failures: ListenOutcome['failures'] = [];
    const stack = this.platform.tcp();
    const pid = this.platform.daemonPid();
    if (options.tls?.library !== undefined && !tlsMaterialUsable(options.tls, this.platform.vfsReader, { nowMs: () => this.clock.wallMs() })) {
      return { listeners, failures: [{ family: 'IPv4', errno: 'EPROTO' }] };
    }
    for (const family of this.familiesFor(address, options)) {
      const bindAddress = address ?? WILDCARDS[family];
      try {
        const bound = stack.listen(port, {
          identity: { pid, processName: 'rsyslogd' },
          ...(options.device === undefined ? {} : { boundDevice: options.device }),
          ...(options.receiveBufferBytes === undefined ? {} : { receiveWindow: Math.min(options.receiveBufferBytes, 65535) }),
          ...(options.backlog === undefined ? {} : { backlog: options.backlog }),
          onAccept: (socket) => {
            if (options.keepAlive !== undefined) enableKeepAlive(socket, options.keepAlive);
            this.holdSocket(socket);
            if (options.tls === undefined) this.accepted(new SocketConnection(socket, () => this.platform.usage.wake(), true), onAccept);
            else acceptTlsServer(socket, options.tls, this.platform.vfsReader, { nowMs: () => this.clock.wallMs() }, (connection) => this.accepted(connection, onAccept));
          },
        }, bindAddress).localPort;
        const close = (): void => {
          stack.closeListener(bound, bindAddress);
          this.tcpListeners.delete(close);
        };
        this.tcpListeners.add(close);
        listeners.push({ family, address: bindAddress, port: bound, close });
      } catch (error) {
        failures.push({ family, errno: this.errnoOf(error) });
      }
    }
    this.track(listeners, 'tcp');
    return { listeners, failures };
  }
}
