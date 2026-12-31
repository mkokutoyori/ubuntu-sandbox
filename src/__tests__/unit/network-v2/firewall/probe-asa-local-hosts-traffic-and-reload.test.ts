/*
 * Probe: `show|clear local-host`, `show|clear traffic`, `reload in|at|cancel|save-config` and `show reload`.
 * Authority: ASA command reference (show local-host, show traffic, clear traffic, reload, show reload).
 * On the previous sources every case falls but the witness (a plain `reload` answers there too).
 */
import { beforeEach, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

beforeEach(() => {
  restoreProductionDefaults();
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
});

function stopTheClock(): VirtualTimeScheduler {
  const clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  return clock;
}

async function lab() {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const wire = async (name: string, port: string, nameif: string, network: string): Promise<LinuxServer> => {
    const host = new LinuxServer('linux-server', name, 0, 0);
    host.powerOn();
    new Cable(name).connect(fw.getPort(port)!, host.getPort('eth0')!);
    await type(fw, 'enable', 'configure terminal', `interface ${port}`, `nameif ${nameif}`, `ip address ${network}.1 255.255.255.0`, 'no shutdown', 'exit');
    await type(host, `sudo ip addr add ${network}.10/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${network}.1`);
    return host;
  };
  const pc = await wire('PC', 'GigabitEthernet0/0', 'inside', '10.0.0');
  await wire('SRV', 'GigabitEthernet0/1', 'outside', '203.0.113');
  await type(fw, 'sysopt connection timewait', 'end');
  return { fw, pc };
}

it('witness: a plain reload loses what was not saved', async () => {
  const { fw } = await lab();
  await type(fw, 'reload');
  expect(await type(fw, 'enable', 'show running-config interface GigabitEthernet0/0')).toContain('no nameif');
});

it('counts the hosts of each interface, lists one, and clears its connections', async () => {
  const { fw, pc } = await lab();
  await type(pc, 'nc -z -w 1 203.0.113.10 22');
  expect(await type(fw, 'show local-host')).toBe([
    'Interface inside: 1 active, 1 maximum active', 'local host: <10.0.0.10>,', '    SCTP flow count/limit = 0/unlimited', '    TCP flow count/limit = 1/unlimited', '    TCP embryonic count to host = 0',
    '    TCP intercept watermark = unlimited', '    UDP flow count/limit = 0/unlimited',
    'Interface outside: 1 active, 1 maximum active', 'local host: <203.0.113.10>,', '    SCTP flow count/limit = 0/unlimited', '    TCP flow count/limit = 1/unlimited', '    TCP embryonic count to host = 0',
    '    TCP intercept watermark = unlimited', '    UDP flow count/limit = 0/unlimited',
  ].join('\n'));
  expect(await type(fw, 'show local-host 10.0.0.10')).toMatch(/ {2}Conn:\n {4}TCP outside 203\.0\.113\.10:22 inside 10\.0\.0\.10:\d+/);
  expect(await type(fw, 'show local-host connection udp 1')).not.toContain('local host:');
  await type(fw, 'clear local-host 10.0.0.10');
  expect(await type(fw, 'show local-host')).toBe('Interface inside: 0 active, 1 maximum active\nInterface outside: 0 active, 1 maximum active');
});

it('counts the traffic since the last clear', async () => {
  const { fw, pc } = await lab();
  await type(pc, 'ping -c 1 203.0.113.10');
  await type(fw, 'clear traffic');
  expect(await type(fw, 'show traffic')).toMatch(/^inside:\n\treceived \(in \d+\.\d{3} secs\):\n\t\t0 packets\t0 bytes\n\t\t0 pkts\/sec\t0 bytes\/sec\n\ttransmitted/);
  await type(pc, 'ping -c 1 -s 100 203.0.113.10');
  const shown = await type(fw, 'show traffic');
  expect(shown).toMatch(/^inside:\n\treceived \(in \d+\.\d{3} secs\):\n\t\t1 packets\t132 bytes\n/);
  expect(shown).toMatch(/\nGigabitEthernet0\/0:\n\treceived \(in \d+\.\d{3} secs\):\n\t\t1 packets\t146 bytes\n/);
});

it('reloads after the delay, unless it is cancelled', async () => {
  const clock = stopTheClock();
  const { fw } = await lab();
  expect(await type(fw, 'show reload')).toBe('No reload is scheduled.');
  await type(fw, 'clock set 12:00:00 20 April 2026', 'reload in 1:30 noconfirm');
  expect(await type(fw, 'show reload')).toBe('Reload scheduled for 13:30:00 UTC Mon Apr 20 (in 1 hour and 30 minutes)');
  await type(fw, 'reload cancel');
  clock.advance(2 * 3_600_000);
  expect(await type(fw, 'show nameif')).toContain('inside');
  await type(fw, 'reload in 5 save-config noconfirm', 'configure terminal', 'hostname LOST', 'end');
  clock.advance(5 * 60_000 + 1000);
  expect(fw.getPrompt()).toBe('HQ>');
  expect(await type(fw, 'enable', 'show nameif')).toContain('inside');
});

it('reloads at a time of the next 24 hours', async () => {
  const clock = stopTheClock();
  const { fw } = await lab();
  await type(fw, 'clock set 12:00:00 20 April 2026', 'reload at 00:00 noconfirm');
  expect(await type(fw, 'show reload')).toBe('Reload scheduled for 00:00:00 UTC Tue Apr 21 (in 12 hours and 0 minutes)');
  expect(await type(fw, 'reload at 00:00 May 2')).toMatch(/Invalid input/);
  clock.advance(12 * 3_600_000 + 1000);
  expect(fw.getPrompt()).toMatch(/>$/);
});

it('asks for a confirmation in a terminal, and only there', async () => {
  const { fw } = await lab();
  const shell = new AsaShell(fw);
  shell.openAtConfiguration();
  const plan = shell.interactionPlanFor('reload in 10');
  expect(plan?.steps[0]).toMatchObject({ kind: 'text', prompt: 'Proceed with reload? [confirm]' });
  expect(shell.interactionPlanFor('reload in 10 noconfirm')).toBeNull();
  expect(shell.interactionPlanFor('reload cancel')).toBeNull();
});
