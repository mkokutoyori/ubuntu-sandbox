/**
 * SecurityEngine — Facade combining all Oracle security subsystems.
 *
 * Coordinates profile enforcement, quota management, login tracking,
 * password lifecycle, and session limits into a unified security layer.
 *
 * This class is the single entry point for all security decisions.
 * Design: Facade + Strategy (each subsystem is independently testable).
 */



import { ProfileManager } from './ProfileManager';
import { QuotaManager } from './QuotaManager';
import { LoginTracker } from './LoginTracker';
import { PasswordManager, type PasswordReuseLimits } from './PasswordManager';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import { OracleError } from '../../engine/types/DatabaseError';
import { builtInPasswordFunction, type PasswordCandidate, type PasswordSite } from './PasswordVerifier';
import { SessionLimitTracker, type ActiveSessionInfo } from './SessionLimitTracker';
import { PrivilegeChecker } from './PrivilegeChecker';
import type { OsSecurityContext } from './types';
import { DEFAULT_OS_CONTEXT } from './types';
import type { BaseCatalog } from '../../engine/catalog/BaseCatalog';
import { hostNowMs } from '../time/OracleHostClock';

export interface AuthenticationResult {
  success: boolean;
  errorCode: number;
  message: string;
  requiresPasswordChange: boolean;
  isGracePeriod: boolean;
}

export interface SessionRegistration {
  sessionId: string;
  info: ActiveSessionInfo;
}

export class SecurityEngine {
  readonly profiles: ProfileManager;
  readonly quotas: QuotaManager;
  readonly loginTracker: LoginTracker;
  readonly passwords: PasswordManager;
  readonly sessions: SessionLimitTracker;
  readonly privileges: PrivilegeChecker;

  private passwordSite: PasswordSite = { databaseName: () => '', functionNamed: () => ({ kind: 'missing' }) };

  constructor(catalog: BaseCatalog) {
    this.profiles = new ProfileManager();
    this.quotas = new QuotaManager();
    this.loginTracker = new LoginTracker();
    this.passwords = new PasswordManager();
    this.sessions = new SessionLimitTracker();
    this.privileges = new PrivilegeChecker(catalog);
  }

  // ── Authentication ────────────────────────────────────────────────

  /**
   * Authenticate a user. Enforces:
   *   - Account status (LOCKED, EXPIRED)
   *   - FAILED_LOGIN_ATTEMPTS / PASSWORD_LOCK_TIME
   *   - PASSWORD_LIFE_TIME / PASSWORD_GRACE_TIME
   */
  authenticate(
    username: string,
    password: string,
    catalog: BaseCatalog,
    storedPassword: string | undefined
  ): AuthenticationResult {
    const upper = username.toUpperCase();
    const user = catalog.getUser(upper);

    if (!user) {
      return { success: false, errorCode: 1017, message: 'ORA-01017: invalid username/password; logon denied', requiresPasswordChange: false, isGracePeriod: false };
    }

    // Check DBA-locked account
    if (user.accountStatus === 'LOCKED') {
      // Check auto-unlock
      const profileName = user.profile;
      const lockTimeDays = this.profiles.resolveLockTimeDays(profileName);
      if (!this.loginTracker.shouldAutoUnlock(upper, lockTimeDays)) {
        return { success: false, errorCode: 28000, message: 'ORA-28000: The account is locked.', requiresPasswordChange: false, isGracePeriod: false };
      }
      // Auto-unlock
      catalog.unlockUser(upper);
      this.loginTracker.unlockAccount(upper);
    }

    // INACTIVE_ACCOUNT_TIME (12c+) — an account idle for longer than the
    // profile ceiling is locked at connect time, exactly like the
    // background check the real database runs. The reference point is the
    // last successful logon, falling back to the account creation date
    // when the user has never logged on. This mirrors the lazy
    // enforcement of the LOCKED branch above: it precedes the password
    // check so a dormant account is refused regardless of credentials.
    const inactiveDays = this.profiles.resolveInactiveAccountTimeDays(user.profile);
    if (inactiveDays !== Infinity && user.accountStatus !== 'LOCKED') {
      const lastLogin = this.loginTracker.getLastSuccessfulLogin(upper) ?? user.created;
      const idleDays = (hostNowMs() - lastLogin.getTime()) / (24 * 60 * 60 * 1000);
      if (idleDays >= inactiveDays) {
        catalog.lockUser(upper);
        this.loginTracker.lockAccount(upper, 'INACTIVITY');
        return { success: false, errorCode: 28000, message: 'ORA-28000: The account is locked.', requiresPasswordChange: false, isGracePeriod: false };
      }
    }

    // Verify password
    if (storedPassword === undefined || storedPassword !== password) {
      this.loginTracker.recordFailure(upper);

      const profileName = user.profile;
      const maxAttempts = this.profiles.resolveFailedLoginAttempts(profileName);

      if (this.loginTracker.exceedsThreshold(upper, maxAttempts)) {
        catalog.lockUser(upper);
        this.loginTracker.lockAccount(upper);
      }

      return { success: false, errorCode: 1017, message: 'ORA-01017: invalid username/password; logon denied', requiresPasswordChange: false, isGracePeriod: false };
    }

    // Password correct — check expiry
    const profileName = user.profile;
    const lifetimeDays = this.profiles.resolvePasswordLifetimeDays(profileName);
    const graceDays = this.profiles.resolvePasswordGraceDays(profileName);
    const pwdStatus = this.passwords.getPasswordStatus(upper, lifetimeDays, graceDays);

    if (pwdStatus === 'EXPIRED') {
      return { success: false, errorCode: 28001, message: 'ORA-28001: the password has expired', requiresPasswordChange: true, isGracePeriod: false };
    }

    if (pwdStatus === 'EXPIRED(GRACE)') {
      this.loginTracker.recordSuccess(upper);
      return { success: true, errorCode: 0, message: 'ORA-28002: the password will expire within 7 days', requiresPasswordChange: true, isGracePeriod: true };
    }

    // Force-expired by DBA
    if (this.passwords.isForceExpired(upper)) {
      return { success: false, errorCode: 28001, message: 'ORA-28001: the password has expired', requiresPasswordChange: true, isGracePeriod: false };
    }

    this.loginTracker.recordSuccess(upper);
    return { success: true, errorCode: 0, message: '', requiresPasswordChange: false, isGracePeriod: false };
  }

