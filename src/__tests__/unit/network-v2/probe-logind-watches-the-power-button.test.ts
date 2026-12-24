/*
 * At boot, systemd-logind writes to auth.log the button it watches, in the words of systemd 249.
 *
 * Authority: systemd v249.11 src/login/logind-button.c `button_open()`:
 * `log_info("Watching system buttons on %s (%s)", p, name)` where `p` is "/dev/input/<event>" and `name` is the input
 * device name read by EVIOCGNAME; Linux v5.15 drivers/acpi/button.c names the ACPI power button input "Power Button"
 * (ACPI_BUTTON_DEVICE_NAME_POWER). src/login/logind-seat.c `seat_start()` writes "New seat %s.".
 *
 * Measured before the fix on a linux-server: auth.log held "Watching system buttons on /dev/input/event0." with a period
 * and no device name.
 *
 * 2 cases, 1 falls before the fix. Passes either way: the WITNESS "New seat seat0." written by the same boot.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

describe('systemd-logind at boot', () => {
  it('WITNESS: writes the seat it creates to auth.log', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    expect(await server.executeCommand('sudo cat /var/log/auth.log')).toMatch(/ systemd-logind\[\d+\]: New seat seat0\.$/m);
  });

  it('names the power button it watches, as button_open() formats it', async () => {
    const server = new LinuxServer('linux-server', 'SRV');
    const auth = await server.executeCommand('sudo cat /var/log/auth.log');
    expect(auth).toMatch(/ systemd-logind\[\d+\]: Watching system buttons on \/dev\/input\/event0 \(Power Button\)$/m);
  });
});
