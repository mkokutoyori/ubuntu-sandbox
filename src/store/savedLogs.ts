import { Firewall } from '@/network/devices/firewall/Firewall';
import type { FirewallLogRecord } from '@/network/devices/firewall/logging/FirewallLogStore';
import type { SavedLogBuffer } from '@/network/devices/inspection/config/LoggingConfig';
import { Router } from '@/network/devices/Router';
import { Switch } from '@/network/devices/Switch';
import type { SavedEventLogs } from '@/network/devices/windows/PSEventLogProvider';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { Equipment } from '@/network/equipment/Equipment';
import { packedJson, unpackedJson } from './packedJson';

type SavedFirewallRecord = Omit<FirewallLogRecord, 'fields'> & { readonly fields: ReadonlyArray<readonly [string, string]> };

interface SavedDeviceLogs {
  readonly buffer?: SavedLogBuffer;
  readonly firewall?: ReadonlyArray<readonly [string, readonly SavedFirewallRecord[]]>;
  readonly windows?: SavedEventLogs;
}

function loggingOf(device: Equipment) {
  return device instanceof Router || device instanceof Switch || device instanceof Firewall ? device.getLoggingConfig() : null;
}

function firewallRecords(device: Firewall): SavedDeviceLogs['firewall'] {
  const saved = device.vdomNames().flatMap((vdom) => {
    const records = device.getLogStore(vdom).all().map((record) => ({ ...record, fields: [...record.fields] }));
    return records.length === 0 ? [] : [[vdom, records] as const];
  });
  return saved.length === 0 ? undefined : saved;
}

export function captureDeviceLogs(device: Equipment): string | undefined {
  const logs: SavedDeviceLogs = {
    buffer: loggingOf(device)?.savedBuffer(),
    firewall: device instanceof Firewall ? firewallRecords(device) : undefined,
    windows: device instanceof WindowsPC ? device.eventLog.savedLogs() : undefined,
  };
  if (Object.values(logs).every((part) => part === undefined)) return undefined;
  return packedJson(logs);
}

export function restoreDeviceLogs(device: Equipment, packed: string, startedAgain: boolean): void {
  const logs = unpackedJson<SavedDeviceLogs>(packed);
  if (logs.buffer !== undefined) loggingOf(device)?.restoreBuffer(logs.buffer);
  if (device instanceof Firewall) {
    for (const [vdom, records] of logs.firewall ?? []) {
      device.getLogStore(vdom).restore(records.map((record) => ({ ...record, fields: new Map(record.fields) })));
    }
  }
  if (device instanceof WindowsPC && logs.windows !== undefined) device.eventLog.restoreLogs(logs.windows, startedAgain);
}