  // ── Session lifecycle ─────────────────────────────────────────────

  openSession(
    sessionId: string,
    username: string,
    schema: string,
    osCtx: OsSecurityContext = DEFAULT_OS_CONTEXT,
    catalog?: BaseCatalog,
    sid?: number,
    serial?: number,
  ): { ok: boolean; error?: string; info?: ActiveSessionInfo } {
    const upper = username.toUpperCase();

    // Check SESSIONS_PER_USER
    if (catalog) {
      const user = catalog.getUser(upper);
      if (user) {
        const maxSessions = this.profiles.resolveSessionsPerUser(user.profile);
        const current = this.sessions.countUserSessions(upper);
        if (current >= maxSessions) {
          return { ok: false, error: `ORA-02391: exceeded simultaneous SESSIONS_PER_USER limit` };
        }
      }
    }

    const info = this.sessions.registerSession(sessionId, username, schema, osCtx, 'USER', sid, serial);
    return { ok: true, info };
  }

  closeSession(sessionId: string): void {
    this.sessions.unregisterSession(sessionId);
  }

  // ── Password change ───────────────────────────────────────────────

  changePassword(username: string, newPassword: string, profileName: string, oldPassword?: string): void {
    const upper = username.toUpperCase();
    this.requireAcceptablePassword(upper, newPassword, profileName, oldPassword);
    if (this.passwords.violatesReuse(upper, newPassword, this.passwordReuseLimits(profileName))) throw oracleFailure(ORACLE_ERRORS.ORA_28007);
    this.recordPassword(upper, newPassword, profileName);
  }

  requireAcceptablePassword(username: string, password: string, profileName: string, oldPassword?: string): void {
    const name = this.profiles.passwordVerifyFunction(profileName);
    if (name === null) return;
    const candidate: PasswordCandidate = { username: username.toUpperCase(), password, oldPassword, databaseName: this.passwordSite.databaseName() };
    const fault = builtInPasswordFunction(name)?.(candidate) ?? this.siteFault(name, candidate);
    if (fault !== null) {
      const refusal = oracleFailure(ORACLE_ERRORS.ORA_28003);
      throw fault === '' ? refusal : new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_28003), `${refusal.message}\n${fault}`);
    }
  }

  requireVerifyFunction(name: string): void {
    const upper = name.toUpperCase();
    if (upper === 'NULL' || upper === 'DEFAULT' || builtInPasswordFunction(upper)) return;
    const site = this.passwordSite.functionNamed(upper);
    if (site.kind === 'missing') throw oracleFailure(ORACLE_ERRORS.ORA_07443, upper);
    if (site.kind === 'invalid-signature') throw oracleFailure(ORACLE_ERRORS.ORA_28004, upper);
  }

  setPasswordSite(site: PasswordSite): void {
    this.passwordSite = site;
  }

  private siteFault(name: string, candidate: PasswordCandidate): string | null {
    if (builtInPasswordFunction(name)) return null;
    const site = this.passwordSite.functionNamed(name);
    if (site.kind !== 'callable') throw oracleFailure(ORACLE_ERRORS.ORA_07443, 'for password verification');
    return site.fault(candidate);
  }

  recordPassword(username: string, password: string, profileName: string): void {
    this.passwords.setPassword(username, password, this.passwordReuseLimits(profileName));
  }

  private passwordReuseLimits(profileName: string): PasswordReuseLimits {
    return { days: this.profiles.resolvePasswordReuseTime(profileName), changes: this.profiles.resolvePasswordReuseMax(profileName) };
  }

  // ── Quota ────────────────────────────────────────────────────────

  applyQuotas(username: string, quotas: Array<{ size: string; tablespace: string }>): void {
    for (const q of quotas) {
      this.quotas.grantQuota(username, q.tablespace, q.size);
    }
  }

  dropUserCleanup(username: string): number[] {
    this.quotas.dropUserQuotas(username);
    this.loginTracker.dropUser(username);
    this.passwords.dropUser(username);
    return this.sessions.killUserSessions(username);
  }
}
