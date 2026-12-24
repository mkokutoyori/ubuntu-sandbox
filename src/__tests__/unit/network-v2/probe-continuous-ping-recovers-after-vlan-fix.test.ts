/*
 * Probe — a continuous or repeated ping recovers as soon as the switch puts the host in the right VLAN. Reported: a host just cabled into the
 * wrong VLAN cannot reach the others (correct), but a `ping -t` started then kept failing after the switch port was moved into the right
 * VLAN; the command had to be typed again. Measured on every pinger that can sit behind an access port: Windows and Linux hosts, Cisco and
 * Huawei routers, a Cisco switch's SVI, across Cisco, Huawei and generic switches.
 * Measured before the fix: the EndHost stream (Windows ping / ping -t, the EndHost stream of a Linux host) kept ONE neighbour resolution per
 * next hop for the whole run and kept it when it had failed, so every later echo reused the failed ARP ("Destination host unreachable")
 * without asking the wire again. Probes spaced by an interval now each ask the neighbour cache, which solicits a FAILED neighbour again, as
 * Linux 6.1 __neigh_event_send (net/core/neighbour.c) restarts resolution for a packet meeting NUD_FAILED; probes sent back to back keep one
 * shared resolution, as the packets queued on an INCOMPLETE neighbour do. Router and SwitchSvi resolved ARP once before their loop and, when
 * it failed, returned no row at all: the CLI padded the dots afterwards, nothing was streamed and no later echo asked the wire again.
 * Discriminated with git stash of EndHost.ts, Router.ts and SwitchSvi.ts: 12 cases fall before the fix — the six host streams (Windows ping
 * and the EndHost stream of a Linux host, on the three switches), the four router cases and the two SVI cases (the "every echo is reported"
 * ones too, since the old engines reported none). Eight pass either way: the three WITNESSES "the first echoes fail while the host sits in
 * the wrong VLAN", which prove the lab isolates the VLANs; the two Linux `ping` command cases, which open a one-echo sequence per probe; and
 * the three Test-Connection -Repeat cases, which probe once per iteration and re-ARP once the 2 s neighbour queue has expired.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { HuaweiSwitch } from '@/network/devices/HuaweiSwitch';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler } from '@/events/Scheduler';
import type { Port } from '@/network/hardware/Port';
import { probeEchoes } from '@/network/devices/windows/TestConnectionProbe';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

interface Cli { executeCommand(command: string): Promise<string> | string }

const run = async (device: Cli, commands: readonly string[]): Promise<void> => {
  for (const command of commands) await device.executeCommand(command);
};

interface SwitchKind {
  readonly name: string;
  build(): { cli: Cli; target: Port; pinger: Port; isolate(): Promise<void>; moveIntoTargetVlan(): Promise<void> };
}

const SWITCHES: readonly SwitchKind[] = [
  {
    name: 'Cisco',
    build() {
      const sw = new CiscoSwitch('switch-cisco', 'SW', 26, 100, 0);
      return {
        cli: sw, target: sw.getPort('FastEthernet0/1')!, pinger: sw.getPort('FastEthernet0/2')!,
        isolate: () => run(sw, ['enable', 'configure terminal', 'vlan 10', 'exit', 'vlan 20', 'exit',
          'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 10', 'exit',
          'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 20', 'end']),
        moveIntoTargetVlan: () => run(sw, ['configure terminal', 'interface FastEthernet0/2', 'switchport access vlan 10', 'end']),
      };
    },
  },
  {
    name: 'Huawei',
    build() {
      const sw = new HuaweiSwitch('switch-huawei', 'SW', 24);
      return {
        cli: sw, target: sw.getPort('GigabitEthernet0/0/1')!, pinger: sw.getPort('GigabitEthernet0/0/2')!,
        isolate: () => run(sw, ['system-view', 'vlan batch 10 20',
          'interface GigabitEthernet0/0/1', 'port link-type access', 'port default vlan 10', 'quit',
          'interface GigabitEthernet0/0/2', 'port link-type access', 'port default vlan 20', 'quit']),
        moveIntoTargetVlan: () => run(sw, ['interface GigabitEthernet0/0/2', 'port default vlan 10', 'quit']),
      };
    },
  },
  {
    name: 'generic',
    build() {
      const sw = new GenericSwitch('switch-generic', 'SW');
      const [first, second] = sw.getPorts();
      return {
        cli: sw, target: first, pinger: second,
        isolate: () => run(sw, ['enable', 'configure terminal', 'vlan 10', 'exit', 'vlan 20', 'exit',
          `interface ${first.getName()}`, 'switchport mode access', 'switchport access vlan 10', 'exit',
          `interface ${second.getName()}`, 'switchport mode access', 'switchport access vlan 20', 'end']),
        moveIntoTargetVlan: () => run(sw, ['configure terminal', `interface ${second.getName()}`, 'switchport access vlan 10', 'end']),
      };
    },
  },
];

const MASK = new SubnetMask('255.255.255.0');

async function lab(kind: SwitchKind, pingerKind: 'windows' | 'linux') {
  const sw = kind.build();
  const target = new LinuxPC('linux-pc', 'TARGET');
  const pinger = pingerKind === 'windows' ? new WindowsPC('windows-pc', 'WIN') : new LinuxPC('linux-pc', 'PINGER');
  target.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), MASK);
  pinger.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), MASK);
  new Cable('to-target').connect(target.getPorts()[0], sw.target);
  new Cable('to-pinger').connect(pinger.getPorts()[0], sw.pinger);
  await sw.isolate();
  return { sw, pinger };
}

async function streamAcrossTheFix(pinger: WindowsPC | LinuxPC, fixAfter: number, fix: () => Promise<void>): Promise<boolean[]> {
  const outcomes: boolean[] = [];
  let fixing: Promise<void> = Promise.resolve();
  const stream = pinger as unknown as { pingStreamInSession(target: string, options: Record<string, unknown>): Promise<unknown> };
  await stream.pingStreamInSession('10.0.0.1', {
    count: 8,
    timeoutMs: 50,
    intervalMs: 0,
    onResult: (result: { success: boolean }) => {
      outcomes.push(result.success);
      if (outcomes.length === fixAfter) fixing = fix();
    },
    shouldStop: () => false,
    sleep: async () => { await fixing; },
  });
  return outcomes;
}

describe('a streaming ping (Windows ping / ping -t) recovers after the switch port joins the right VLAN', () => {
  for (const kind of SWITCHES) {
    it(`WITNESS (${kind.name} switch): the first echoes fail while the host sits in the wrong VLAN`, async () => {
      const { sw, pinger } = await lab(kind, 'windows');
      const outcomes = await streamAcrossTheFix(pinger, 99, sw.moveIntoTargetVlan);
      expect(outcomes).toEqual(Array(8).fill(false));
    }, 30_000);

    it(`Windows host on a ${kind.name} switch: the echoes after the fix succeed`, async () => {
      const { sw, pinger } = await lab(kind, 'windows');
      const outcomes = await streamAcrossTheFix(pinger, 3, sw.moveIntoTargetVlan);
      expect(outcomes.slice(0, 3)).toEqual([false, false, false]);
      expect(outcomes.slice(4)).toEqual([true, true, true, true]);
    }, 30_000);

    it(`Linux host (EndHost stream) on a ${kind.name} switch: the echoes after the fix succeed`, async () => {
      const { sw, pinger } = await lab(kind, 'linux');
      const outcomes = await streamAcrossTheFix(pinger, 3, sw.moveIntoTargetVlan);
      expect(outcomes.slice(0, 3)).toEqual([false, false, false]);
      expect(outcomes.slice(4)).toEqual([true, true, true, true]);
    }, 30_000);
  }
});

describe('the Linux ping command recovers too', () => {
  for (const kind of SWITCHES.slice(0, 2)) {
    it(`Linux ping -c on a ${kind.name} switch: replies resume once the port is moved`, async () => {
      const { sw, pinger } = await lab(kind, 'linux');
      const clock = new VirtualTimeScheduler();
      pinger.setScheduler(clock);
      const output = pinger.executeCommand('ping -c 8 -W 1 10.0.0.1');
      await clock.advanceBy(3_500);
      await sw.moveIntoTargetVlan();
      await clock.advanceBy(10_000);
      const text = String(await output);
      expect(text).toMatch(/Destination Host Unreachable|100% packet loss|errors/);
      expect(text).toMatch(/64 bytes from 10\.0\.0\.1: icmp_seq=[5-8]/);
    }, 30_000);
  }
});

interface EchoRow { success: boolean }
interface RepeatingPinger {
  executePingSequence(target: IPAddress, count: number, timeoutMs: number, source?: string, hooks?: { onResult?: (row: EchoRow) => void }): Promise<EchoRow[]>;
}

async function repeatAcrossTheFix(pinger: RepeatingPinger, fixAfter: number, fix: () => Promise<void>): Promise<boolean[]> {
  const outcomes: boolean[] = [];
  let fixing: Promise<void> = Promise.resolve();
  await pinger.executePingSequence(new IPAddress('10.0.0.1'), 8, 50, undefined, {
    onResult: (row) => {
      outcomes.push(row.success);
      if (outcomes.length === fixAfter) fixing = fix();
    },
  });
  await fixing;
  return outcomes;
}

const ROUTERS = [
  { name: 'Cisco', build: () => new CiscoRouter('R1'), enable: ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'no shutdown', 'end'] },
  { name: 'Huawei', build: () => new HuaweiRouter('R1'), enable: ['system-view', 'interface GigabitEthernet0/0/0', 'undo shutdown', 'quit', 'quit'] },
];

describe('a router\'s ping with a repeat count recovers too (IOS ping ... repeat, VRP ping -c)', () => {
  for (const kind of ROUTERS) {
    async function routerLab() {
      const sw = SWITCHES[0].build();
      const target = new LinuxPC('linux-pc', 'TARGET');
      target.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), MASK);
      const router = kind.build();
      const port = router.getPorts()[0];
      port.configureIP(new IPAddress('10.0.0.2'), MASK);
      new Cable('to-target').connect(target.getPorts()[0], sw.target);
      new Cable('to-router').connect(port, sw.pinger);
      await run(router, kind.enable);
      await sw.isolate();
      return { sw, router };
    }

    it(`${kind.name} router: every echo is reported, and fails, while its port sits in the wrong VLAN`, async () => {
      const { sw, router } = await routerLab();
      const outcomes = await repeatAcrossTheFix(router as unknown as RepeatingPinger, 99, sw.moveIntoTargetVlan);
      expect(outcomes).toEqual(Array(8).fill(false));
    }, 30_000);

    it(`${kind.name} router: the echoes after the fix succeed`, async () => {
      const { sw, router } = await routerLab();
      const outcomes = await repeatAcrossTheFix(router as unknown as RepeatingPinger, 3, sw.moveIntoTargetVlan);
      expect(outcomes.slice(0, 3)).toEqual([false, false, false]);
      expect(outcomes.slice(5)).toEqual([true, true, true]);
    }, 30_000);
  }
});

describe('a switch pinging from its SVI recovers too', () => {
  async function sviLab() {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 26, 100, 0);
    const target = new LinuxPC('linux-pc', 'TARGET');
    const keeper = new LinuxPC('linux-pc', 'KEEPER');
    target.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), MASK);
    keeper.getPorts()[0].configureIP(new IPAddress('10.0.0.3'), MASK);
    new Cable('to-target').connect(target.getPorts()[0], sw.getPort('FastEthernet0/1')!);
    new Cable('to-keeper').connect(keeper.getPorts()[0], sw.getPort('FastEthernet0/3')!);
    await run(sw, ['enable', 'configure terminal', 'vlan 10', 'exit', 'vlan 20', 'exit',
      'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 20', 'exit',
      'interface FastEthernet0/3', 'switchport mode access', 'switchport access vlan 10', 'exit',
      'interface vlan 10', 'ip address 10.0.0.254 255.255.255.0', 'no shutdown', 'end']);
    const moveIntoSviVlan = () => run(sw, ['configure terminal', 'interface FastEthernet0/1', 'switchport access vlan 10', 'end']);
    return { sw, moveIntoSviVlan };
  }

  it('Cisco switch SVI: every echo is reported, and fails, while the target sits in another VLAN', async () => {
    const { sw, moveIntoSviVlan } = await sviLab();
    const outcomes = await repeatAcrossTheFix(sw as unknown as RepeatingPinger, 99, moveIntoSviVlan);
    expect(outcomes).toEqual(Array(8).fill(false));
  }, 30_000);

  it('Cisco switch SVI: the echoes after the fix succeed', async () => {
    const { sw, moveIntoSviVlan } = await sviLab();
    const outcomes = await repeatAcrossTheFix(sw as unknown as RepeatingPinger, 3, moveIntoSviVlan);
    expect(outcomes.slice(0, 3)).toEqual([false, false, false]);
    expect(outcomes.slice(outcomes.indexOf(true))).toEqual(Array(8 - outcomes.indexOf(true)).fill(true));
    expect(outcomes.slice(-2)).toEqual([true, true]);
  }, 30_000);
});

describe('Test-Connection -Repeat probes once per iteration and recovers too', () => {
  for (const kind of SWITCHES) {
    it(`Windows host on a ${kind.name} switch: the iteration after the fix succeeds`, async () => {
      const { sw, pinger } = await lab(kind, 'windows');
      const windows = pinger as WindowsPC;
      const clock = new VirtualTimeScheduler();
      windows.setScheduler(clock);
      const target = new IPAddress('10.0.0.1');
      const iterate = async (times: number): Promise<boolean[]> => {
        const outcomes: boolean[] = [];
        for (let i = 0; i < times; i++) {
          outcomes.push(probeEchoes(windows, target, 1, {})[0].success);
          await clock.advanceBy(1_000);
        }
        return outcomes;
      };
      const before = await iterate(3);
      await sw.moveIntoTargetVlan();
      const after = await iterate(5);
      expect(before).toEqual([false, false, false]);
      expect(after.slice(-3)).toEqual([true, true, true]);
    }, 30_000);
  }
});
