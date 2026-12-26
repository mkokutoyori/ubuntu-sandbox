import { parseBoolean, wordsOf } from './ConfigFiles';
import { formatTimespan, parseSec, USEC_PER_MSEC } from './SystemdTime';
import { PATH_SPEC_TYPES } from './PathUnits';
import { cEscaped } from './UnitText';
import { UNIT_PROPERTY_CHOICES } from './properties/UnitProperties';
import { UnitSettingReader } from './properties/UnitSettingReader';
import { ASSIGNABLE_NAMES, BOOLEAN_NAMES, TIMER_ELAPSE_NAMES, TIMESPAN_NAMES, UNIT_SECTION_NAMES } from './systemctl/AssignableNames';
import { assignProperty, isResourceControl } from './systemctl/UnitPropertyAssignment';

export type TransientType = 'service' | 'timer' | 'path' | 'socket' | 'scope';

export interface TransientSetting {
  readonly section: 'unit' | 'private';
  readonly text: string;
}

export type TransientAssignment = { readonly refusal: string } | { readonly fault: string } | TransientSetting;

const PATH_SPECS: ReadonlySet<string> = new Set(PATH_SPEC_TYPES);
const HEADER = '# This is a transient unit file, created programmatically via the systemd API. Do not edit.\n';
const PRIVATE_SECTIONS: Readonly<Record<TransientType, string>> = { service: 'Service', timer: 'Timer', path: 'Path', socket: 'Socket', scope: 'Scope' };
const ENVIRONMENT_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const CHOICES: Readonly<Record<string, readonly string[]>> = {
  Type: ['simple', 'forking', 'oneshot', 'dbus', 'notify', 'idle', 'exec'],
  Restart: ['no', 'on-success', 'on-failure', 'on-abnormal', 'on-watchdog', 'on-abort', 'always'],
  NotifyAccess: ['none', 'main', 'exec', 'all'],
};

const specifiersEscaped = (text: string): string => text.replace(/%/g, '%%');

const quotedWords = (words: readonly string[]): string => words.map((word) => `"${cEscaped(specifiersEscaped(word))}"`).join(' ');

export const unitSetting = (name: string, value: string): TransientSetting => ({ section: 'unit', text: `${name}=${specifiersEscaped(value)}` });
export const privateSetting = (name: string, value: string): TransientSetting => ({ section: 'private', text: `${name}=${specifiersEscaped(value)}` });

export function commandSetting(name: string, argv: readonly string[]): TransientSetting {
  return { section: 'private', text: `${name}=\n${name}=${quotedWords(argv)}` };
}

export function environmentSetting(assignments: readonly string[]): TransientAssignment {
  return assignments.every((assignment) => ENVIRONMENT_ASSIGNMENT.test(assignment))
    ? { section: 'private', text: `Environment=${quotedWords(assignments)}` } : { fault: 'Invalid environment block.' };
}

function pathSetting(field: string, value: string): TransientAssignment {
  if (value === '') return privateSetting('PathExists', '');
  return value.startsWith('/') ? privateSetting(field, value) : { fault: `Path in ${field} is not absolute: ${value}` };
}

export function transientSetting(type: TransientType, assignment: string): TransientAssignment {
  const equals = assignment.indexOf('=');
  const field = assignment.slice(0, Math.max(0, equals));
  const value = assignment.slice(equals + 1);
  const names = ASSIGNABLE_NAMES[type];
  const onSection = UNIT_SECTION_NAMES.has(field) || /^(Condition|Assert)[A-Z]/.test(field) ? unitSetting : privateSetting;
  if (equals < 0 || !(names.has(field) || onSection === unitSetting)) return { refusal: equals < 0 ? `Not an assignment: ${assignment}` : `Unknown assignment: ${assignment}` };
  if (PATH_SPECS.has(field)) return pathSetting(field, value);
  if (isResourceControl(field) && type !== 'timer' && type !== 'path') {
    const assigned = assignProperty('service', assignment);
    if ('refusal' in assigned) return assigned;
    const written = assigned.apply(new UnitSettingReader([], () => null));
    return 'fault' in written ? written : { section: 'private', text: written.lines.join('\n') };
  }
  if (field === 'Environment') return environmentSetting(wordsOf(value, true));
  if (BOOLEAN_NAMES.has(field)) {
    const flag = parseBoolean(value);
    return flag === null ? { refusal: `Failed to parse ${field}: ${value}` } : onSection(field, flag ? 'yes' : 'no');
  }
  if (TIMESPAN_NAMES.has(field) || TIMER_ELAPSE_NAMES.has(field)) {
    const span = parseSec(value);
    return span.ok ? onSection(field, formatTimespan(span.usec, USEC_PER_MSEC)) : { refusal: `Failed to parse ${field}=${value}: Invalid argument` };
  }
  const choices = CHOICES[field] ?? UNIT_PROPERTY_CHOICES[field]?.[1];
  return choices === undefined || choices.includes(value) ? onSection(field, value) : { fault: `Invalid ${field} setting: ${value}` };
}

export function transientUnitText(type: TransientType, settings: readonly TransientSetting[]): string {
  let text = HEADER;
  let current: TransientSetting['section'] | null = null;
  for (const setting of settings) {
    if (setting.section !== current) text += `${current === null ? '' : '\n'}[${setting.section === 'unit' ? 'Unit' : PRIVATE_SECTIONS[type]}]\n`;
    current = setting.section;
    text += `${setting.text}\n`;
  }
  return text;
}
