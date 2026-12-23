import { ciscoClockReading, iosDateSuffix, iosTimeOfDay, type ShowStateDevice } from './CiscoCommonShow';

const reloadsUnderway = new WeakMap<object, string>();
const lastCauses = new WeakMap<object, string>();

const POWER_ON = 'power-on';

function stampAt(device: ShowStateDevice, agoMs: number): string | null {
  const reading = ciscoClockReading(device);
  if (!reading.synced) return null;
  const local = new Date(reading.local.getTime() - agoMs);
  return `${iosTimeOfDay(local)} ${reading.timezone} ${iosDateSuffix(local)}`;
}

export function noteReload(device: object): void {
  const stamp = stampAt(device as ShowStateDevice, 0);
  reloadsUnderway.set(device, stamp ? `reload at ${stamp}` : 'reload');
}

export function settleRestartCause(device: object): void {
  lastCauses.set(device, reloadsUnderway.get(device) ?? POWER_ON);
  reloadsUnderway.delete(device);
}

export function restartLines(device: { getUptimeMs(): number }): string[] {
  const restarted = stampAt(device as unknown as ShowStateDevice, device.getUptimeMs());
  return [
    `System returned to ROM by ${lastCauses.get(device) ?? POWER_ON}`,
    ...(restarted ? [`System restarted at ${restarted}`] : []),
  ];
}
