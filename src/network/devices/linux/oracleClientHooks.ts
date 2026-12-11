import type { HostCapableDevice } from '@/network';
import { handleTnsping } from '@/terminal/commands/OracleCommands';
import { isSilentSqlPlus, parseSqlPlusInvocation, sqlPlusBatchInput, type SqlPlusRun } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

interface OracleClientExecutor {
  _oracleTnsping: ((args: string[]) => string) | null;
  _oracleBootstrap: ((args: string[], stdin?: string) => SqlPlusRun | null) | null;
}

export function installOracleClientHooks(
  device: HostCapableDevice, executor: OracleClientExecutor, options: { readonly clientOnly?: boolean } = {},
): void {
  executor._oracleTnsping = (args) => {
    const lines: string[] = [];
    handleTnsping(device, args, (text) => lines.push(text));
    return lines.join('\n');
  };
  executor._oracleBootstrap = (args, stdin) => {
    const { connArgs } = parseSqlPlusInvocation(args);
    if (!connArgs || !connArgs[0].includes('@')) return null;
    return SqlPlusSubShell.runBatch(device, args, sqlPlusBatchInput(args, stdin), undefined, { ...options, silent: isSilentSqlPlus(args) });
  };
}
