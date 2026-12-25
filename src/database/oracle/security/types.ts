/**
 * Oracle Security Domain Types
 *
 * Shared interfaces for the security engine: profiles, quotas,
 * login tracking, password management, session limits, and OS context.
 */

import type { NativeServicesInUse } from '@/network/oracle-net/native/NativeChannel';
import type { ClientNls } from '../nls/ClientNls';

// ── Profile ─────────────────────────────────────────────────────────

/** Resolved limit value from a profile (DEFAULT resolved to concrete value). */
export type ProfileLimitValue = 'UNLIMITED' | string; // number as string

/** All recognised Oracle profile resource / password parameters. */
export const ALL_PROFILE_PARAMETERS = [
  'COMPOSITE_LIMIT',
  'SESSIONS_PER_USER',
  'CPU_PER_SESSION',
  'CPU_PER_CALL',
  'LOGICAL_READS_PER_SESSION',
  'LOGICAL_READS_PER_CALL',
  'IDLE_TIME',
  'CONNECT_TIME',
  'PRIVATE_SGA',
  'FAILED_LOGIN_ATTEMPTS',
  'PASSWORD_LIFE_TIME',
  'PASSWORD_REUSE_TIME',
  'PASSWORD_REUSE_MAX',
  'PASSWORD_VERIFY_FUNCTION',
  'PASSWORD_LOCK_TIME',
  'PASSWORD_GRACE_TIME',
  'INACTIVE_ACCOUNT_TIME',
] as const;

export type ProfileParameter = typeof ALL_PROFILE_PARAMETERS[number];

/** Oracle 19c default profile limits (what 'DEFAULT' resolves to). */
export const DEFAULT_PROFILE_LIMITS: Record<string, string> = {
  SESSIONS_PER_USER: 'UNLIMITED',
  CPU_PER_SESSION: 'UNLIMITED',
  CPU_PER_CALL: 'UNLIMITED',
  CONNECT_TIME: 'UNLIMITED',
  IDLE_TIME: 'UNLIMITED',
  LOGICAL_READS_PER_SESSION: 'UNLIMITED',
  LOGICAL_READS_PER_CALL: 'UNLIMITED',
  PRIVATE_SGA: 'UNLIMITED',
  COMPOSITE_LIMIT: 'UNLIMITED',
  FAILED_LOGIN_ATTEMPTS: '10',
  PASSWORD_LIFE_TIME: '180',
  PASSWORD_REUSE_TIME: 'UNLIMITED',
  PASSWORD_REUSE_MAX: 'UNLIMITED',
  PASSWORD_LOCK_TIME: '1',        // 1 day
  PASSWORD_GRACE_TIME: '7',
  PASSWORD_VERIFY_FUNCTION: 'NULL',
  INACTIVE_ACCOUNT_TIME: 'UNLIMITED',
};

// ── Quota ────────────────────────────────────────────────────────────

export interface QuotaRecord {
  username: string;
  tablespace: string;
  /** -1 = UNLIMITED, 0 = no quota granted. */
  maxBytes: number;
}

// ── Login tracking ───────────────────────────────────────────────────

/**
 * Why an account is currently locked. Oracle treats these very
 * differently: a FAILED_LOGIN lock is released automatically after
 * PASSWORD_LOCK_TIME, whereas a DBA lock (`ALTER USER … ACCOUNT LOCK`)
 * and an INACTIVE_ACCOUNT_TIME lock both require an explicit
 * `ACCOUNT UNLOCK` and must never auto-unlock.
 */
export type AccountLockReason = 'FAILED_LOGIN' | 'INACTIVITY' | 'DBA';

export interface LoginAttemptRecord {
  failedCount: number;
  lastFailedAt: Date | null;
  /** When the account was last locked (any reason), null if open. */
  lockedAt: Date | null;
  /** Why it was locked — drives auto-unlock eligibility. */
  lockReason: AccountLockReason | null;
  /** Timestamp of the last successful logon, null if never. */
  lastSuccessAt: Date | null;
}

// ── Password history ─────────────────────────────────────────────────

export interface PasswordHistoryRecord {
  /** Plain-text password (simulation — real Oracle stores hashed). */
  password: string;
  changedAt: Date;
}

// ── OS security context ──────────────────────────────────────────────

export interface OsSecurityContext {
  osUser: string;
  osGroup: string;
  /** True when the OS user is in the dba group — permits AS SYSDBA. */
  isDbaGroup: boolean;
  hostname: string;
  terminal: string;
  program: string;
  /** Client's real IPv4, set only for TCP (Oracle Net) connections — used by DCD. */
  clientIp?: string;
  clientPort?: number;
  clientPid?: number;
  nls?: ClientNls;
  networkServices?: NativeServicesInUse;
  overTls?: boolean;
}

export const DEFAULT_OS_CONTEXT: OsSecurityContext = {
  osUser: 'oracle',
  osGroup: 'dba',
  isDbaGroup: true,
  hostname: 'localhost',
  terminal: 'pts/0',
  program: 'sqlplus@localhost',
};
