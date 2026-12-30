import { belongsTo } from '@/network/devices/deviceFamilies';
import type { Firewall } from '@/network/devices/firewall/Firewall';
import type { FirewallLogRecord } from '@/network/devices/firewall/logging/FirewallLogStore';
import type { SavedLogBuffer } from '@/network/devices/inspection/config/LoggingConfig';
import type { SavedEventLogs } from '@/network/devices/windows/PSEventLogProvider';
import type { Equipment } from '@/network/equipment/Equipment';
import { unpackedJson, withRepeatedTextsShared } from './packedJson';

type SavedFirewallRecord = Omit<FirewallLogRecord, 'fields'> & { readonly fields: ReadonlyArray<readonly [string, string]> };

interface SavedDeviceLogs {
  readonly buffer?: SavedLogBuffer;
  readonly firewall?: ReadonlyArray<readonly [string, readonly SavedFirewallRecord[]]>;
  readonly windows?: SavedEventLogs;
}

function loggingOf(device: Equipment) {
  return belongsTo('Router', device) || belongsTo('Switch', device) || belongsTo('Firewall', device) ? device.getLoggingConfig() : null;
}

function firewallRecords(device: Firewall): SavedDeviceLogs['firewall'] {
  const saved = device.vdomNames().flatMap((vdom) => {
    const records = device.getLogStore(vdom).all().map((record) => ({ ...record, fields: [...record.fields] }));
    return records.length === 0 ? [] : [[vdom, records] as const];
  });
  return saved.length === 0 ? undefined : saved;
}

export function captureDeviceLogs(device: Equipment): SavedDeviceLogs | undefined {
  const logs: SavedDeviceLogs = {
    buffer: loggingOf(device)?.savedBuffer(),
    firewall: belongsTo('Firewall', device) ? firewallRecords(device) : undefined,
    windows: belongsTo('WindowsPC', device) ? device.eventLog.savedLogs() : undefined,
  };
  return Object.values(logs).every((part) => part === undefined) ? undefined : logs;
}

export function awaitSavedLogs(device: Equipment): void {
  loggingOf(device)?.awaitSavedLines();
  if (belongsTo('Firewall', device)) device.getVdomRegistry().awaitSavedLogs();
}

export function goOnFromSavedLogs(device: Equipment): void {
  loggingOf(device)?.goOnFromSavedLines();
  if (belongsTo('Firewall', device)) device.getVdomRegistry().goOnFromSavedLogs();
}

export function restoreDeviceLogs(device: Equipment, packed: string, startedAgain: boolean): void {
  const logs = withRepeatedTextsShared(unpackedJson<SavedDeviceLogs>(packed));
  if (logs.buffer !== undefined) loggingOf(device)?.restoreBuffer(logs.buffer);
  if (belongsTo('Firewall', device)) {
    for (const [vdom, records] of logs.firewall ?? []) {
      device.getLogStore(vdom).restore(records.map((record) => ({ ...record, fields: new Map(record.fields) })));
    }
  }
  if (belongsTo('WindowsPC', device) && logs.windows !== undefined) device.eventLog.restoreLogs(logs.windows, startedAgain);
}
