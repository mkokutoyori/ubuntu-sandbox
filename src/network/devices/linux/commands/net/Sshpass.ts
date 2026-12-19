import type { LinuxCommand } from '../LinuxCommand';
import { runSsh } from './Ssh';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import type { SshPasswordDriver } from '../../network/LinuxSshClient';
import { OPENSSH_PASSWORD_RETRY_NOTICE } from '@/network/protocols/ssh/auth/ClientUserauth';

const SSHPASS_USAGE = 'Usage: sshpass [-f|-d|-p|-e[env_var]] [-hV] command parameters';
const SSHPASS_RETURN_INCORRECT_PASSWORD = 5;

const SSHPASS_TTY: SshPasswordDriver = {
  promptedAgain: (notices) => ({
    output: [...notices, OPENSSH_PASSWORD_RETRY_NOTICE].map((line) => `${line}\n`).join(''),
    exitCode: SSHPASS_RETURN_INCORRECT_PASSWORD,
  }),
};

function splitSshpass(args: string[]): { password?: string; wrapped: string[] } {
  let password: string | undefined;
  let i = 0;
  while (i < args.length) {
    if (args[i] === '-p' && args[i + 1] !== undefined) {
      password = args[i + 1];
      i += 2;
      continue;
    }
    break;
  }
  return { password, wrapped: args.slice(i) };
}

export const sshpassCommand: LinuxCommand = {
  name: 'sshpass',
  needsNetworkContext: true,
  opensWireSession: true,
  readsStdin: true,
  manSection: 1,
  usage: SSHPASS_USAGE,
  help: 'Run a command with a non-interactive ssh password.',
  complete: makeArgCompleter({ flags: ['-p', '-f', '-e'] }),
  options: [
    { flag: '-p', description: 'Password to supply to ssh.', takesArg: true, argName: 'password' },
  ],

  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    return (await this.runWithStatus!(ctx, args, stdin)).output;
  },

  async runWithStatus(ctx: LinuxCommandContext, args: string[], stdin?: string) {
    const { password, wrapped } = splitSshpass(args);
    const verb = wrapped[0];
    if (verb === 'ssh') {
      return runSsh(ctx, wrapped.slice(1), stdin, password, SSHPASS_TTY);
    }
    if (verb === 'scp' || verb === 'sftp') {
      return ctx.executor.runSshTransportAsync(verb, wrapped.slice(1), password ?? '', stdin);
    }
    if (verb === 'rsync') {
      return ctx.executor.runRsyncAsync(wrapped.slice(1), password);
    }
    if (verb === undefined) {
      return { output: SSHPASS_USAGE, exitCode: 1 };
    }
    return ctx.executor.runSshpassWrapped(wrapped, password, stdin);
  },
};
