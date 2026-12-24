import { fnmatch } from '../fs/Glob';
import { wordsOf, parseBoolean } from './ConfigFiles';
import { compareVersionStrings } from './VersionOrder';

export interface UnitCondition {
  readonly type: string;
  readonly trigger: boolean;
  readonly negate: boolean;
  readonly parameter: string;
}

export interface ConditionHost {
  readFile(path: string): string | null;
  exists(path: string): boolean;
  globExists(pattern: string): boolean;
  kindOf(path: string, followsLink: boolean): string | null;
  sizeOf(path: string): number;
  modeOf(path: string): number;
  modifiedAt(path: string): number;
  isDirectoryEmpty(path: string): boolean;
  isMountPoint(path: string): boolean;
  isReadOnly(path: string): boolean;
  hostName(): string;
  machineId(): string;
  kernelRelease(): string;
  virtualization(): { readonly name: string; readonly kind: 'vm' | 'container' | 'none' };
  environment(): ReadonlyMap<string, string>;
}

type Verdict = boolean | null;
type ConditionTest = (parameter: string, host: ConditionHost) => Verdict;

export interface FailedCondition {
  readonly atUsec: number;
  readonly unmet: readonly UnitCondition[];
}

const PATH_TYPES = new Set([
  'PathExists', 'PathExistsGlob', 'PathIsDirectory', 'PathIsSymbolicLink', 'PathIsMountPoint', 'PathIsReadWrite', 'PathIsEncrypted',
  'DirectoryNotEmpty', 'FileNotEmpty', 'FileIsExecutable', 'NeedsUpdate',
]);

const ORDERS: ReadonlyArray<readonly [prefix: string, accepts: (order: number) => boolean]> = [
  ['<=', (order) => order <= 0], ['>=', (order) => order >= 0], ['<', (order) => order < 0], ['>', (order) => order > 0],
  ['=', (order) => order === 0], ['!=', (order) => order !== 0],
];

const CAPABILITIES = [
  'cap_chown', 'cap_dac_override', 'cap_dac_read_search', 'cap_fowner', 'cap_fsetid', 'cap_kill', 'cap_setgid', 'cap_setuid', 'cap_setpcap',
  'cap_linux_immutable', 'cap_net_bind_service', 'cap_net_broadcast', 'cap_net_admin', 'cap_net_raw', 'cap_ipc_lock', 'cap_ipc_owner', 'cap_sys_module',
  'cap_sys_rawio', 'cap_sys_chroot', 'cap_sys_ptrace', 'cap_sys_pacct', 'cap_sys_admin', 'cap_sys_boot', 'cap_sys_nice', 'cap_sys_resource',
  'cap_sys_time', 'cap_sys_tty_config', 'cap_mknod', 'cap_lease', 'cap_audit_write', 'cap_audit_control', 'cap_setfcap', 'cap_mac_override',
  'cap_mac_admin', 'cap_syslog', 'cap_wake_alarm', 'cap_block_suspend', 'cap_audit_read', 'cap_perfmon', 'cap_bpf', 'cap_checkpoint_restore',
];

const SECURITY_MODULES: Readonly<Record<string, boolean>> = {
  apparmor: true, audit: true, ima: false, selinux: false, smack: false, tomoyo: false, 'uefi-secureboot': false, tpm2: false,
};

const CONTROLLERS = new Set(['cpu', 'cpuacct', 'cpuset', 'io', 'blkio', 'memory', 'devices', 'pids']);
const ACTUAL_ARCHITECTURE = 'x86-64';

function orderOf(text: string): { accepts: (order: number) => boolean; operand: string } | null {
  const found = ORDERS.find(([prefix]) => text.startsWith(prefix));
  return found === undefined ? null : { accepts: found[1], operand: text.slice(found[0].length).trim() };
}

function numericTest(parameter: string, actual: number): Verdict {
  const order = orderOf(parameter) ?? { accepts: (difference: number) => difference >= 0, operand: parameter.trim() };
  return /^\d+$/.test(order.operand) ? order.accepts(actual - Number(order.operand)) : null;
}

function kernelVersion(parameter: string, host: ConditionHost): Verdict {
  const words = wordsOf(parameter, true);
  for (let index = 0; index < words.length; index++) {
    const order = orderOf(words[index]);
    if (order === null) {
      if (!fnmatch(words[index], host.kernelRelease())) return false;
      continue;
    }
    if (order.operand === '' && index > 0) return null;
    const operand = order.operand === '' ? words[++index] : order.operand;
    if (operand === undefined) return null;
    if (!order.accepts(compareVersionStrings(host.kernelRelease(), operand))) return false;
  }
  return true;
}

function osRelease(parameter: string, host: ConditionHost): Verdict {
  const fields = new Map((host.readFile('/etc/os-release') ?? '').split('\n').filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).replace(/^"(.*)"$/, '$1')]));
  for (const word of wordsOf(parameter, true)) {
    const key = /^[A-Za-z_][A-Za-z0-9_]*/.exec(word)?.[0];
    const order = key === undefined ? null : orderOf(word.slice(key.length));
    if (key === undefined || order === null || order.operand === '') return null;
    const actual = fields.get(key) ?? '';
    const comparator = word.slice(key.length);
    const difference = comparator.startsWith('=') || comparator.startsWith('!=') ? Number(actual !== order.operand) : compareVersionStrings(actual, order.operand);
    if (!order.accepts(difference)) return false;
  }
  return true;
}

