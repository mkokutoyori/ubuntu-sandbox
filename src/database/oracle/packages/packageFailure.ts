import { OracleError } from '../../engine/types/DatabaseError';
import { oracleErrorCode } from '../OracleConfig';

export function packageFailure(message: string, ...stack: string[]): OracleError {
  return new OracleError(oracleErrorCode(message), [message.replace(/^ORA-\d+: /, ''), ...stack].join('\n'));
}

export const withinPackage = (name: string, line: number): string => `ORA-06512: at "SYS.${name}", line ${line}`;
