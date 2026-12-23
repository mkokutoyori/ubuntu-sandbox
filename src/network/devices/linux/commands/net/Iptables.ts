import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { Deny, Satisfy, Scope } from '../../iam/policy/CommandPrivilegePolicy';

export const iptablesCommand: LinuxCommand = {
  name: 'iptables',
  needsNetworkContext: true,
  usage: 'iptables [-t table] COMMAND [args...]',
  privilege: { satisfiedBy: Satisfy.root, appliesWhen: Scope.unlessOnly('-V', '--version', '-h', '--help'), deny: Deny.xtablesNeedsRoot },
  run(ctx: LinuxCommandContext, args: string[]): string {
    return ctx.executor.iptables.execute(args).output;
  },
  runWithStatus(ctx: LinuxCommandContext, args: string[]): Promise<{ output: string; exitCode: number }> {
    return Promise.resolve(ctx.executor.iptables.execute(args));
  },
};
