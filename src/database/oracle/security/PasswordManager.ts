/**
 * PasswordManager — Password lifecycle, history and expiry enforcement.
 *
 * Enforces:
 *   - PASSWORD_LIFE_TIME: expire after n days
 *   - PASSWORD_GRACE_TIME: warn after expiry, allow login during grace
 *   - PASSWORD_REUSE_TIME: cannot reuse a password within n days
 *   - PASSWORD_REUSE_MAX: cannot reuse until changed n times
 *   - PASSWORD EXPIRE: force change on next login
 */



import type { PasswordHistoryRecord } from './types';
import { hostNowDate, hostNowMs } from '../time/OracleHostClock';

export type PasswordStatus = 'OPEN' | 'EXPIRED' | 'EXPIRED(GRACE)';

export interface PasswordReuseLimits {
  readonly days: number;
  readonly changes: number;
}

const limitsReuse = (limits: PasswordReuseLimits): boolean => limits.days !== Infinity || limits.changes !== Infinity;

export class PasswordManager {
  /** username (upper) → password history (newest first) */
  private history = new Map<string, PasswordHistoryRecord[]>();
  /** username (upper) → current change timestamp */
  private lastChanged = new Map<string, Date>();
  /** username (upper) → manually expired flag */
  private forceExpired = new Set<string>();
  /** username (upper) → instant PASSWORD EXPIRE was issued (the EXPIRY_DATE of a forced expiry) */
  private expiredAt = new Map<string, Date>();

  // ── Setting passwords ─────────────────────────────────────────────

  setPassword(username: string, newPassword: string, limits: PasswordReuseLimits): void {
    const key = username.toUpperCase();
    if (limitsReuse(limits)) this.history.set(key, [{ password: newPassword, changedAt: hostNowDate() }, ...(this.history.get(key) ?? [])]);
    this.lastChanged.set(key, hostNowDate());
    this.forceExpired.delete(key);
  }

  expirePassword(username: string): void {
    this.forceExpired.add(username.toUpperCase());
    this.expiredAt.set(username.toUpperCase(), hostNowDate());
  }

  clearExpired(username: string): void {
    this.forceExpired.delete(username.toUpperCase());
  }

  // ── Status queries ────────────────────────────────────────────────

  isForceExpired(username: string): boolean {
    return this.forceExpired.has(username.toUpperCase());
  }

  /**
   * Compute password status based on lifetime and grace time.
   * Returns null if no password set yet.
   */
  getPasswordStatus(
    username: string,
    lifetimeDays: number,
    graceDays: number
  ): PasswordStatus {
    const key = username.toUpperCase();

    if (this.forceExpired.has(key)) return 'EXPIRED';

    const changed = this.lastChanged.get(key);
    if (!changed) return 'OPEN'; // no password → not expired

    if (lifetimeDays === Infinity) return 'OPEN';

    const ageMs = hostNowMs() - changed.getTime();
    const ageDays = ageMs / (24 * 60 * 60 * 1000);

    if (ageDays > lifetimeDays + graceDays) return 'EXPIRED';
    if (ageDays > lifetimeDays) return 'EXPIRED(GRACE)';
    return 'OPEN';
  }

  recordChangeDate(username: string, at: Date): void {
    this.lastChanged.set(username.toUpperCase(), at);
  }

  getChangeDate(username: string): Date | null {
    return this.lastChanged.get(username.toUpperCase()) ?? null;
  }

  /** Compute the expiry date given lifetime. Returns null if UNLIMITED. */
  computeExpiryDate(username: string, lifetimeDays: number): Date | null {
    if (this.forceExpired.has(username.toUpperCase())) return this.expiredAt.get(username.toUpperCase()) ?? null;
    if (lifetimeDays === Infinity) return null;
    const changed = this.lastChanged.get(username.toUpperCase());
    if (!changed) return null;
    return new Date(changed.getTime() + lifetimeDays * 24 * 60 * 60 * 1000);
  }

  // ── Reuse checks ──────────────────────────────────────────────────

  violatesReuse(username: string, candidate: string, limits: PasswordReuseLimits): boolean {
    if (!limitsReuse(limits)) return false;
    const records = this.history.get(username.toUpperCase()) ?? [];
    const changesSince = records.findIndex(record => record.password === candidate);
    if (changesSince < 0) return false;
    const daysSince = (hostNowMs() - records[changesSince].changedAt.getTime()) / (24 * 60 * 60 * 1000);
    return changesSince < limits.changes || daysSince < limits.days;
  }

  getHistory(username: string): PasswordHistoryRecord[] {
    return this.history.get(username.toUpperCase()) ?? [];
  }

  dropUser(username: string): void {
    const key = username.toUpperCase();
    this.history.delete(key);
    this.lastChanged.delete(key);
    this.forceExpired.delete(key);
  }
}