function kernelCommandLine(parameter: string, host: ConditionHost): Verdict {
  const words = wordsOf(host.readFile('/proc/cmdline') ?? '', true);
  return words.some((word) => word === parameter || (!parameter.includes('=') && word.startsWith(`${parameter}=`)));
}

function virtualization(parameter: string, host: ConditionHost): Verdict {
  if (parameter === 'private-users') return false;
  const { name, kind } = host.virtualization();
  const wanted = parseBoolean(parameter);
  if (wanted !== null) return wanted === (kind !== 'none');
  if (parameter === 'vm' || parameter === 'container') return parameter === kind;
  return kind !== 'none' && parameter === name;
}

function capability(parameter: string, host: ConditionHost): Verdict {
  const bit = CAPABILITIES.indexOf(parameter.toLowerCase());
  if (bit < 0) return null;
  const bounding = /^CapBnd:\s*([0-9a-f]+)/m.exec(host.readFile('/proc/1/status') ?? host.readFile('/proc/self/status') ?? '');
  return bounding === null ? true : ((BigInt(`0x${bounding[1]}`) >> BigInt(bit)) & 1n) === 1n;
}

function needsUpdate(parameter: string, host: ConditionHost): Verdict {
  if (host.isReadOnly(parameter)) return false;
  const stamp = `${parameter.replace(/\/$/, '')}/.updated`;
  return !host.exists(stamp) || host.modifiedAt('/usr') > host.modifiedAt(stamp);
}

function environmentHas(parameter: string, host: ConditionHost): Verdict {
  return [...host.environment()].some(([name, value]) => (parameter.includes('=') ? `${name}=${value}` === parameter : name === parameter));
}

const TESTS: Readonly<Record<string, ConditionTest>> = {
  PathExists: (path, host) => host.exists(path),
  PathExistsGlob: (pattern, host) => host.globExists(pattern),
  PathIsDirectory: (path, host) => host.kindOf(path, true) === 'directory',
  PathIsSymbolicLink: (path, host) => host.kindOf(path, false) === 'symlink',
  PathIsMountPoint: (path, host) => host.isMountPoint(path),
  PathIsReadWrite: (path, host) => !host.isReadOnly(path),
  PathIsEncrypted: () => false,
  DirectoryNotEmpty: (path, host) => host.exists(path) && !host.isDirectoryEmpty(path),
  FileNotEmpty: (path, host) => host.kindOf(path, true) === 'file' && host.sizeOf(path) > 0,
  FileIsExecutable: (path, host) => host.kindOf(path, true) === 'file' && (host.modeOf(path) & 0o111) !== 0,
  KernelCommandLine: kernelCommandLine,
  KernelVersion: kernelVersion,
  Virtualization: virtualization,
  Security: (name) => SECURITY_MODULES[name] ?? false,
  Capability: capability,
  Host: (name, host) => (/^[0-9a-fA-F-]{32,36}$/.test(name) ? name.replace(/-/g, '').toLowerCase() === host.machineId() : fnmatch(name, host.hostName(), { nocase: true })),
  ACPower: (wanted) => parseBoolean(wanted),
  Architecture: (name) => name === 'native' || name === ACTUAL_ARCHITECTURE,
  Firmware: () => false,
  NeedsUpdate: needsUpdate,
  FirstBoot: (wanted, host) => { const value = parseBoolean(wanted); return value === null ? null : value === host.exists('/run/systemd/first-boot'); },
  User: (name) => name === 'root' || name === '0' || name === '@system',
  Group: (name) => name === 'root' || name === '0',
  ControlGroupController: (names) => (names === 'v2' ? true : names === 'v1' ? false : wordsOf(names, false).every((name) => CONTROLLERS.has(name))),
  CPUs: (parameter, host) => numericTest(parameter, ((host.readFile('/proc/cpuinfo') ?? '').match(/^processor\s*:/gm) ?? ['']).length),
  Memory: (parameter, host) => numericTest(parameter, Number(/^MemTotal:\s*(\d+)/m.exec(host.readFile('/proc/meminfo') ?? '')?.[1] ?? 0) * 1024),
  Environment: environmentHas,
  CPUFeature: (name, host) => (/^flags\s*:(.*)$/m.exec(host.readFile('/proc/cpuinfo') ?? '')?.[1] ?? '').split(/\s+/).includes(name.toLowerCase()),
  OSRelease: osRelease,
};

export function assignCondition(list: readonly UnitCondition[], type: string, value: string): UnitCondition[] {
  if (value === '') return [];
  if (!(type in TESTS)) return [...list];
  let rest = value;
  const trigger = rest.startsWith('|');
  if (trigger) rest = rest.slice(1).trimStart();
  const negate = rest.startsWith('!');
  if (negate) rest = rest.slice(1).trimStart();
  if (PATH_TYPES.has(type) && !rest.startsWith('/')) return [...list];
  return [{ type, trigger, negate, parameter: rest }, ...list];
}

export function conditionText(prefix: 'Condition' | 'Assert', { type, trigger, negate, parameter }: UnitCondition): string {
  return `${prefix}${type}=${trigger ? '|' : ''}${negate ? '!' : ''}${parameter}`;
}

export function unmetConditions(list: readonly UnitCondition[], host: ConditionHost): UnitCondition[] {
  const unmet: UnitCondition[] = [];
  let triggered: boolean | null = null;
  for (const condition of list) {
    const verdict = TESTS[condition.type](condition.parameter, host);
    const met = verdict !== null && verdict !== condition.negate;
    if (!met) unmet.push(condition);
    if (!condition.trigger && !met) return unmet;
    if (condition.trigger && triggered !== true) triggered = met;
  }
  return triggered === false ? unmet : [];
}
