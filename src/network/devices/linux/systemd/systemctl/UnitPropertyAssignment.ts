import { IPAddress, IPv6Address } from '@/network/core/types';
import { strerror } from '@/network/core/Errno';
import { parseBoolean } from '../ConfigFiles';
import { parseSize } from '../ParseSize';
import { parsePermyriad, parsePermyriadUnbounded } from '../PercentScale';
import { formatTimespan, parseSec } from '../SystemdTime';
import type { UnitSettingReader } from '../properties/UnitSettingReader';
import { ASSIGNABLE_NAMES } from './AssignableNames';

export interface PropertyDropIn {
  readonly name: string;
  readonly section: string;
  readonly lines: readonly string[];
}

export type AssignedProperty = { readonly refusal: string } | { readonly apply: (settings: UnitSettingReader) => PropertyDropIn | { readonly fault: string } };

type Assigner = (field: string, value: string) => AssignedProperty;
type AssignableType = keyof typeof ASSIGNABLE_NAMES;

const refuse = (refusal: string): AssignedProperty => ({ refusal });
const faulty = (fault: string): AssignedProperty => ({ apply: () => ({ fault }) });
const outOfRange = (name: string): AssignedProperty => faulty(`Value specified in ${name} is out of range`);
const written = (field: string, value: string, name = field): AssignedProperty => ({ apply: () => ({ name, section: '', lines: [`${field}=${value}`] }) });
const unparsable = (field: string, value: string, error: 'EINVAL' | 'ERANGE'): AssignedProperty => refuse(`Failed to parse ${field}=${value}: ${strerror(error)}`);

const flag: Assigner = (field, value) => {
  const parsed = parseBoolean(value);
  return parsed === null ? refuse(`Failed to parse ${field}: ${value}`) : written(field, parsed ? 'yes' : 'no');
};

const weight = (minimum: number, maximum: number): Assigner => (field, value) => {
  if (value === '') return written(field, '');
  if (!/^\d+$/.test(value)) return unparsable(field, value, 'EINVAL');
  return Number(value) < minimum || Number(value) > maximum ? unparsable(field, value, 'ERANGE') : written(field, String(Number(value)));
};

const percentText = (permyriad: number): string => `${Math.floor(permyriad / 100)}.${String(permyriad % 100).padStart(2, '0')}%`;

const size = (minimum: number, whenEmpty: string): Assigner => (field, value) => {
  if (value === 'infinity' || value === '') return written(field, value === '' ? whenEmpty : value);
  const share = parsePermyriad(value);
  if (typeof share === 'number') return share < minimum ? outOfRange(`${field}Scale`) : written(field, percentText(share), `${field}Scale`);
  const bytes = parseSize(value, 1024);
  if (bytes === null) return unparsable(field, value, 'EINVAL');
  return bytes < minimum ? outOfRange(field) : written(field, String(bytes));
};

const tasksMax: Assigner = (field, value) => {
  if (value === 'infinity' || value === '') return written(field, 'infinity');
  const share = parsePermyriad(value);
  if (typeof share === 'number') {
    if (share < 1 || share >= 10_000) return outOfRange(`${field}Scale`);
    const percent = Math.ceil(share / 100);
    return written(field, `${Math.floor(percent / 10)}.${percent % 10}%`, `${field}Scale`);
  }
  if (!/^\d+$/.test(value)) return unparsable(field, value, 'EINVAL');
  return Number(value) < 1 ? outOfRange(field) : written(field, String(Number(value)));
};

const cpuQuota: Assigner = (field, value) => {
  if (value === '') return written(field, '');
  const share = parsePermyriadUnbounded(value);
  if (typeof share === 'string') return refuse(`CPU quota '${value}' invalid.`);
  return share === 0 ? refuse('CPU quota too small.') : written(field, `${Math.round(share / 100)}%`);
};

const cpuQuotaPeriod: Assigner = (field, value) => {
  if (value === '') return written(field, '');
  const span = parseSec(value);
  if (!span.ok) return refuse(`CPU quota period '${value}' invalid.`);
  return written(field, span.usec === Infinity ? '' : formatTimespan(span.usec, 1));
};

