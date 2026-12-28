/**
 * OSPF graceful restart: a FortiGate that restarts, IOS and VRP routers that help.
 *
 * Authorities. RFC 3623 and RFC 5187 (docs/rfc/ospf), RFC 5250 for the opaque
 * capability. Cisco IOS IP Routing: OSPF Command Reference (`nsf cisco`, `nsf
 * ietf`, `show ip ospf nsf`, and `router-id`, which waits for a process restart
 * once there are neighbours). FortiOS 7.6.7 CLI reference (`restart-mode`,
 * `restart-period`, `restart-on-topology-change`), docs.fortinet.com 7.4.3
 * administration guide "OSPF graceful restart upon a topology change" (the
 * neighbour stays `Full` with a starred dead time) and the Fortinet technical
 * tip on `execute router clear ospf process`, which never sends the opaque LSA
 * when `execute router restart` and a cluster failover do. VRP: the
 * `graceful-restart` pages of the S600-E command reference (period 1-1800 s,
 * 120 by default, the opaque capability first).
 *
 * 18 of the 20 cases fall on 6a395b815, where the settings were stored without
 * effect, where the FortiGate loopback stayed out of OSPF and where `clear ip
 * ospf process` and `reset ospf process` restarted nothing. The two that pass
 * either way are the refusals: `refuses to help once nsf ietf helper disable is
 * typed` and `does not keep the route when the FortiGate is not configured for
 * it`; the case that keeps the route in the same lab is what makes them speak.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { Cable } from '@/network/hardware/Cable';
import { lsaBodyBytes } from '@/network/ospf/checksum';
import type { Router } from '@/network/devices/Router';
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

const GRACEFUL = ['set restart-mode graceful-restart'];

const fortigate = async (name: string, address: string, id: string, restart: readonly string[], priority = 1): Promise<FortiGate> => {
  const device = new FortiGate('firewall-fortinet', name, 0, 0);
  await type(device, 'config system interface', 'edit "port1"', 'set mode static', `set ip ${address} 255.255.255.0`, 'set allowaccess ping', 'next',
    'edit "lo9"', 'set type loopback', 'set vdom root', 'set ip 172.16.9.1 255.255.255.255', 'next', 'end',
    'config router ospf', `set router-id ${id}`, ...restart, 'config area', 'edit 0.0.0.0', 'next', 'end',
    'config network', 'edit 1', 'set prefix 10.0.0.0 255.255.255.0', 'next', 'edit 2', 'set prefix 172.16.9.1 255.255.255.255', 'next', 'end',
    'config ospf-interface', 'edit "p1"', 'set interface "port1"', `set priority ${priority}`, 'next', 'end', 'end');
  return device;
};

const cisco = async (name: string, address: string, id: string, ...process: string[]): Promise<CiscoRouter> => {
  const device = new CiscoRouter(name);
  await type(device, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', `ip address ${address} 255.255.255.0`, 'no shutdown', 'exit',
    'router ospf 1', `router-id ${id}`, 'network 10.0.0.0 0.0.0.255 area 0', ...process, 'end');
  return device;
};

const segment = (...ports: Array<{ getPort(name: string): Parameters<Cable['connect']>[0] | undefined; port: string }>): Cable[] => {
  const lan = new GenericSwitch('switch-generic', 'SW', 8, 0, 0);
  return ports.map((end, index) => {
    const cable = new Cable(`s${index}`);
    cable.connect(end.getPort(end.port)!, lan.getPort(`eth${index}`)!);
    return cable;
  });
};

const at = <T extends { getPort(name: string): Parameters<Cable['connect']>[0] | undefined }>(device: T, port: string) => ({
  getPort: (name: string) => device.getPort(name), port,
});

const learned = async (router: Router): Promise<boolean> => /^O\s.*172\.16\.9\.1/m.test(await type(router, 'show ip route ospf'));
const routeAge = async (router: Router): Promise<number> => {
  const clockText = /172\.16\.9\.1.*?, (\d+):(\d+):(\d+)/.exec(await type(router, 'show ip route ospf'));
  return clockText ? Number(clockText[1]) * 3600 + Number(clockText[2]) * 60 + Number(clockText[3]) : -1;
};
const engineOf = (router: Router) => router._getOSPFEngineInternal()!;

async function pair(options: { restart?: readonly string[]; priority?: number; process?: string[] } = {}) {
  const fg = await fortigate('FG', '10.0.0.1', '9.9.9.9', options.restart ?? GRACEFUL, options.priority ?? 1);
  const r = await cisco('R1', '10.0.0.2', '2.2.2.2', ...(options.process ?? []));
  const [fgCable] = segment(at(fg, 'port1'), at(r, 'GigabitEthernet0/0'));
  await pass(100);
  return { fg, r, fgCable };
}

const seenThrough = async (router: Router, seconds: number): Promise<boolean[]> => {
  const seen: boolean[] = [];
  for (let i = 0; i < seconds; i++) { await pass(1); seen.push(await learned(router)); }
  return seen;
};

describe('an IOS router helps a FortiGate that restarts', () => {
  it('WITNESS: the route of the FortiGate is learned, and an ordinary restart interrupts it', async () => {
    const { fg, r } = await pair();
    expect(await learned(r)).toBe(true);
    await type(fg, 'execute router clear ospf process');
    const seen = await seenThrough(r, 60);
    expect(seen).toContain(false);
    expect(seen[59]).toBe(true);
  });

  it('keeps the route and its age across `execute router restart`', async () => {
    const { fg, r } = await pair();
    const before = await routeAge(r);
    await type(fg, 'execute router restart');
    expect(await seenThrough(r, 60)).not.toContain(false);
    expect(await routeAge(r)).toBe(before + 60);
    expect(engineOf(r).getNeighbors()[0].state).toBe('Full');
    expect(fg.getRouting().getOspf()!.gracefulRestart().lastRestart()?.outcome).toBe('completed');
  });

  it('gives the FortiGate its designated router role back', async () => {
    const { fg, r } = await pair({ priority: 200 });
    const dr = () => engineOf(r).getInterface('GigabitEthernet0/0')!.dr;
    await type(fg, 'execute router restart');
    expect(dr()).toBe('10.0.0.1');
    await pass(60);
    expect(dr()).toBe('10.0.0.1');
    expect(fg.getRouting().getOspf()!.getInterface('port1')!.state).toBe('DR');
    expect(await learned(r)).toBe(true);
  });

  it('refuses to help once `nsf ietf helper disable` is typed', async () => {
    const { fg, r } = await pair({ process: ['nsf ietf helper disable'] });
    await type(fg, 'execute router restart');
    expect(await seenThrough(r, 20)).toContain(false);
  });

  it('does not keep the route when the FortiGate is not configured for it', async () => {
    const { fg, r } = await pair({ restart: [] });
    await type(fg, 'execute router restart');
    expect(await seenThrough(r, 20)).toContain(false);
  });

  it('gives up when the grace period ends, well after the dead interval', async () => {
    const { fg, r, fgCable } = await pair({ restart: [...GRACEFUL, 'set restart-period 90'] });
    await type(fg, 'execute router restart');
    fgCable.disconnect();
    await pass(80);
    expect(await learned(r)).toBe(true);
    await pass(20);
    expect(await learned(r)).toBe(false);
    expect(engineOf(r).getNeighbors()).toHaveLength(0);
  });

  it('gives up at the first topology change under strict LSA checking', async () => {
    for (const [process, kept] of [[[], true], [['nsf ietf helper strict-lsa-checking'], false]] as Array<[string[], boolean]>) {
      const { fg, r, fgCable } = await pair({ process });
      await type(fg, 'execute router restart');
      fgCable.disconnect();
      await type(r, 'configure terminal', 'interface Loopback5', 'ip address 10.0.0.250 255.255.255.255', 'end');
      await type(r, 'configure terminal', 'interface GigabitEthernet0/0', 'ip ospf cost 77', 'end');
      await pass(50);
      expect(await learned(r)).toBe(kept);
    }
  });

  it('carries the period, the reason and the interface address in a link-local opaque LSA', async () => {
    const { fg, r } = await pair({ restart: [...GRACEFUL, 'set restart-period 300'] });
    await type(fg, 'execute router restart');
    const [grace] = engineOf(r).gracefulRestart().describedOn(engineOf(r).getInterface('GigabitEthernet0/0')!);
    expect(grace).toMatchObject({ lsType: 9, linkStateId: '3.0.0.0', advertisingRouter: '9.9.9.9', length: 44 });
    expect(lsaBodyBytes(grace)).toEqual([0, 1, 0, 4, 0, 0, 1, 44, 0, 2, 0, 1, 1, 0, 0, 0, 0, 3, 0, 4, 10, 0, 0, 1]);
  });
});

describe('the FortiGate side', () => {
  it('leaves the restart on a topology change unless told to continue', async () => {
    for (const [choice, outcome] of [['disable', 'topology-change'], ['enable', 'expired']]) {
      const fg = await fortigate('FG', '10.0.0.1', '9.9.9.9', [...GRACEFUL, 'set restart-period 90', `set restart-on-topology-change ${choice}`]);
      const r = await cisco('R1', '10.0.0.2', '2.2.2.2');
      const absent = await cisco('R3', '10.0.0.3', '3.3.3.3');
      const cables = segment(at(fg, 'port1'), at(r, 'GigabitEthernet0/0'), at(absent, 'GigabitEthernet0/0'));
      await pass(100);
      await type(fg, 'execute router restart');
      cables[2].disconnect();
      await pass(20);
      const status = fg.getRouting().getOspf()!.gracefulRestart();
      expect(status.isRestarting()).toBe(true);
      await type(r, 'configure terminal', 'interface GigabitEthernet0/0', 'ip ospf cost 33', 'end');
      await pass(5);
      expect(status.isRestarting()).toBe(choice === 'enable');
      await pass(100);
      expect(status.lastRestart()?.outcome).toBe(outcome);
    }
  });

  it('helps in turn, shows the grace period in place of the dead time, and says so in its status', async () => {
    const a = await fortigate('A', '10.0.0.1', '1.1.1.1', GRACEFUL);
    const b = await fortigate('B', '10.0.0.2', '2.2.2.2', GRACEFUL);
    segment(at(a, 'port1'), at(b, 'port1'));
    await pass(100);
    expect(await type(b, 'get router info ospf status')).toContain(' Supports opaque LSA\n Supports Graceful Restart\n');
    await type(a, 'execute router restart');
    expect(await type(b, 'get router info ospf neighbor')).toMatch(/1\.1\.1\.1\s+1\s+Full\/\S+\s+00:02:00\*/);
    await pass(30);
    expect(await type(b, 'get router info ospf neighbor')).toMatch(/1\.1\.1\.1\s+1\s+Full\/\S+\s+00:00:(3\d|40) /);
  });

  it.each([['graceful-restart', true], ['none', false]])('a cluster failover under restart-mode %s keeps the routes of the neighbour: %s', async (mode, kept) => {
    const restart = [`set restart-mode ${mode}`];
    const first = await fortigate('A', '10.0.0.1', '9.9.9.9', restart);
    const second = await fortigate('B', '10.0.0.1', '9.9.9.9', restart);
    const r = await cisco('R1', '10.0.0.2', '2.2.2.2');
    new Cable('hb').connect(first.getPort('port5')!, second.getPort('port5')!);
    const [primary] = segment(at(first, 'port1'), at(second, 'port1'), at(r, 'GigabitEthernet0/0'));
    for (const [unit, priority] of [[first, 200], [second, 100]] as Array<[FortiGate, number]>) {
      await type(unit, 'config system ha', 'set group-name "C"', 'set mode a-p', 'set password "HALab2026!"', 'set hbdev "port5" 50',
        `set priority ${priority}`, 'set monitor "port1"', 'end');
    }
    await pass(60);
    expect([first.getHa().role(), second.getHa().role()]).toEqual(['master', 'slave']);
    expect(await learned(r)).toBe(true);
    primary.disconnect();
    const seen = await seenThrough(r, 20);
    expect(second.getHa().role()).toBe('master');
    expect(!seen.includes(false)).toBe(kept);
  });
});

