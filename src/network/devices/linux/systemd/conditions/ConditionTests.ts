import { strerror } from '@/network/core/Errno';
import { fnmatch } from '../../fs/Glob';
import { parseEnvFile } from '../../hostnamed/SystemdNames';
import { CAPABILITY_NAMES } from '../../pam/PamLinuxHost';
import { capabilityNumber } from '../CapabilityNumber';
import { firstWordOf, parseBoolean, wordsOf } from '../ConfigFiles';
import { compareVersions } from '../VersionCompare';
import { isContainerTechnology, isVmTechnology } from '../VirtualizationKinds';
import type { ConditionHost } from './ConditionHost';
import type { ConditionType, UnitCondition } from './UnitCondition';

type Verdict = boolean | 'error';
type ConditionTest = (parameter: string, host: ConditionHost) => Verdict;

const ORDERS: ReadonlyArray<readonly [string, (order: number) => boolean]> = [
  ['<=', (order) => order <= 0], ['>=', (order) => order >= 0], ['<', (order) => order < 0],
  ['>', (order) => order > 0], ['=', (order) => order === 0], ['!=', (order) => order !== 0],
];
const AT_LEAST = ORDERS[1][1];
const NSEC_PER_MSEC = 1_000_000;
const MACHINE_ID = /^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$/;
const SYSTEM_UID_MAX = 999;
const UNIFIED_CONTROLLERS: ReadonlySet<string> = new Set([
  'cpu', 'cpuset', 'io', 'memory', 'pids', 'bpf-firewall', 'bpf-devices', 'bpf-foreign', 'bpf-socket-bind',
]);
const LEGACY_CONTROLLERS: ReadonlySet<string> = new Set(['cpuacct', 'blkio', 'devices']);

function orderedBy(text: string): { holds: ((order: number) => boolean) | null; mark: string; rest: string } {
  const found = ORDERS.find(([mark]) => text.startsWith(mark));
  return found === undefined ? { holds: null, mark: '', rest: text } : { holds: found[1], mark: found[0], rest: text.slice(found[0].length) };
}

const difference = (a: number, b: number): number => (a > b ? 1 : 0) - (a < b ? 1 : 0);

function atLeast(actual: number, parameter: string): Verdict {
  const { holds, rest } = orderedBy(parameter);
  return /^\s*\+?\d+$/.test(rest) ? (holds ?? AT_LEAST)(difference(actual, Number(rest))) : 'error';
}

function namesVariable(entries: readonly string[], parameter: string): boolean {
  return entries.some((entry) => (parameter.includes('=') ? entry === parameter : entry === parameter || entry.startsWith(`${parameter}=`)));
}

function kernelVersion(parameter: string, { kernelRelease }: ConditionHost): Verdict {
  let first = true;
  for (let at = 0; ;) {
    const found = firstWordOf(parameter, at, { unquote: true });
    if (typeof found === 'string') return found === 'end' ? true : 'error';
    at = found.next;
    const { holds, rest } = orderedBy(found.word.trim());
    let version = rest.trimStart();
    if (holds !== null && version === '') {
      const next = first ? firstWordOf(parameter, at, { unquote: false }) : 'end';
      if (typeof next === 'string') return 'error';
      version = next.word;
      at = next.next;
    }
    if (!(holds === null ? fnmatch(found.word.trim(), kernelRelease) : holds(compareVersions(kernelRelease, version)))) return false;
    first = false;
  }
}

function osRelease(parameter: string, { files }: ConditionHost): Verdict {
  const text = files.read('/etc/os-release') ?? files.read('/usr/lib/os-release');
  if (text === null) return 'error';
  const fields = parseEnvFile(text);
  for (const word of wordsOf(parameter, true)) {
    const [, key, comparison] = /^([A-Za-z_][A-Za-z0-9_]*)([!<=>].*)$/s.exec(word) ?? [];
    const { holds, mark, rest } = orderedBy(comparison ?? '');
    if (holds === null || rest === '' || /^\s/.test(rest)) return 'error';
    const actual = fields.find((field) => field.startsWith(`${key}=`))?.slice(key.length + 1) ?? null;
    const matches = mark === '=' ? actual === rest : mark === '!=' ? actual !== rest : holds(actual === null ? -1 : compareVersions(actual, rest));
    if (!matches) return false;
  }
  return true;
}

