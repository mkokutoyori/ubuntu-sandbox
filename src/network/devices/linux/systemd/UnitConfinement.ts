import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import type { LinuxService } from '../service/LinuxService';
import type { DirectoryCover } from '../VirtualFileSystem';
import { MountEntry, type MountTable } from '../MountTable';
import { parseBoolean } from './ConfigFiles';
import { sandboxOf, type UnitSandbox } from './UnitSandbox';

type Access = 'ro' | 'rw';

interface PathAccess {
  readonly path: string;
  readonly access: Access;
  readonly optional: boolean;
}

interface HiddenPath {
  readonly path: string;
  readonly permissions: number;
  readonly optional: boolean;
}

export interface OwnedDirectory {
  readonly path: string;
  readonly permissions: number;
}

export interface UnitConfinement {
  readonly unit: string;
  readonly accesses: readonly PathAccess[];
  readonly hidden: readonly HiddenPath[];
  readonly privateTmp: boolean;
  readonly privateNetwork: boolean;
  readonly noNewPrivileges: boolean;
  mayReach(address: string): boolean;
}

const SYSTEM_READ_ONLY = ['/usr', '/boot', '/efi', '/lib', '/lib64', '/bin', '/sbin'];
const HOMES = ['/home', '/run/user', '/root'];
const KERNEL_TUNABLES = [
  '/proc/acpi', '/proc/apm', '/proc/asound', '/proc/bus', '/proc/fs', '/proc/irq', '/proc/latency_stats', '/proc/mttr', '/proc/scsi', '/proc/sys',
  '/proc/sysrq-trigger', '/proc/timer_stats', '/sys',
];
const KERNEL_MODULES = ['/lib/modules', '/usr/lib/modules'];
const KERNEL_LOGS = ['/proc/kmsg', '/dev/kmsg'];
const PRIVATE_NOTHING = 0o000;

const EXEC_DIRECTORIES: Readonly<Record<string, { readonly root: string; readonly mode: string; readonly variable: string }>> = {
  RuntimeDirectory: { root: '/run', mode: 'RuntimeDirectoryMode', variable: 'RUNTIME_DIRECTORY' },
  StateDirectory: { root: '/var/lib', mode: 'StateDirectoryMode', variable: 'STATE_DIRECTORY' },
  CacheDirectory: { root: '/var/cache', mode: 'CacheDirectoryMode', variable: 'CACHE_DIRECTORY' },
  LogsDirectory: { root: '/var/log', mode: 'LogsDirectoryMode', variable: 'LOGS_DIRECTORY' },
  ConfigurationDirectory: { root: '/etc', mode: 'ConfigurationDirectoryMode', variable: 'CONFIGURATION_DIRECTORY' },
};

const namesOf = (u: LinuxService, setting: string): readonly string[] => (u.settings?.directives[setting] ?? [])
  .flatMap((value) => value.split(/\s+/)).filter((word) => word !== '').map((word) => word.split(':')[0]);

export function ownedDirectoriesOf(u: LinuxService): readonly OwnedDirectory[] {
  return Object.entries(EXEC_DIRECTORIES).flatMap(([setting, { root, mode }]) => {
    const written = u.settings?.directives[mode];
    const permissions = written === undefined ? 0o755 : parseInt(written[written.length - 1], 8);
    return namesOf(u, setting).map((name) => ({ path: `${root}/${name}`, permissions }));
  });
}

export function runtimeDirectoriesToRemove(u: LinuxService): readonly string[] {
  if (parseBoolean(u.settings?.directives.RuntimeDirectoryPreserve?.at(-1) ?? 'no') === true) return [];
  return ownedDirectoriesOf(u).map(({ path }) => path).filter((path) => path.startsWith(`${EXEC_DIRECTORIES.RuntimeDirectory.root}/`));
}

export function directoryEnvironmentOf(u: LinuxService): Record<string, string> {
  return Object.fromEntries(Object.entries(EXEC_DIRECTORIES).filter(([setting]) => namesOf(u, setting).length > 0)
    .map(([setting, { root, variable }]) => [variable, namesOf(u, setting).map((name) => `${root}/${name}`).join(':')]));
}

const optionalPaths = (paths: readonly string[], access: Access): PathAccess[] => paths.map((path) => ({ path, access, optional: true }));

function systemAccesses(sandbox: UnitSandbox): PathAccess[] {
  switch (sandbox.protectSystem) {
    case 'no': return [];
    case 'yes': return optionalPaths(SYSTEM_READ_ONLY, 'ro');
    case 'full': return optionalPaths([...SYSTEM_READ_ONLY, '/etc'], 'ro');
    case 'strict': return [...optionalPaths(['/'], 'ro'), ...optionalPaths(['/proc', '/sys', '/dev', ...HOMES], 'rw')];
  }
}

const written = (word: string): { path: string; optional: boolean } => (
  { path: word.replace(/^-?\+?/, ''), optional: word.startsWith('-') });

function hiddenHomes(sandbox: UnitSandbox): HiddenPath[] {
  if (sandbox.protectHome === 'yes') return HOMES.map((path) => ({ path, permissions: PRIVATE_NOTHING, optional: true }));
  if (sandbox.protectHome === 'tmpfs') return HOMES.map((path) => ({ path, permissions: path === '/root' ? 0o700 : 0o755, optional: true }));
  return [];
}

