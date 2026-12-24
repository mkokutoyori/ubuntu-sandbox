import { defaultLimit } from './UnitProperties';
import type { PropertyDeclaration } from './PropertyTables';
import { UNPRINTABLE_STRUCTURE, type PropertyValue } from './PropertyPrinter';
import { SYSTEMD_249_FEATURES, SYSTEMD_GIT_VERSION } from '../SystemdVersion';
import { UNIT_LOOKUP_PATHS } from '../UnitLookupPaths';

export interface ManagerFacts {
  readonly virtualization: string;
  readonly architecture: string;
  readonly bootUsec: number;
  readonly environment: readonly string[];
  readonly loadedUnits: number;
  readonly failedUnits: number;
  readonly inMaintenance: boolean;
  readonly installedJobs: number;
  readonly failedJobs: number;
  readonly quietBoot: boolean;
  readonly defaultTasksMax: number;
}

const SECOND = 1_000_000;
const BOOT_STAMPS = new Set([
  'KernelTimestamp', 'UserspaceTimestamp', 'FinishTimestamp', 'SecurityStartTimestamp', 'SecurityFinishTimestamp', 'GeneratorsStartTimestamp',
  'GeneratorsFinishTimestamp', 'UnitsLoadStartTimestamp', 'UnitsLoadFinishTimestamp',
]);

const DEFAULTS: Readonly<Record<string, PropertyValue>> = {
  Version: SYSTEMD_GIT_VERSION, Features: SYSTEMD_249_FEATURES, Tainted: '', LogLevel: 'info', LogTarget: 'journal-or-kmsg', NJobs: 0, Progress: 1,
  ConfirmSpawn: false, UnitPath: UNIT_LOOKUP_PATHS, DefaultStandardOutput: 'journal', DefaultStandardError: 'inherit',
  RuntimeWatchdogUSec: 0, RebootWatchdogUSec: 600 * SECOND, KExecWatchdogUSec: 0, ServiceWatchdogs: true, ControlGroup: '',
  DefaultTimerAccuracyUSec: 60 * SECOND, DefaultTimeoutStartUSec: 90 * SECOND, DefaultTimeoutStopUSec: 90 * SECOND, DefaultTimeoutAbortUSec: 90 * SECOND,
  DefaultRestartUSec: SECOND / 10, DefaultStartLimitIntervalUSec: 10 * SECOND, DefaultStartLimitBurst: 5,
  DefaultCPUAccounting: true, DefaultBlockIOAccounting: false, DefaultMemoryAccounting: true, DefaultTasksAccounting: true,
  TimerSlackNSec: 50_000, DefaultOOMPolicy: 'stop', CtrlAltDelBurstAction: 'reboot-force', ExitCode: 0,
};

export const systemState = (facts: Pick<ManagerFacts, 'failedUnits' | 'inMaintenance'>): string =>
  (facts.inMaintenance ? 'maintenance' : facts.failedUnits > 0 ? 'degraded' : 'running');

export function managerPropertyValue({ name }: PropertyDeclaration, facts: ManagerFacts): PropertyValue {
  if (name.includes('Timestamp')) {
    const monotonic = name.endsWith('Monotonic');
    return !monotonic && BOOT_STAMPS.has(name) ? facts.bootUsec : 0;
  }
  if (name.startsWith('DefaultLimit')) return defaultLimit(name);
  switch (name) {
    case 'Virtualization': return facts.virtualization;
    case 'Architecture': return facts.architecture;
    case 'NNames': return facts.loadedUnits;
    case 'NFailedUnits': return facts.failedUnits;
    case 'NInstalledJobs': return facts.installedJobs;
    case 'NFailedJobs': return facts.failedJobs;
    case 'Environment': return facts.environment;
    case 'ShowStatus': return !facts.quietBoot;
    case 'SystemState': return systemState(facts);
    case 'DefaultTasksMax': return facts.defaultTasksMax;
    default: return DEFAULTS[name] ?? UNPRINTABLE_STRUCTURE;
  }
}