function matchesUser(parameter: string, { identity }: ConditionHost): boolean {
  if (/^\d+$/.test(parameter)) return Number(parameter) === identity.uid;
  if (parameter === '@system') return identity.uid <= SYSTEM_UID_MAX;
  if (parameter === identity.name) return true;
  return !identity.isManager && identity.uidOf(parameter) === identity.uid;
}

function matchesGroup(parameter: string, { identity }: ConditionHost): boolean {
  if (/^\d+$/.test(parameter)) return identity.gids.includes(Number(parameter));
  if (identity.isManager) return parameter === 'root';
  const gid = identity.gidOf(parameter);
  return gid !== null && identity.gids.includes(gid);
}

function controlGroupController(parameter: string): boolean {
  if (parameter === 'v2') return true;
  if (parameter === 'v1') return false;
  const known = wordsOf(parameter, false).filter((name) => UNIFIED_CONTROLLERS.has(name) || LEGACY_CONTROLLERS.has(name));
  return known.every((name) => UNIFIED_CONTROLLERS.has(name));
}

function virtualization(parameter: string, { virtualization: technology }: ConditionHost): boolean {
  if (parameter === 'private-users') return false;
  const wanted = parseBoolean(parameter);
  if (wanted !== null) return wanted === (technology !== 'none');
  if (parameter === 'vm') return isVmTechnology(technology);
  if (parameter === 'container') return isContainerTechnology(technology);
  return technology !== 'none' && parameter === technology;
}

const bootedByEfi = ({ files, virtualization: technology }: ConditionHost): boolean => !isContainerTechnology(technology) && files.exists('/sys/firmware/efi');

function firmware(parameter: string, host: ConditionHost): boolean {
  if (parameter === 'device-tree') return host.files.exists('/sys/firmware/device-tree');
  if (parameter === 'uefi') return bootedByEfi(host);
  const [, compatible] = /^device-tree-compatible\(([^)]*)\)$/.exec(parameter) ?? [];
  const listed = compatible === undefined ? null : host.files.read('/sys/firmware/devicetree/base/compatible');
  return listed !== null && listed.endsWith('\0') && listed.slice(0, -1).split('\0').includes(compatible);
}

const SECURITY: Readonly<Record<string, (host: ConditionHost) => boolean>> = {
  selinux: ({ files }) => files.exists('/sys/fs/selinux/enforce'),
  smack: ({ files }) => files.exists('/sys/fs/smackfs'),
  apparmor: ({ files }) => parseBoolean(files.read('/sys/module/apparmor/parameters/enabled')?.trim() ?? '') === true,
  audit: ({ virtualization: technology }) => !isContainerTechnology(technology),
  ima: ({ files }) => files.exists('/sys/kernel/security/ima'),
  tomoyo: ({ files }) => files.exists('/sys/kernel/security/tomoyo/version'),
  'uefi-secureboot': (host) => bootedByEfi(host) && (host.files.read('/sys/firmware/efi/efivars/SecureBoot-8be4df61-93ca-11d2-aa0d-00e098032b8c') ?? '').endsWith('\x01'),
  tpm2: ({ files }) => (files.names('/sys/class/tpmrm') ?? []).length > 0,
};

function onAcPower({ files }: ConditionHost): boolean {
  const supplies = (files.names('/sys/class/power_supply') ?? []).map((name) => `/sys/class/power_supply/${name}`)
    .filter((supply) => files.read(`${supply}/type`) === 'Mains\n').map((supply) => files.read(`${supply}/online`));
  return supplies.includes('1\n') || !supplies.includes('0\n');
}

function agreesWith(actual: boolean, parameter: string): Verdict {
  const wanted = parseBoolean(parameter);
  return wanted === null ? 'error' : actual === wanted;
}

function kernelBoolean(name: string, { files }: ConditionHost): boolean | null {
  const words = wordsOf(files.read('/proc/cmdline') ?? '', true).filter((word) => word === name || word.startsWith(`${name}=`));
  const last = words.at(-1);
  return last === undefined ? null : last === name ? true : parseBoolean(last.slice(name.length + 1));
}

