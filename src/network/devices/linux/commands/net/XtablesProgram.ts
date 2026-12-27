import type { ResolvedHosts } from '../../iptables/XtablesAddresses';
import type { XtablesResult } from '../../iptables/XtablesFailure';
import type { LinuxIptablesManager } from '../../LinuxIptablesManager';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

type EngineOf = (ctx: LinuxCommandContext) => LinuxIptablesManager;

const answerOf = (ctx: LinuxCommandContext, engine: LinuxIptablesManager, args: readonly string[], hosts: ResolvedHosts) =>
  engine.execute(args, { privileged: ctx.executor.holdsCapability('CAP_NET_ADMIN'), hosts });

const statusOf = ({ output, exitCode }: XtablesResult) => (exitCode === 0 ? { output, exitCode } : { output: '', stderr: output, exitCode });

function knownHosts(ctx: LinuxCommandContext, engine: LinuxIptablesManager, args: readonly string[]): ResolvedHosts {
  return new Map(engine.hostNamesIn(args).flatMap((name) => {
    const address = ctx.executor.resolvedHost(name);
    return address === null || address.includes(':') !== (engine.family === 6) ? [] : [[name, [address]] as const];
  }));
}

async function runXtables(ctx: LinuxCommandContext, engine: LinuxIptablesManager, args: readonly string[]) {
  const hosts = new Map<string, readonly string[]>();
  for (const name of new Set(engine.hostNamesIn(args))) {
    const address = engine.family === 6 ? await ctx.net.resolveHostname6(name) : await ctx.net.resolveHostname(name);
    if (address !== null) hosts.set(name, [address.toString()]);
  }
  return answerOf(ctx, engine, args, hosts);
}

export const xtablesProgram = (name: string, engineOf: EngineOf): LinuxCommand => ({
  name,
  needsNetworkContext: true,
  ownsHelpOption: true,
  usage: `${name} [-t table] COMMAND [args...]`,
  run: async (ctx, args) => (await runXtables(ctx, engineOf(ctx), args)).output,
  runWithStatus: async (ctx, args) => statusOf(await runXtables(ctx, engineOf(ctx), args)),
  runWithStatusSync: (ctx, args) => statusOf(answerOf(ctx, engineOf(ctx), args, knownHosts(ctx, engineOf(ctx), args))),
});
