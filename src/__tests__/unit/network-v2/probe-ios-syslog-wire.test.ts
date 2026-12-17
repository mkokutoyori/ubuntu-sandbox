/**
 * Probe — what an IOS router puts on the wire for a remote syslog host, read on a
 * real rsyslog collector (imudp, /var/log/syslog).
 *
 * Measured before the fix: the collector line read `Dec 17 13:17:57 R1-PROD %SYS-5-CONFIG_I: ...`,
 * an RFC 3164 header the router never writes. IOS sends `<PRI>` followed by the syslog counter
 * (`logging message-counter syslog`, "enabled by default"), the origin identifier when
 * `logging origin-id` is set ("added to the beginning of all syslog messages sent to remote
 * hosts"), then the buffer line itself, timestamp included — Cisco IOS Embedded Syslog Manager
 * command reference (official_docs/cisco/ios-management), syslog-ng scl/cisco/plugin.conf
 * (`<pri>(sequence: )?(origin: )?(timestamp? timezone?: )?%msg`). `logging origin-id` was stored
 * and rendered but never evaluated, the trap stream was gated by the buffer threshold, and the
 * per-host discriminator of `logging host ... discriminator` never filtered what was sent.
 *
 * Discrimination with `git stash`: 8 of the 9 cases fall before the fix. The one that passes
 * either way is the witness that the local buffer line keeps its own form (no counter, no origin).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

async function lab(...logging: string[]): Promise<{ router: CiscoRouter; collector: LinuxServer }> {
  const collector = new LinuxServer('linux-server', 'collector', 0, 0);
  collector.powerOn();
  const router = new CiscoRouter('R1', 0, 0);
  router.powerOn();
  new Cable('wire').connect(router.getPort('GigabitEthernet0/0')!, collector.getPort('eth0')!);
  collector.getPort('eth0')!.configureIP(new IPAddress('192.168.100.50'), new SubnetMask('255.255.255.0'));
  await collector.executeCommand("sed -i 's/^#module(load=\"imudp\")/module(load=\"imudp\")/' /etc/rsyslog.conf");
  await collector.executeCommand("sed -i 's/^#input(type=\"imudp\" port=\"514\")/input(type=\"imudp\" port=\"514\")/' /etc/rsyslog.conf");
  await collector.executeCommand('systemctl restart rsyslog');
  await configure(router, 'interface GigabitEthernet0/0', 'ip address 192.168.100.1 255.255.255.0', 'no shutdown', 'exit',
    'hostname R1-PROD', 'logging host 192.168.100.50', ...logging);
  return { router, collector };
}

async function configure(router: CiscoRouter, ...lines: string[]): Promise<void> {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await router.executeCommand(line);
  await new Promise((settle) => setTimeout(settle, 30));
}

async function received(collector: LinuxServer, pattern: string): Promise<string[]> {
  const out = await collector.executeCommand(`grep '${pattern}' /var/log/syslog`);
  return out.split('\n').filter((line) => line.includes(pattern));
}

const IOS_TIMESTAMP = String.raw`\*\w{3} [ \d]\d \d\d:\d\d:\d\d\.\d{3}`;

describe('the line an IOS router sends to its syslog host', () => {
  it('carries the syslog counter then the buffer line, and no host name', async () => {
    const { collector } = await lab();
    const [line] = await received(collector, 'CONFIG_I');
    expect(line).toMatch(new RegExp(String.raw`192\.168\.100\.1 \d+: ${IOS_TIMESTAMP}: %SYS-5-CONFIG_I: Configured from console by console$`));
    expect(line).not.toContain('R1-PROD');
  }, 30_000);

  it('counts one more line for every message sent', async () => {
    const { router, collector } = await lab();
    await configure(router, 'ip domain name mirabelle.lan');
    const counters = (await received(collector, 'CONFIG_I')).map((line) => Number(/ (\d+): \*/.exec(line)?.[1]));
    expect(counters).toHaveLength(2);
    expect(counters[1]).toBeGreaterThan(counters[0]);
  }, 30_000);

  it('drops the counter after `no logging message-counter syslog`', async () => {
    const { collector } = await lab('no logging message-counter syslog');
    const [line] = await received(collector, 'CONFIG_I');
    expect(line).toMatch(new RegExp(String.raw`192\.168\.100\.1 ${IOS_TIMESTAMP}: %SYS-5-CONFIG_I`));
  }, 30_000);

  it('puts the host name first with `logging origin-id hostname`', async () => {
    const { collector } = await lab('logging origin-id hostname');
    const [line] = await received(collector, 'CONFIG_I');
    expect(line).toMatch(new RegExp(String.raw` \d+: R1-PROD: ${IOS_TIMESTAMP}: %SYS-5-CONFIG_I`));
  }, 30_000);

  it('puts the source address first with `logging origin-id ip`', async () => {
    const { collector } = await lab('logging origin-id ip');
    const [line] = await received(collector, 'CONFIG_I');
    expect(line).toMatch(new RegExp(String.raw` \d+: 192\.168\.100\.1: ${IOS_TIMESTAMP}: %SYS-5-CONFIG_I`));
  }, 30_000);

  it('puts the configured text first with `logging origin-id string`', async () => {
    const { collector } = await lab('logging origin-id string MIRABELLE');
    const [line] = await received(collector, 'CONFIG_I');
    expect(line).toMatch(new RegExp(String.raw` \d+: MIRABELLE: ${IOS_TIMESTAMP}: %SYS-5-CONFIG_I`));
  }, 30_000);

  it('sends at the trap level even when the buffer keeps less', async () => {
    const { router, collector } = await lab('logging buffered warnings', 'logging trap informational');
    expect(await router.executeCommand('show logging | include CONFIG_I')).not.toContain('CONFIG_I');
    expect(await received(collector, 'CONFIG_I')).toHaveLength(1);
  }, 30_000);

  it('lets the discriminator of `logging host` filter what is sent, and only that', async () => {
    const { router, collector } = await lab('logging discriminator NOCFG mnemonics drops CONFIG_I',
      'no logging host 192.168.100.50', 'logging host 192.168.100.50 discriminator NOCFG');
    await configure(router, 'interface GigabitEthernet0/1', 'no shutdown', 'shutdown');
    expect(await received(collector, 'CONFIG_I')).toEqual([]);
    expect(await received(collector, '%LINK-5-CHANGED: Interface GigabitEthernet0/1')).toHaveLength(1);
  }, 30_000);

  it('keeps the local buffer line free of counter and origin', async () => {
    const { router } = await lab('logging origin-id hostname');
    const buffer = await router.executeCommand('show logging | include CONFIG_I');
    expect(buffer).toMatch(new RegExp(String.raw`^${IOS_TIMESTAMP}: %SYS-5-CONFIG_I`, 'm'));
  }, 30_000);
});
