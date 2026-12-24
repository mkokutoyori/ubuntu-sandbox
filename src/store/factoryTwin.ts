import { createDevice, Logger, MACAddress, type DeviceType, type Equipment, type HostCapableDevice } from '@/network';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getRegisteredOracleDatabase, initOracleFilesystem } from '@/terminal/commands/database';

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
    if (getRegisteredOracleDatabase(device.getId())) initOracleFilesystem(twin as HostCapableDevice);
    return inspect(twin);
  });
}

export function rehearseDevice(type: DeviceType): void {
  withUnlistedDevice(type, type, () => undefined);
}
