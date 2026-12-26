/**
 * Cutting and restoring the power of a Cisco router booted nothing: the buffer
 * and the unsaved configuration stayed in RAM, no %SYS-5-RESTART was written
 * and the syslog host heard nothing; only `reload` booted. A switch did lose
 * its RAM but gave back only a part of its saved configuration (no
 * `logging host`, no trunk allowed list, no alias, no speed), after a power cut
 * as after a `reload`. `show version` of a router never said why it started.
 *
 * Authority: Cisco IOS Security Command Reference S-Z 2024, `show version`
 * samples ("System returned to ROM by power-on" / "by reload").
 *
 * Discrimination against the parent tree: 7 of the 8 cases fall. The one that
 * passes either way is the witness "powering on a running router".
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '../../support/productionDefaults';

type Cli = { executeCommand(line: string): Promise<string>; powerOff(): void; powerOn(): void };

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let out = '';
  for (const line of lines) out = await device.executeCommand(line);
  return out;
}

function cable(id: string, a: { getPort(n: string): unknown }, pa: string, b: { getPort(n: string): unknown }, pb: string): void {
  new Cable(id).connect(a.getPort(pa) as never, b.getPort(pb) as never);
}

function cutThePower(device: Cli): void {
  device.powerOff();
  device.powerOn();
}

const SAVE = ['copy running-config startup-config', ''];

async function routerWithCollector(): Promise<{ router: CiscoRouter; collector: LinuxServer }> {
  const router = new CiscoRouter('R1');
  const collector = new LinuxServer('linux-server', 'LOGS');
  cable('c', router, 'GigabitEthernet0/0', collector, 'eth0');
  await collector.executeCommand('ip addr add 10.0.0.9/24 dev eth0');
  await collector.executeCommand('ip link set eth0 up');
  await collector.executeCommand('printf \'module(load="imudp")\\ninput(type="imudp" port="514")\\n:fromhost-ip, isequal, "10.0.0.1" /var/log/r1.log\\n\' > /etc/rsyslog.d/10-r1.conf');
  await collector.executeCommand('systemctl restart rsyslog');
  await type(router, 'enable', 'configure terminal', 'hostname SAVED', 'interface GigabitEthernet0/0',
    'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit', 'logging host 10.0.0.9', 'end', ...SAVE);
  return { router, collector };
}

let clock: VirtualTimeScheduler;

describe('a Cisco device boots when the power returns', () => {
  beforeEach(() => {
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    restoreProductionDefaults();
  });

  it('the router forgets its buffer and announces its restart', async () => {
    const { router } = await routerWithCollector();
    await type(router, 'send log BEFORE-THE-CUT');
    cutThePower(router);
    const log = await type(router, 'enable', 'show logging');
    expect(log).not.toContain('BEFORE-THE-CUT');
    expect(log).toContain('%SYS-5-CONFIG_I: Configured from memory by console');
    expect(log).toContain('%SYS-5-RESTART: System restarted --');
    expect(log).toContain('%LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up');
    expect(log).not.toContain('Interface GigabitEthernet0/1, changed state to up');
  });

  it('the router comes back with what was saved, not with what was only typed', async () => {
    const { router } = await routerWithCollector();
    await type(router, 'configure terminal', 'hostname UNSAVED', 'end');
    cutThePower(router);
    expect(router.getHostname()).toBe('SAVED');
    expect(await type(router, 'enable', 'show running-config')).toContain('ip address 10.0.0.1 255.255.255.0');
  });

  it('the syslog host receives the restart over the wire', async () => {
    const { router, collector } = await routerWithCollector();
    const before = await collector.executeCommand('cat /var/log/r1.log');
    expect(before).toContain('%SYS-5-CONFIG_I');
    cutThePower(router);
    expect(await collector.executeCommand('cat /var/log/r1.log')).toContain('%SYS-5-RESTART: System restarted --');
  });

  it('show version says why the router started', async () => {
    const { router } = await routerWithCollector();
    cutThePower(router);
    expect(await type(router, 'enable', 'show version')).toContain('System returned to ROM by power-on');
    await type(router, 'reload', '');
    expect(await type(router, 'enable', 'show version')).toMatch(/^System returned to ROM by reload/m);
  });

  it('the router looks for the time again', async () => {
    const { router, collector } = await routerWithCollector();
    await collector.executeCommand('printf "local stratum 8\\nallow all\\n" >> /etc/chrony/chrony.conf; systemctl restart chrony');
    await type(router, 'configure terminal', 'ntp server 10.0.0.9', 'end', 'write memory');
    clock.advance(600_000);
    expect(await type(router, 'show ntp status')).toContain('Clock is synchronized');
    cutThePower(router);
    expect(await type(router, 'enable', 'show ntp status')).toContain('Clock is unsynchronized');
    clock.advance(1_200_000);
    expect(await type(router, 'show ntp status')).toContain('Clock is synchronized');
  });

  it.each(['power', 'reload'])('the switch gives back its whole saved configuration (%s)', async (how) => {
    const sw = new CiscoSwitch('switch-cisco', 'SW1', 8);
    await type(sw, 'enable', 'configure terminal', 'hostname SAVED', 'logging host 10.0.0.9',
      'alias exec sib show ip interface brief', 'interface FastEthernet0/3', 'switchport mode trunk',
      'switchport trunk allowed vlan 10,20', 'speed 100', 'exit', 'interface FastEthernet0/4', 'shutdown', 'end', ...SAVE);
    const saved = await type(sw, 'show running-config');
    expect(saved).toContain('logging host 10.0.0.9');
    if (how === 'power') cutThePower(sw); else await type(sw, 'reload', '');
    expect(await type(sw, 'enable', 'show running-config')).toBe(saved);
    const log = await type(sw, 'show logging');
    expect(log).toContain('%SYS-5-RESTART: System restarted --');
    expect(log).not.toContain('Interface FastEthernet0/4, changed state to up');
    expect(await type(sw, 'show version')).toMatch(how === 'power' ? /ROM by power-on/ : /ROM by reload/);
  });

  it('witness: powering on a running router changes nothing', async () => {
    const { router } = await routerWithCollector();
    await type(router, 'configure terminal', 'hostname UNSAVED', 'end');
    router.powerOn();
    expect(router.getHostname()).toBe('UNSAVED');
    expect(await type(router, 'show logging')).not.toContain('%SYS-5-RESTART');
  });
});
