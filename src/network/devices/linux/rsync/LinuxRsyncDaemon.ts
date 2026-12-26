import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import type { TcpStack } from '@/network/tcp/TcpStack';
import type { TcpStream } from '@/network/tcp/types';
import type { PortSpec } from '@/network/core/ports/PortNumber';
import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';
import { ChrootedSftpFileSystem } from '@/network/protocols/ssh/sftp/ChrootedSftpFileSystem';
import { LinuxSftpFSAdapter } from '@/network/protocols/ssh/sftp/LinuxSftpFSAdapter';
import { PermissionCheckingFSDecorator } from '@/network/protocols/ssh/sftp/PermissionCheckingFSDecorator';
import { SshUserContext } from '@/network/protocols/ssh/SshUserContext';
import { RsyncDaemon, type DaemonIdentity, type RsyncDaemonHost } from '@/network/protocols/rsync/RsyncDaemon';
import type { RsyncDaemonConfig, RsyncModule } from '@/network/protocols/rsync/RsyncDaemonConfig';
import type { RsyncAccounts } from '@/network/protocols/rsync/RsyncEntry';
import type { RsyncTransport } from '@/network/protocols/rsync/RsyncPeer';
import { RSYNC_VERSION } from '@/network/protocols/rsync/RsyncUsage';
import type { ServiceSocketServer } from '../ports/ServiceSocketServer';
import type { VirtualFileSystem } from '../VirtualFileSystem';

export const RSYNCD_CONF = '/etc/rsyncd.conf';
export const RSYNC_PORT = 873;

export interface RsyncMachine {
  readonly vfs: VirtualFileSystem;
  readonly accounts: RsyncAccounts;
  tcpStack(): TcpStack;
  deviceOf(path: string): number;
  groupNamesOf(user: string): readonly string[];
  hostNameOf(address: string): string | null;
  nowSeconds(): number;
  timestamp(seconds: number): string;
  mainPid(): number;
  syslog(facility: string, tag: string, line: string): void;
  runHook(command: string, environment: Readonly<Record<string, string>>): number;
}

export function socketTransport(socket: TcpStream): RsyncTransport {
  return {
    write: (data) => socket.write(typeof data === 'string' ? data : bytesToBinaryString(data)),
    eof: () => undefined,
    close: () => socket.close(),
    onData: (handler) => { socket.onData((data) => handler(binaryStringToBytes(String(data)))); },
    onEof: () => undefined,
    onClose: (handler) => { socket.onClose?.(() => handler()); },
  };
}

export class LinuxRsyncDaemon implements ServiceSocketServer {
  private readonly listening = new Map<number, number>();

  constructor(private readonly machine: RsyncMachine) {}

  open(spec: PortSpec, identity?: ListenerIdentity): boolean {
    return this.listen(spec.port, RSYNCD_CONF, null, identity) === null;
  }

  close(spec: PortSpec): void {
    this.stop(spec.port);
  }

  stop(asked: number): void {
    const port = this.listening.get(asked);
    if (port === undefined) return;
    this.listening.delete(asked);
    this.machine.tcpStack().closeListener(port);
  }

  listen(asked: number, configuration: string, port: number | null, identity?: ListenerIdentity, pid = (): number => this.machine.mainPid()): string | null {
    const daemon = new RsyncDaemon(this.host(pid), configuration);
    const config = daemon.config();
    if (config === null) return `Failed to parse config file: ${configuration}`;
    const { globals } = config;
    const wanted = port ?? (globals.number('port') || asked);
    config.complaints.forEach((line) => this.write(globals, line, pid()));
    this.write(globals, `rsyncd version ${RSYNC_VERSION} starting, listening on port ${wanted}`, pid());
    try {
      this.machine.tcpStack().listen(wanted, {
        onAccept: (socket) => { void daemon.serve(socketTransport(socket as unknown as TcpStream), (socket as unknown as TcpStream).remoteIp); },
        identity, backlog: globals.number('listen backlog'),
      }, globals.text('address') || undefined);
    } catch {
      this.write(globals, `unable to bind any inbound sockets on port ${wanted}`, pid());
      return 'bind';
    }
    this.listening.set(asked, wanted);
    this.writePidFile(config, pid());
    return null;
  }

  private writePidFile({ globals }: RsyncDaemonConfig, pid: number): void {
    const path = globals.text('pid file');
    if (path !== '') this.machine.vfs.writeFile(path, `${pid}\n`, 0, 0, 0o022);
  }

  private write(module: RsyncModule, line: string, pid: number): void {
    const { machine } = this;
    const file = module.text('log file');
    if (file === '') machine.syslog(module.text('syslog facility'), module.text('syslog tag'), line);
    else machine.vfs.writeFile(file, `${machine.timestamp(machine.nowSeconds())} [${pid}] ${line}\n`, 0, 0, 0o022, true);
  }

  private host(pid: () => number): RsyncDaemonHost {
    const { machine } = this;
    const { vfs } = machine;
    return {
      accounts: machine.accounts, umask: 0o022, get pid() { return pid(); },
      readRootFile: (path) => {
        const inode = path === '' ? null : vfs.resolveInode(path);
        const text = inode?.type === 'file' ? vfs.readFile(path) : null;
        return inode === null || text === null ? null : { text, mode: inode.permissions, uid: inode.uid };
      },
      isDirectory: (path) => vfs.getType(path) === 'directory',
      fileSystem: (identity, root) => this.fileSystem(identity, root),
      groupNamesOf: (user) => machine.groupNamesOf(user), hostNameOf: (address) => machine.hostNameOf(address),
      nowSeconds: () => machine.nowSeconds(), timestamp: (seconds) => machine.timestamp(seconds),
      log: (module, line) => this.write(module, line, pid()), runHook: (command, environment) => machine.runHook(command, environment),
    };
  }

  private fileSystem({ uid, gids }: DaemonIdentity, root: string) {
    const gid = gids[0] ?? uid;
    const user = new SshUserContext(this.machine.accounts.userName(uid) ?? String(uid), uid, gid, gids, '/');
    return new ChrootedSftpFileSystem(new PermissionCheckingFSDecorator(new LinuxSftpFSAdapter(this.machine.vfs, uid, gid, (path) => this.machine.deviceOf(path)), user), root);
  }
}
