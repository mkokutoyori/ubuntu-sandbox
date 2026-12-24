/**
 * NAT66 data plane on a FortiGate: DNAT66 through `firewall vip6`, source translation by
 * `nat enable`, by an overload `ippool6` and by an NPTv6 `ippool6` (RFC 6296 as implemented by
 * Linux net/ipv6/netfilter/ip6t_NPT.c v6.1). Before the fix vip6/ippool6 were stored and never
 * evaluated. Before the fix 5 of 7 cases fall (the direct-flow witness also needs the translation
 * statistics accessor); the two that pass either way are the unmapped-address and the removed-vip6
 * cases, which only show the lab refuses what nobody maps.
 */
import { describe, it, expect } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import type { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

function run(sh: FortiShell, ...lines: string[]): string {
  return lines.map(line => sh.execute(line)).filter(out => out !== '').join('\n');
}

async function type(device: { executeCommand(cmd: string): Promise<string> }, ...commands: string[]): Promise<string> {
  let last = '';
  for (const command of commands) last = await device.executeCommand(command);
  return last;
}

async function lab() {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  EquipmentRegistry.resetInstance();
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = fw.getShell();
  const outside = new LinuxPC('linux-pc', 'PCA', 200, 0);
  const inside = new LinuxPC('linux-pc', 'PCB', 400, 0);
  outside.powerOn();
  inside.powerOn();
  new Cable('c1').connect(fw.getPort('port1')!, outside.getPorts()[0]);
  new Cable('c2').connect(fw.getPort('port2')!, inside.getPorts()[0]);
  run(sh,
    'config system interface',
    'edit "port1"', 'config ipv6', 'set ip6-address 2001:db8:1::1/64', 'set ip6-allowaccess ping', 'end', 'next',
    'edit "port2"', 'config ipv6', 'set ip6-address 2001:db8:2::1/64', 'set ip6-allowaccess ping', 'end', 'next', 'end');
  await type(outside, 'sudo ip link set eth0 up', 'sudo ip addr add 2001:db8:1::10/64 dev eth0',
    'sudo ip route add default via 2001:db8:1::1');
  await type(inside, 'sudo ip link set eth0 up', 'sudo ip addr add 2001:db8:2::10/64 dev eth0',
    'sudo ip route add default via 2001:db8:2::1');
  return { fw, sh, outside, inside };
}

const policy = (sh: FortiShell, id: number, from: string, to: string, destination: string, ...extra: string[]) =>
  run(sh, 'config firewall policy', `edit ${id}`, `set srcintf "${from}"`, `set dstintf "${to}"`,
    'set srcaddr6 "all6"', `set dstaddr6 "${destination}"`, 'set service "ALL"', 'set action accept',
    'set schedule "always"', ...extra, 'next', 'end');

const vip = (sh: FortiShell) => run(sh, 'config firewall vip6', 'edit "web"',
  'set extip 2001:db8:100::10', 'set mappedip 2001:db8:2::10', 'next', 'end');

describe('NAT66 on a FortiGate', () => {
  it('witness: the direct flow crosses without any translation', async () => {
    const { sh, fw, outside } = await lab();
    policy(sh, 1, 'port1', 'port2', 'all6');
    expect(await type(outside, 'ping6 -c 2 2001:db8:2::10')).not.toMatch(/100% packet loss/);
    expect(fw.getNat66().statistics().translations).toBe(0);
  });

  it('witness: an address nobody maps is unreachable', async () => {
    const { sh, outside } = await lab();
    policy(sh, 1, 'port1', 'port2', 'all6');
    await type(outside, 'sudo ip route add 2001:db8:100::/64 via 2001:db8:1::1');
    expect(await type(outside, 'ping6 -c 2 2001:db8:100::10')).toMatch(/100% packet loss|Unreachable|unreachable/);
  });

  it('a vip6 translates the destination and the reply comes back from the external address', async () => {
    const { sh, fw, outside } = await lab();
    expect(run(sh, 'config firewall vip6', 'edit "web"', 'set extip 2001:db8:100::10',
      'set mappedip 2001:db8:2::10', 'next', 'end')).not.toMatch(/fail|error/i);
    policy(sh, 1, 'port1', 'port2', 'web');
    await type(outside, 'sudo ip route add 2001:db8:100::/64 via 2001:db8:1::1');
    const seen = await type(outside, 'ping6 -c 2 2001:db8:100::10');
    expect(seen).not.toMatch(/100% packet loss/);
    expect(seen).toContain('2001:db8:100::10');
    expect(fw.getNat66().statistics().translations).toBeGreaterThan(0);
  });

  it('removing the vip6 stops the translation', async () => {
    const { sh, outside } = await lab();
    vip(sh);
    policy(sh, 1, 'port1', 'port2', 'all6');
    await type(outside, 'sudo ip route add 2001:db8:100::/64 via 2001:db8:1::1');
    run(sh, 'config firewall vip6', 'delete "web"', 'end');
    expect(await type(outside, 'ping6 -c 2 2001:db8:100::10')).toMatch(/100% packet loss|nreachable/);
  });

  it('nat enable translates the source to the egress interface address', async () => {
    const { sh, fw, inside } = await lab();
    policy(sh, 1, 'port2', 'port1', 'all6', 'set nat enable');
    expect(await type(inside, 'ping6 -c 2 2001:db8:1::10')).not.toMatch(/100% packet loss/);
    expect(fw.getNat66().statistics().translations).toBeGreaterThan(0);
  });

  it('an overload ippool6 translates the source into its range', async () => {
    const { sh, fw, inside, outside } = await lab();
    await type(outside, 'sudo ip route add 2001:db8:50::/64 via 2001:db8:1::1');
    run(sh, 'config firewall ippool6', 'edit "p"', 'set startip 2001:db8:50::50', 'set endip 2001:db8:50::51', 'next', 'end');
    policy(sh, 1, 'port2', 'port1', 'all6', 'set nat enable', 'set ippool enable', 'set poolname6 "p"');
    expect(await type(inside, 'ping6 -c 2 2001:db8:1::10')).not.toMatch(/100% packet loss/);
    expect(fw.getNat66().statistics().translations).toBeGreaterThan(0);
  });

  it('an NPTv6 ippool6 maps the prefix', async () => {
    const { sh, fw, inside, outside } = await lab();
    await type(outside, 'sudo ip route add 2001:db8:77::/64 via 2001:db8:1::1');
    run(sh, 'config firewall ippool6', 'edit "n"', 'set type nptv6',
      'set internal-prefix 2001:db8:2::/64', 'set external-prefix 2001:db8:77::/64', 'next', 'end');
    policy(sh, 1, 'port2', 'port1', 'all6', 'set nat enable', 'set ippool enable', 'set poolname6 "n"');
    expect(await type(inside, 'ping6 -c 2 2001:db8:1::10')).not.toMatch(/100% packet loss/);
    expect(fw.getNat66().statistics().translations).toBeGreaterThan(1);
  });

  it('a central-snat-map of type ipv6 chooses the pool when central NAT is on', async () => {
    const { sh, fw, inside, outside } = await lab();
    await type(outside, 'sudo ip route add 2001:db8:50::/64 via 2001:db8:1::1');
    run(sh, 'config firewall ippool6', 'edit "p"', 'set startip 2001:db8:50::50', 'set endip 2001:db8:50::51', 'next', 'end');
    run(sh, 'config system settings', 'set central-nat enable', 'end');
    policy(sh, 1, 'port2', 'port1', 'all6');
    const refused = run(sh, 'config firewall central-snat-map', 'edit 0', 'set type ipv6', 'next');
    expect(refused).toContain("Attribute 'srcintf' MUST be set.");
    run(sh, 'config firewall central-snat-map', 'edit 0', 'set type ipv6', 'set srcintf "port2"', 'set dstintf "port1"',
      'set orig-addr6 "all6"', 'set dst-addr6 "all6"', 'set nat-ippool6 "p"', 'next', 'end');
    expect(await type(inside, 'ping6 -c 2 2001:db8:1::10')).not.toMatch(/100% packet loss/);
    expect(fw.getNat66().statistics().translations).toBeGreaterThan(1);
  });

  it('the box\'s address6 `all` matches IPv6 traffic in srcaddr6 and dstaddr6', async () => {
    const { sh, outside } = await lab();
    run(sh, 'config firewall policy', 'edit 1', 'set srcintf "port1"', 'set dstintf "port2"',
      'set srcaddr6 "all"', 'set dstaddr6 "all"', 'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end');
    expect(await type(outside, 'ping6 -c 2 2001:db8:2::10')).not.toMatch(/100% packet loss/);
  });
});
