import { parseCalendar } from './CalendarSpec';
import { parseSec, USEC_PER_SEC } from './SystemdTime';

export type MonotonicTimerBase = 'active' | 'boot' | 'startup' | 'unit-active' | 'unit-inactive';

export type TimerValue =
  | { readonly base: 'calendar'; readonly expression: string }
  | { readonly base: MonotonicTimerBase; readonly usec: number };

export interface TimerSettings {
  values: TimerValue[];
  persistent: boolean;
  randomizedDelayUsec: number;
  fixedRandomDelay: boolean;
  accuracyUsec: number;
  remainAfterElapse: boolean;
  onClockChange: boolean;
  onTimezoneChange: boolean;
}

const MONOTONIC_BASES: Readonly<Record<string, MonotonicTimerBase>> = {
  OnActiveSec: 'active',
  OnBootSec: 'boot',
  OnStartupSec: 'startup',
  OnUnitActiveSec: 'unit-active',
  OnUnitInactiveSec: 'unit-inactive',
};

const DEFAULT_ACCURACY_USEC = 60 * USEC_PER_SEC;
const TRUE_WORDS = /^(1|yes|y|true|t|on)$/i;
const FALSE_WORDS = /^(0|no|n|false|f|off)$/i;

export function defaultTimerSettings(): TimerSettings {
  return {
    values: [], persistent: false, randomizedDelayUsec: 0, fixedRandomDelay: false, accuracyUsec: DEFAULT_ACCURACY_USEC,
    remainAfterElapse: true, onClockChange: false, onTimezoneChange: false,
  };
}

function booleanOr(current: boolean, value: string): boolean {
  if (TRUE_WORDS.test(value)) return true;
  return FALSE_WORDS.test(value) ? false : current;
}

function spanOr(current: number, value: string): number {
  const parsed = parseSec(value);
  return parsed.ok ? parsed.usec : current;
}

function addValue(settings: TimerSettings, key: string, value: string): void {
  if (value === '') {
    settings.values = [];
    return;
  }
  if (key === 'OnCalendar') {
    if (parseCalendar(value) !== null) settings.values.push({ base: 'calendar', expression: value });
    return;
  }
  const span = parseSec(value);
  if (span.ok) settings.values.push({ base: MONOTONIC_BASES[key], usec: span.usec });
}

export function assignTimerSetting(settings: TimerSettings, key: string, value: string): void {
  if (key === 'OnCalendar' || key in MONOTONIC_BASES) addValue(settings, key, value);
  else if (key === 'Persistent') settings.persistent = booleanOr(settings.persistent, value);
  else if (key === 'FixedRandomDelay') settings.fixedRandomDelay = booleanOr(settings.fixedRandomDelay, value);
  else if (key === 'RemainAfterElapse') settings.remainAfterElapse = booleanOr(settings.remainAfterElapse, value);
  else if (key === 'OnClockChange') settings.onClockChange = booleanOr(settings.onClockChange, value);
  else if (key === 'OnTimezoneChange') settings.onTimezoneChange = booleanOr(settings.onTimezoneChange, value);
  else if (key === 'RandomizedDelaySec') settings.randomizedDelayUsec = spanOr(settings.randomizedDelayUsec, value);
  else if (key === 'AccuracySec') settings.accuracyUsec = spanOr(settings.accuracyUsec, value);
}

export function timerHasTrigger(settings: TimerSettings): boolean {
  return settings.values.length > 0 || settings.onClockChange || settings.onTimezoneChange;
}
