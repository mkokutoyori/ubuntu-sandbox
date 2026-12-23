import type { CatalogUser } from '../../engine/catalog/BaseCatalog';
import type { OracleCatalog } from '../OracleCatalog';

export interface AccountLifecycle {
  readonly accountStatus: string;
  readonly expiryDate: Date | null;
  readonly changeDate: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function accountLifecycle(catalog: OracleCatalog, user: CatalogUser): AccountLifecycle {
  const engine = catalog.getSecurityEngine();
  const hasPassword = user.authenticationType === 'PASSWORD';
  const changeDate = hasPassword ? (engine?.passwords.getChangeDate(user.username) ?? user.created) : null;
  if (!engine) return { accountStatus: user.accountStatus, expiryDate: user.expiryDate, changeDate };

  const lifetimeDays = engine.profiles.resolvePasswordLifetimeDays(user.profile);
  let expiryDate = engine.passwords.computeExpiryDate(user.username, lifetimeDays);
  const isLocked = user.accountStatus === 'LOCKED' || user.accountStatus === 'EXPIRED & LOCKED';
  const timedLock = isLocked && engine.profiles.resolveLockTimeDays(user.profile) !== Infinity && engine.loginTracker.isLockedByFailedLogins(user.username);
  const passwordStatus = engine.passwords.getPasswordStatus(user.username, lifetimeDays, engine.profiles.resolvePasswordGraceDays(user.profile));
  const isExpired = passwordStatus === 'EXPIRED' || passwordStatus === 'EXPIRED(GRACE)' || user.accountStatus === 'EXPIRED & LOCKED';
  const words = [
    ...(isExpired ? [passwordStatus === 'EXPIRED(GRACE)' ? 'EXPIRED(GRACE)' : 'EXPIRED'] : []),
    ...(isLocked ? [timedLock ? 'LOCKED(TIMED)' : 'LOCKED'] : []),
  ];
  if (hasPassword && expiryDate === null && user.accountStatus !== 'EXPIRED & LOCKED' && lifetimeDays !== Infinity && changeDate !== null) {
    expiryDate = new Date(changeDate.getTime() + lifetimeDays * DAY_MS);
  }
  if (hasPassword && user.accountStatus === 'EXPIRED & LOCKED') expiryDate = changeDate;
  return { accountStatus: words.length > 0 ? words.join(' & ') : 'OPEN', expiryDate, changeDate };
}
