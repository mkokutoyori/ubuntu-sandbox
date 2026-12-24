import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { dialSmbShare, requestShareEnum } from '@/network/devices/windows/server/smb/SmbClient';
import { runSmbclient, type SmbclientHost } from '@/network/smb/SmbclientRun';
import { makeArgCompleter } from '../completionHelpers';
import { kernelHostname } from '@/network/devices/linux/KernelHostname';

function smbclientHost(ctx: LinuxCommandContext): SmbclientHost {
  const { vfs } = ctx.executor;
  const absolute = (path: string): string => vfs.normalizePath(path, ctx.executor.getCwd());
  const tcpStack = ctx.net.getTcpStack();
  const workstation = kernelHostname(vfs).split('.')[0].toUpperCase().slice(0, 15);
  const failureOf = (code: number | undefined) => ({
    logonFailed: code === 1326,
    lockedOut: code === 1909,
    accountDisabled: code === 1331,
    logonTypeNotGranted: code === 1385,
    badShare: code === 67,
    denied: code === 5,
  });
  return {
    resolveHost: async (name) => (await ctx.net.resolveHostname(name))?.toString() ?? null,
    list: (ip, username, password, transport) => {
      const answer = requestShareEnum({ tcpStack, targetIp: ip, username, password, workstation, ...transport });
      return answer.ok ? { ok: true, shares: answer.shares } : { ok: false, ...failureOf(answer.systemErrorCode), connectFailure: answer.connectFailure, negotiationFailed: answer.negotiationFailed, encryptionUnsupported: answer.encryptionUnsupported };
    },
    connect: (ip, share, username, password, transport) => {
      const dialed = dialSmbShare({ tcpStack, targetIp: ip, shareName: share, username, password, workstation, ...transport });
      return dialed.ok ? { ok: true, connection: dialed.connection } : { ok: false, ...failureOf(dialed.systemErrorCode), connectFailure: dialed.connectFailure, negotiationFailed: dialed.negotiationFailed, encryptionUnsupported: dialed.encryptionUnsupported };
    },
    readLocal: (path) => {
      const content = vfs.readFile(absolute(path));
      return content === null ? null : { content, size: vfs.resolveInode(absolute(path))?.size ?? content.length };
    },
    writeLocal: (path, content) => vfs.writeFile(absolute(path), content, ctx.executor.userMgr.currentUid, ctx.executor.userMgr.currentGid, 0o022),
    isLocalDirectory: (path) => vfs.resolveInode(absolute(path))?.type === 'directory',
    makeLocalDirectory: (path) => vfs.mkdirp(absolute(path), 0o755, ctx.executor.userMgr.currentUid, ctx.executor.userMgr.currentGid),
    resolveLocal: (directory, path) => (directory === '' ? path : vfs.normalizePath(path, directory)),
    nowMs: () => ctx.executor.simulatedDate().getTime(),
  };
}

async function run(ctx: LinuxCommandContext, args: string[]): Promise<{ output: string; exitCode: number }> {
  return runSmbclient(smbclientHost(ctx), args);
}

export const smbclientCommand: LinuxCommand = {
  name: 'smbclient',
  package: 'smbclient',
  needsNetworkContext: true,
  manSection: 1,
  complete: makeArgCompleter({
    flags: ['-L', '--list', '-N', '--no-pass', '-U', '--user', '-A', '--authentication-file', '-c', '--command', '-I', '--ip-address', '-g', '--grepable', '-q', '--quiet', '-p', '--port', '-m', '--max-protocol', '--option', '--client-protection'],
    hostsAtBarePosition: true,
  }),
  usage: 'smbclient [OPTIONS] service <password>',
  help: 'ftp-like client to access SMB/CIFS resources on servers.',
  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    return (await run(ctx, args)).output;
  },
  runWithStatus: (ctx, args) => run(ctx, args),
};
