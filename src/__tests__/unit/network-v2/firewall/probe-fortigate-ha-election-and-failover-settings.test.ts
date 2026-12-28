/**
 * What makes an FGCP cluster change its primary, and when.
 *
 * Authorities: FortiOS 7.6.6 administration guide "HA primary unit selection
 * criteria" (an uptime difference below `ha-uptime-diff-margin` is a tie) and
 * "Failover protection" (memory based failover, 10ms unit), "HA remote link
 * monitoring" and handbook 6.0.0 "Remote link failover" (penalty reached or
 * exceeded, flip timer, only the primary probes), "Link failover"
 * (`link-failed-signal`), Fortinet community "HA override wait timer" (only after
 * a boot) and "Fine tune the HA cluster failover times" (`failover-hold-time`),
 * CLI reference 7.6.7 for ranges and defaults.
 *
 * 15 of the 22 cases fall on c73856944. The 7 that pass either way: the witness (the
 * highest priority wins), the older peer that keeps the role, the 10 s margin (the
 * incumbent always stayed), gratuitous ARP enabled, both members short of memory or
 * below the threshold, ICMP picked up when asked (it always was), and the hidden
 * settings (they did not exist, so they were refused already).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { ETHERTYPE_ARP } from '@/network/core/types';
import { Cable } from '@/network/hardware/Cable';
import type { Port } from '@/network/hardware/Port';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

const type = async (device: Cli, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
};

let clock: VirtualTimeScheduler;

beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const pass = async (seconds: number): Promise<void> => {
  for (let i = 0; i < seconds; i++) { clock.advance(1000); await new Promise((resolve) => setImmediate(resolve)); }
};

const plug = (from: Port | undefined, to: Port | undefined): Cable => {
  const cable = new Cable('c');
  cable.connect(from!, to!);
  return cable;
};

const HA = ['set group-name "C"', 'set mode a-p', 'set password "HALab2026!"', 'set hbdev "port5" 50', 'set hb-interval 10'];

async function cluster(common: string[] = [], onlyA: string[] = []) {
  const [a, b] = ['A', 'B'].map((name) => new FortiGate('firewall-fortinet', name, 0, 0));
  const wan = new GenericSwitch('switch-generic', 'WAN', 8, 0, 0);
  const target = new LinuxPC('linux-pc', 'TARGET');
  const heartbeat = plug(a.getPort('port5'), b.getPort('port5'));
  const uplink = plug(a.getPort('port1'), wan.getPort('eth0'));
  plug(b.getPort('port1'), wan.getPort('eth1'));
  const targetCable = plug(target.getPort('eth0'), wan.getPort('eth2'));
  await type(target, 'sudo ip addr add 10.0.0.9/24 dev eth0', 'sudo ip link set eth0 up');
  for (const [index, unit] of [a, b].entries()) {
    await type(unit, 'config system interface', 'edit "port1"', 'set mode static', 'set ip 10.0.0.1 255.255.255.0', 'next', 'end',
      'config system ha', ...HA, `set priority ${200 - index * 100}`, ...common, ...(index === 0 ? onlyA : []), 'end');
  }
  await pass(5);
  return { a, b, wan, uplink, heartbeat, targetCable, target };
}

const status = (unit: FortiGate) => type(unit, 'get system ha status');
const isPrimary = async (unit: FortiGate): Promise<boolean> => (await status(unit)).includes('vcluster 1: work');
const powerCycle = async (unit: FortiGate, offFor: number): Promise<void> => { unit.powerOff(); await pass(offFor); unit.powerOn(); await pass(5); };

describe('the age of the members', () => {
  it('witness: the highest priority wins a cluster formed at once', async () => {
    const { a, b } = await cluster();
    expect(await isPrimary(a)).toBe(true);
    expect(await isPrimary(b)).toBe(false);
  });

  it('a unit back within five minutes takes the role again by its priority', async () => {
    const { a } = await cluster();
    await powerCycle(a, 60);
    expect(await isPrimary(a)).toBe(true);
    expect(await status(a)).toContain('because its override priority is larger than peer member');
  });

  it('a unit back after a longer life of its peer stays subordinate', async () => {
    const { a, b } = await cluster();
    await pass(300);
    await powerCycle(a, 60);
    expect(await isPrimary(b)).toBe(true);
    expect(await status(b)).toContain('because its uptime is larger than peer member');
  });

  it('ha-uptime-diff-margin moves the limit', async () => {
    const { a, b } = await cluster(['set ha-uptime-diff-margin 10']);
    await powerCycle(a, 60);
    expect(await isPrimary(b)).toBe(true);
  });

  it('an order to fail over that is withdrawn gives the role back to the priority', async () => {
    const { a, b } = await cluster();
    await type(a, 'execute ha failover set 1', 'y');
    await pass(5);
    expect(await isPrimary(b)).toBe(true);
    await type(a, 'execute ha failover unset 1', 'y');
    await pass(5);
    expect(await isPrimary(a)).toBe(true);
  });
});

describe('the delays', () => {
  it('a lone unit that joins a cluster waits hello-holddown, then works', async () => {
    const unit = new FortiGate('firewall-fortinet', 'A', 0, 0);
    await type(unit, 'config system ha', ...HA, 'end');
    await pass(18);
    expect(await isPrimary(unit)).toBe(false);
    await pass(4);
    expect(await isPrimary(unit)).toBe(true);
  });

  it('failover-hold-time delays the takeover of a dead primary', async () => {
    const { a, b } = await cluster(['set failover-hold-time 30']);
    a.powerOff();
    await pass(25);
    expect(await isPrimary(b)).toBe(false);
    await pass(20);
    expect(await isPrimary(b)).toBe(true);
  });

  it('override-wait-time holds the preferred unit after a boot only', async () => {
    const { a, b, uplink, wan } = await cluster(['set override enable', 'set override-wait-time 120', 'set monitor "port1"']);
    await powerCycle(a, 30);
    expect(await isPrimary(b)).toBe(true);
    await pass(120);
    expect(await isPrimary(a)).toBe(true);
    uplink.disconnect();
    await pass(5);
    expect(await isPrimary(b)).toBe(true);
    plug(a.getPort('port1'), wan.getPort('eth0'));
    await pass(5);
    expect(await isPrimary(a)).toBe(true);
  });

  it('the 10ms unit detects a dead primary within a fraction of a second', async () => {
    const { a, b } = await cluster(['set hb-interval 2', 'set hb-interval-in-milliseconds 10ms', 'set hb-lost-threshold 2']);
    a.powerOff();
    clock.advance(100);
    expect(await isPrimary(b)).toBe(true);
  });
});

describe('remote IP monitoring', () => {
  const PING = ['set pingserver-monitor-interface "port1"', 'set pingserver-failover-threshold 5', 'set pingserver-flip-timeout 6'];
  const monitor = (unit: FortiGate, weight: number) => type(unit, 'config system link-monitor', 'edit "m"', 'set srcintf "port1"', 'set server "10.0.0.9"',
    'set failtime 2', 'set recoverytime 2', `set ha-priority ${weight}`, 'next', 'end');

  it('a penalty below the threshold changes nothing, one that reaches it fails over', async () => {
    const { a, b, targetCable } = await cluster(PING);
    await monitor(a, 4);
    await pass(5);
    targetCable.disconnect();
    await pass(10);
    expect(await isPrimary(a)).toBe(true);
    await type(a, 'config system link-monitor', 'edit "m"', 'set ha-priority 5', 'next', 'end');
    await pass(10);
    expect(await isPrimary(b)).toBe(true);
    expect(await status(b)).toMatch(/because the value 0 of link-failure \+ pingsvr-failure is less than peer member/);
  });

  it('the new primary keeps the role until the flip timer ends, even when it loses the server too', async () => {
    const { a, b, targetCable } = await cluster(PING);
    await monitor(a, 5);
    await pass(5);
    await monitor(b, 5);
    targetCable.disconnect();
    await pass(10);
    expect(await isPrimary(b)).toBe(true);
    await pass(330);
    expect(await isPrimary(b)).toBe(true);
    await pass(60);
    expect(await isPrimary(a)).toBe(true);
  });

  it('without the forced reset the old primary keeps its penalty until it is lifted by hand', async () => {
    const { a, b, target, wan, targetCable } = await cluster([...PING, 'set override enable', 'set pingserver-secondary-force-reset disable']);
    await monitor(a, 5);
    await pass(5);
    targetCable.disconnect();
    await pass(10);
    plug(target.getPort('eth0'), wan.getPort('eth2'));
    await pass(400);
    expect(await isPrimary(b)).toBe(true);
    await type(a, 'diagnose sys ha pingsvr-secondary-force-reset');
    await pass(5);
    expect(await isPrimary(a)).toBe(true);
  });

  it('a subordinate sends no probe, and ha-priority is a member own setting', async () => {
    const { a, b } = await cluster(PING);
    await monitor(a, 7);
    await pass(10);
    expect(await type(b, 'show system link-monitor')).toContain('set server "10.0.0.9"');
    expect(await type(b, 'show system link-monitor')).not.toContain('ha-priority');
    expect(b.getLinkMonitors().statuses()[0].servers[0].sent).toBe(0);
    expect(a.getLinkMonitors().statuses()[0].servers[0].received).toBeGreaterThan(5);
  });
});

describe('memory based failover', () => {
  const MEMORY = ['set memory-based-failover enable', 'set memory-failover-monitor-period 20'];

  it('fails over once the threshold has been exceeded for the whole period', async () => {
    const { a, b } = await cluster([], [...MEMORY, 'set memory-failover-threshold 5']);
    await pass(10);
    expect(await isPrimary(a)).toBe(true);
    await pass(20);
    expect(await isPrimary(b)).toBe(true);
    expect(await status(b)).toContain('because there is high memory usage on peer member');
  });

  it('does nothing when both members exceed it, or below the conserve mode threshold', async () => {
    const both = await cluster([...MEMORY, 'set memory-failover-threshold 5']);
    await pass(40);
    expect(await isPrimary(both.a)).toBe(true);
    const calm = await cluster(MEMORY);
    await pass(40);
    expect(await isPrimary(calm.a)).toBe(true);
  });
});

describe('what the takeover does', () => {
  it('link-failed-signal drops the links of the former primary for a second, not its heartbeat', async () => {
    const { a, b, wan } = await cluster(['set link-failed-signal enable']);
    await type(a, 'execute ha failover set 1', 'y');
    let dark = 0;
    for (let i = 0; i < 40; i++) {
      clock.advance(100);
      if (!wan.getPort('eth0')!.isOperationallyUp()) dark++;
      expect(b.getPort('port5')!.isOperationallyUp()).toBe(true);
    }
    expect(dark).toBeGreaterThanOrEqual(9);
    expect(dark).toBeLessThanOrEqual(11);
    expect(await isPrimary(b)).toBe(true);
  });

  it.each([['enable', true], ['disable', false]] as const)('gratuitous-arps %s', async (value, sent) => {
    const { a, b } = await cluster([`set gratuitous-arps ${value}`]);
    const emitted = vi.spyOn(b.getPort('port1')!, 'sendFrame');
    a.powerOff();
    await pass(12);
    expect(await isPrimary(b)).toBe(true);
    expect(emitted.mock.calls.some(([frame]) => frame.etherType === ETHERTYPE_ARP)).toBe(sent);
  });
});

describe('session pickup', () => {
  async function carried(...settings: string[]) {
    const lab = await cluster(['set session-pickup enable', ...settings]);
    const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
    const pc = new LinuxPC('linux-pc', 'PC');
    for (const [index, unit] of [lab.a, lab.b].entries()) plug(unit.getPort('port2'), lan.getPort(`eth${index}`));
    plug(pc.getPort('eth0'), lan.getPort('eth2'));
    await type(lab.a, 'config system interface', 'edit "port2"', 'set mode static', 'set ip 192.168.9.1 255.255.255.0', 'next', 'end',
      'config firewall policy', 'edit 1', 'set srcintf "port2"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept',
      'set schedule "always"', 'set service "ALL"', 'next', 'end');
    await type(pc, 'sudo ip addr add 192.168.9.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.9.1');
    await type(lab.target, 'sudo ip route add default via 10.0.0.1', 'nc -lk 7000 &');
    await pass(3);
    const ping = pc.executeCommand('ping -c 1 10.0.0.9');
    await pass(2);
    await ping;
    await type(pc, 'nc -z 10.0.0.9 7000');
    const protocols = async (): Promise<number[]> => {
      await pass(2);
      return [...new Set(lab.b.getSessionTable().view().all().map((session) => session.c2s.protocol))].sort();
    };
    return { protocols };
  }

  it('leaves ICMP aside unless asked', async () => {
    expect(await (await carried()).protocols()).not.toContain(1);
  });

  it('takes ICMP with session-pickup-connectionless', async () => {
    expect(await (await carried('set session-pickup-connectionless enable')).protocols()).toContain(1);
  });

  it('waits thirty seconds with session-pickup-delay, and says so', async () => {
    const { a } = await cluster(['set session-pickup enable', 'set session-pickup-delay enable']);
    expect(await status(a)).toContain('ses_pickup: enable, ses_pickup_delay=enable');
    const { protocols } = await carried('set session-pickup-connectionless enable', 'set session-pickup-delay enable');
    expect(await protocols()).toEqual([]);
    await pass(30);
    expect(await protocols()).toContain(1);
  });
});

it('hides a setting whose master switch is off', async () => {
  const unit = new FortiGate('firewall-fortinet', 'A', 0, 0);
  await type(unit, 'config system ha');
  for (const line of ['set override-wait-time 5', 'set session-pickup-delay enable', 'set memory-failover-threshold 50', 'set pingserver-flip-timeout 6']) {
    expect(await type(unit, line)).toMatch(/parse error/);
  }
});
