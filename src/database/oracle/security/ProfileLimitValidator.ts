import { OracleError } from '../../engine/types/DatabaseError';

export const PROFILE_RESOURCE_NAMES: ReadonlySet<string> = new Set([
  'COMPOSITE_LIMIT', 'SESSIONS_PER_USER', 'CPU_PER_SESSION', 'CPU_PER_CALL', 'LOGICAL_READS_PER_SESSION',
  'LOGICAL_READS_PER_CALL', 'IDLE_TIME', 'CONNECT_TIME', 'PRIVATE_SGA', 'FAILED_LOGIN_ATTEMPTS',
  'PASSWORD_LIFE_TIME', 'PASSWORD_REUSE_TIME', 'PASSWORD_REUSE_MAX', 'PASSWORD_VERIFY_FUNCTION',
  'PASSWORD_LOCK_TIME', 'PASSWORD_GRACE_TIME', 'INACTIVE_ACCOUNT_TIME', 'PASSWORD_ROLLOVER_TIME',
]);

const DAY_RESOURCES: ReadonlySet<string> = new Set([
  'PASSWORD_LIFE_TIME', 'PASSWORD_REUSE_TIME', 'PASSWORD_LOCK_TIME', 'PASSWORD_GRACE_TIME', 'PASSWORD_ROLLOVER_TIME',
]);

const ZERO_ALLOWED: ReadonlySet<string> = new Set(['PASSWORD_GRACE_TIME', 'PASSWORD_ROLLOVER_TIME']);

const INACTIVE_ACCOUNT_MINIMUM_DAYS = 15;

function numericValue(raw: string): number {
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
    const number = numericValue(value);
    if (!Number.isFinite(number)) throw new OracleError(2377, `invalid profile limit ${name}`);
    if (!DAY_RESOURCES.has(name) && !Number.isInteger(number)) throw new OracleError(2017, 'integer value required');
    const minimum = name === 'INACTIVE_ACCOUNT_TIME' ? INACTIVE_ACCOUNT_MINIMUM_DAYS : ZERO_ALLOWED.has(name) ? 0 : Number.MIN_VALUE;
    if (number < minimum) throw new OracleError(2377, `invalid profile limit ${name}`);
  }
}
