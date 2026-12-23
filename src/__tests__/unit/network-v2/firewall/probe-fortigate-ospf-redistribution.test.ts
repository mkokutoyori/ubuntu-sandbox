/*
 * Probe: `config redistribute` and `default-information-originate` of the FortiGate OSPF process act on the neighbour.
 * `config redistribute` was absent from `config router ospf`, and `default-information-originate` was stored without any effect.
 * Vocabulary and defaults (`default-metric 10`, `metric 0`, `metric-type 2`) are those of the box; the external LSA are those of RFC 2328.
 * Discriminated on the previous commit: 5 of 6 fall. The 1 other is the witness.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

async function type(device: FortiGate, commands: readonly string[]): Promise<string[]> {
  const replies: string[] = [];
  for (const command of commands) replies.push(await device.executeCommand(command));
  return replies;
}

let clock: VirtualTimeScheduler;
beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const OSPF = (id: string) => ['config router ospf', `set router-id ${id}`, 'config area', 'edit 0.0.0.0', 'next', 'end',
  'config network', 'edit 1', 'set prefix 10.9.0.0 255.255.255.0', 'next', 'end', 'end'];

async function pair(...extra: string[]) {
  const a = new FortiGate('firewall-fortinet', 'A', 0, 0);
  const b = new FortiGate('firewall-fortinet', 'B', 200, 0);
  new Cable('ab').connect(a.getPort('port2')!, b.getPort('port2')!);
  await type(a, ['config system interface', 'edit port1', 'set ip 172.16.0.1 255.255.0.0', 'next', 'edit port2', 'set ip 10.9.0.1 255.255.255.0', 'next', 'end',
    'config router static', 'edit 1', 'set dst 10.50.0.0/16', 'set blackhole enable', 'next', 'edit 2', 'set dst 10.60.0.0/16', 'set blackhole enable', 'next', 'end',
    'config router prefix-list', 'edit "P"', 'config rule', 'edit 1', 'set prefix 10.50.0.0 255.255.0.0', 'next', 'end', 'next', 'end',
    'config router route-map', 'edit "M"', 'config rule', 'edit 1', 'set match-ip-address "P"', 'next', 'end', 'next', 'end',
    ...OSPF('1.1.1.1')]);
  await type(b, ['config system interface', 'edit port2', 'set ip 10.9.0.2 255.255.255.0', 'next', 'end', ...OSPF('2.2.2.2')]);
  await type(a, ['config router ospf', ...extra, 'end']);
  clock.advance(120_000);
  return { a, routes: async () => { clock.advance(30_000); return b.executeCommand('get router info routing-table ospf'); } };
}

const REDISTRIBUTE = (source: string, ...extra: string[]) => [`config redistribute "${source}"`, 'set status enable', ...extra, 'end'];

describe('redistribution into OSPF', () => {
  it('witness: nothing leaves without it', async () => {
    expect(await (await pair()).routes()).not.toMatch(/10\.(50|60)\.|172\.16\./);
  });

  it('static carries the static routes and only them', async () => {
    const learned = await (await pair(...REDISTRIBUTE('static'))).routes();
    expect(learned).toMatch(/E2 +10\.50\.0\.0\/16 \[110\/10\]/);
    expect(learned).toContain('10.60.0.0/16');
    expect(learned).not.toContain('172.16.');
  });

  it('connected carries the interface networks', async () => {
    expect(await (await pair(...REDISTRIBUTE('connected'))).routes()).toContain('172.16.0.0/16');
  });

  it('a route map and a metric are applied', async () => {
    const learned = await (await pair(...REDISTRIBUTE('static', 'set metric 50', 'set routemap "M"'))).routes();
    expect(learned).toMatch(/10\.50\.0\.0\/16 \[110\/50\]/);
    expect(learned).not.toContain('10.60.');
  });

  it('a route removed is withdrawn', async () => {
    const { a, routes } = await pair(...REDISTRIBUTE('static'));
    expect(await routes()).toContain('10.60.0.0/16');
    await type(a, ['config router static', 'delete 2', 'end']);
    const learned = await routes();
    expect(learned).toContain('10.50.0.0/16');
    expect(learned).not.toContain('10.60.');
  });

  it('a default route is originated always, or when the box holds one', async () => {
    expect(await (await pair('set default-information-originate always')).routes()).toContain('0.0.0.0/0');
    const { a, routes } = await pair('set default-information-originate enable');
    expect(await routes()).not.toContain('0.0.0.0/0');
    await type(a, ['config router static', 'edit 9', 'set gateway 172.16.0.9', 'set device "port1"', 'next', 'end']);
    expect(await routes()).toContain('0.0.0.0/0');
  });
});