function needsUpdate(parameter: string, host: ConditionHost): boolean {
  const { files } = host;
  const ordered = kernelBoolean('systemd.condition-needs-update', host);
  if (ordered !== null) return ordered;
  if (files.isReadOnlyFileSystem(parameter)) return false;
  const stamp = `${parameter}/.updated`;
  const updated = files.modifiedMs(stamp);
  const usr = files.modifiedMs('/usr');
  if (updated === null || usr === null) return true;
  const seconds = (ms: number): number => Math.floor(ms / 1000);
  if (seconds(usr) !== seconds(updated)) return usr > updated;
  if (usr % 1000 === 0 || updated % 1000 > 0) return usr % 1000 > updated % 1000;
  const recorded = parseEnvFile(files.read(stamp) ?? '').find((entry) => entry.startsWith('TIMESTAMP_NSEC='))?.slice('TIMESTAMP_NSEC='.length) ?? '';
  return /^\d+$/.test(recorded) ? usr * NSEC_PER_MSEC > Number(recorded) : true;
}

const TESTS: Readonly<Record<ConditionType, ConditionTest>> = {
  PathExists: (path, { files }) => files.exists(path),
  PathExistsGlob: (pattern, { files }) => files.matchesGlob(pattern),
  PathIsDirectory: (path, { files }) => files.isDirectory(path),
  PathIsSymbolicLink: (path, { files }) => files.isSymbolicLink(path),
  PathIsMountPoint: (path, { files }) => files.exists(path) && files.isMountPoint(path),
  PathIsReadWrite: (path, { files }) => files.exists(path) && !files.isReadOnlyFileSystem(path),
  PathIsEncrypted: () => false,
  DirectoryNotEmpty: (path, { files }) => (files.names(path) ?? []).length > 0,
  FileNotEmpty: (path, { files }) => files.isRegularFile(path) && files.size(path) > 0,
  FileIsExecutable: (path, { files }) => files.isRegularFile(path) && files.isExecutable(path),
  NeedsUpdate: needsUpdate,
  FirstBoot: (parameter, host) => {
    const ordered = kernelBoolean('systemd.condition-first-boot', host);
    return ordered ?? agreesWith(host.files.exists('/run/systemd/first-boot'), parameter);
  },
  Architecture: (parameter, { architecture }) => parameter === 'native' || parameter === architecture,
  Firmware: firmware,
  Virtualization: virtualization,
  Host: (parameter, { hostname, machineId }) => (MACHINE_ID.test(parameter)
    ? parameter.replace(/-/g, '').toLowerCase() === machineId : fnmatch(parameter, hostname, { nocase: true })),
  KernelCommandLine: (parameter, { files }) => namesVariable(wordsOf(files.read('/proc/cmdline') ?? '', true), parameter),
  KernelVersion: kernelVersion,
  Security: (parameter, host) => SECURITY[parameter]?.(host) ?? false,
  Capability: (parameter) => {
    const found = capabilityNumber(parameter);
    return found === null ? 'error' : found < CAPABILITY_NAMES.length;
  },
  ACPower: (parameter, host) => agreesWith(onAcPower(host), parameter),
  User: matchesUser,
  Group: matchesGroup,
  ControlGroupController: controlGroupController,
  CPUs: (parameter, { cpus }) => atLeast(cpus, parameter),
  Memory: (parameter, { memoryBytes }) => atLeast(memoryBytes, parameter),
  Environment: (parameter, { environment }) => namesVariable(Object.entries(environment).map(([name, value]) => `${name}=${value}`), parameter),
  CPUFeature: (parameter, { cpuFlags }) => cpuFlags.includes(parameter.toLowerCase()),
  OSRelease: osRelease,
};

export type ConditionLog = (level: 'warning' | 'debug', message: string) => void;

function testOne(condition: UnitCondition, host: ConditionHost, log: ConditionLog): boolean {
  const verdict = TESTS[condition.type](condition.parameter, host);
  condition.result = verdict === 'error' ? 'error' : verdict !== condition.negate ? 'succeeded' : 'failed';
  const shown = `${condition.name}=${condition.value}`;
  if (verdict === 'error') log('warning', `Couldn't determine result for ${shown}, assuming failed: ${strerror('EINVAL')}`);
  else log('debug', `${shown} ${condition.result}.`);
  return condition.result === 'succeeded';
}

export function conditionsHold(conditions: readonly UnitCondition[], host: ConditionHost, log: ConditionLog = () => undefined): boolean {
  let triggered: boolean | null = null;
  for (const condition of conditions) {
    const holds = testOne(condition, host, log);
    if (!condition.trigger && !holds) return false;
    if (condition.trigger && triggered !== true) triggered = holds;
  }
  return triggered !== false;
}
