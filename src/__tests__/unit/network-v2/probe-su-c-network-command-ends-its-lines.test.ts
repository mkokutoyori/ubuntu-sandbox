/**
 * `su <user> -c "<command>"` writes what the command writes, newline included. Measured before the fix: when the command
 * was one the async, network-aware dispatcher runs (dpkg, ping, networkctl, apt, any registry command with a network
 * context), its last line lost its newline and glued onto the next command's output: `su alice -c "dpkg -l zzz"; echo
 * rc=$?` printed "dpkg-query: no packages found matching zzzrc=1". `su` is a raw-output command (the command it runs
 * decides the newline); the synchronous branch of handleSu returned the raw output, the network branch returned the bare
 * command result (a single command) or the top-level, newline-stripped text (a compound one).
 * Discriminated with git stash on src/network: 4 of the 7 cases fall. Pass either way: the WITNESS `whoami` (synchronous
 * branch), and the NON-REGRESSIONS `echo -n` and `printf`, whose output has no newline of its own and must not gain one.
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

async function machineWithAlice(): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', 'SRV');
  await machine.executeCommand('useradd -m alice');
  return machine;
}

describe('su -c ends the lines of the command it runs', () => {
  it('WITNESS: a command of the synchronous branch', async () => {
    expect(await (await machineWithAlice()).executeCommand('su alice -c "whoami"; echo rc=$?')).toBe('alice\nrc=0');
  });

  it('a registry command that fails', async () => {
    expect(await (await machineWithAlice()).executeCommand('su alice -c "dpkg -l zzz"; echo rc=$?'))
      .toBe('dpkg-query: no packages found matching zzz\nrc=1');
  });

  it('a network command that fails', async () => {
    expect(await (await machineWithAlice()).executeCommand('su alice -c "ping -c1 -W1 10.9.9.9"; echo rc=$?'))
      .toBe('ping: connect: Network is unreachable\nrc=2');
  });

  it('a registry command that succeeds', async () => {
    expect(await (await machineWithAlice()).executeCommand('su alice -c "networkctl --version | head -n 1"; echo rc=$?'))
      .toBe('systemd 249 (249.11-0ubuntu3)\nrc=0');
  });

  it('a pipeline that starts with a registry command', async () => {
    expect(await (await machineWithAlice()).executeCommand('su alice -c "apt list --installed 2>/dev/null | head -n 1"; echo rc=$?'))
      .toBe('Listing... Done\nrc=0');
  });

  it('NON-REGRESSION: echo -n keeps its missing newline', async () => {
    expect(await (await machineWithAlice()).executeCommand('su alice -c "echo -n a"; echo rc=$?')).toBe('arc=0');
  });

  it('NON-REGRESSION: printf keeps its missing newline', async () => {
    expect(await (await machineWithAlice()).executeCommand('su alice -c "printf x"; echo rc=$?')).toBe('xrc=0');
  });
});
