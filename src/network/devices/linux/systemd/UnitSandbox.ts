import type { LinuxService } from '../service/LinuxService';
import { parseBoolean } from './ConfigFiles';
import { isSyscallSet, syscallsIn } from './SyscallFilterSets';

const CAPABILITIES = [
  'CHOWN', 'DAC_OVERRIDE', 'DAC_READ_SEARCH', 'FOWNER', 'FSETID', 'KILL', 'SETGID', 'SETUID', 'SETPCAP', 'LINUX_IMMUTABLE', 'NET_BIND_SERVICE',
  'NET_BROADCAST', 'NET_ADMIN', 'NET_RAW', 'IPC_LOCK', 'IPC_OWNER', 'SYS_MODULE', 'SYS_RAWIO', 'SYS_CHROOT', 'SYS_PTRACE', 'SYS_PACCT',
  'SYS_ADMIN', 'SYS_BOOT', 'SYS_NICE', 'SYS_RESOURCE', 'SYS_TIME', 'SYS_TTY_CONFIG', 'MKNOD', 'LEASE', 'AUDIT_WRITE', 'AUDIT_CONTROL',
  'SETFCAP', 'MAC_OVERRIDE', 'MAC_ADMIN', 'SYSLOG', 'WAKE_ALARM', 'BLOCK_SUSPEND', 'AUDIT_READ', 'PERFMON', 'BPF', 'CHECKPOINT_RESTORE',
].map((name) => `CAP_${name}`);

const NAMESPACES = ['cgroup', 'ipc', 'net', 'mnt', 'pid', 'user', 'uts'];

export type HomeProtection = 'no' | 'yes' | 'read-only' | 'tmpfs';
export type SystemProtection = 'no' | 'yes' | 'full' | 'strict';

export interface NameFilter {
  readonly allowList: boolean;
  readonly names: ReadonlySet<string>;
}

export interface UnitSandbox {
  enabled(setting: string): boolean;
  readonly protectHome: HomeProtection;
  readonly protectSystem: SystemProtection;
  readonly capabilities: ReadonlySet<string>;
  readonly ambientCapabilities: ReadonlySet<string>;
  readonly allowedNamespaces: ReadonlySet<string>;
  readonly addressFamilies: NameFilter | null;
  readonly syscalls: NameFilter | null;
  readonly devicePolicy: 'auto' | 'closed' | 'strict';
  readonly deviceAllow: readonly string[];
  readonly umask: number;
  words(setting: string): readonly string[];
  last(setting: string): string | undefined;
}

const isTrue = (text: string | undefined): boolean => text !== undefined && parseBoolean(text) === true;

function choice<T extends string>(text: string | undefined, words: readonly T[]): T | 'yes' | 'no' {
  if (text === undefined) return 'no';
  const known = words.find((word) => word === text.toLowerCase());
  return known ?? (parseBoolean(text) === true ? 'yes' : 'no');
}

function inclusiveSet(values: readonly string[], universe: readonly string[], initial: 'all' | 'none', spell: (word: string) => string): Set<string> {
  let set: Set<string> | null = null;
  for (const value of values) {
    const inverted = value.startsWith('~');
    const named = value.replace(/^~/, '').split(/\s+/).filter((word) => word !== '').map(spell);
    set ??= new Set(inverted ? universe : []);
    for (const name of named) {
      if (inverted) set.delete(name); else set.add(name);
    }
  }
  return set ?? new Set(initial === 'all' ? universe : []);
}

function nameFilter(values: readonly string[], expand: (word: string) => readonly string[], always: readonly string[]): NameFilter | null {
  let filter: { allowList: boolean; names: Set<string> } | null = null;
  for (const value of values) {
    const inverted = value.startsWith('~');
    const names = value.replace(/^~/, '').split(/\s+/).filter((word) => word !== '').flatMap(expand);
    filter ??= { allowList: !inverted, names: new Set(inverted ? [] : always) };
    const adds = inverted !== filter.allowList;
    for (const name of names) {
      if (adds) filter.names.add(name); else filter.names.delete(name);
    }
  }
  return filter;
}

