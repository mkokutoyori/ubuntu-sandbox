import type { HostCapableDevice } from '@/network';
import { handleTnsping } from '@/terminal/commands/OracleCommands';
import { parseSqlPlusInvocation, runSqlPlusScript, type SqlPlusRun } from '@/terminal/commands/database';

interface OracleClientExecutor {
  _oracleTnsping: ((args: string[]) => string) | null;
  _oracleBootstrap: ((args: string[], stdin?: string) => SqlPlusRun | null) | null;
}

export function installOracleClientHooks(
  device: HostCapableDevice, deviceId: string, executor: OracleClientExecutor, options: { readonly clientOnly?: boolean } = {},
): void {
  executor._oracleTnsping = (args) => {
    const lines: string[] = [];
    handleTnsping(device, args, (text) => lines.push(text));
    return lines.join('\n');
  };
  executor._oracleBootstrap = (args, stdin) => {
    const { connArgs, sqlSource, startScript, silent } = parseSqlPlusInvocation(args, stdin);
    if (!connArgs || !connArgs[0].includes('@')) return null;
    return runSqlPlusScript(deviceId, connArgs, sqlSource, startScript, undefined, { ...options, silent });
  };
}
