import { ORACLE_ERRORS, oracleErrorCode } from '@/database/oracle/OracleConfig';
import type { ClientNlsOutcome } from '@/database/oracle/nls/ClientNls';
import { RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanFailure, rmanMessage, rmanStack } from './core/RmanMessages';
import type { RmanError } from './core/RmanError';

export type RmanConnection = 'target' | 'catalog' | 'auxiliary';

const RMAN_NLS_FORMAT_STATE = 3026;
const COMMAND_LINE_CONNECTION_ORDER: readonly RmanConnection[] = ['target', 'catalog', 'auxiliary'];

export function rmanStartupFailure(clientNls: ClientNlsOutcome): string[] | null {
  const formatError = oracleErrorCode(ORACLE_ERRORS.ORA_01821);
  switch (clientNls.kind) {
    case 'invalid-date-format':
      return [...RMAN_ERROR_STACK_HEADER, rmanMessage(RMAN_ERRORS.RMAN_03999, String(formatError).padStart(5, '0'), '')];
    case 'invalid-time-format':
      return [...RMAN_ERROR_STACK_HEADER, rmanMessage(RMAN_ERRORS.RMAN_00600, RMAN_NLS_FORMAT_STATE, formatError, '', '', '')];
    default:
      return null;
  }
}

export function rmanClientLogonError(clientNls: ClientNlsOutcome): string | null {
  return clientNls.kind === 'invalid-environment' ? ORACLE_ERRORS.ORA_12705 : null;
}

export function rmanCommandLineConnection(args: readonly string[]): RmanConnection | null {
  const named = new Set(args.map((argument) => argument.toLowerCase()));
  return COMMAND_LINE_CONNECTION_ORDER.find((connection) => named.has(connection)) ?? null;
}

export function rmanCommandLineLogonFailure(connection: RmanConnection, oracleError: string): string[] {
  const relayed = {
    target: [rmanMessage(RMAN_ERRORS.RMAN_04005, ''), oracleError],
    catalog: [rmanMessage(RMAN_ERRORS.RMAN_04004, oracleError)],
    auxiliary: [rmanMessage(RMAN_ERRORS.RMAN_04006_AUXILIARY, oracleError)],
  }[connection];
  return [...RMAN_ERROR_STACK_HEADER, RMAN_ERRORS.RMAN_00554, ...relayed];
}

export function rmanSessionLogonFailure(connection: RmanConnection, oracleError: string): RmanError {
  switch (connection) {
    case 'target': return rmanStack(oracleError);
    case 'catalog': return rmanFailure(RMAN_ERRORS.RMAN_04004, oracleError);
    case 'auxiliary': return rmanFailure(RMAN_ERRORS.RMAN_04006_AUXILIARY, oracleError);
  }
}
