import type { TcpStack } from '@/network/tcp/TcpStack';
import type { TcpStream } from '@/network/tcp/types';
import type { PortSpec } from '@/network/core/ports/PortNumber';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { ServiceSocketServer } from '../ports/ServiceSocketServer';
import type { ISftpFileSystem } from '@/network/protocols/ssh/sftp/ISftpFileSystem';
import { LinuxSftpFSAdapter } from '@/network/protocols/ssh/sftp/LinuxSftpFSAdapter';
import { PermissionCheckingFSDecorator } from '@/network/protocols/ssh/sftp/PermissionCheckingFSDecorator';
import { SshUserContext } from '@/network/protocols/ssh/SshUserContext';
import { SMB_STATUS_MESSAGE, type SmbStatus } from '@/network/devices/windows/server/smb/SmbStatus';
import type { SmbListEntry } from '@/network/devices/windows/server/smb/SmbTypes';
import { highestCommonProtocol, offeredProtocolsOf, parseSmbProtocol, protocolsBetween, supportsEncryption } from '@/network/devices/windows/server/smb/SmbDialect';
import { parseSambaConf, SAMBA_CONF_PATH, SAMBA_DEFAULT_CONF, type SambaShare } from './SambaConfig';

export interface SambaAccount { username: string; uid: number; gid: number; home: string }

export interface SambaHost {
  readonly vfs: VirtualFileSystem;
  tcpStack(): TcpStack;
  account(username: string): SambaAccount | null;
  groupsOf(username: string): readonly number[];
  groupNamesOf(username: string): readonly string[];
  authenticate(username: string, password: string): boolean;
  hostname(): string;
}

const SMB_PORTS = new Set([445, 139]);

export class LinuxSambaService implements ServiceSocketServer {
  private readonly listening = new Set<number>();

  constructor(private readonly host: SambaHost) {}

  open(spec: PortSpec, identity?: ListenerIdentity): boolean {
    if (!SMB_PORTS.has(spec.port)) return false;
    if (this.host.vfs.readFile(SAMBA_CONF_PATH) === null) {
      this.host.vfs.writeFile(SAMBA_CONF_PATH, SAMBA_DEFAULT_CONF, 0, 0, 0o022);
    }
    this.host.tcpStack().listen(spec.port, { onAccept: (socket) => this.accept(socket as unknown as TcpStream & { remoteIp: string }), identity });
    this.listening.add(spec.port);
    return true;
  }

  close(spec: PortSpec): void {
    if (!this.listening.delete(spec.port)) return;
    this.host.tcpStack().closeListener(spec.port);
  }

  private settings() {
    return parseSambaConf(this.host.vfs.readFile(SAMBA_CONF_PATH) ?? SAMBA_DEFAULT_CONF);
  }

  private fileSystemAs(account: SambaAccount): ISftpFileSystem {
    const context = new SshUserContext(account.username, account.uid, account.gid, this.host.groupsOf(account.username), account.home);
    return new PermissionCheckingFSDecorator(new LinuxSftpFSAdapter(this.host.vfs, account.uid, account.gid), context);
  }

