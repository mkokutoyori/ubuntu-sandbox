import { SYSTEM_SID } from '../eventlog/AuditIdentity';
import { parseRegistryAddress, type RegistryAddress, type RegistryValueType } from '../PSRegistryProvider';
import { cumulativeUpdate, type CumulativeUpdate } from './WindowsReleases';

export const CURRENT_VERSION_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
export const SERVICING_PACKAGES_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\Packages';

const ROLLUP = /^Package_for_RollupFix~31bf3856ad364e35~amd64~~(\d+)\.(\d+)\./;
const SUPERSEDED_STATE = 0x50;
const INSTALL_PENDING_STATE = 0x60;
const INSTALLED_STATE = 0x70;
const FILETIME_EPOCH_MS = 11_644_473_600_000;
const DWORD = 0x1_0000_0000;

export interface ServicingRegistry {
  getItemPropertyValues(path: string): Record<string, unknown> | null | undefined;
  subkeyNames(path: string): readonly string[];
}

export interface InstalledUpdate {
  readonly hotFixId: string;
  readonly description: string;
  readonly installerSid: string;
  readonly installedAtMs: number;
}

export function rollupPackageName(build: string, revision: number): string {
  return `Package_for_RollupFix~31bf3856ad364e35~amd64~~${build}.${revision}.1.0`;
}

export function installedPackageValues(installedAtMs: number, installerSid: string = SYSTEM_SID): ReadonlyArray<readonly [string, string | number]> {
  const ticks = (BigInt(installedAtMs) + BigInt(FILETIME_EPOCH_MS)) * 10_000n;
  return [
    ['CurrentState', INSTALLED_STATE],
    ['InstallTimeHigh', Number(ticks / BigInt(DWORD))],
    ['InstallTimeLow', Number(ticks % BigInt(DWORD))],
    ['InstallUser', installerSid],
  ];
}

function installTimeMs(values: Record<string, unknown>): number {
  const ticks = BigInt(Number(values.InstallTimeHigh ?? 0)) * BigInt(DWORD) + BigInt(Number(values.InstallTimeLow ?? 0));
  return Number(ticks / 10_000n) - FILETIME_EPOCH_MS;
}

export function installedUpdates(registry: ServicingRegistry): InstalledUpdate[] {
  return servicedPackages(registry).filter((entry) => entry.state === INSTALLED_STATE).map(({ key, update }) => {
    const values = registry.getItemPropertyValues(key) ?? {};
    return {
      hotFixId: update.kbId, description: 'Security Update',
      installerSid: String(values.InstallUser ?? SYSTEM_SID), installedAtMs: installTimeMs(values),
    };
  });
}

export function updateBuildRevision(registry: ServicingRegistry): number {
  return Number(registry.getItemPropertyValues(CURRENT_VERSION_KEY)?.UBR ?? 0);
}

const REBOOT_PENDING_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending';
const REBOOT_REQUIRED_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired';

export interface WritableServicingRegistry extends ServicingRegistry {
  setValue(address: RegistryAddress, name: string, type: RegistryValueType, value: string | number): boolean;
  newItem(path: string, force: boolean): string;
  removeItem(path: string, recurse: boolean): string;
}

interface ServicedPackage {
  readonly key: string;
  readonly state: number;
  readonly update: CumulativeUpdate;
}

function servicedPackages(registry: ServicingRegistry): ServicedPackage[] {
  return registry.subkeyNames(SERVICING_PACKAGES_KEY).flatMap((name): ServicedPackage[] => {
    const [, build, revision] = ROLLUP.exec(name) ?? [];
    const update = build === undefined ? null : cumulativeUpdate(build, Number(revision));
    const key = `${SERVICING_PACKAGES_KEY}\\${name}`;
    const state = Number(registry.getItemPropertyValues(key)?.CurrentState);
    return update === null ? [] : [{ key, state, update }];
  });
}

function write(registry: WritableServicingRegistry, path: string, name: string, value: string | number): void {
  registry.setValue(parseRegistryAddress(path)!, name, typeof value === 'number' ? 'DWord' : 'String', value);
}

export function currentBuild(registry: ServicingRegistry): string {
  return String(registry.getItemPropertyValues(CURRENT_VERSION_KEY)?.CurrentBuildNumber ?? '');
}

export function pendingUpdates(registry: ServicingRegistry): CumulativeUpdate[] {
  return servicedPackages(registry).filter((entry) => entry.state === INSTALL_PENDING_STATE).map((entry) => entry.update);
}

export function rebootPending(registry: ServicingRegistry): boolean { return pendingUpdates(registry).length > 0; }

export function markUpdatePending(registry: WritableServicingRegistry, update: CumulativeUpdate): void {
  const key = `${SERVICING_PACKAGES_KEY}\\${rollupPackageName(update.build, update.revision)}`;
  write(registry, key, 'CurrentState', INSTALL_PENDING_STATE);
  write(registry, key, 'InstallUser', SYSTEM_SID);
  registry.newItem(REBOOT_PENDING_KEY, true);
  registry.newItem(REBOOT_REQUIRED_KEY, true);
}

export function commitPendingUpdates(registry: WritableServicingRegistry, nowMs: number): CumulativeUpdate[] {
  const pending = servicedPackages(registry).filter((entry) => entry.state === INSTALL_PENDING_STATE);
  if (pending.length === 0) return [];
  const latest = pending.reduce((a, b) => (b.update.revision > a.update.revision ? b : a));
  for (const entry of servicedPackages(registry)) {
    if (entry.key !== latest.key) write(registry, entry.key, 'CurrentState', SUPERSEDED_STATE);
  }
  for (const [name, value] of installedPackageValues(nowMs)) write(registry, latest.key, name, value);
  write(registry, CURRENT_VERSION_KEY, 'UBR', latest.update.revision);
  registry.removeItem(REBOOT_PENDING_KEY, true);
  registry.removeItem(REBOOT_REQUIRED_KEY, true);
  return pending.map((entry) => entry.update);
}
