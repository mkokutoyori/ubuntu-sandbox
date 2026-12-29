import type { DeviceType } from '@/network/core/types';

export const INTERFACE_CONFIGURING_UNIT = 'systemd-networkd';

const runningOnAFactoryMachine = new Map<DeviceType, readonly string[]>();

export function rememberFactoryUnits(type: DeviceType, running: () => readonly string[]): void {
  if (runningOnTheRestoredDisk === null && !runningOnAFactoryMachine.has(type)) runningOnAFactoryMachine.set(type, running());
}

export function factoryUnitsOf(type: DeviceType): readonly string[] | undefined {
  return runningOnAFactoryMachine.get(type);
}

let runningOnTheRestoredDisk: ReadonlySet<string> | null = null;

export function unitsLeftToTheRestoredDisk(): ReadonlySet<string> | null {
  return runningOnTheRestoredDisk;
}

export function withUnitsLeftToTheRestoredDisk<T>(running: Iterable<string>, build: () => T): T {
  const outer = runningOnTheRestoredDisk;
  runningOnTheRestoredDisk = new Set(running);
  try {
    return build();
  } finally {
    runningOnTheRestoredDisk = outer;
  }
}
