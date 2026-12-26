import type { StorageRow } from '../../engine/storage/BaseStorage';
import type { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';

export type Callout = 'ODCIEXTTABLEOPEN' | 'ODCIEXTTABLEFETCH';

export function calloutFailure(callout: Callout, ...causes: readonly string[]): OracleError {
  return oracleFailureAt(0, [oracleError(ORACLE_ERRORS.ORA_29913, callout), ...causes].join('\n'));
}

export function cartridgeFailure(callout: Callout, ...causes: readonly string[]): OracleError {
  return calloutFailure(callout, oracleError(ORACLE_ERRORS.ORA_29400, ''), ...causes);
}

export class InterruptedFetch extends Error {
  constructor(readonly rows: readonly StorageRow[], readonly failure: OracleError) {
    super(failure.message);
  }
}
