/**
 * `config firewall multicast-policy` and `config router multicast / set multicast-routing` were
 * absent: the real 7.6.2 build (vrnetlab image) accepts the table, with srcintf, dstintf, srcaddr
 * and dstaddr mandatory (`next` answers `node_check_object fail! for srcintf` then
 * `Attribute 'srcintf' MUST be set.`), snat-ip only once snat is enabled, start-port/end-port
 * only once a protocol is set. Firewall had no multicast forwarding path at all: a group
 * datagram that reached it was handled as unicast transit and died at the route lookup.
 *
 * Discriminated with `git stash push -- src/network/`: 6 of 11 cases fall (the five configuration cases and the positive forwarding case).
 * The five that pass either way are named: the witness (unicast crosses) and the four refusal twins of the positive case (no multicast-routing,
 * deny, another srcintf, a protocol that does not match) — before the change nothing was replicated at all, so they hold the engine's refusals, not the absence of one. Sources: the captured
 * `set ?`/`show full` of the real box; the forwarding rules (routing enabled, reverse-path check
 * of the source on the arrival interface, first matching policy by id, TTL decrement, MAC
 * 01:00:5e of the group) are the documented FortiOS multicast-routing behaviour and are NOT
 * measured on the container, which has no second host to receive on. A group is replicated only toward a dstintf where an IGMP
 * membership report for it was heard within 260 s (RFC 2236 membership interval) and not followed by a leave. Not evaluated:
 * PIM neighbours and rendezvous points, utm-status and logtraffic all, refused with the reason.
 *
 * Witness: the lab itself passes unicast between port1 and port2 (case « unicast crosses »).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import type { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

function run(sh: FortiShell, ...lines: string[]): string {
  let last = '';
  for (const line of lines) last = sh.execute(line);
  return last;
}

async function lab(options: { routing?: boolean; policy?: string[] } = {}) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = fw.getShell() as FortiShell;
  const sender = new LinuxPC('linux-pc', 'S', 200, 0);
  const receiver = new LinuxPC('linux-pc', 'R', 200, 100);
  sender.powerOn();
  receiver.powerOn();
  new Cable('c1').connect(fw.getPort('port1')!, sender.getPorts()[0]);
  new Cable('c2').connect(fw.getPort('port2')!, receiver.getPorts()[0]);
  run(sh, 'config system interface',
    'edit "port1"', 'set mode static', 'set ip 10.1.1.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port2"', 'set mode static', 'set ip 10.2.2.1 255.255.255.0', 'set allowaccess ping', 'next', 'end');
  run(sh, 'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"',
    'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end');
  if (options.routing !== false) run(sh, 'config router multicast', 'set multicast-routing enable', 'end');
  const policy = options.policy ?? [
    'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"'];
  run(sh, 'config firewall multicast-policy', 'edit 1', ...policy, 'next', 'end');
  await sender.executeCommand('sudo ip link set eth0 up');
  await sender.executeCommand('sudo ip addr add 10.1.1.10/24 dev eth0');
  await sender.executeCommand('sudo ip route add default via 10.1.1.1');
  await receiver.executeCommand('sudo ip link set eth0 up');
  await receiver.executeCommand('sudo ip addr add 10.2.2.10/24 dev eth0');
  await receiver.executeCommand('sudo ip route add default via 10.2.2.1');
  return { fw, sh, sender, receiver };
}

function framesTo(fw: FortiGate, iface: string): number {
  return fw.getPort(iface)!.getCounters().framesOut;
}

describe('firewall multicast-policy: configuration', () => {
  it('the entry is accepted and rendered', async () => {
    const { sh } = await lab();
    const shown = sh.execute('show firewall multicast-policy');
    expect(shown).toContain('edit 1');
    expect(shown).toContain('set srcintf "port1"');
    expect(shown).toContain('set dstintf "port2"');
  });

  it('an entry without srcintf is refused at next', () => {
    const sh = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell() as FortiShell;
    const answer = run(sh, 'config firewall multicast-policy', 'edit 9', 'next');
    expect(answer).toContain("Attribute 'srcintf' MUST be set.");
  });

  it('snat-ip exists only once snat is enabled', () => {
    const sh = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell() as FortiShell;
    run(sh, 'config firewall multicast-policy', 'edit 9');
    expect(sh.execute('set snat-ip 10.9.9.9')).toContain('command parse error');
    run(sh, 'set snat enable');
    expect(sh.execute('set snat-ip 10.9.9.9')).not.toContain('command parse error');
  });

  it('start-port exists only once a protocol is set', () => {
    const sh = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell() as FortiShell;
    run(sh, 'config firewall multicast-policy', 'edit 9');
    expect(sh.execute('set start-port 5')).toContain('command parse error');
    run(sh, 'set protocol 17');
    expect(sh.execute('set start-port 5')).not.toContain('command parse error');
  });

  it('utm-status enable is refused with its reason', () => {
    const sh = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell() as FortiShell;
    run(sh, 'config firewall multicast-policy', 'edit 9');
    expect(sh.execute('set utm-status enable')).toMatch(/IPS|inspection/);
  });
});

describe('firewall multicast-policy: forwarding', () => {
  const group = '239.1.1.1';

  async function received(labo: Awaited<ReturnType<typeof lab>>, join = true): Promise<string> {
    if (join) await labo.receiver.executeCommand(`sudo ip maddr add ${group} dev eth0`);
    await labo.sender.executeCommand(`ping -c 1 -t 5 ${group}`);
    return labo.receiver.executeCommand('ip -s link show eth0');
  }

  it('unicast crosses (witness)', async () => {
    const labo = await lab();
    expect(await labo.sender.executeCommand('ping -c 1 10.2.2.10')).toContain('1 received');
  }, 25000);

  it('a matching policy replicates the group toward its dstintf', async () => {
    const labo = await lab();
    const before = framesTo(labo.fw, 'port2');
    await received(labo);
    expect(framesTo(labo.fw, 'port2')).toBeGreaterThan(before);
  }, 25000);

  it('without multicast-routing nothing is replicated', async () => {
    const labo = await lab({ routing: false });
    const before = framesTo(labo.fw, 'port2');
    await received(labo);
    expect(framesTo(labo.fw, 'port2')).toBe(before);
  }, 25000);

  it('without a member on the dstintf nothing is replicated', async () => {
    const labo = await lab();
    const before = framesTo(labo.fw, 'port2');
    await received(labo, false);
    expect(framesTo(labo.fw, 'port2')).toBe(before);
  }, 25000);

  it('a multicast-address range that excludes the group replicates nothing (the default all is the positive twin)', async () => {
    const make = (range: string) => lab({ policy: ['set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', `set dstaddr "${range}"`] });
    const holds = await make('OSPF');
    const before = framesTo(holds.fw, 'port2');
    await received(holds);
    expect(framesTo(holds.fw, 'port2')).toBe(before);
  }, 25000);

  it('a deny policy replicates nothing', async () => {
    const labo = await lab({ policy: ['set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action deny'] });
    const before = framesTo(labo.fw, 'port2');
    await received(labo);
    expect(framesTo(labo.fw, 'port2')).toBe(before);
  }, 25000);

  it('a policy bound to another srcintf replicates nothing', async () => {
    const labo = await lab({ policy: ['set srcintf "port2"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"'] });
    const before = framesTo(labo.fw, 'port2');
    await received(labo);
    expect(framesTo(labo.fw, 'port2')).toBe(before);
  }, 25000);

  it('a protocol that does not match replicates nothing', async () => {
    const labo = await lab({ policy: ['set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"', 'set protocol 17'] });
    const before = framesTo(labo.fw, 'port2');
    await received(labo);
    expect(framesTo(labo.fw, 'port2')).toBe(before);
  }, 25000);
});

describe('firewall multicast-address', () => {
  it('ships the six predefined ranges of the real box', () => {
    const sh = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell() as FortiShell;
    const shown = sh.execute('show firewall multicast-address');
    for (const name of ['all', 'all_hosts', 'all_routers', 'Bonjour', 'EIGRP', 'OSPF']) expect(shown).toContain(`edit "${name}"`);
  });

  it('end below start is refused at next', () => {
    const sh = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell() as FortiShell;
    const answer = run(sh, 'config firewall multicast-address', 'edit "m2"', 'set start-ip 224.1.1.5', 'set end-ip 224.1.1.1', 'next');
    expect(answer).toBe('end-ip is smaller than start-ip.\nobject check operator error, -45, discard the setting\nCommand fail. Return code 1');
  });

  it('broadcastmask swaps the range for a subnet', () => {
    const sh = new FortiGate('firewall-fortinet', 'FGT', 0, 0).getShell() as FortiShell;
    run(sh, 'config firewall multicast-address', 'edit "m1"', 'set type broadcastmask');
    expect(sh.execute('set start-ip 224.1.1.9')).toContain("command parse error before 'start-ip'");
    expect(sh.execute('set subnet 10.0.0.0 255.255.255.0')).toBe('');
  });
});