function namespacesAllowed(value: string | undefined): Set<string> {
  if (value === undefined) return new Set(NAMESPACES);
  const whole = parseBoolean(value);
  if (whole !== null) return new Set(whole ? [] : NAMESPACES);
  return inclusiveSet([value], NAMESPACES, 'all', (word) => word.toLowerCase());
}

const DYNAMIC_USER_SETTINGS: ReadonlySet<string> = new Set(['PrivateTmp', 'RemoveIPC', 'NoNewPrivileges', 'RestrictSUIDSGID']);
const MOUNT_SETTINGS = ['PrivateDevices', 'PrivateTmp', 'ProtectControlGroups', 'ProtectKernelTunables', 'ProtectKernelModules'];

export function sandboxOf(u: LinuxService): UnitSandbox {
  const { settings } = u;
  const last = (setting: string): string | undefined => settings[setting]?.[settings[setting].length - 1];
  const plain = (setting: string): boolean => (u.dynamicUser && DYNAMIC_USER_SETTINGS.has(setting)) || isTrue(last(setting));
  const written = choice<HomeProtection>(last('ProtectHome'), ['read-only', 'tmpfs']);
  const protectHome: HomeProtection = u.dynamicUser && written === 'no' ? 'read-only' : written;
  const protectSystem: SystemProtection = u.dynamicUser ? 'strict' : choice<SystemProtection>(last('ProtectSystem'), ['full', 'strict']);
  const capabilityName = (word: string): string => word.toUpperCase();
  const capabilities = inclusiveSet(settings.CapabilityBoundingSet ?? [], CAPABILITIES, settings.CapabilityBoundingSet === undefined ? 'all' : 'none', capabilityName);
  const removed: Readonly<Record<string, readonly string[]>> = {
    PrivateDevices: ['CAP_MKNOD', 'CAP_SYS_RAWIO'], ProtectKernelModules: ['CAP_SYS_MODULE'], ProtectKernelLogs: ['CAP_SYSLOG'],
    ProtectClock: ['CAP_SYS_TIME', 'CAP_WAKE_ALARM'],
  };
  for (const [setting, names] of Object.entries(removed)) if (plain(setting)) for (const name of names) capabilities.delete(name);
  const policy = last('DevicePolicy');
  return {
    enabled: (setting) => plain(setting)
      || (setting === 'PrivateMounts' && (MOUNT_SETTINGS.some(plain) || protectHome !== 'no' || protectSystem !== 'no' || last('RootImage') !== undefined)),
    protectHome, protectSystem, capabilities,
    ambientCapabilities: inclusiveSet(settings.AmbientCapabilities ?? [], CAPABILITIES, 'none', capabilityName),
    allowedNamespaces: namespacesAllowed(last('RestrictNamespaces')),
    addressFamilies: nameFilter(settings.RestrictAddressFamilies ?? [], (word) => (word === 'none' ? [] : [word]), []),
    syscalls: nameFilter(settings.SystemCallFilter ?? [], (word) => {
      const name = word.split(':')[0];
      return name.startsWith('@') && !isSyscallSet(name) ? [] : syscallsIn(name);
    }, syscallsIn('@default')),
    devicePolicy: policy === 'closed' || policy === 'strict' ? policy : plain('PrivateDevices') ? 'closed' : 'auto',
    deviceAllow: [...(settings.DeviceAllow ?? []), ...(plain('ProtectClock') ? ['char-rtc r'] : [])],
    umask: last('UMask') === undefined ? 0o022 : parseInt(last('UMask')!, 8),
    words: (setting) => (settings[setting] ?? []).flatMap((value) => value.split(/\s+/)).filter((word) => word !== ''),
    last,
  };
}
