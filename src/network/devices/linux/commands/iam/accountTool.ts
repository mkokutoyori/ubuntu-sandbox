import type { LinuxCommand } from '../LinuxCommand';
import type { AccountToolName } from '../../iam/shadow/AccountTools';

export function accountTool(name: AccountToolName): Pick<LinuxCommand, 'run' | 'runWithStatus' | 'runWithStatusSync'> {
  return {
    run: (ctx, args) => ctx.executor.runAccountTool(name, args).output,
    runWithStatus: (ctx, args) => Promise.resolve(ctx.executor.runAccountTool(name, args)),
    runWithStatusSync: (ctx, args) => ctx.executor.runAccountTool(name, args),
  };
}
