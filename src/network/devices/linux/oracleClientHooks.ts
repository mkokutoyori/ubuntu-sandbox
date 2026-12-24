import type { HostCapableDevice } from '@/network';
import type { NetUtilityRun } from '@/terminal/commands/ListenerControlUtility';
import { runTnsping } from '@/terminal/commands/tnsping';
import { initOracleFilesystem, isSilentSqlPlus, parseSqlPlusInvocation, sqlPlusBatchInput, type SqlPlusRun } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import type { OsSecurityContext } from '@/database/oracle/security/types';

interface OracleClientExecutor {
  _oracleTnsping: ((args: string[]) => NetUtilityRun) | null;
  _layOracleHome?: (() => void) | null;
  _oracleBootstrap: ((args: string[], stdin?: string) => SqlPlusRun | null) | null;
  commandEnvironment?(): Readonly<Record<string, string>>;
  oracleCaller?(program: string): OsSecurityContext;
}

export function installOracleClientHooks(
  device: HostCapableDevice, executor: OracleClientExecutor, options: { readonly clientOnly?: boolean } = {},
): void {
  executor._oracleTnsping = (args) => runTnsping(device, args);
  if ('_layOracleHome' in executor) executor._layOracleHome = () => initOracleFilesystem(device);
  executor._oracleBootstrap = (args, stdin) => {
    const { connArgs } = parseSqlPlusInvocation(args);
    if (!connArgs || !connArgs[0].includes('@')) return null;
    const environment = executor.commandEnvironment?.bind(executor);
    return SqlPlusSubShell.runBatch(device, args, sqlPlusBatchInput(args, stdin), executor.oracleCaller?.('sqlplus'), {
      ...options, silent: isSilentSqlPlus(args), ...(environment === undefined ? {} : { environment: (name: string) => environment()[name] }),
    });
  };
}