const processorSet: Assigner = (field, value) => (
  /^[\d\s,-]*$/.test(value) ? written(field, value.split(/[\s,]+/).filter(Boolean).join(' ')) : refuse(`Failed to parse ${field} value: ${value}`));

const choice = (...choices: string[]): Assigner => (field, value) => (choices.includes(value) ? written(field, value) : faulty(strerror('EINVAL')));

const replaceEntry = (field: string, path: string, amount: string): AssignedProperty => ({
  apply: (settings) => {
    const kept = settings.lines(field).map((line) => line.split(/\s+/)).filter(([known]) => known !== path).map(([known, ...rest]) => `${field}=${[known, ...rest].join(' ')}`);
    return { name: field, section: '', lines: [`${field}=`, `${field}=${path} ${amount}`, ...kept] };
  },
});

const perDevice = (parse: (amount: string) => string | null, unreadable: (amount: string) => string): Assigner => (field, value) => {
  if (value === '') return written(field, '');
  const space = value.indexOf(' ');
  if (space < 0) return refuse(`Failed to parse ${field} value ${value}.`);
  const amount = parse(value.slice(space + 1));
  return amount === null ? refuse(unreadable(value.slice(space + 1))) : replaceEntry(field, value.slice(0, space), amount);
};

const deviceRate = perDevice(
  (amount) => (amount === 'infinity' ? amount : parseSize(amount, 1000)?.toString() ?? null), (amount) => `Failed to parse byte value ${amount}: ${strerror('EINVAL')}`);
const deviceWeight = (field: string, value: string): AssignedProperty => (
  perDevice((amount) => (/^\d+$/.test(amount) ? amount : null), (amount) => `Failed to parse ${field} value ${amount}: ${strerror('EINVAL')}`)(field, value));
const deviceLatency = (field: string, value: string): AssignedProperty => perDevice((amount) => {
  const span = parseSec(amount);
  return span.ok ? formatTimespan(span.usec, 1) : null;
}, (amount) => `Failed to parse ${field} value ${amount}: ${strerror('EINVAL')}`)(field, value);

const deviceAccess: Assigner = (field, value) => {
  if (value === '') return written(field, '');
  const [path, access = ''] = value.split(/ (.*)/s);
  if (!/^(\/dev\/|\/run\/systemd\/inaccessible\/|char-|block-)/.test(path)) return faulty('DeviceAllow= requires device node or pattern');
  if (!/^[rwm]*$/.test(access)) return faulty('DeviceAllow= requires combination of rwm flags');
  return replaceEntry(field, path, access === '' ? 'rwm' : [...'rwm'].filter((letter) => access.includes(letter)).join(''));
};

const ADDRESS_SHORTCUTS: Readonly<Record<string, readonly string[]>> = {
  any: ['0.0.0.0/0', '::/0'], localhost: ['127.0.0.0/8', '::1/128'], 'link-local': ['169.254.0.0/16', 'fe80::/64'], multicast: ['224.0.0.0/4', 'ff00::/8'],
};

function addressPrefix(text: string): string | null {
  const [address, length, ...rest] = text.split('/');
  const ipv4 = IPAddress.tryParse(address);
  const known = ipv4 ?? IPv6Address.tryParse(address);
  const widest = ipv4 === null ? 128 : 32;
  if (known === null || rest.length > 0 || (length !== undefined && (!/^\d+$/.test(length) || Number(length) > widest))) return null;
  return `${known.toString()}/${length ?? widest}`;
}

const addressList: Assigner = (field, value) => {
  if (value === '') return written(field, '');
  const prefixes: string[] = [];
  for (const word of ADDRESS_SHORTCUTS[value] ?? value.split(/\s+/)) {
    const prefix = addressPrefix(word);
    if (prefix === null) return refuse(`Failed to parse IP address prefix: ${word}`);
    prefixes.push(prefix);
  }
  return { apply: (settings) => ({ name: field, section: '', lines: [`${field}=`, ...new Set([...settings.words(field), ...prefixes])].map((line, index) => (index === 0 ? line : `${field}=${line}`)) }) };
};

