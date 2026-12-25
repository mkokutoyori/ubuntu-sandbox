import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { PlsqlRunOutcome } from './index';

export function blockCompilationMessage(outcome: PlsqlRunOutcome): string | null {
  if (outcome.parseError) {
    const detail = /^PLS-(\d+): ([\s\S]*)$/.exec(outcome.parseErrorMessage ?? oracleError(ORACLE_ERRORS.PLS_00103, 'end-of-file'));
    return oracleError(ORACLE_ERRORS.ORA_06550, outcome.parseErrorLine ?? 1, outcome.parseErrorColumn ?? 1, detail?.[1] ?? '00103', detail?.[2] ?? '');
  }
  if (outcome.compilation === undefined) return null;
  return outcome.compilation.map(({ line, position, text }) => `${oracleError(ORACLE_ERRORS.ORA_06550, line, position, '', '').split('\n')[0]}\n${text}`).join('\n');
}
