import type { Equipment, ICLIDevice } from '@/network';
import type { DeviceType } from '@/network/core/types';
import { DEVICE_CATALOG, isFullyImplemented } from '@/network/core/deviceCatalog';
import type { TerminalSession } from './TerminalSession';

type AllSessions = typeof import('./allSessions');
type SessionKind = keyof AllSessions;

const LOADERS: { readonly [K in SessionKind]: () => Promise<AllSessions[K]> } = {
  linux: () => import('./LinuxTerminalSession'),
  cisco: () => import('./CiscoTerminalSession'),
  huawei: () => import('./HuaweiTerminalSession'),
  asa: () => import('./AsaTerminalSession'),
  fortios: () => import('./FortiTerminalSession'),
  windows: () => import('./WindowsTerminalSession'),
};

const KIND_OF_OS: Readonly<Record<string, SessionKind>> = {
  'linux': 'linux', 'cisco-ios': 'cisco', 'huawei-vrp': 'huawei', 'asa': 'asa', 'fortios': 'fortios', 'windows': 'windows',
};

let sessions: Partial<AllSessions> = {};

export function provideSessions(modules: Partial<AllSessions>): void {
  sessions = { ...sessions, ...modules };
}

function sessionKindOf(device: Equipment): SessionKind | null {
  return KIND_OF_OS[device.getOSType()] ?? (isFullyImplemented(device.getDeviceType()) ? 'linux' : null);
}

function loaded<K extends SessionKind>(kind: K): AllSessions[K] {
  const module = sessions[kind] as AllSessions[K] | undefined;
  if (module === undefined) throw new Error(`Terminal session "${kind}" is not loaded: await loadSessionForDevice(device) first`);
  return module;
}

async function loadSession(kind: SessionKind): Promise<void> {
  if (sessions[kind] === undefined) provideSessions({ [kind]: await LOADERS[kind]() });
}

export async function loadSessionForDevice(device: Equipment): Promise<void> {
  const kind = sessionKindOf(device);
  if (kind !== null) await loadSession(kind);
}

export async function loadSessionForType(type: DeviceType): Promise<void> {
  const { hasTerminal, osType } = DEVICE_CATALOG[type];
  if (hasTerminal) await loadSession(KIND_OF_OS[osType]);
}

export function rehearseSession(device: Equipment): void {
  createSessionForDevice(device, `rehearsal-of-${device.getDeviceType()}`)?.dispose();
}

export function createSessionForDevice(device: Equipment, sessionId: string, runAsAdministrator = false): TerminalSession | null {
  const kind = sessionKindOf(device);
  switch (kind) {
    case 'linux': return new (loaded(kind).LinuxTerminalSession)(sessionId, device);
    case 'cisco': return new (loaded(kind).CiscoTerminalSession)(sessionId, device as ICLIDevice);
    case 'huawei': return new (loaded(kind).HuaweiTerminalSession)(sessionId, device as ICLIDevice);
    case 'asa': return new (loaded(kind).AsaTerminalSession)(sessionId, device as ICLIDevice);
    case 'fortios': return new (loaded(kind).FortiTerminalSession)(sessionId, device as ICLIDevice);
    case 'windows': return new (loaded(kind).WindowsTerminalSession)(sessionId, device, runAsAdministrator);
    default: return null;
  }
}
