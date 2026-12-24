/*
 * cron, at and systemd units run commands that wait for the network (ping, curl, ssh) like any other command.
 *
 * Measured before the change: these programs ran through the synchronous interpreter, which has no network commands: the job of cron wrote
 * "ping: command not found", the job of at too, and a unit never ran its program at all.
 *
 * 4 cases, 3 fall before the change. Passes either way: the WITNESS (the neighbour answers the shell, and a local cron job writes its file).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let scheduler: VirtualTimeScheduler;
let server: LinuxServer;
let peer: LinuxServer;

beforeEach(async () => {
  scheduler = new VirtualTimeScheduler();
  __setDefaultScheduler(scheduler);
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  peer = new LinuxServer('linux-server', 'PEER', 0, 0);
  new Cable('c').connect(server.getPorts()[0], peer.getPorts()[0]);
  await server.executeCommand('ip addr add 192.0.2.1/24 dev eth0');
  await peer.executeCommand('ip addr add 192.0.2.2/24 dev eth0');
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 2));
}

async function minutesPass(minutes: number): Promise<void> {
  for (let minute = 0; minute < minutes; minute++) { scheduler.advance(61_000); await settle(); }
}

describe('unattended programs reach the network', () => {
  it('a cron job pings a neighbour and keeps its report', async () => {
    await server.executeCommand("echo '* * * * * root ping -c 1 192.0.2.2 > /tmp/cron.txt 2>&1' > /etc/cron.d/watch");
    await minutesPass(3);
    expect(await server.executeCommand('cat /tmp/cron.txt')).toContain('1 packets transmitted, 1 received');
  });

  it('an at job pings a neighbour', async () => {
    await server.executeCommand("echo 'ping -c 1 192.0.2.2 > /tmp/at.txt 2>&1' | at now + 1 minute");
    await minutesPass(3);
    expect(await server.executeCommand('cat /tmp/at.txt')).toContain('1 packets transmitted, 1 received');
  });

  it('a oneshot unit pings a neighbour, and systemctl start waits for it', async () => {
    await server.executeCommand("printf '[Service]\\nType=oneshot\\nExecStart=/usr/bin/ping -c 1 192.0.2.2\\n' > /etc/systemd/system/reach.service; systemctl daemon-reload");
    await server.executeCommand('systemctl start reach');
    expect(await server.executeCommand('journalctl -u reach --no-pager -o cat')).toContain('1 packets transmitted, 1 received');
  });

  it('WITNESS: the neighbour answers the shell, and a local cron job writes its file', async () => {
    expect(await server.executeCommand('ping -c 1 192.0.2.2')).toContain('1 received');
    await server.executeCommand("echo '* * * * * root echo local > /tmp/local.txt' > /etc/cron.d/local");
    await minutesPass(3);
    expect(await server.executeCommand('cat /tmp/local.txt')).toContain('local');
  });
});
