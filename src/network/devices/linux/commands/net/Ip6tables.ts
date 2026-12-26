import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { xtablesAnswer } from './XtablesRestore';
import { Deny, Satisfy, Scope } from '../../iam/policy/CommandPrivilegePolicy';

export const ip6tablesCommand: LinuxCommand = {
  name: 'ip6tables',
  needsNetworkContext: true,
  usage: 'ip6tables [-t table] COMMAND [args...]',
  privilege: { satisfiedBy: Satisfy.root, appliesWhen: Scope.unlessOnly('-V', '--version', '-h', '--help'), deny: Deny.xtablesNeedsRoot },
  run(ctx: LinuxCommandContext, args: string[]): string {
    return ctx.executor.ip6tables.execute(args).output;
  },
  runWithStatusSync: (ctx, args) => xtablesAnswer(ctx.executor.ip6tables.execute(args)),
};
