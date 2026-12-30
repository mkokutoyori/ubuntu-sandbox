import { DAY_RESOURCES, profileLimitNumber } from '../security/ProfileLimitValidator';

const DISPLAYED_DAY_FRACTION = 10000;

export function displayedLimit(resource: string, limit: string): string {
  const days = DAY_RESOURCES.has(resource) ? profileLimitNumber(limit) : NaN;
  return Number.isFinite(days) ? String(Math.trunc(days * DISPLAYED_DAY_FRACTION) / DISPLAYED_DAY_FRACTION).replace(/^0\./, '.') : limit;
}
