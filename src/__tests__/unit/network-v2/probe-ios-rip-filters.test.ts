/*
 * `distribute-list` and `offset-list` of `router rip` on an IOS router: they were stored, rendered and did nothing.
 *
 * Authority. Cisco IOS IP Routing: RIP Command Reference (offset-list: list 0 means every network, the list of an interface wins over the general one) and the
 * distribute-list pages it points to. The engine is the one the ASA and the FortiGate already filter with.
 *
 * Before the change every case falls but the witness.
 */
import { describe, expect, it } from 'vitest';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { AsaRoutingLab, play } from '@/__tests__/support/asaRoutingLab';

const SETTLED = 60;
const EXPIRED = 260;
const LOOPBACKS = { Loopback1: '172.20.1.1', Loopback2: '172.20.2.1', Loopback3: '172.21.3.1' };

async function routers(left: readonly string[], right: readonly string[]) {
  const lab = new AsaRoutingLab();
  const process = ['router rip', 'version 2', 'no auto-summary', 'network 10.0.0.0'];
  const one = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.1', ...LOOPBACKS }, ...process, 'network 172.20.0.0', 'network 172.21.0.0', ...left);
  const two = await lab.router('R2', { 'GigabitEthernet0/0': '10.0.0.2' }, ...process, ...right);
  lab.cable(one, 'GigabitEthernet0/0', two, 'GigabitEthernet0/0');
  await lab.pass(SETTLED);
  const change = async (router: CiscoRouter, ...lines: string[]): Promise<void> => { await play(router, 'configure terminal', ...lines, 'end'); await lab.pass(EXPIRED); };
  return { one, two, change };
}

const metrics = async (router: CiscoRouter): Promise<Record<string, number>> =>
  Object.fromEntries([...(await play(router, 'show ip route')).matchAll(/^R\S* +(\d[\d.]+)\S* \[120\/(\d+)\]/gm)].map(([, network, metric]) => [network, Number(metric)]));

const EVERY = { '172.20.1.0': 1, '172.20.2.0': 1, '172.21.3.0': 1 };
const LIST = ['exit', 'access-list 10 permit 172.20.0.0 0.0.255.255'];

describe('the filters of RIP', () => {
  it('witness: without a filter the three networks are learnt', async () => {
    const { two } = await routers([], []);
    expect(await metrics(two)).toEqual(EVERY);
  });

  it('distribute-list filters what is received, until it is removed', async () => {
    const { two, change } = await routers([], ['distribute-list 10 in GigabitEthernet0/0', ...LIST]);
    expect(Object.keys(await metrics(two))).toEqual(['172.20.1.0', '172.20.2.0']);
    await change(two, 'router rip', 'no distribute-list 10 in GigabitEthernet0/0');
    expect(await metrics(two)).toEqual(EVERY);
  });

  it('distribute-list filters what is sent, with a prefix list, and by interface', async () => {
    const sent = await routers(['distribute-list prefix ONE out', 'exit', 'ip prefix-list ONE permit 172.21.3.0/24'], []);
    expect(await metrics(sent.two)).toEqual({ '172.21.3.0': 1 });
    const elsewhere = await routers(['distribute-list 10 out GigabitEthernet0/1', ...LIST], []);
    expect(await metrics(elsewhere.two)).toEqual(EVERY);
  });

  it('a route filtered later disappears when it is no longer refreshed', async () => {
    const { two, change } = await routers([], []);
    await change(two, ...LIST.slice(1), 'router rip', 'distribute-list 10 in');
    expect(Object.keys(await metrics(two))).toEqual(['172.20.1.0', '172.20.2.0']);
  });

  it('offset-list adds to the metric, the list of an interface first, and 16 is unreachable', async () => {
    const received = await routers([], ['offset-list 10 in 4', ...LIST]);
    expect(await metrics(received.two)).toEqual({ '172.20.1.0': 5, '172.20.2.0': 5, '172.21.3.0': 1 });
    await received.change(received.two, 'router rip', 'offset-list 0 in 2 GigabitEthernet0/0');
    expect(await metrics(received.two)).toEqual({ '172.20.1.0': 3, '172.20.2.0': 3, '172.21.3.0': 3 });
    const sent = await routers(['offset-list 10 out 15', ...LIST], []);
    expect(await metrics(sent.two)).toEqual({ '172.21.3.0': 1 });
  });

  it('refuses what the reference does not write', async () => {
    const { two } = await routers([], []);
    for (const line of ['distribute-list 10 sideways', 'distribute-list 10', 'offset-list 10 in zorglub', 'offset-list 10 in 4 zorglub']) expect(await play(two, 'configure terminal', 'router rip', line), line).toContain('%');
  });
});
