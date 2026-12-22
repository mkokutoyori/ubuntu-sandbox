import { SYSTEM_SID } from '../eventlog/AuditIdentity';
import { cumulativeUpdate } from './WindowsReleases';

export const CURRENT_VERSION_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
export const SERVICING_PACKAGES_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\Packages';

const ROLLUP = /^Package_for_RollupFix~31bf3856ad364e35~amd64~~(\d+)\.(\d+)\./;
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
  return registry.subkeyNames(SERVICING_PACKAGES_KEY).flatMap((name): InstalledUpdate[] => {
    const [, build, revision] = ROLLUP.exec(name) ?? [];
    const update = build === undefined ? null : cumulativeUpdate(build, Number(revision));
    const values = registry.getItemPropertyValues(`${SERVICING_PACKAGES_KEY}\\${name}`);
    if (update === null || !values || Number(values.CurrentState) !== INSTALLED_STATE) return [];
    return [{
      hotFixId: update.kbId, description: 'Security Update',
      installerSid: String(values.InstallUser ?? SYSTEM_SID), installedAtMs: installTimeMs(values),
    }];
  });
}

export function updateBuildRevision(registry: ServicingRegistry): number {
  return Number(registry.getItemPropertyValues(CURRENT_VERSION_KEY)?.UBR ?? 0);
}
