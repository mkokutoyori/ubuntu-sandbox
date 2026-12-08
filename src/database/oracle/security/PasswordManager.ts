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

  setPassword(username: string, newPassword: string): void {
    const key = username.toUpperCase();
    const existing = this.history.get(key) ?? [];
    existing.unshift({ password: newPassword, changedAt: hostNowDate() });
    this.history.set(key, existing);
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

  /** Compute the expiry date given lifetime. Returns null if UNLIMITED. */
  computeExpiryDate(username: string, lifetimeDays: number): Date | null {
    if (this.forceExpired.has(username.toUpperCase())) return this.expiredAt.get(username.toUpperCase()) ?? null;
    if (lifetimeDays === Infinity) return null;
    const changed = this.lastChanged.get(username.toUpperCase());
    if (!changed) return null;
    return new Date(changed.getTime() + lifetimeDays * 24 * 60 * 60 * 1000);
  }

  // ── Reuse checks ──────────────────────────────────────────────────

  /**
   * Check if the candidate password violates PASSWORD_REUSE_TIME.
   * Returns true when reuse is blocked.
   */
  violatesReuseTime(username: string, candidate: string, reuseTimeDays: number): boolean {
    if (reuseTimeDays === Infinity) return false;
    const key = username.toUpperCase();
    const records = this.history.get(key) ?? [];
    const cutoff = hostNowMs() - reuseTimeDays * 24 * 60 * 60 * 1000;
    return records.some(
      r => r.password === candidate && r.changedAt.getTime() > cutoff
    );
  }

  /**
   * Check if the candidate password violates PASSWORD_REUSE_MAX.
   * Returns true when reuse is blocked.
   */
  violatesReuseMax(username: string, candidate: string, reuseMax: number): boolean {
    if (reuseMax === Infinity) return false;
    const key = username.toUpperCase();
    const records = this.history.get(key) ?? [];
    // If there are fewer than reuseMax entries in history, always block reuse
    // of the current password (which is records[0] if any).
    if (records.length === 0) return false;
    const tail = records.slice(0, reuseMax);
    return tail.some(r => r.password === candidate);
  }

  /**
   * 19c PASSWORD_ROLLOVER_TIME: for `rolloverDays` after a password
   * change, the immediately-previous password is still accepted, so an
   * application connection pool can roll over gracefully. Returns true
   * when `candidate` is that previous password and we are still inside
   * the window. A zero/negative window disables the feature.
   */
  isWithinRollover(username: string, candidate: string, rolloverDays: number): boolean {
    if (rolloverDays <= 0) return false;
    const records = this.history.get(username.toUpperCase()) ?? [];
    if (records.length < 2) return false;          // no prior password
    if (records[1].password !== candidate) return false;
    if (rolloverDays === Infinity) return true;    // UNLIMITED window
    const ageDays = (hostNowMs() - records[0].changedAt.getTime()) / (24 * 60 * 60 * 1000);
    return ageDays <= rolloverDays;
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
