/*
 * What `router rip` of the Cisco ASA refused until now: `distribute-list` and a
 * route map on `default-information originate`.
 * Authority: Cisco Secure Firewall ASA Series Command Reference
 * (distribute-list in|out (router), default-information originate (router rip)).
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaRoutingLab, asaBesideAsa, learntRoutes, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const STATIC = ['route inside 172.20.0.0 255.255.0.0 192.168.1.10', 'route inside 172.21.0.0 255.255.0.0 192.168.1.10'];
const ACLS = ['access-list ONE standard permit 172.20.0.0 255.255.0.0', 'access-list REST standard deny 172.20.0.0 255.255.0.0', 'access-list REST standard permit any4'];
const EXPIRY_SECONDS = 320;
const learnt = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'rip');

async function pair(left: readonly string[] = [], right: readonly string[] = []) {
  const process = (inside: string, extra: readonly string[]) => ['router rip', 'version 2', 'no auto-summary', 'network 10.0.0.0', `network ${inside}`, ...extra, 'exit'];
  const site = await asaBesideAsa({ routing: [...STATIC, ...ACLS, ...process('192.168.1.0', ['redistribute static metric 2', ...left])] }, { routing: [...ACLS, ...process('192.168.2.0', right)] });
  const change = async (fw: AsaFirewall, ...lines: string[]): Promise<void> => { await play(fw, 'end', 'configure terminal', 'router rip', ...lines, 'end'); await site.lab.pass(EXPIRY_SECONDS); };
  return { ...site, change };
}

describe('ASA RIP filters', () => {
  it('witness: both static routes are announced', async () => {
    expect(await learnt((await pair()).right)).toMatch(/172\.20\.0\.0[^]*172\.21\.0\.0/);
  });

  it('distribute-list, out by source and by interface, and in', async () => {
    const { left, right, change } = await pair(['distribute-list REST out']);
    expect(await learnt(right)).not.toContain('172.20.0.0');
    expect(await learnt(right)).toContain('172.21.0.0');
    await change(left, 'no distribute-list REST out', 'distribute-list ONE out interface outside static');
    expect(await learnt(right)).toMatch(/192\.168\.1\.0[^]*172\.20\.0\.0/);
    expect(await learnt(right)).not.toContain('172.21.0.0');
    await change(left, 'no distribute-list ONE out interface outside static', 'distribute-list ONE out interface inside');
    await change(right, 'distribute-list ONE in interface outside');
    expect(await learnt(right)).toContain('172.20.0.0');
    expect(await learnt(right)).not.toMatch(/172\.21\.0\.0|192\.168\.1\.0/);
  });

  it('a route map on default-information originate waits for the route it names', async () => {
    const { lab, left, right } = await pair(['default-information originate route-map IF']);
    await play(left, 'access-list SITE standard permit 172.30.0.0 255.255.0.0', 'route-map IF permit 10', 'match ip address SITE', 'exit');
    await lab.pass(40);
    expect(await learnt(right)).not.toContain('0.0.0.0 0.0.0.0');
    await play(left, 'route inside 172.30.0.0 255.255.0.0 192.168.1.10');
    await lab.pass(40);
    expect(await learnt(right)).toContain('0.0.0.0 0.0.0.0');
  });

  it('is written back, read again by a reopened topology, and undone', async () => {
    const lab = new AsaRoutingLab();
    const lines = [' default-information originate route-map IF', ' distribute-list REST out interface outside', ' distribute-list REST in'];
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1'] }, ...ACLS, 'router rip', ...lines.map((line) => line.trim()), 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) for (const line of lines) expect(await play(device, 'show running-config router')).toContain(line);
    expect(await play(fw, 'configure terminal', 'router rip', 'no distribute-list ONE in')).toContain('Invalid input');
    expect(await play(fw, 'distribute-list REST in interface nowhere')).toContain('Invalid input');
    await play(fw, ...lines.map((line) => `no ${line.trim()}`));
    expect(await play(fw, 'show running-config router')).toBe('router rip');
  });
});
