import { bytesToBase64 } from '@/crypto/encoding';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { keygenBlobDigest, sshKeyTypeLabel, sshPublicKeyFromBlob } from '@/network/devices/linux/network/SshKeygenMaterial';
import { connectWireSsh, type StrictHostKeyChecking, type WireSshOutcome } from '@/network/devices/linux/network/WireSshConnector';
import { MemorySshLocalFs } from '@/network/protocols/ssh/localFs/MemorySshLocalFs';
import type { SshError } from '@/network/protocols/ssh/Result';
import { runScpClient } from '@/network/protocols/ssh/scp/ScpClientCommand';
import { RouterSftpFileSystem } from '@/network/protocols/ssh/sftp/RouterSftpFileSystem';
import { dialTcp, parseDialAddress } from '@/network/tcp/dial';
import type { TcpDialFailure, TcpStream } from '@/network/tcp/types';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { fileNameOf, type RemoteFile } from './AsaFileUrl';

export interface ScpServer { readonly file: RemoteFile; readonly address: string; readonly tcp: TcpStack }

export type FileOutcome = { readonly content: string } | { readonly failure: string };

export interface PresentedKey { readonly label: string; readonly fingerprint: string }

const SSH_PORT = 22;
const LOCAL_FILE = 'copied';
const REFUSALS: Partial<Record<SshError['kind'], string>> = {
  AUTH_FAILED: 'Permission denied', CONNECTION_REFUSED: 'Connection refused', CONNECTION_TIMEOUT: 'Timed out', CONNECTION_UNREACHABLE: 'No route to host',
  HOST_KEY_CHANGED: 'Host key verification failed', HOST_KEY_REJECTED: 'Host key verification failed',
};
const OTHER_FAILURE = 'Undefined error';

export class AsaScpTransfer {
  private readonly keys = new MemorySshLocalFs();

  constructor(private readonly isStrict: () => boolean) {}

  private async session({ file, address, tcp }: ScpServer, password: string | undefined, strict: StrictHostKeyChecking): Promise<WireSshOutcome> {
    const destination = parseDialAddress(address);
    return connectWireSsh(
      { vfs: this.keys, user: '', uid: 0, gid: 0, home: '' },
      { host: file.host, user: file.user ?? '', port: file.port ?? SSH_PORT, password, identities: [], identitiesOnly: true, strict },
      async (_host, port) => (destination === null ? null : await dialTcp(tcp, destination, PortNumber.of(port)) as unknown as TcpStream | TcpDialFailure),
    );
  }

  async unknownKey(server: ScpServer): Promise<PresentedKey | null> {
    if (!this.isStrict()) return null;
    const { session, failure, refusedSession } = await this.session(server, undefined, 'ask');
    session?.disconnect();
    const blob = refusedSession?.serverHostKeyBlob ?? null;
    if (failure?.kind !== 'HOST_KEY_REJECTED' || blob === null) return null;
    return {
      label: sshKeyTypeLabel(sshPublicKeyFromBlob(blob)!.algorithm),
      fingerprint: keygenBlobDigest(bytesToBase64(blob), 'md5')!.replace(/^MD5:/, ''),
    };
  }

  async accept(server: ScpServer): Promise<void> {
    const { session } = await this.session(server, undefined, 'accept-new');
    session?.disconnect();
  }

  async exchange(server: ScpServer, password: string | undefined, body: string | undefined): Promise<FileOutcome> {
    let received: string | undefined;
    let refusal: string | undefined;
    const { file } = server;
    const name = body === undefined ? LOCAL_FILE : fileNameOf(file.path) || LOCAL_FILE;
    const remote = `${file.user ?? ''}@${file.host.includes(':') ? `[${file.host}]` : file.host}:${file.path}`;
    const local = new RouterSftpFileSystem({
      read: (path) => (path === name ? body ?? null : null),
      write: (_path, content) => { received = content; return true; },
    });
    const { output, exitCode } = await runScpClient(body === undefined ? ['-q', '--', remote, name] : ['-q', '--', name, remote], {
      local, cwd: '/', usage: '', sshPrograms: [], umask: 0,
      connect: async () => {
        const { session, failure } = await this.session(server, password, this.isStrict() ? 'ask' : 'accept-new');
        if (session === null) {
          refusal = REFUSALS[failure!.kind] ?? OTHER_FAILURE;
          return { kind: 'refused', lines: [], exitCode: 255 };
        }
        return { kind: 'connected', session, release: () => { session.disconnect(); }, lines: [] };
      },
    }, undefined);
    if (exitCode === 0) return { content: received ?? '' };
    return { failure: refusal ?? output.split('\n').filter(Boolean).pop()?.split(': ').pop() ?? OTHER_FAILURE };
  }
}
