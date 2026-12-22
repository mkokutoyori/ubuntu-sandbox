import { parseHttpUrl } from '@/network/http/HttpClient';
import { WSUS_PORT } from '../server/wsus/WsusRole';
import { parseRegistryAddress, type RegistryAddress, type RegistryValueType } from '../PSRegistryProvider';
import { readRegistryValue, type RegistryValueReader } from '../registryValue';

export const WINDOWS_UPDATE_POLICY_KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate';
export const AUTOMATIC_UPDATES_POLICY_KEY = `${WINDOWS_UPDATE_POLICY_KEY}\\AU`;

const DOWNLOAD_THEN_NOTIFY = 3;
const DOWNLOAD_AND_SCHEDULE = 4;
const EVERY_DAY = 0;
const DEFAULT_DETECTION_HOURS = 22;

export interface UpdateServerAddress {
  readonly host: string;
  readonly port: number;
}

export interface AutomaticInstallSchedule {
  readonly day: number;
  readonly hour: number;
}

export function intranetUpdateServer(registry: RegistryValueReader): UpdateServerAddress | null {
  const policy = (name: string): string => String(readRegistryValue(registry, WINDOWS_UPDATE_POLICY_KEY, name) ?? '');
  const url = policy('WUServer');
  if (Number(readRegistryValue(registry, AUTOMATIC_UPDATES_POLICY_KEY, 'UseWUServer') ?? 0) !== 1) return null;
  if (url === '' || url !== policy('WUStatusServer')) return null;
  const parsed = parseHttpUrl(url);
  return parsed === null ? null : { host: parsed.host, port: parsed.port };
}

interface PolicyRegistry {
  setValue(address: RegistryAddress, name: string, type: RegistryValueType, value: string | number): boolean;
}

export function configureIntranetServer(registry: PolicyRegistry, server: string, targetGroup: string | undefined): void {
  const url = /^https?:/i.test(server) ? server : `http://${server}:${WSUS_PORT}`;
  const policy = parseRegistryAddress(WINDOWS_UPDATE_POLICY_KEY)!;
  registry.setValue(policy, 'WUServer', 'String', url);
  registry.setValue(policy, 'WUStatusServer', 'String', url);
  registry.setValue(parseRegistryAddress(AUTOMATIC_UPDATES_POLICY_KEY)!, 'UseWUServer', 'DWord', 1);
  if (targetGroup === undefined) return;
  registry.setValue(policy, 'TargetGroup', 'String', targetGroup);
  registry.setValue(policy, 'TargetGroupEnabled', 'DWord', 1);
}

export function requestedTargetGroup(registry: RegistryValueReader): string {
  const enabled = Number(readRegistryValue(registry, WINDOWS_UPDATE_POLICY_KEY, 'TargetGroupEnabled') ?? 0) === 1;
  return enabled ? String(readRegistryValue(registry, WINDOWS_UPDATE_POLICY_KEY, 'TargetGroup') ?? '') : '';
}

function automaticUpdates(registry: RegistryValueReader): (name: string) => number | null {
  return (name) => {
    const value = readRegistryValue(registry, AUTOMATIC_UPDATES_POLICY_KEY, name);
    return value === undefined ? null : Number(value);
  };
}

export function downloadsAutomatically(registry: RegistryValueReader): boolean {
  const setting = automaticUpdates(registry);
  return setting('NoAutoUpdate') !== 1 && [DOWNLOAD_THEN_NOTIFY, DOWNLOAD_AND_SCHEDULE].includes(setting('AUOptions') ?? 0);
}

export function detectionIntervalHours(registry: RegistryValueReader): number {
  const setting = automaticUpdates(registry);
  const asked = setting('DetectionFrequencyEnabled') === 1 ? setting('DetectionFrequency') : null;
  return asked !== null && asked >= 1 && asked <= DEFAULT_DETECTION_HOURS ? asked : DEFAULT_DETECTION_HOURS;
}

export function automaticInstallSchedule(registry: RegistryValueReader): AutomaticInstallSchedule | null {
  const setting = automaticUpdates(registry);
  const day = setting('ScheduledInstallDay');
  const hour = setting('ScheduledInstallTime');
  if (setting('NoAutoUpdate') === 1 || setting('AUOptions') !== DOWNLOAD_AND_SCHEDULE || day === null || hour === null) return null;
  return { day, hour };
}

export function scheduleCovers(schedule: AutomaticInstallSchedule, weekday: number, hour: number): boolean {
  return schedule.hour === hour && (schedule.day === EVERY_DAY || schedule.day === weekday + 1);
}

export function keepsLoggedOnUsers(registry: RegistryValueReader): boolean {
  return automaticUpdates(registry)('NoAutoRebootWithLoggedOnUsers') === 1;
}