describe('OSPFv3 (RFC 5187)', () => {
  const v6 = (id: string, address: string, restart: readonly string[]) => ['config system interface', 'edit "port1"', 'config ipv6', `set ip6-address ${address}`, 'end', 'next',
    'edit "port2"', 'config ipv6', `set ip6-address 2001:db8:${id[0]}9::1/64`, 'end', 'next', 'end',
    'config router ospf6', `set router-id ${id}`, ...restart, 'config area', 'edit 0.0.0.0', 'next', 'end',
    'config ospf6-interface', 'edit "p1"', 'set interface "port1"', 'next', 'edit "p2"', 'set interface "port2"', 'next', 'end', 'end'];

  it('keeps the IPv6 routes too', async () => {
    for (const [restart, kept] of [[GRACEFUL, true], [[], false]] as Array<[string[], boolean]>) {
      const fg = new FortiGate('firewall-fortinet', 'FG', 0, 0);
      const r = new CiscoRouter('R1');
      const far = new GenericSwitch('switch-generic', 'FAR', 8, 0, 0);
      segment(at(fg, 'port1'), at(r, 'GigabitEthernet0/0'));
      new Cable('far').connect(fg.getPort('port2')!, far.getPort('eth0')!);
      await type(fg, ...v6('9.9.9.9', '2001:db8:1::1/64', restart));
      await type(r, 'enable', 'configure terminal', 'ipv6 unicast-routing', 'ipv6 router ospf 1', 'router-id 2.2.2.2', 'exit',
        'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:1::2/64', 'ipv6 ospf 1 area 0', 'no shutdown', 'end');
      await pass(100);
      const known = async () => (await type(r, 'show ipv6 route')).includes('2001:DB8:99::/64');
      expect(await known()).toBe(true);
      await type(fg, 'execute router restart');
      const seen: boolean[] = [];
      for (let i = 0; i < 40; i++) { await pass(1); seen.push(await known()); }
      expect(!seen.includes(false)).toBe(kept);
    }
  });
});

