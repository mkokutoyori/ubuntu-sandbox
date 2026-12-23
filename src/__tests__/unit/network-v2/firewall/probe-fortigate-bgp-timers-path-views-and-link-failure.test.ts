/*
 * Probe: a FortiGate between two Cisco operators. Measured before the change: `holdtime-timer`, a neighbour's `description` and
 * `soft-reconfiguration` were refused, `get router info bgp network` and `neighbors X received-routes` were unknown, a /24 network
 * statement was announced on the strength of a connected /25 and never on a static route, and a link that went down left its session
 * established with the second operator's path unused. On the router `show ip bgp summary` counted the uptime from the command
 * itself, kept a session whose link was down, printed the state instead of the prefix count, and `show ip bgp` hid the alternate paths. A path learned from
 * a peer that withdrew it was not replaced, for that peer, by the path chosen instead. No event was logged when a neighbour came up or went down.
 * Authority: FortiOS 7.6.7 CLI reference (router bgp: network-import-check, fast-external-failover, timers), 7.6.2 administration
 * guide for the views; Cisco IOS `show ip bgp summary` as captured by ntc-templates; FortiOS log
 * reference 20300 and the messages quoted by Fortinet community articles for the neighbour event.
 *
 * Discriminated on e75895920 with this file copied: 12 of 14 fall. The 2 that pass either way: the witness (both sessions come up)
 * and `network-import-check disable`, which the old engine satisfied by never checking the prefix length.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Device { executeCommand(command: string): Promise<string> }

const CONNECT_RETRY_MS = 150_000;
let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Device, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

async function provider(name: string, as: number, link: string, exchange: string, peer: { readonly ip: string; readonly as: number }, bank: string) {
  const router = new CiscoRouter(name, 0, 0);
  await type(router, ['enable', 'configure terminal',
    'interface GigabitEthernet0/0', `ip address ${link} 255.255.255.252`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', `ip address ${exchange} 255.255.255.0`, 'no shutdown', 'exit',
    `router bgp ${as}`, `bgp router-id ${exchange}`, `neighbor ${bank} remote-as 64500`, `neighbor ${peer.ip} remote-as ${peer.as}`,
    'network 198.51.100.0 mask 255.255.255.0', 'end']);
  return router;
}

async function lab(bgp: readonly string[] = [], network: readonly string[] = []) {
  const bank = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const north = await provider('NORTH', 64501, '198.18.10.1', '198.51.100.1', { ip: '198.51.100.2', as: 64502 }, '198.18.10.2');
  const south = await provider('SOUTH', 64502, '198.18.20.1', '198.51.100.2', { ip: '198.51.100.1', as: 64501 }, '198.18.20.2');
  new Cable('n').connect(bank.getPort('wan1')!, north.getPort('GigabitEthernet0/0')!);
  new Cable('s').connect(bank.getPort('wan2')!, south.getPort('GigabitEthernet0/0')!);
  new Cable('x').connect(north.getPort('GigabitEthernet0/1')!, south.getPort('GigabitEthernet0/1')!);
  await type(bank, ['config system interface',
    'edit wan1', 'set mode static', 'set ip 198.18.10.2 255.255.255.252', 'set allowaccess ping', 'next',
    'edit wan2', 'set mode static', 'set ip 198.18.20.2 255.255.255.252', 'set allowaccess ping', 'next',
    'edit port2', 'set mode static', 'set ip 203.0.113.1 255.255.255.128', 'next', 'end',
    'config router bgp', 'set as 64500', 'set router-id 198.18.10.2', 'set keepalive-timer 10', 'set holdtime-timer 30', ...bgp,
    'config neighbor',
    'edit 198.18.10.1', 'set remote-as 64501', 'set description Operator-North', 'set soft-reconfiguration enable', 'next',
    'edit 198.18.20.1', 'set remote-as 64502', 'next', 'end',
    'config network', 'edit 1', 'set prefix 203.0.113.0 255.255.255.0', ...network, 'next', 'end', 'end']);
  clock.advance(CONNECT_RETRY_MS);
  return { bank, north, south };
}

const pullWan1: readonly string[] = ['config system interface', 'edit wan1', 'set status down', 'next', 'end'];
const summaryRow = (output: string, neighbor: string): string => output.split('\n').find(line => line.startsWith(neighbor)) ?? '';

describe('BGP between a bank and two operators', () => {
  it('witness: both sessions come up and the prefix is learned through the first operator', async () => {
    const { bank } = await lab();
    const summary = await bank.executeCommand('get router info bgp summary');
    expect(summaryRow(summary, '198.18.10.1')).toMatch(/00:0\d:\d\d +1$/);
    expect(summaryRow(summary, '198.18.20.1')).toMatch(/00:0\d:\d\d +1$/);
    expect(await bank.executeCommand('get router info routing-table bgp')).toContain('198.51.100.0/24 [20/0] via 198.18.10.1, wan1');
  });

  it('the configured timers reach the neighbour view and the description is printed', async () => {
    const { bank } = await lab();
    const view = await bank.executeCommand('get router info bgp neighbors 198.18.10.1');
    expect(view).toContain('Description: Operator-North');
    expect(view).toContain('Configured hold time is 30, keepalive interval is 10 seconds');
  });

  it('`network` lists every path and marks the best one', async () => {
    const { bank } = await lab();
    const view = (await bank.executeCommand('get router info bgp network')).split('\n');
    expect(view.some(line => /^\*> 198\.51\.100\.0\/24 +198\.18\.10\.1 .*64501 i/.test(line))).toBe(true);
    expect(view.some(line => /^\* +198\.18\.20\.1 .*64502 i/.test(line))).toBe(true);
  });

  it('`network <prefix>` details both paths', async () => {
    const { bank } = await lab();
    const view = await bank.executeCommand('get router info bgp network 198.51.100.0/24');
    expect(view).toContain('Paths: (2 available, best #1');
    expect(view).toContain('198.18.20.1 from 198.18.20.1 (198.51.100.2)');
  });

  it('`received-routes` answers for the neighbour that keeps them', async () => {
    const { bank } = await lab();
    expect(await bank.executeCommand('get router info bgp neighbors 198.18.10.1 received-routes')).toContain('198.51.100.0/24');
    expect(await bank.executeCommand('get router info bgp neighbors 198.18.20.1 received-routes')).not.toContain('198.51.100.0/24');
  });

  it('a network statement needs a route to exactly that prefix', async () => {
    const { bank, north } = await lab();
    expect(await north.executeCommand('show ip bgp')).not.toContain('203.0.113.0/24');
    await type(bank, ['config router static', 'edit 10', 'set dst 203.0.113.0 255.255.255.0', 'set blackhole enable', 'set distance 254', 'next', 'end']);
    expect(await north.executeCommand('show ip bgp')).toMatch(/203\.0\.113\.0\/24 +198\.18\.10\.2 .*64500 i/);
    await type(bank, ['config router static', 'delete 10', 'end']);
    expect(await north.executeCommand('show ip bgp')).not.toContain('203.0.113.0/24');
  });

  it('`network-import-check disable` lifts that condition, globally or for one entry', async () => {
    const everywhere = await lab(['set network-import-check disable']);
    expect(await everywhere.north.executeCommand('show ip bgp')).toContain('203.0.113.0/24');
    const oneEntry = await lab([], ['set network-import-check disable']);
    expect(await oneEntry.north.executeCommand('show ip bgp')).toContain('203.0.113.0/24');
  });

  it('a link that goes down resets the session and the second operator takes over at once', async () => {
    const { bank } = await lab();
    await type(bank, pullWan1);
    expect(await bank.executeCommand('get router info routing-table bgp')).toContain('198.51.100.0/24 [20/0] via 198.18.20.1, wan2');
    expect(summaryRow(await bank.executeCommand('get router info bgp summary'), '198.18.10.1')).toMatch(/never +(Active|Idle|Connect)$/);
  });

  it('the coming and going of a neighbour is a router event, unless `log-neighbour-changes` is off', async () => {
    const events = async (bank: Device): Promise<string> => {
      await type(bank, ['execute log filter category event']);
      return bank.executeCommand('execute log display');
    };
    const { bank } = await lab();
    await type(bank, pullWan1);
    const log = await events(bank);
    expect(log).toMatch(/logid="0103020300" type="event" subtype="router" level="warning" .*logdesc="BGP neighbor status changed" msg="BGP: %BGP-5-ADJCHANGE: VRF 0 neighbor 198\.18\.10\.1 Up"/);
    expect(log).toContain('neighbor 198.18.10.1 Down Interface Flap"');
    const quiet = await lab(['set log-neighbour-changes disable']);
    expect(await events(quiet.bank)).not.toContain('ADJCHANGE');
  });

  it('with `fast-external-failover disable` the session waits for its hold time', async () => {
    const { bank } = await lab(['set fast-external-failover disable']);
    await type(bank, pullWan1);
    const summary = async () => summaryRow(await bank.executeCommand('get router info bgp summary'), '198.18.10.1');
    expect(await summary()).toMatch(/00:0\d:\d\d +1$/);
    clock.advance(40_000);
    expect(await summary()).toMatch(/never +(Active|Idle|Connect)$/);
  });

  it('IOS drops the session with the link, unless `no bgp fast-external-fallover`', async () => {
    const { bank, north } = await lab();
    await type(bank, pullWan1);
    expect(summaryRow(await north.executeCommand('show ip bgp summary'), '198.18.10.2')).toMatch(/(Active|Idle|Connect)$/);
    const patient = await lab();
    await type(patient.north, ['enable', 'configure terminal', 'router bgp 64501', 'no bgp fast-external-fallover', 'end']);
    expect(await patient.north.executeCommand('show running-config')).toContain(' no bgp fast-external-fallover');
    await type(patient.bank, pullWan1);
    expect(summaryRow(await patient.north.executeCommand('show ip bgp summary'), '198.18.10.2')).toMatch(/\d$/);
  });

  it('an operator that loses its own path learns the other one from its neighbour, which was silent while it preferred that path', async () => {
    const { bank, south } = await lab([], ['set network-import-check disable']);
    await type(bank, ['config router route-map', 'edit LONGER', 'config rule', 'edit 1', 'set set-aspath "64500 64500 64500"', 'next', 'end', 'next', 'end',
      'config router bgp', 'config neighbor', 'edit 198.18.10.1', 'set route-map-out LONGER', 'next', 'end', 'end']);
    clock.advance(CONNECT_RETRY_MS);
    expect(await south.executeCommand('show ip bgp')).toMatch(/\*> +203\.0\.113\.0\/24 +198\.18\.20\.2 /);
    await type(bank, ['config system interface', 'edit wan2', 'set status down', 'next', 'end']);
    await Promise.resolve();
    expect(await south.executeCommand('show ip bgp')).toMatch(/\*> +203\.0\.113\.0\/24 +198\.51\.100\.1 .*64501 64500 64500 64500 64500 i/);
  });

  it('a local preference set on entry decides the path and is printed', async () => {
    const { bank } = await lab();
    await type(bank, ['config router route-map', 'edit PREFER', 'config rule', 'edit 1', 'set set-local-preference 200', 'next', 'end', 'next', 'end',
      'config router bgp', 'config neighbor', 'edit 198.18.20.1', 'set route-map-in PREFER', 'next', 'end', 'end']);
    clock.advance(CONNECT_RETRY_MS);
    const view = (await bank.executeCommand('get router info bgp network')).split('\n');
    expect(view.some(line => /^\*> 198\.51\.100\.0\/24 +198\.18\.20\.1 +0 +200 +0 +0 64502 i/.test(line))).toBe(true);
  });

  it('IOS prints the time since the session came up, the prefix count and the alternate paths', async () => {
    const { north } = await lab([], ['set network-import-check disable']);
    const row = summaryRow(await north.executeCommand('show ip bgp summary'), '198.18.10.2');
    const [, minutes, seconds, prefixes] = /00:(\d\d):(\d\d) +(\d+)$/.exec(row) ?? [];
    expect(Number(minutes) * 60 + Number(seconds)).toBeGreaterThan(0);
    expect(prefixes).toBe('1');
    expect((await north.executeCommand('show ip bgp')).split('\n').some(line => /^\* +198\.51\.100\.2 .*64502 64500 i$/.test(line))).toBe(true);
  });
});
