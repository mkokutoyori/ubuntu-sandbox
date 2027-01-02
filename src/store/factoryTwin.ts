import type { Equipment, HostCapableDevice } from '@/network';
import { Logger } from '@/network/core/Logger';
import { MACAddress, type DeviceType } from '@/network/core/types';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import { withOpenSshServerInImage } from '@/network/devices/windows/openSshServerImage';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { loadedOraclePlatform } from '@/adapters/oracle/OraclePlatform';

export function withUnlistedDevice<T, D extends Equipment>(build: () => D, inspect: (device: D) => T): T {
  return Logger.silenced(() => MACAddress.preservingCounter(() => EquipmentRegistry.isolated(() => {
    const unlisted = build();
    try {
      return inspect(unlisted);
    } finally {
      unlisted.dispose();
    }
  })));
}

export function withFactoryTwin<T>(device: Equipment, inspect: (twin: Equipment) => T): T {
  return withOpenSshServerInImage(true, () => withUnlistedDevice(() => createDevice(device.getType(), 0, 0, device.getName()), (twin) => {
    const oracle = loadedOraclePlatform();
    if (oracle?.getRegisteredOracleDatabase(device.getId())) oracle.initOracleFilesystem(twin as HostCapableDevice);
    return inspect(twin);
  }));
}

export function rehearseDevice<T>(type: DeviceType, exercise: (device: Equipment) => T): T {
  return withUnlistedDevice(() => createDevice(type, 0, 0, type), exercise);
}
