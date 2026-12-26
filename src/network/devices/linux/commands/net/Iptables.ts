import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { xtablesAnswer } from './XtablesRestore';
import { Deny, Satisfy, Scope } from '../../iam/policy/CommandPrivilegePolicy';

export const iptablesCommand: LinuxCommand = {
  name: 'iptables',
  needsNetworkContext: true,
  usage: 'iptables [-t table] COMMAND [args...]',
  privilege: { satisfiedBy: Satisfy.root, appliesWhen: Scope.unlessOnly('-V', '--version', '-h', '--help'), deny: Deny.xtablesNeedsRoot },
  run(ctx: LinuxCommandContext, args: string[]): string {
    return ctx.executor.iptables.execute(args).output;
  },
  runWithStatusSync: (ctx, args) => xtablesAnswer(ctx.executor.iptables.execute(args)),
};
