/*
 * `eigrp stub` and `ip summary-address eigrp` of an IOS router. The stub only
 * announced its flag and went on sending every route, also those it learnt; the
 * summary installed its Null0 route and never left on the wire.
 * Authority: Cisco IOS IP Routing EIGRP Command Reference (eigrp stub,
 * ip summary-address eigrp).
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, expect, it } from 'vitest';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { AsaRoutingLab, play } from '@/__tests__/support/asaRoutingLab';

const EIGRP = ['router eigrp 100', 'no auto-summary', 'network 10.0.0.0', 'network 172.16.0.0', 'network 172.20.0.0'];
const routes = (router: CiscoRouter): Promise<string> => play(router, 'end', 'show ip route eigrp');

async function chain(...middle: string[]) {
  const lab = new AsaRoutingLab();
  const left = await lab.router('LEFT', { 'GigabitEthernet0/0': '10.1.0.1', Loopback1: '172.16.1.1' }, ...EIGRP);
  const mid = await lab.router('MID', { 'GigabitEthernet0/0': '10.1.0.2', 'GigabitEthernet0/1': '10.2.0.2', Loopback1: '172.20.1.1', Loopback2: '172.20.2.1' }, ...EIGRP, ...middle);
  const right = await lab.router('RIGHT', { 'GigabitEthernet0/0': '10.2.0.1' }, ...EIGRP);
  lab.cable(left, 'GigabitEthernet0/0', mid, 'GigabitEthernet0/0');
  lab.cable(mid, 'GigabitEthernet0/1', right, 'GigabitEthernet0/0');
  await lab.pass(30);
  return { lab, left, mid, right };
}

describe('EIGRP of an IOS router', () => {
  it('witness: the middle router passes on what it learnt and its own networks', async () => {
    expect(await routes((await chain()).right)).toMatch(/172\.16\.1\.0[^]*172\.20\.1\.0[^]*172\.20\.2\.0/);
  });

  it('a stub sends its connected networks and nothing it learnt, or nothing at all', async () => {
    const { left, right } = await chain('eigrp stub connected');
    expect(await routes(right)).toContain('172.20.1.0');
    expect(await routes(right)).not.toContain('172.16.1.0');
    expect(await routes(left)).toContain('172.20.2.0');
    expect(await routes((await chain('eigrp stub receive-only')).right)).not.toMatch(/172\./);
  });

  it('a manual summary replaces the networks it covers, on its interface only', async () => {
    const { lab, left, mid, right } = await chain('interface GigabitEthernet0/1', 'ip summary-address eigrp 100 172.20.0.0 255.255.0.0');
    expect(await routes(right)).toMatch(/172\.20\.0\.0/);
    expect(await routes(right)).not.toMatch(/172\.20\.[12]\.0/);
    expect(await routes(left)).toMatch(/172\.20\.1\.0/);
    await play(mid, 'end', 'configure terminal', 'interface GigabitEthernet0/1', 'no ip summary-address eigrp 100 172.20.0.0 255.255.0.0', 'end');
    await lab.pass(20);
    expect(await routes(right)).toMatch(/172\.20\.1\.0/);
  });
});