interface AddressRange {
  holds(address: string): boolean;
}

const NAMED_RANGES: Readonly<Record<string, readonly string[]>> = {
  any: ['0.0.0.0/0', '::/0'], localhost: ['127.0.0.0/8', '::1/128'], 'link-local': ['169.254.0.0/16', 'fe80::/64'],
  multicast: ['224.0.0.0/4', 'ff00::/8'],
};

function rangeOf(text: string): AddressRange {
  const [address, prefix] = text.split('/');
  if (address.includes(':')) {
    const network = new IPv6Address(address);
    const bits = prefix === undefined ? 128 : Number(prefix);
    return { holds: (candidate) => candidate.includes(':') && new IPv6Address(candidate).isInSameSubnet(network, bits) };
  }
  const network = new IPAddress(address);
  const mask = SubnetMask.fromCIDR(prefix === undefined ? 32 : Number(prefix));
  return { holds: (candidate) => !candidate.includes(':') && new IPAddress(candidate).networkAddress(mask).equals(network.networkAddress(mask)) };
}

function rangesOf(words: readonly string[]): AddressRange[] {
  return words.flatMap((word) => NAMED_RANGES[word] ?? [word]).map(rangeOf);
}

export function confinementOf(u: LinuxService, unit: string): UnitConfinement {
  const sandbox = sandboxOf(u);
  const allowed = rangesOf(sandbox.words('IPAddressAllow'));
  const denied = rangesOf(sandbox.words('IPAddressDeny'));
  return {
    unit,
    accesses: [
      ...systemAccesses(sandbox),
      ...(sandbox.protectHome === 'read-only' ? optionalPaths(HOMES, 'ro') : []),
      ...(sandbox.enabled('ProtectKernelTunables') ? optionalPaths(KERNEL_TUNABLES, 'ro') : []),
      ...(sandbox.enabled('ProtectControlGroups') ? optionalPaths(['/sys/fs/cgroup'], 'ro') : []),
      ...ownedDirectoriesOf(u).map(({ path }) => ({ path, access: 'rw' as const, optional: true })),
      ...sandbox.words('ReadOnlyPaths').map((word) => ({ ...written(word), access: 'ro' as const })),
      ...sandbox.words('ReadWritePaths').map((word) => ({ ...written(word), access: 'rw' as const })),
    ],
    hidden: [
      ...hiddenHomes(sandbox),
      ...(sandbox.enabled('ProtectKernelModules') ? KERNEL_MODULES : []).map((path) => ({ path, permissions: PRIVATE_NOTHING, optional: true })),
      ...(sandbox.enabled('ProtectKernelLogs') ? KERNEL_LOGS : []).map((path) => ({ path, permissions: PRIVATE_NOTHING, optional: true })),
      ...sandbox.words('InaccessiblePaths').map((word) => ({ ...written(word), permissions: PRIVATE_NOTHING })),
    ],
    privateTmp: sandbox.enabled('PrivateTmp'),
    privateNetwork: sandbox.enabled('PrivateNetwork'),
    noNewPrivileges: sandbox.enabled('NoNewPrivileges'),
    mayReach: (address) => allowed.some((range) => range.holds(address)) || !denied.some((range) => range.holds(address)),
  };
}

export function missingPathOf(confinement: UnitConfinement, exists: (path: string) => boolean): string | null {
  return [...confinement.accesses, ...confinement.hidden].find(({ path, optional }) => !optional && !exists(path))?.path ?? null;
}

const covers = (directory: string, path: string): boolean => directory === '/' || path === directory || path.startsWith(`${directory}/`);

export function confinedMountTable(host: MountTable, confinement: UnitConfinement, exists: (path: string) => boolean, tmp: readonly string[]): MountTable {
  const accesses: PathAccess[] = [...confinement.accesses, ...tmp.map((path) => ({ path, access: 'rw' as const, optional: true })),
    ...confinement.hidden.map(({ path }) => ({ path, access: 'ro' as const, optional: true }))].filter(({ path }) => exists(path));
  const table = host.copy();
  for (const { path } of accesses) {
    const behind = host.resolve(path);
    if (table.has(path) || behind === undefined) continue;
    table.stack(new MountEntry({ source: behind.source, target: path, fstype: behind.fstype, options: behind.options, bindOrigin: path }));
  }
  for (const mounted of table.list()) {
    const nearest = accesses.filter(({ path }) => covers(path, mounted.target)).sort((a, b) => b.path.length - a.path.length);
    const access = nearest.filter(({ path }) => path.length === nearest[0].path.length).pop()?.access;
    if (access === 'ro') mounted.setReadOnly(true);
  }
  return table;
}

export function coversOf(confinement: UnitConfinement, exists: (path: string) => boolean, tmp: Readonly<Record<string, string>>): DirectoryCover[] {
  return [
    ...confinement.hidden.filter(({ path }) => exists(path)).map(({ path, permissions }): DirectoryCover => ({ path, permissions })),
    ...Object.entries(tmp).map(([path, source]): DirectoryCover => ({ path, source })),
  ];
}
