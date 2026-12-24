import type { ServiceState } from '../../os/OSService';
import { fullUnitName, unitSuffix } from './DependencyGraph';
import type { TimerSettings } from './TimerUnits';
import { isInactiveOrFailed } from './UnitTimestamps';

export function timerShapeRefusal({ values, onClockChange, onTimezoneChange }: TimerSettings): string | null {
  return values.length === 0 && !onClockChange && !onTimezoneChange ? 'Timer unit lacks value setting. Refusing.' : null;
}

export function triggerRefusal(unit: string, triggered: { readonly name: string; readonly state: ServiceState | null }): string | null {
  const name = fullUnitName(triggered.name);
  if (unitSuffix(unit) === 'timer') return triggered.state === null ? `Refusing to start, unit ${name} to trigger not loaded.` : null;
  if (unitSuffix(unit) !== 'socket') return null;
  if (triggered.state === null) return `Socket service ${name} not loaded, refusing.`;
  return isInactiveOrFailed(triggered.state) ? null : `Socket service ${name} already active, refusing.`;
}
