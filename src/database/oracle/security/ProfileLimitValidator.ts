import { ALL_PROFILE_PARAMETERS } from './types';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';

export const PROFILE_RESOURCE_NAMES: ReadonlySet<string> = new Set(ALL_PROFILE_PARAMETERS);

export const DAY_RESOURCES: ReadonlySet<string> = new Set([
  'PASSWORD_LIFE_TIME', 'PASSWORD_REUSE_TIME', 'PASSWORD_LOCK_TIME', 'PASSWORD_GRACE_TIME',
]);

const ZERO_ALLOWED: ReadonlySet<string> = new Set(['PASSWORD_GRACE_TIME']);

const INACTIVE_ACCOUNT_MINIMUM_DAYS = 15;

export function profileLimitNumber(raw: string): number {
  const parts = raw.split('/');
  if (parts.length === 2) {
    const denominator = Number(parts[1]);
    return denominator === 0 ? NaN : Number(parts[0]) / denominator;
  }
  return Number(raw);
}

export function validateProfileLimits(limits: ReadonlyMap<string, string>): void {
  for (const [name, value] of limits) {
    if (!PROFILE_RESOURCE_NAMES.has(name)) throw new OracleError(2376, 'invalid or redundant resource');
    if (value === 'DEFAULT' || value === 'UNLIMITED') continue;
    if (name === 'PASSWORD_VERIFY_FUNCTION') continue;
    const number = profileLimitNumber(value);
    if (!Number.isFinite(number)) throw oracleFailure(ORACLE_ERRORS.ORA_02377, name);
    if (!DAY_RESOURCES.has(name) && !Number.isInteger(number)) throw new OracleError(2017, 'integer value required');
    const minimum = name === 'INACTIVE_ACCOUNT_TIME' ? INACTIVE_ACCOUNT_MINIMUM_DAYS : ZERO_ALLOWED.has(name) ? 0 : Number.MIN_VALUE;
    if (number < minimum) throw oracleFailure(ORACLE_ERRORS.ORA_02377, name);
  }
}
