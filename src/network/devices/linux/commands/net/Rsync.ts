import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';

export const rsyncCommand: LinuxCommand = {
  name: 'rsync',
  package: 'rsync',
  needsNetworkContext: true,
  opensWireSession: true,
  ownsHelpOption: true,
  manSection: 1,
  usage: 'rsync [OPTION]... SRC [SRC]... [USER@]HOST:DEST',
  help: 'A fast, versatile, remote (and local) file-copying tool.',
  complete: makeArgCompleter({ flags: ['-a', '-v', '-z', '-r', '-e', '-n'] }),
  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    return (await ctx.executor.runRsyncAsync(args, undefined, stdin)).output;
  },

  async runWithStatus(ctx: LinuxCommandContext, args: string[], stdin?: string) {
    return ctx.executor.runRsyncAsync(args, undefined, stdin);
  },
};
