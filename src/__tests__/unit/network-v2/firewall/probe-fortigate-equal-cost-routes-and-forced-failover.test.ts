/*
 * Probe: static routes of one distance share the routing table (`[priority/weight]` at the end of the line, one continuation line per
 * extra next hop), a static route through an SD-WAN zone takes distance 1, and `execute ha failover set|unset|status` moves the
 * primary role after a confirmation. Authority: FortiOS 7.6.2 administration guide (static routing, SD-WAN, HA failover pages).
 *
 * Discriminated on e75895920 with this file copied: 10 of 13 fall. The 3 that pass either way: the WITNESS (a farther distance stays
 * out of the table), and two non-regressions (the distance an administrator chose is kept; without override an older new primary stays).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
});

async function type(fgt: FortiGate, commands: readonly string[]): Promise<string> {
  let last = '';
  for (const command of commands) last = String(await fgt.executeCommand(command));
  return last;
}

function gate(name = 'FGT-01', x = 0): FortiGate {
  const fgt = new FortiGate('firewall-fortinet', name, x, 0);
  fgt.powerOn();
  return fgt;
}

async function twoWans(): Promise<FortiGate> {
  const fgt = gate();
  const isp = gate('ISP', 200);
  new Cable('w1').connect(fgt.getPort('port1')!, isp.getPort('port1')!);
  new Cable('w2').connect(fgt.getPort('port2')!, isp.getPort('port2')!);
  await type(fgt, [
    'config system interface',
    'edit port1', 'set mode static', 'set ip 172.16.151.2 255.255.255.0', 'next',
    'edit port2', 'set mode static', 'set ip 192.168.2.2 255.255.255.0', 'next', 'end',
  ]);
  return fgt;
}

const route = (id: number, gateway: string, port: string, ...more: string[]): string[] => [
  'config router static', `edit ${id}`, `set gateway ${gateway}`, `set device "${port}"`, ...more, 'next', 'end',
];

async function table(fgt: FortiGate, view: string): Promise<string[]> {
  return (await type(fgt, [`get router info routing-table ${view}`])).split('\n').filter((line) => /\[\d+\/\d+\]|^\s+\*/.test(line));
}

describe('static routes of one distance', () => {
  it('two default routes of one priority are both in the table, the second one under the first', async () => {
    const fgt = await twoWans();
    await type(fgt, [...route(1, '172.16.151.1', 'port1'), ...route(2, '192.168.2.1', 'port2')]);
    expect(await table(fgt, 'static')).toEqual([
      'S*      0.0.0.0/0 [10/0] via 172.16.151.1, port1, [1/0]',
      '                  [10/0] via 192.168.2.1, port2, [1/0]',
    ]);
  });

  it('the lowest priority comes first and carries the traffic, both stay in the table', async () => {
    const fgt = await twoWans();
    await type(fgt, [...route(1, '172.16.151.1', 'port1', 'set priority 5'), ...route(2, '192.168.2.1', 'port2')]);
    expect(await table(fgt, 'static')).toEqual([
      'S*      0.0.0.0/0 [10/0] via 192.168.2.1, port2, [1/0]',
      '                  [10/0] via 172.16.151.1, port1, [5/0]',
    ]);
    expect(fgt.getRouteTable().lookup('8.8.8.8')?.iface).toBe('port2');
  });

  it('priority and weight are the two numbers at the end of the line', async () => {
    const fgt = await twoWans();
    await type(fgt, route(1, '172.16.151.1', 'port1', 'set distance 22', 'set priority 3', 'set weight 3'));
    expect(await table(fgt, 'static')).toEqual(['S*      0.0.0.0/0 [22/0] via 172.16.151.1, port1, [3/3]']);
  });

  it('the database marks both as installed, the details list both next hops, the kernel table both gateways', async () => {
    const fgt = await twoWans();
    await type(fgt, [...route(1, '172.16.151.1', 'port1'), ...route(2, '192.168.2.1', 'port2')]);
    expect((await table(fgt, 'database')).slice(0, 2)).toEqual([
      'S    *> 0.0.0.0/0 [10/0] via 172.16.151.1, port1, [1/0]',
      '     *>           [10/0] via 192.168.2.1, port2, [1/0]',
    ]);
    expect(await type(fgt, ['get router info routing-table details 0.0.0.0/0'])).toContain('  * 172.16.151.1, via port1\n\n  * 192.168.2.1, via port2');
    const kernel = await type(fgt, ['get router info kernel']);
    expect(kernel).toMatch(/->0\.0\.0\.0\/0 pref=0\.0\.0\.0\n {8}gwy=172\.16\.151\.1 flag=04 hops=0 oif=\d+\(port1\)\n {8}gwy=192\.168\.2\.1 flag=04 hops=0 oif=\d+\(port2\)/);
  });

  it('WITNESS: a farther distance stays out of the table and waits in the database', async () => {
    const fgt = await twoWans();
    await type(fgt, [...route(1, '172.16.151.1', 'port1'), ...route(2, '192.168.2.1', 'port2', 'set distance 20')]);
    expect(await table(fgt, 'static')).toHaveLength(1);
    expect(fgt.getRouteTable().lookup('8.8.8.8')?.iface).toBe('port1');
    expect((await table(fgt, 'database'))[1]).toMatch(/\[20\/0\] via 192\.168\.2\.1, port2, \[1\/0\] inactive$/);
  });
});

