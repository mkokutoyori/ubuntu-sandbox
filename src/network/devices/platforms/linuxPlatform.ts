import type { DeviceType } from '../../core/types';
import { registerDeviceBuilder } from '../deviceBuilders';
import { LinuxPC } from '../LinuxPC';
import { LinuxServer } from '../LinuxServer';
import { rememberFactoryUnits } from '../linux/systemd/RestoredBoot';

function registerLinuxMachine(type: DeviceType, Machine: typeof LinuxPC | typeof LinuxServer): void {
  registerDeviceBuilder(type, (name, x, y) => {
    const machine = new Machine(type, name, x, y);
    rememberFactoryUnits(type, () => machine.runningUnits());
    return machine;
  });
}

registerLinuxMachine('linux-pc', LinuxPC);
registerLinuxMachine('mac-pc', LinuxPC);
registerLinuxMachine('linux-server', LinuxServer);
registerLinuxMachine('firewall-paloalto', LinuxPC);
registerLinuxMachine('cloud', LinuxPC);
