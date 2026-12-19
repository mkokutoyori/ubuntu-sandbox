/**
 * The base-passwd accounts carry "*" in /etc/shadow, and `passwd -S` reports the status shadow 4.8.1 computes. Measured before the fix: the
 * system accounts were written "daemon:!*:…" (a lock mark added in front of a field that already matches no password), and `passwd -S`
 * answered "NP" for an account useradd left with "!", and "P" for "*" once that mark was gone. shadow 4.8.1 src/passwd.c pw_status: "L"
 * when the field starts with "*" or "!", "NP" when it is empty, "P" otherwise.
 * Discriminated with git stash on src/network: 2 of the 4 cases fall. Two pass either way: the witness (an account with a password is "P"),
 * and "L" for daemon, which the lock flag already produced when the field read "!*".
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

const server = (): LinuxServer => new LinuxServer('linux-server', 'SRV');

describe('the shadow field and passwd -S', () => {
  it('WITNESS: an account with a password is P', async () => {
    const machine = server();
    await machine.executeCommand('useradd -m tom');
    await machine.executeCommand('echo tom:Velo-Orange-Mardi | chpasswd');
    expect(await machine.executeCommand('passwd -S tom')).toMatch(/^tom P /);
  });

  it('the base-passwd accounts carry * in /etc/shadow', async () => {
    expect(await server().executeCommand("grep -E '^(daemon|www-data):' /etc/shadow")).toMatch(/^daemon:\*:\d+:0:99999:7:::\nwww-data:\*:\d+:0:99999:7:::$/);
  });

  it('passwd -S reports L for *', async () => {
    expect(await server().executeCommand('passwd -S daemon')).toMatch(/^daemon L /);
  });

  it('passwd -S reports L for the ! useradd leaves', async () => {
    const machine = server();
    await machine.executeCommand('useradd -m tom');
    expect(await machine.executeCommand('passwd -S tom')).toMatch(/^tom L /);
  });
});