  private accept(conn: TcpStream & { remoteIp: string }): void {
    let account: SambaAccount | null = null;
    let guest = false;
    let username = '';
    const trees = new Map<number, SambaShare>();
    let nextTree = 1;
    const reply = (msg: Record<string, unknown>): void => { conn.write(JSON.stringify(msg)); };
    const refuse = (status: SmbStatus, message: string = SMB_STATUS_MESSAGE[status]): void => reply({ ok: false, status, message });

    const mayUse = (share: SambaShare): boolean => {
      if (!share.available) return false;
      if (share.validUsers.length > 0) {
        const names = new Set([username, ...this.host.groupNamesOf(username).map(g => `@${g}`)]);
        return share.validUsers.some(entry => names.has(entry));
      }
      return guest ? share.guestOk : true;
    };

    const located = (parsed: Record<string, unknown>): { share: SambaShare; fs: ISftpFileSystem; abs: string; root: boolean } | null => {
      const share = trees.get(Number(parsed.treeId));
      if (!share) { refuse('STATUS_NETWORK_NAME_DELETED'); return null; }
      const segments = String(parsed.path ?? '').split(/[\\/]+/).filter(Boolean);
      if (segments.some(s => s === '..' || s === '.')) { refuse('STATUS_OBJECT_NAME_INVALID'); return null; }
      const effective = account ?? this.host.account('nobody');
      if (!effective) { refuse('STATUS_ACCESS_DENIED'); return null; }
      const base = share.path.replace(/\/+$/, '');
      return { share, fs: this.fileSystemAs(effective), abs: `${base}/${segments.join('/')}`.replace(/\/$/, '') || '/', root: segments.length === 0 };
    };

    const writable = (share: SambaShare): boolean => !share.readOnly && !(guest && !share.guestOk);

    const failure = (error: unknown): void => {
      const text = String((error as { message?: string } | undefined)?.message ?? error ?? '');
      if (/exist/i.test(text) && /already|File exists/i.test(text)) refuse('STATUS_OBJECT_NAME_COLLISION');
      else if (/not empty/i.test(text)) refuse('STATUS_DIRECTORY_NOT_EMPTY');
      else if (/permission|denied|EACCES/i.test(text)) refuse('STATUS_ACCESS_DENIED');
      else if (/no such|not found|ENOENT/i.test(text)) refuse('STATUS_OBJECT_NAME_NOT_FOUND');
      else refuse('STATUS_ACCESS_DENIED');
    };

    conn.onData((data) => {
      let parsed: Record<string, unknown>;
      try { parsed = JSON.parse(String(data)) as Record<string, unknown>; } catch { return; }
      switch (parsed.op as string | undefined) {
        case 'negotiate': {
          const global = this.settings().global;
          const accepted = protocolsBetween(
            parseSmbProtocol(global.get('server min protocol') ?? '') ?? 'SMB2_02',
            parseSmbProtocol(global.get('server max protocol') ?? '') ?? 'SMB3_11');
          const chosen = highestCommonProtocol(offeredProtocolsOf(parsed.dialects), accepted);
          if (chosen === null) { conn.close(); break; }
          reply({ ok: true, dialect: chosen, encryption: supportsEncryption(chosen) });
          break;
        }
        case 'session_setup': {
          const name = String(parsed.username ?? '').replace(/^.*\\/, '');
          const password = String(parsed.password ?? '');
          const known = this.host.account(name);
          if (known && this.host.authenticate(name, password)) {
            account = known; guest = false; username = name;
            reply({ ok: true, sessionId: 1 });
            break;
          }
          if (!known && this.settings().global.get('map to guest')?.toLowerCase() === 'bad user' && name !== '') {
            account = this.host.account('nobody'); guest = true; username = 'nobody';
            reply({ ok: true, sessionId: 1 });
            break;
          }
          reply({ ok: false, status: 'STATUS_LOGON_FAILURE', message: SMB_STATUS_MESSAGE.STATUS_LOGON_FAILURE });
          break;
        }
        case 'tree_connect': {
          if (username === '') { refuse('STATUS_ACCESS_DENIED'); break; }
          const share = this.settings().shares.get(String(parsed.share ?? '').toLowerCase());
          if (!share) { reply({ ok: false, status: 'STATUS_BAD_NETWORK_NAME', message: 'The network name cannot be found.' }); break; }
          if (!mayUse(share)) { refuse('STATUS_ACCESS_DENIED'); break; }
          const treeId = nextTree++;
          trees.set(treeId, share);
          reply({ ok: true, treeId });
          break;
        }
        case 'tree_disconnect':
          trees.delete(Number(parsed.treeId));
          reply({ ok: true });
          break;
        case 'logoff':
          account = null; username = '';
          reply({ ok: true });
          break;
        case 'share_enum': {
          if (username === '') { refuse('STATUS_ACCESS_DENIED'); break; }
          const shares = [...this.settings().shares.values()].filter(s => s.browseable && s.available)
            .map(s => ({ name: s.name, type: 'Disk', comment: s.comment, special: false }));
          reply({ ok: true, shares: [...shares, { name: 'IPC$', type: 'IPC', comment: 'IPC Service', special: true }] });
          break;
        }
        case 'list': {
          const at = located(parsed); if (!at) break;
          const listing = at.fs.listDirectory(at.abs);
          if (listing.ok === false) { failure(listing.error); break; }
          const entries: SmbListEntry[] = listing.value.map(e => ({
            name: e.name, isDirectory: e.type === 'directory', size: e.size, modified: e.mtime, created: e.mtime, attributes: [],
          }));
          reply({ ok: true, entries });
          break;
        }
        case 'stat': {
          const at = located(parsed); if (!at) break;
          const attrs = at.fs.stat(at.abs);
          if (attrs.ok === false) { failure(attrs.error); break; }
          reply({
            ok: true, canonical: String(parsed.path ?? ''),
            node: { name: at.root ? '' : at.abs.slice(at.abs.lastIndexOf('/') + 1), isDirectory: attrs.value.type === 'directory', size: attrs.value.size, modified: attrs.value.mtime, created: attrs.value.mtime, attributes: [] },
          });
          break;
        }
        case 'read': {
          const at = located(parsed); if (!at) break;
          if (at.fs.getEntryType(at.abs) === 'directory') { refuse('STATUS_FILE_IS_A_DIRECTORY'); break; }
          const content = at.fs.readFile(at.abs);
          if (content.ok === false) { failure(content.error); break; }
          reply({ ok: true, content: content.value });
          break;
        }
        case 'write': {
          const at = located(parsed); if (!at) break;
          if (!writable(at.share)) { refuse('STATUS_ACCESS_DENIED'); break; }
          const result = at.fs.writeFile(at.abs, String(parsed.content ?? ''));
          if (result.ok === false) { failure(result.error); break; }
          reply({ ok: true });
          break;
        }
        case 'mkdir': {
          const at = located(parsed); if (!at) break;
          if (!writable(at.share)) { refuse('STATUS_ACCESS_DENIED'); break; }
          if (at.fs.exists(at.abs)) { refuse('STATUS_OBJECT_NAME_COLLISION'); break; }
          const result = at.fs.mkdir(at.abs);
          if (result.ok === false) { failure(result.error); break; }
          reply({ ok: true });
          break;
        }
        case 'delete':
        case 'rmdir': {
          const at = located(parsed); if (!at) break;
          if (!writable(at.share)) { refuse('STATUS_ACCESS_DENIED'); break; }
          const result = parsed.op === 'delete' ? at.fs.deleteFile(at.abs) : at.fs.rmdir(at.abs);
          if (result.ok === false) { failure(result.error); break; }
          reply({ ok: true });
          break;
        }
        case 'rename': {
          const at = located(parsed); if (!at) break;
          if (!writable(at.share)) { refuse('STATUS_ACCESS_DENIED'); break; }
          const target = located({ ...parsed, path: parsed.target }); if (!target) break;
          const result = at.fs.rename(at.abs, target.abs);
          if (result.ok === false) { failure(result.error); break; }
          reply({ ok: true });
          break;
        }
        default:
          break;
      }
    });
  }
}
