import type { ServiceState } from '../../os/OSService';
import { fullUnitName, unitSuffix } from './DependencyGraph';
import type { PathSettings } from './PathUnits';
import type { TimerSettings } from './TimerUnits';
import { isInactiveOrFailed } from './UnitTimestamps';

export function timerShapeRefusal({ values, onClockChange, onTimezoneChange }: TimerSettings): string | null {
  return values.length === 0 && !onClockChange && !onTimezoneChange ? 'Timer unit lacks value setting. Refusing.' : null;
}

export function pathShapeRefusal({ specs }: PathSettings): string | null {
  return specs.length === 0 ? 'Path unit lacks path setting. Refusing.' : null;
}

export function triggerRefusal(unit: string, triggered: { readonly name: string; readonly state: ServiceState | null }): string | null {
  const name = fullUnitName(triggered.name);
  if (['timer', 'path'].includes(unitSuffix(unit))) return triggered.state === null ? `Refusing to start, unit ${name} to trigger not loaded.` : null;
  if (unitSuffix(unit) !== 'socket') return null;
  if (triggered.state === null) return `Socket service ${name} not loaded, refusing.`;
  return isInactiveOrFailed(triggered.state) ? null : `Socket service ${name} already active, refusing.`;
}
