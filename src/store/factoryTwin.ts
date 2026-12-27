import type { Equipment, HostCapableDevice } from '@/network';
import { Logger } from '@/network/core/Logger';
import { MACAddress, type DeviceType } from '@/network/core/types';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { loadedOraclePlatform } from '@/adapters/oracle/OraclePlatform';

function withUnlistedDevice<T>(type: DeviceType, name: string, inspect: (device: Equipment) => T): T {
  return Logger.silenced(() => MACAddress.preservingCounter(() => EquipmentRegistry.isolated(() => {
    const unlisted = createDevice(type, 0, 0, name);
    try {
      return inspect(unlisted);
    } finally {
      unlisted.dispose();
    }
  })));
}

export function withFactoryTwin<T>(device: Equipment, inspect: (twin: Equipment) => T): T {
  return withUnlistedDevice(device.getType(), device.getName(), (twin) => {
    const oracle = loadedOraclePlatform();
    if (oracle?.getRegisteredOracleDatabase(device.getId())) oracle.initOracleFilesystem(twin as HostCapableDevice);
    return inspect(twin);
  });
}

export function rehearseDevice(type: DeviceType, exercise: (device: Equipment) => void = () => undefined): void {
  withUnlistedDevice(type, type, exercise);
}
