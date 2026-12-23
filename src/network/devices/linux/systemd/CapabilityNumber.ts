import { CAPABILITY_NAMES } from '../pam/PamLinuxHost';
import { safeAtoi } from './SafeNumbers';

const CAPABILITY_BITS = 64;

export function capabilityNumber(name: string): number | null {
  const parsed = safeAtoi(name);
  const found = typeof parsed === 'number' ? parsed : CAPABILITY_NAMES.indexOf(name.toLowerCase());
  return found >= 0 && found < CAPABILITY_BITS ? found : null;
}