describe('VRP helps only once the opaque capability and graceful restart are enabled', () => {
  const huawei = async (...process: string[]): Promise<HuaweiRouter> => {
    const device = new HuaweiRouter('AR1');
    await type(device, 'system-view', 'interface GigabitEthernet0/0/0', 'ip address 10.0.0.2 255.255.255.0', 'undo shutdown', 'quit',
      'ospf 1 router-id 2.2.2.2', ...process, 'area 0', 'network 10.0.0.0 0.0.0.255', 'return');
    return device;
  };
  const known = async (device: HuaweiRouter) => (await type(device, 'display ip routing-table')).includes('172.16.9.1/32');
  const survives = async (...process: string[]): Promise<boolean> => {
    const fg = await fortigate('FG', '10.0.0.1', '9.9.9.9', GRACEFUL);
    const ar = await huawei(...process);
    segment(at(fg, 'port1'), at(ar, 'GE0/0/0'));
    await pass(100);
    expect(await known(ar)).toBe(true);
    await type(fg, 'execute router restart');
    const seen: boolean[] = [];
    for (let i = 0; i < 25; i++) { await pass(1); seen.push(await known(ar)); }
    return !seen.includes(false);
  };

  it('neither one alone is enough, nor a helper role of never', async () => {
    expect(await survives()).toBe(false);
    expect(await survives('graceful-restart')).toBe(false);
    expect(await survives('opaque-capability enable', 'graceful-restart', 'graceful-restart helper-role never')).toBe(false);
    expect(await survives('opaque-capability enable', 'graceful-restart period 200')).toBe(true);
  });

  it('renders what was typed and refuses a period out of range', async () => {
    const ar = await huawei('opaque-capability enable', 'graceful-restart period 200', 'graceful-restart helper-role planned-only');
    const config = await type(ar, 'display current-configuration');
    expect(config).toContain(' opaque-capability enable\n graceful-restart period 200\n graceful-restart helper-role planned-only\n');
    expect(await type(ar, 'system-view', 'ospf 1', 'graceful-restart period 1801')).toContain('Wrong parameter');
  });

  it('`reset ospf process` really restarts the process', async () => {
    const [ar, r] = [await huawei(), await cisco('R1', '10.0.0.1', '1.1.1.1')];
    segment(at(ar, 'GE0/0/0'), at(r, 'GigabitEthernet0/0'));
    await pass(60);
    expect(engineOf(r).getNeighbors()[0].state).toBe('Full');
    await type(ar, 'reset ospf 1 process');
    expect(engineOf(r).getNeighbors()[0].state).toBe('Init');
    await pass(60);
    expect(engineOf(r).getNeighbors()[0].state).toBe('Full');
  });
});

