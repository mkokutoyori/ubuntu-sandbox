/*
 * Probe: `config firewall interface-policy` (captured on a real FortiOS 7.6.2 build3462: interface, srcaddr, dstaddr and service MUST be set
 * (`Attribute 'interface' MUST be set.` at `next`), logtraffic utm by default, an `<x>-status` switch per profile that reveals the profile
 * reference, which then MUST be set). An enabled policy inspects the IPv4 traffic received on its interface that matches its address and
 * service objects with the named profiles and LOGS a security event; the traffic itself still follows the normal policy path. Whether the real
 * box can also BLOCK from an interface policy is not measured, so the inspection here only logs (recorded in TODO.md). DSRI, CASB, email filter,
 * DLP and logtraffic all are refused with their reason (rule 6).
 * Before the change 3 of the 8 cases fell (git stash of src/network): the logged request, the service twin that expects a log, and the
 * schema check. The five others pass either way: two witnesses (page served, nothing logged without a policy) and the three "nothing
 * logged" refusal twins (srcaddr that excludes, service that excludes, disabled policy), each paired with a logging case in the same lab.
 *
 * PC -- port1 FortiGate port2 -- SRV, with an accept policy port1 -> port2.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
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

async function lab(...monitor: string[]) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', -200, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 200, 0);
  new Cable('a').connect(pc.getPort('eth0')!, fgt.getPort('port1')!);
  new Cable('b').connect(srv.getPort('eth0')!, fgt.getPort('port2')!);
  await type(pc, ['sudo ip addr add 10.1.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.1.0.1']);
  await type(srv, ['sudo ip addr add 10.2.0.20/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.2.0.1', 'systemctl start nginx',
    `sh -c 'printf "${SITE}" > /etc/nginx/sites-available/default'`, 'systemctl restart nginx']);
  const replies = await type(fgt, [
    'config system interface', 'edit "port1"', 'set mode static', 'set ip 10.1.0.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit "port2"', 'set mode static', 'set ip 10.2.0.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end',
    'config webfilter urlfilter', 'edit 1', 'set name "BLOCKED"', 'config entries', 'edit 1', 'set url "*gambling.example*"', 'set type wildcard',
    'set action block', 'next', 'end', 'next', 'end',
    'config webfilter profile', 'edit "WF"', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end',
    'config firewall address', 'edit "other"', 'set subnet 192.168.99.0 255.255.255.0', 'next', 'end',
    ...monitor,
  ]);
  return { fgt, pc, replies };
}

const watch = (...overrides: string[]) => [
  'config firewall interface-policy', 'edit 1', 'set interface "port1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set service "ALL"',
  'set webfilter-profile-status enable', 'set webfilter-profile "WF"', ...overrides, 'next', 'end',
];
const visit = (pc: LinuxPC) => pc.executeCommand('curl -s --max-time 5 -H "Host: www.gambling.example" http://10.2.0.20/');
const logged = async (fgt: FortiGate) => String(await fgt.executeCommand('execute log filter category 3')) + String(await fgt.executeCommand('execute log display'));

describe('firewall interface-policy', () => {
  it('witness: the page is served with or without an interface policy', async () => {
    const { pc } = await lab();
    expect(await visit(pc)).toContain('reached');
  });

  it('witness: with no interface policy nothing is logged', async () => {
    const { fgt, pc } = await lab();
    await visit(pc);
    expect(await logged(fgt)).not.toMatch(/gambling/);
  });

  it('a monitored request for a blocked host is logged, and still served', async () => {
    const { fgt, pc } = await lab(...watch());
    expect(await visit(pc)).toContain('reached');
    expect(await logged(fgt)).toMatch(/gambling/);
  });

  it('a srcaddr that excludes the sender logs nothing', async () => {
    const out = await lab(...watch('set srcaddr "other"'));
    await visit(out.pc);
    expect(await logged(out.fgt)).not.toMatch(/gambling/);
  });

  it('a service that excludes http logs nothing', async () => {
    const { fgt, pc } = await lab(...watch('set service "HTTPS"'));
    await visit(pc);
    expect(await logged(fgt)).not.toMatch(/gambling/);
  });

  it('a service that includes http logs', async () => {
    const { fgt, pc } = await lab(...watch('set service "HTTP"'));
    await visit(pc);
    expect(await logged(fgt)).toMatch(/gambling/);
  });

  it('a disabled policy logs nothing', async () => {
    const { fgt, pc } = await lab(...watch('set status disable'));
    await visit(pc);
    expect(await logged(fgt)).not.toMatch(/gambling/);
  });

  it('the schema keeps the real checks and refuses what nothing decides', async () => {
    const { replies } = await lab('config firewall interface-policy', 'edit 2', 'next', 'edit 3', 'set dsri enable');
    expect(replies.join('\n')).toContain("Attribute 'interface' MUST be set.");
    expect(replies.join('\n')).toMatch(/DSRI, CASB, email filter/);
  });
});
