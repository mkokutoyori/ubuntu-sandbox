import type { LinuxServiceManager } from '../LinuxServiceManager';
import type { VirtualFileSystem } from '../VirtualFileSystem';

export interface BusActivatedUnit {
  readonly unit: string;
  readonly alias: string;
}

export const NETWORK1: BusActivatedUnit = { unit: 'systemd-networkd', alias: 'dbus-org.freedesktop.network1.service' };
export const RESOLVE1: BusActivatedUnit = { unit: 'systemd-resolved', alias: 'dbus-org.freedesktop.resolve1.service' };

export function activateBusUnit(
  { serviceMgr, vfs }: { readonly serviceMgr: LinuxServiceManager; readonly vfs: VirtualFileSystem }, { unit, alias }: BusActivatedUnit,
): string | null {
  if (serviceMgr.isActive(unit)) return null;
  if (!vfs.exists(`/etc/systemd/system/${alias}`)) return `Unit ${alias} not found.`;
  const started = serviceMgr.start(unit);
  return started.ok ? null : started.error ?? `Unit ${alias} failed.`;
}
