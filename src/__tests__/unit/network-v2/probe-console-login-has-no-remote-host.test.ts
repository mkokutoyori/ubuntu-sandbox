/**
 * The console login of a server carries no remote host. Measured before the fix: the tty1 session was seeded with the host ":0" (an X
 * display), so `who` printed "root     tty1         <date> (:0)", `last` and the utmp/wtmp records carried ":0", although login(1) on a
 * text console leaves ut_host empty. coreutils who.c (print_user) builds the "(%s)" column only when ut_host is not empty, so once the
 * host is empty `who` prints no parentheses at all. Its print_line (coreutils 8.32, jammy) also lays `who -u` out as "%-8s %-12s %-16s"
 * then " %-6s" idle and " %10s" PID, and removes trailing spaces; the simulator padded the PID to five columns on the left and kept the
 * trailing spaces.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall. The witness (last lists the boot record) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

describe('a console login has no remote host', () => {
  it('WITNESS: last lists the boot record', async () => {
    expect(await new LinuxServer('linux-server', 'SRV').executeCommand('last')).toMatch(/^reboot {3}system boot {2}5\.15\.0-/m);
  });

  it('who prints the console session without a host column', async () => {
    expect(await new LinuxServer('linux-server', 'SRV').executeCommand('who')).toMatch(/^root {5}tty1 {9}\d{4}-\d\d-\d\d \d\d:\d\d$/);
  });

  it('who -u lays the idle and PID columns out as print_line does', async () => {
    expect(await new LinuxServer('linux-server', 'SRV').executeCommand('who -u')).toMatch(/^root {5}tty1 {9}\S+ \S+ \. {6}[ \d]{9}\d$/);
  });

  it('last leaves the host column of the console session empty', async () => {
    expect(await new LinuxServer('linux-server', 'SRV').executeCommand('last')).toMatch(/^root {5}tty1 {26}\w{3} \w{3} /m);
  });
});
