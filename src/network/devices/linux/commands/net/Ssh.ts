import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { sshOptionCompletionWords } from '@/network/protocols/ssh/SshClientOptions';
import type { SshClientOutcome, SshPasswordDriver } from '../../network/LinuxSshClient';
import { OPENSSH_UBUNTU_22_04 } from '@/network/protocols/ssh/OpenSshRelease';

const CLIENT_FAILURE_STATUS = 255;

export const sshCommand: LinuxCommand = {
  name: 'ssh',
  needsNetworkContext: true,
  opensWireSession: true,
  readsStdin: true,
  manSection: 1,
  usage: OPENSSH_UBUNTU_22_04.sshUsage,
  help: 'OpenSSH remote login client.',
  complete: makeArgCompleter({
    flags: ['-p', '-i', '-o', '-l', '-t', '-T', '-q', '-v', '-N', '-L', '-R', '-D', '-J', '-A'],
    wordsAfter: { '-o': sshOptionCompletionWords(OPENSSH_UBUNTU_22_04.clientKeywords) },
    hostsAtBarePosition: true,
  }),
  options: [
    { flag: '-p', description: 'Port to connect to on the remote host.', takesArg: true, argName: 'port' },
    { flag: '-i', description: 'Identity (private key) file.', takesArg: true, argName: 'file' },
    { flag: '-o', description: 'Set an option in the ssh_config format.', takesArg: true, argName: 'option' },
    { flag: '-l', description: 'Login name on the remote machine.', takesArg: true, argName: 'login_name' },
    { flag: '-t', description: 'Force pseudo-terminal allocation.' },
    { flag: '-T', description: 'Disable pseudo-terminal allocation.' },
    { flag: '-q', description: 'Quiet mode.' },
    { flag: '-N', description: 'Do not execute a remote command.' },
  ],

  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    return (await runSsh(ctx, args, stdin)).output;
  },

  async runWithStatus(ctx: LinuxCommandContext, args: string[], stdin?: string) {
    const outcome = await runSsh(ctx, args, stdin);
    const clientFailed = outcome.exitCode === CLIENT_FAILURE_STATUS && outcome.stderr === undefined;
    return clientFailed ? { ...outcome, output: '', stderr: outcome.output } : outcome;
  },
};

export async function runSsh(
  ctx: LinuxCommandContext, args: string[], stdin?: string, offeredPassword?: string, passwordDriver?: SshPasswordDriver,
): Promise<SshClientOutcome> {
  return ctx.executor.runSshExecAsync(args, offeredPassword, passwordDriver, stdin);
}
