import type { LinuxIptablesManager } from '../../LinuxIptablesManager';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

type EngineOf = (ctx: LinuxCommandContext) => LinuxIptablesManager;

async function runXtables(ctx: LinuxCommandContext, engine: LinuxIptablesManager, args: readonly string[]) {
  const hosts = new Map<string, readonly string[]>();
  for (const name of new Set(engine.hostNamesIn(args))) {
    const address = engine.family === 6 ? await ctx.net.resolveHostname6(name) : await ctx.net.resolveHostname(name);
    if (address !== null) hosts.set(name, [address.toString()]);
  }
  return engine.execute(args, { privileged: ctx.executor.holdsCapability('CAP_NET_ADMIN'), hosts });
}

export const xtablesProgram = (name: string, engineOf: EngineOf): LinuxCommand => ({
  name,
  needsNetworkContext: true,
  ownsHelpOption: true,
  usage: `${name} [-t table] COMMAND [args...]`,
  run: async (ctx, args) => (await runXtables(ctx, engineOf(ctx), args)).output,
  runWithStatus: async (ctx, args) => {
    const { output, exitCode } = await runXtables(ctx, engineOf(ctx), args);
    return exitCode === 0 ? { output, exitCode } : { output: '', stderr: output, exitCode };
  },
});
