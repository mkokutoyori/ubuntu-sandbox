import type { ShutdownStatement, StartupStatement } from '../../../engine/parser/ASTNode';
import { ORACLE_ERRORS, oracleErrorCode } from '../../OracleConfig';
import type { InstanceState } from '../../OracleInstance';

export interface LifecycleStep {
  readonly text: string;
  readonly action: 'ALTER DATABASE' | 'DATABASE STARTUP' | 'DATABASE SHUTDOWN' | 'SELECT';
  readonly returncode: number;
  readonly identifiesDatabase: boolean;
}

export interface StartupOutcome {
  readonly requested: StartupStatement['mode'];
  readonly reached: InstanceState;
  readonly returncode: number;
}

export const SQLPLUS_SGA_QUERY = "SELECT DECODE(null,'','Total System Global Area','') NAME_COL_PLUS_SHOW_SGA,   SUM(VALUE), DECODE (null,'', 'bytes','') units_col_plus_show_sga FROM V$SGA"
  + "    UNION ALL    SELECT NAME NAME_COL_PLUS_SHOW_SGA , VALUE,    DECODE (null,'', 'bytes','') units_col_plus_show_sga FROM V$SGA";

const alterDatabase = (clause: string, returncode: number, identifiesDatabase: boolean): LifecycleStep =>
  ({ text: `ALTER DATABASE ${clause}`, action: 'ALTER DATABASE', returncode, identifiesDatabase });

const CLOSE_RETURNCODES: Readonly<Partial<Record<InstanceState, number>>> = {
  MOUNT: oracleErrorCode(ORACLE_ERRORS.ORA_01109), NOMOUNT: oracleErrorCode(ORACLE_ERRORS.ORA_01507),
};

export const INSTANCE_STARTED: LifecycleStep = { text: 'STARTUP', action: 'DATABASE STARTUP', returncode: 0, identifiesDatabase: false };
export const SGA_SHOWN: LifecycleStep = { text: SQLPLUS_SGA_QUERY, action: 'SELECT', returncode: 0, identifiesDatabase: false };

export function shutdownSteps(state: InstanceState, mode: ShutdownStatement['mode'] = 'NORMAL'): LifecycleStep[] {
  const mounted = state === 'OPEN' || state === 'MOUNT';
  const stopped: LifecycleStep = {
    text: mode === 'NORMAL' ? 'SHUTDOWN' : `SHUTDOWN ${mode}`, action: 'DATABASE SHUTDOWN', returncode: 0, identifiesDatabase: mounted && mode === 'ABORT',
  };
  if (mode === 'ABORT') return [stopped];
  return [
    alterDatabase('CLOSE NORMAL', CLOSE_RETURNCODES[state] ?? 0, mounted),
    ...(mounted ? [alterDatabase('DISMOUNT', 0, false)] : []),
    stopped,
  ];
}

export function mountStep({ requested, reached, returncode }: StartupOutcome): LifecycleStep | null {
  if (requested === 'NOMOUNT') return null;
  const mounted = reached !== 'NOMOUNT';
  return alterDatabase('  MOUNT', mounted ? 0 : returncode, mounted);
}

export function openStep({ requested, reached, returncode }: StartupOutcome): LifecycleStep | null {
  if (requested !== undefined || reached === 'NOMOUNT') return null;
  return alterDatabase('OPEN', reached === 'OPEN' ? 0 : returncode, true);
}
