/*
 * Probe: `config firewall sniffer` (captured on a real FortiOS 7.6.2 build3462: status, logtraffic utm by default, interface, host,
 * port, protocol, and an `<x>-status` switch per profile that reveals the profile reference, which then MUST be set at `next`).
 * An enabled sniffer makes its interface a passive tap: every IPv4 frame that arrives there is inspected with the named profiles,
 * whoever it is addressed to, and a security event is LOGGED; nothing is forwarded or answered. The host, port and protocol filters
 * decide which packets are inspected. Criteria nothing here decides (IPv6, non-IP, VLAN, DSRI, threat feed, DoS, email filter, DLP,
 * logging of every session) are refused in the schema (rule 6). Before the change 3 of the 8 cases fell (git stash): the logged request,
 * the host filter case that includes the traffic, and the schema checks. The five others pass either way and are named: two witnesses
 * (the page is served, nothing is logged without a sniffer) and the three cases whose expected answer is "nothing logged" (allowed host,
 * disabled sniffer, filter that excludes), each paired with a logging twin that proves the match decides.
 *
 * PC -- HUB -- SRV, and HUB -- port3 of the FortiGate (the hub repeats every frame, so port3 sees traffic not addressed to it).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Hub } from '@/network/devices/Hub';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

interface Cmd { executeCommand(c: string): Promise<string> }
async function type(device: Cmd, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

const SITE = 'server {\\n  listen 80;\\n  server_name _;\\n  location / { return 200 \\"reached\\"; }\\n}\\n';

async function lab(...sniffer: string[]) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  const hub = new Hub('HUB', 4, 0, 100);
  new Cable('a').connect(pc.getPort('eth0')!, hub.getPort('eth0')!);
  new Cable('b').connect(srv.getPort('eth0')!, hub.getPort('eth1')!);
  new Cable('c').connect(fgt.getPort('port3')!, hub.getPort('eth2')!);
  await type(pc, ['sudo ip addr add 10.9.0.10/24 dev eth0', 'sudo ip link set eth0 up']);
  await type(srv, ['sudo ip addr add 10.9.0.20/24 dev eth0', 'sudo ip link set eth0 up', 'systemctl start nginx',
    `sh -c 'printf "${SITE}" > /etc/nginx/sites-available/default'`, 'systemctl restart nginx']);
  const replies = await type(fgt, [
    'config webfilter urlfilter', 'edit 1', 'set name "BLOCKED"', 'config entries', 'edit 1', 'set url "*gambling.example*"', 'set type wildcard',
    'set action block', 'next', 'end', 'next', 'end',
    'config webfilter profile', 'edit "WF"', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end',
    ...sniffer,
  ]);
  return { fgt, pc, replies };
}

const tap = (...extra: string[]) => [
  'config firewall sniffer', 'edit 1', 'set interface "port3"', 'set webfilter-profile-status enable', 'set webfilter-profile "WF"',
  ...extra, 'next', 'end',
];
const visit = (pc: LinuxPC, host = 'www.gambling.example') => pc.executeCommand(`curl -s --max-time 5 -H "Host: ${host}" http://10.9.0.20/`);
const logged = async (fgt: FortiGate) => String(await fgt.executeCommand('execute log filter category 3')) + String(await fgt.executeCommand('execute log display'));

describe('firewall sniffer', () => {
  it('witness: the page is served on the hub whether or not a sniffer exists', async () => {
    const { pc } = await lab();
    expect(await visit(pc)).toContain('reached');
  });

  it('witness: with no sniffer nothing is logged', async () => {
    const { fgt, pc } = await lab();
    await visit(pc);
    expect(await logged(fgt)).not.toMatch(/gambling/);
  });

  it('a sniffed request for a blocked host is logged, and still served', async () => {
    const { fgt, pc } = await lab(...tap());
    expect(await visit(pc)).toContain('reached');
    expect(await logged(fgt)).toMatch(/gambling/);
  });

  it('a request for an allowed host is not logged', async () => {
    const { fgt, pc } = await lab(...tap());
    await visit(pc, 'www.example.org');
    expect(await logged(fgt)).not.toMatch(/gambling/);
  });

  it('a disabled sniffer logs nothing', async () => {
    const { fgt, pc } = await lab(...tap('set status disable'));
    await visit(pc);
    expect(await logged(fgt)).not.toMatch(/gambling/);
  });

  it('a host filter that excludes the traffic logs nothing, one that includes it logs', async () => {
    const out = await lab(...tap('set host "10.9.0.99"'));
    await visit(out.pc);
    expect(await logged(out.fgt)).not.toMatch(/gambling/);
    const inn = await lab(...tap('set host "10.9.0.20"'));
    await visit(inn.pc);
    expect(await logged(inn.fgt)).toMatch(/gambling/);
  });

  it('a port filter that excludes port 80 logs nothing', async () => {
    const { fgt, pc } = await lab(...tap('set port "443"'));
    await visit(pc);
    expect(await logged(fgt)).not.toMatch(/gambling/);
  });

  it('the schema keeps the real checks and refuses what nothing decides', async () => {
    const { replies } = await lab('config firewall sniffer', 'edit 2', 'set webfilter-profile-status enable', 'next', 'edit 3', 'set ipv6 enable');
    expect(replies.join('\n')).toContain("Attribute 'webfilter-profile' MUST be set.");
    expect(replies.join('\n')).toMatch(/IPv6, non-IP frames, VLAN filters/);
  });
});