describe('a static route through an SD-WAN zone', () => {
  const sdwan = [
    'config system sdwan', 'set status enable', 'config zone', 'edit "WAN"', 'next', 'end',
    'config members',
    'edit 1', 'set interface "port1"', 'set zone "WAN"', 'set gateway 172.16.151.1', 'next',
    'edit 2', 'set interface "port2"', 'set zone "WAN"', 'set gateway 192.168.2.1', 'next', 'end', 'end',
  ];

  it('has a distance of 1, written in the configuration, one path per member', async () => {
    const fgt = await twoWans();
    await type(fgt, [...sdwan, 'config router static', 'edit 1', 'set sdwan-zone "WAN"', 'next', 'end']);
    expect(await table(fgt, 'static')).toEqual([
      'S*      0.0.0.0/0 [1/0] via 172.16.151.1, port1, [1/0]',
      '                  [1/0] via 192.168.2.1, port2, [1/0]',
    ]);
    expect(await type(fgt, ['show router static'])).toContain('set distance 1');
  });

  it('keeps the distance the administrator chose', async () => {
    const fgt = await twoWans();
    await type(fgt, [...sdwan, 'config router static', 'edit 1', 'set distance 15', 'set sdwan-zone "WAN"', 'next', 'end']);
    expect((await table(fgt, 'static'))[0]).toContain('[15/0] via 172.16.151.1');
  });
});

describe('execute ha failover', () => {
  async function cluster(override: 'enable' | 'disable'): Promise<{ a: FortiGate; b: FortiGate; beat: () => void }> {
    const a = gate('FGT-A');
    const b = gate('FGT-B', 200);
    new Cable('hb').connect(a.getPort('port7')!, b.getPort('port7')!);
    for (const [fgt, priority] of [[a, 200], [b, 100]] as const) {
      await type(fgt, ['config system ha', 'set group-name "paris"', 'set group-id 10', 'set mode a-p', 'set password "Secret2026"',
        'set hbdev "port7" 50', `set override ${override}`, `set priority ${priority}`, 'end']);
    }
    const beat = (): void => { for (let round = 0; round < 4; round++) { a.getHa().tick(); b.getHa().tick(); } };
    beat();
    return { a, b, beat };
  }

  it('set gives the caution, moves the primary, and the reason names the forced member', async () => {
    const { a, b, beat } = await cluster('enable');
    expect(a.getHa().role()).toBe('master');
    expect(await type(a, ['execute ha failover set 1']))
      .toBe('Caution: This command will trigger an HA failover.\nIt is intended for testing purposes.\nDo you want to continue? (y/n)');
    await type(a, ['y']);
    beat();
    expect(await type(a, ['execute ha failover status'])).toBe('failover status: set');
    expect(b.getHa().role()).toBe('master');
    expect(await type(b, ['get system ha status']))
      .toContain(`${b.getHa().serial()} is selected as the primary because EXE_FAIL_OVER flag is set on peer member ${a.getHa().serial()}.`);
  });

  it('the forced state lasts until unset, whatever the priority', async () => {
    const { a, beat } = await cluster('enable');
    await type(a, ['execute ha failover set 1', 'y']);
    beat();
    beat();
    expect(a.getHa().role()).toBe('slave');
    expect(await type(a, ['execute ha failover unset 1'])).toContain('This command may trigger an HA failover.');
    await type(a, ['y']);
    beat();
    expect(a.getHa().role()).toBe('master');
    expect(await type(a, ['execute ha failover status'])).toBe('failover status: unset');
  });

  it('without override the new primary keeps its role after unset once it is much older', async () => {
    const { a, b, beat } = await cluster('disable');
    b.getHa().advanceUptime(6 * 60 * 1000);
    await type(a, ['execute ha failover set 1', 'y']);
    beat();
    await type(a, ['execute ha failover unset 1', 'y']);
    beat();
    expect(b.getHa().role()).toBe('master');
  });

  it('a terminal asks before acting, and a no changes nothing', async () => {
    const { a } = await cluster('enable');
    await type(a, ['execute ha failover set 1', 'n']);
    expect(a.getHa().isFailoverForced()).toBe(false);
    const plan = new FortiShell(a).interactionPlanFor('execute ha failover set 1');
    const steps = plan?.steps ?? [];
    expect(steps.map((step) => step.kind)).toEqual(['output', 'confirmation', 'run']);
    expect((steps[1] as { prompt: string }).prompt).toBe('Do you want to continue? (y/n)');
    expect(a.getHa().isFailoverForced()).toBe(false);
  });

  it('cluster 2 is refused when virtual clustering is off', async () => {
    const { a } = await cluster('enable');
    expect(await type(a, ['execute ha failover set 2'])).toMatch(/Command fail/);
    expect(a.getHa().isFailoverForced()).toBe(false);
  });

  it('the status ends with the members, their index by serial number, and the heartbeat address of the primary', async () => {
    const { a, b } = await cluster('enable');
    const [first, second] = [a, b].map((fgt) => fgt.getHa().serial());
    const indexOf = (serial: string): number => [first, second].sort().reverse().indexOf(serial);
    expect((await type(a, ['get system ha status'])).split('\n').slice(-6)).toEqual([
      `Primary     : FGT-A           , ${first}, HA cluster index = ${indexOf(first)}`,
      `Secondary   : FGT-B           , ${second}, HA cluster index = ${indexOf(second)}`,
      'number of vcluster: 1',
      `vcluster 1: work 169.254.0.${indexOf(first) + 1}`,
      `Primary: ${first}, HA operating index = 0`,
      `Secondary: ${second}, HA operating index = 1`,
    ]);
    expect((await type(b, ['get system ha status']))).toContain(`vcluster 1: standby 169.254.0.${indexOf(first) + 1}`);
  });
});
