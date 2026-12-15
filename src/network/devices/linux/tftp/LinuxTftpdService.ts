import type { TftpEndpoint } from '@/network/tftp/types';
import { TftpServer } from '@/network/tftp/TftpSession';
import { LinuxSftpFSAdapter } from '@/network/protocols/ssh/sftp/LinuxSftpFSAdapter';
import { PermissionCheckingFSDecorator } from '@/network/protocols/ssh/sftp/PermissionCheckingFSDecorator';
import { SshUserContext } from '@/network/protocols/ssh/SshUserContext';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import { TFTPD_DEFAULTS_PATH, parseTftpdDefaults } from './TftpdFiles';

export interface TftpdPlatform {
  readonly vfs: VirtualFileSystem;
  readonly endpoint: TftpEndpoint;
  readFile(path: string): string | null;
  account(username: string): { uid: number; gid: number; home: string } | null;
  groupsOf(username: string): readonly number[];
}

export interface TftpdStartResult {
  readonly ok: boolean;
  readonly error?: string;
}

export class LinuxTftpdService {
  private server: TftpServer | null = null;

  constructor(private readonly platform: TftpdPlatform) {}

  isRunning(): boolean {
    return this.server !== null;
  }

  start(): TftpdStartResult {
    const settings = parseTftpdDefaults(this.platform.readFile(TFTPD_DEFAULTS_PATH) ?? '');
    const account = this.platform.account(settings.username);
    if (account === null) return { ok: false, error: `in.tftpd: unknown user ${settings.username}` };
    const context = new SshUserContext(settings.username, account.uid, account.gid, this.platform.groupsOf(settings.username), account.home);
    const fs = new PermissionCheckingFSDecorator(new LinuxSftpFSAdapter(this.platform.vfs, account.uid, account.gid), context);
    this.server = new TftpServer(this.platform.endpoint, { fs, rootPath: settings.directory, createFiles: settings.createFiles });
    this.server.start();
    return { ok: true };
  }

  stop(): void {
    this.server?.stop();
    this.server = null;
  }
}