const appended: Assigner = (field, value) => (value === '' ? written(field, '') : {
  apply: (settings) => ({ name: field, section: '', lines: [`${field}=`, ...[...settings.lines(field), value].map((line) => `${field}=${line}`)] }),
});

const assignEach = (assigner: Assigner, ...names: string[]): Array<[string, Assigner]> => names.map((name) => [name, assigner]);

const RESOURCE_CONTROL: Readonly<Record<string, Assigner>> = Object.fromEntries([
  ...assignEach(flag, 'CPUAccounting', 'MemoryAccounting', 'IOAccounting', 'BlockIOAccounting', 'TasksAccounting', 'IPAccounting'),
  ...assignEach(weight(1, 10_000), 'CPUWeight', 'StartupCPUWeight', 'IOWeight', 'StartupIOWeight'),
  ...assignEach(weight(2, 262_144), 'CPUShares', 'StartupCPUShares'),
  ...assignEach(weight(10, 1000), 'BlockIOWeight', 'StartupBlockIOWeight'),
  ...assignEach(size(0, '0'), 'MemoryMin', 'MemoryLow', 'DefaultMemoryMin', 'DefaultMemoryLow'),
  ...assignEach(size(1, 'infinity'), 'MemoryHigh', 'MemoryMax', 'MemoryLimit'),
  ...assignEach(size(0, 'infinity'), 'MemorySwapMax'),
  ...assignEach(processorSet, 'AllowedCPUs', 'AllowedMemoryNodes'),
  ...assignEach(deviceRate, 'IOReadBandwidthMax', 'IOWriteBandwidthMax', 'IOReadIOPSMax', 'IOWriteIOPSMax', 'BlockIOReadBandwidth', 'BlockIOWriteBandwidth'),
  ...assignEach(deviceWeight, 'IODeviceWeight', 'BlockIODeviceWeight'),
  ...assignEach(addressList, 'IPAddressAllow', 'IPAddressDeny'),
  ...assignEach(appended, 'IPIngressFilterPath', 'IPEgressFilterPath', 'BPFProgram', 'SocketBindAllow', 'SocketBindDeny', 'DisableControllers'),
  ...assignEach(choice('auto', 'closed', 'strict'), 'DevicePolicy'),
  ...assignEach(choice('auto', 'kill'), 'ManagedOOMSwap', 'ManagedOOMMemoryPressure'),
  ...assignEach(choice('none', 'avoid', 'omit'), 'ManagedOOMPreference'),
  ['TasksMax', tasksMax], ['CPUQuota', cpuQuota], ['CPUQuotaPeriodSec', cpuQuotaPeriod], ['DeviceAllow', deviceAccess], ['IODeviceLatencyTargetSec', deviceLatency],
]);

export const isResourceControl = (field: string): boolean => RESOURCE_CONTROL[field] !== undefined;

function busNameOf(field: string): string {
  if (/^Condition[A-Z]/.test(field)) return 'Conditions';
  if (/^Assert[A-Z]/.test(field)) return 'Asserts';
  return field.replace(/Sec$/, 'USec');
}

export function assignProperty(type: AssignableType, assignment: string): AssignedProperty {
  const equals = assignment.indexOf('=');
  if (equals < 0) return refuse(`Not an assignment: ${assignment}`);
  const field = assignment.slice(0, equals);
  const value = assignment.slice(equals + 1);
  if (field === 'Description') return { apply: () => ({ name: field, section: 'Unit', lines: [`Description=${value.replace(/%/g, '%%')}`] }) };
  const assigner = type === 'timer' ? undefined : RESOURCE_CONTROL[field];
  if (assigner !== undefined) return assigner(field, value);
  const known = ASSIGNABLE_NAMES[type].has(field) || /^(Condition|Assert)[A-Z]/.test(field);
  return known ? faulty(`Cannot set property ${busNameOf(field)}, or unknown property.`) : refuse(`Unknown assignment: ${assignment}`);
}
