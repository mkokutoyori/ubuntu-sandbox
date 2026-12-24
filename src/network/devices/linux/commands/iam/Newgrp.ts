import type { LinuxCommand } from '../LinuxCommand';

export const newgrpCommand: LinuxCommand = {
  name: 'newgrp',
  needsNetworkContext: false,
  ownsHelpOption: true,
  manSection: 1,
  usage: 'newgrp [-] [group]',
  help: 'Log in to a new group — starts a subshell with a new primary group.',
  options: [{ flag: '-', description: 'Re-initialize the environment as at login.' }],
  run: (ctx, args, input) => ctx.executor.runGroupShell('newgrp', args, input).output,
  runWithStatusSync: (ctx, args, input) => ctx.executor.runGroupShell('newgrp', args, input),
};

export const sgCommand: LinuxCommand = {
  name: 'sg',
  needsNetworkContext: false,
  ownsHelpOption: true,
  manSection: 1,
  usage: 'sg group [[-c] command]',
  help: 'Execute a command as a different group.',
  options: [{ flag: '-c', description: 'The command to run with /bin/sh.' }],
  run: (ctx, args, input) => ctx.executor.runGroupShell('sg', args, input).output,
  runWithStatusSync: (ctx, args, input) => ctx.executor.runGroupShell('sg', args, input),
};
