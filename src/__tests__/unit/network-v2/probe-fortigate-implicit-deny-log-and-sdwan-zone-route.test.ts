/*
 * Probe: two settings the FortiOS 7.6 CLI reference names and that decided nothing, met while re-reading the FortiGate book.
 *   - `config log setting` / `set fwpolicy-implicit-log` is disabled by default, yet the second packet of a refused conversation was
 *     logged under policy 0: it is refused by the discard session, which had lost the policy that refused the first one. An explicit
 *     deny was logged under policy 0 for the same reason, whatever its `logtraffic` said;
 *   - `config router static` / `set sdwan-zone` was a free word, stored and rendered, and the route was refused for lack of `device`.
 * Before the change 6 of 8 cases fell (git stash on src/network). Witnesses, passing either way: the implicit deny is logged once the
 * setting is enabled, and the conversation really is refused.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { type } from '@/__tests__/support/strongswanDialupLab';

beforeEach(() => restoreProductionDefaults());

const EXPLICIT_DENY = (logtraffic: string): string[] => [
  'config firewall policy', 'edit 7', 'set name "refus"', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
  'set action deny', 'set schedule "always"', 'set service "ALL"', `set logtraffic ${logtraffic}`, 'next', 'end',
];

async function refusedConversation(...settings: string[]): Promise<{ log: string; code: string; trace: string }> {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const inside = new LinuxPC('linux-pc', 'IN', 0, 0);
  const outside = new LinuxPC('linux-pc', 'OUT', 0, 0);
  new Cable('a').connect(inside.getPort('eth0')!, fgt.getPort('port1')!);
  new Cable('b').connect(outside.getPort('eth0')!, fgt.getPort('port2')!);
  await type(inside, ['sudo ip addr add 10.0.1.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.0.1.1']);
  await type(outside, ['sudo ip addr add 10.0.2.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.0.2.1']);
  await type(fgt, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 10.0.1.1 255.255.255.0', 'next',
    'edit port2', 'set mode static', 'set ip 10.0.2.1 255.255.255.0', 'next', 'end', ...settings,
    'diagnose debug flow filter saddr 10.0.1.10', 'diagnose debug flow trace start 20', 'diagnose debug enable',
  ]);
  const code = await inside.executeCommand('curl -s -m 5 http://10.0.2.10/; echo "code=$?"');
  const trace = await fgt.executeCommand('diagnose debug enable');
  await fgt.executeCommand('execute log filter category 0');
  return { log: await fgt.executeCommand('execute log display'), code, trace };
}

async function sdwanTable(zone: string): Promise<{ routes: string; shown: string; answer: string }> {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const peers = ['port1', 'port4'].map((port) => {
    const peer = new LinuxPC('linux-pc', port, 0, 0);
    new Cable(port).connect(peer.getPort('eth0')!, fgt.getPort(port)!);
    return peer;
  });
  await type(peers[0], ['sudo ip link set eth0 up']);
  await type(peers[1], ['sudo ip link set eth0 up']);
  await type(fgt, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 198.18.1.2 255.255.255.252', 'next',
    'edit port4', 'set mode static', 'set ip 198.18.2.2 255.255.255.252', 'next', 'end',
    'config system sdwan', 'set status enable', 'config zone', 'edit "WAN"', 'next', 'end', 'config members',
    'edit 1', 'set interface "port1"', 'set zone "WAN"', 'set gateway 198.18.1.1', 'set priority 1', 'next',
    'edit 2', 'set interface "port4"', 'set zone "WAN"', 'set gateway 198.18.2.1', 'set priority 2', 'next', 'end', 'end',
    'config router static', 'edit 1',
  ]);
  const answer = [await fgt.executeCommand(`set sdwan-zone "${zone}"`), await fgt.executeCommand('next')].join('\n');
  await fgt.executeCommand('end');
  return { answer, routes: await fgt.executeCommand('get router info routing-table static'), shown: await fgt.executeCommand('show router static') };
}

describe('the implicit deny is logged only when asked', () => {
  it('by default a refused conversation leaves no traffic log', async () => {
    const { log, code } = await refusedConversation();
    expect(code).toContain('code=28');
    expect(log).not.toContain('policyid=0');
  });

  it('witness: with fwpolicy-implicit-log the refusal is logged under policy 0', async () => {
    const { log } = await refusedConversation('config log setting', 'set fwpolicy-implicit-log enable', 'end');
    expect(log).toMatch(/action="deny" policyid=0/);
  });

  it('an explicit deny is logged under its own number, never under policy 0', async () => {
    const { log } = await refusedConversation(...EXPLICIT_DENY('all'));
    expect(log).toMatch(/action="deny" policyid=7/);
    expect(log).not.toContain('policyid=0');
  });

  it('an explicit deny with logtraffic disable is not logged at all', async () => {
    const { log } = await refusedConversation(...EXPLICIT_DENY('disable'));
    expect(log).not.toContain('action="deny"');
  });

  it('the flow trace of the following packets names the policy that refused', async () => {
    const { trace } = await refusedConversation(...EXPLICIT_DENY('all'));
    expect(trace).toContain('(policy 7)');
    expect(trace).not.toContain('(policy 0)');
  });

  it('witness: the conversation is refused with an explicit deny too', async () => {
    expect((await refusedConversation(...EXPLICIT_DENY('all'))).code).toContain('code=28');
  });
});

describe('a static route towards an SD-WAN zone', () => {
  it('installs the preferred member, without a device', async () => {
    const { routes, shown } = await sdwanTable('WAN');
    expect(routes).toMatch(/0\.0\.0\.0\/0 .* via 198\.18\.1\.1, port1/);
    expect(shown).toContain('set sdwan-zone "WAN"');
  });

  it('refuses a zone that does not exist', async () => {
    expect((await sdwanTable('ABSENTE')).answer).toContain('entry not found in datasource');
  });
});