describe('the IOS commands', () => {
  it('`clear ip ospf process` really restarts the process', async () => {
    const [a, b] = [await cisco('A', '10.0.0.1', '1.1.1.1'), await cisco('B', '10.0.0.2', '2.2.2.2')];
    segment(at(a, 'GigabitEthernet0/0'), at(b, 'GigabitEthernet0/0'));
    await pass(60);
    await type(a, 'clear ip ospf process');
    expect(engineOf(b).getNeighbors()[0].state).toBe('Init');
    await pass(60);
    expect(engineOf(b).getNeighbors()[0].state).toBe('Full');
  });

  it('the reset asked at the terminal happens on yes, not on no', async () => {
    type Step = { kind: string; storeAs?: string; run?: (runtime: unknown) => Promise<void> };
    const planOf = (router: Router, line: string): Step[] =>
      (router as unknown as { shell: { interactionPlanFor(line: string): { steps: Step[] } | null } }).shell.interactionPlanFor(line)!.steps;
    const played = async (answer: string): Promise<string[]> => {
      const typed: string[] = [];
      for (const step of planOf(r, 'clear ip ospf process')) {
        await step.run?.({ values: new Map([['ospf_reset_confirmed', answer]]), exec: async (line: string) => { typed.push(line); return ''; }, output: () => undefined });
      }
      return typed;
    };
    const r = await cisco('R1', '10.0.0.2', '2.2.2.2');
    expect(await played('no')).toEqual([]);
    expect(await played('yes')).toEqual(['clear ip ospf process']);
    expect(planOf(new HuaweiRouter('AR'), 'reset ospf 1 process').map((step) => step.kind)).toEqual(['output', 'confirmation', 'run']);
  });

  it('a router ID typed on a process that has neighbours waits for that restart', async () => {
    const [a, b] = [await cisco('A', '10.0.0.1', '1.1.1.1'), await cisco('B', '10.0.0.2', '2.2.2.2')];
    segment(at(a, 'GigabitEthernet0/0'), at(b, 'GigabitEthernet0/0'));
    await pass(60);
    await type(a, 'configure terminal', 'router ospf 1', 'router-id 7.7.7.7', 'end');
    expect(await type(a, 'show running-config')).toContain('router-id 7.7.7.7');
    expect(engineOf(a).getRouterId()).toBe('1.1.1.1');
    await type(a, 'clear ip ospf process');
    await pass(60);
    expect(engineOf(b).getNeighbors().filter((neighbor) => neighbor.state === 'Full').map((neighbor) => neighbor.routerId)).toEqual(['7.7.7.7']);
  });

  it('`nsf` is what router ospf knows, and it is kept in the configuration', async () => {
    const r = await cisco('R1', '10.0.0.2', '2.2.2.2', 'nsf ietf restart-interval 200', 'nsf ietf helper strict-lsa-checking', 'nsf cisco helper disable');
    const config = await type(r, 'show running-config');
    for (const line of ['nsf ietf restart-interval 200', 'nsf ietf helper strict-lsa-checking', 'nsf cisco helper disable']) expect(config).toContain(`\n ${line}\n`);
    expect(await type(r, 'show ip ospf nsf')).toBe([
      'Routing Process "ospf 1"', ' Non-Stop Forwarding enabled', ' IETF NSF helper support enabled', ' Cisco NSF helper support disabled',
      ' OSPF restart state is NO_RESTART',
    ].join('\n'));
    expect(await type(r, 'configure terminal', 'router ospf 1', 'graceful-restart')).toContain('Invalid input');
  });
});
