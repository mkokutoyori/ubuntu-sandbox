import { err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { formatFailureTime, formatOracleDate, rmanWall } from '../core/pureUtils';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { ORACLE_ERRORS, oracleError } from '@/database/oracle/OracleConfig';

export type ConvertMode = 'DATAFILE' | 'TABLESPACE' | 'DATABASE';

export class ConvertCommand implements IRmanCommand<string[]> {
  readonly name = 'CONVERT';

  constructor(private readonly mode: ConvertMode) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx } = cmdCtx;
    const failedAt = formatFailureTime(rmanWall(ctx));
    const started = (side: 'source' | 'target'): string => `Starting conversion at ${side} at ${formatOracleDate(rmanWall(ctx))}`;
    const unmeasured = (): Result<string[], RmanError> => err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, `convert ${this.mode.toLowerCase()} ${args.join(' ')}`.trim()));
    if (this.mode === 'DATAFILE') {
      const missing = (args[0] ?? '').split(/\s*,\s*/).map(path => path.replace(/^'|'$/g, '')).find(path => !ctx.vfs.fileExists(path));
      if (missing === undefined) return unmeasured();
      return err({
        ...rmanStack(
          rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'conversion at target', failedAt),
          oracleError(ORACLE_ERRORS.ORA_19625, missing), ORACLE_ERRORS.ORA_27037,
          'Linux-x86_64 Error: 2: No such file or directory', 'Additional information: 7',
          'Help: https://docs.oracle.com/error-help/db/ora-19625/'),
        preamble: [started('target'), 'allocated channel: ORA_DISK_1', `channel ORA_DISK_1: SID=100 device type=DISK`],
      });
    }
    const source = (reason: string): RmanError => ({
      ...rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'conversion at source', failedAt), reason),
      preamble: [started('source'), 'using channel ORA_DISK_1'],
    });
    if (this.mode === 'TABLESPACE') {
      const names = (args[0] ?? '').split(/\s*,\s*/).map(name => name.trim().toUpperCase()).filter(name => name !== '');
      const files = ctx.getDatafiles();
      if (names.some(name => !files.some(file => file.tablespace.toUpperCase() === name))) return unmeasured();
      const writable = names.find(name => files.some(file => file.tablespace.toUpperCase() === name && file.readOnly !== true));
      return writable === undefined ? unmeasured() : err(source(rmanMessage(RMAN_ERRORS.RMAN_06599, writable)));
    }
    return ctx.isOpenReadOnly?.() === true ? unmeasured() : err(source(rmanMessage(RMAN_ERRORS.RMAN_06920, ctx.dbName)));
  }
}
