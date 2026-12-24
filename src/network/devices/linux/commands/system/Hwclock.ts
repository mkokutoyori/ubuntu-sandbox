import type { LinuxCommand } from '../LinuxCommand';
import { runHwclock } from '../../hwclock/HwclockTool';
import { hwclockHostOf } from '../../hwclock/LinuxHwclockHost';
import { commandResultOf, completeLinesResultOf } from '../ToolOutputShape';

export const hwclockCommand: LinuxCommand = {
  name: 'hwclock',
  package: 'util-linux',
  needsNetworkContext: true,
  ownsHelpOption: true,
  binaryPath: '/usr/sbin/hwclock',
  manSection: 8,
  usage: 'hwclock [function] [option...]',
  help: 'hwclock - time clocks utility',
  run: (ctx, args) => commandResultOf(runHwclock(args, hwclockHostOf(ctx.executor))).interleaved,
  runWithStatusSync: (ctx, args) => completeLinesResultOf(runHwclock(args, hwclockHostOf(ctx.executor))),
};
