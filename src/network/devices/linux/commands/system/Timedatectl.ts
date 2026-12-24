import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { timedatedOf } from '../../timedated/LinuxTimedatedPlatform';
import { runTimedatectl } from '../../timedated/TimedatectlTool';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';

const outcome = (ctx: LinuxCommandContext, args: string[]) => runTimedatectl(ctx.invokedAs ?? 'timedatectl', args, timedatedOf(ctx.executor));

export const timedatectlCommand: LinuxCommand = {
  name: 'timedatectl',
  package: 'systemd',
  needsNetworkContext: true,
  ownsHelpOption: true,
  binaryPath: '/usr/bin/timedatectl',
  manSection: 1,
  usage: 'timedatectl [OPTIONS...] COMMAND ...',
  help: 'timedatectl - Control the system time and date',
  run: (ctx, args) => commandResultOf(outcome(ctx, args)).interleaved,
  runWithStatusSync: (ctx, args) => completeLinesResultOf(outcome(ctx, args)),
  rehearseForPolkit: outcome,
};
