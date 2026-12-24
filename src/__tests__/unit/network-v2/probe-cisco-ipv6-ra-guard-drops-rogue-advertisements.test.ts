/**
 * IPv6 RA guard on a Cisco switch (ipv6 nd raguard policy / device-role / trusted-port / attach-policy), Cisco IOS Security Command Reference, Commands D to L
 * (pages "device-role", "ipv6 nd raguard attach-policy", "ipv6 nd raguard policy") and Commands S to Z (page "show ipv6 nd raguard policy"), both in official_docs/cisco/ios-security.
 * What the manual fixes and this file measures: the default device role is host and a host port blocks every inbound router advertisement; the router role lets them through;
 * the monitor role does not accept them either; a trusted port accepts them whatever the role (15.2(4)S1 note); attach-policy with no policy name sets the host role;
 * the vlan keyword narrows the inspection (all, none, add, except, remove); the show command prints "Policy <name> configuration:", the role and "Policy applied on the
 * following interfaces:" with one "<interface> vlan <scope>" line per port.
 * Before the change `ipv6 nd raguard` was refused ("% Invalid input") and a rogue radvd behind the switch configured every host: 7 of the 11 cases fall (git stash);
 * the four that pass either way are the non-blocking ones, where the host autoconfigures with or without the feature: the unguarded switch, the router role, the trusted port
 * and the removal of the attachment. Each VLAN case also reads the scope back with the show command, so a refused command cannot pass for an applied one.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { VirtualTimeScheduler } from '@/events/Scheduler';
import { installVirtualClock } from '../../support/ntpTime';
import { rootOn } from '../../support/radvdLab';
import { type Cli, taper } from '../new_firewall/fortigateBatteryHarness';

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = installVirtualClock();
  EquipmentRegistry.getInstance().clear();
});

async function lab(guard: string[] = []) {
  const router = new LinuxServer('linux-server', 'ROGUE');
  const host = new LinuxPC('linux-pc', 'VICTIM');
  const sw = new CiscoSwitch('switch-cisco', 'SW1', 8, 0, 0);
  router.powerOn();
  host.powerOn();
  sw.powerOn();
  new Cable('c-rogue').connect(router.getPort('eth0')!, sw.getPort('FastEthernet0/1') as never);
  new Cable('c-victim').connect(host.getPort('eth0')!, sw.getPort('FastEthernet0/2') as never);
  await taper(sw as unknown as Cli, ['enable', 'configure terminal', ...guard, 'end']);
  const onRouter = rootOn(router);
  const onHost = rootOn(host);
  await onRouter('apt install -y radvd');
  await onRouter('sysctl -w net.ipv6.conf.all.forwarding=1');
  await onRouter('sh -c \'cat > /etc/radvd.conf <<"EOF"\ninterface eth0 {\n  AdvSendAdvert on;\n  prefix 2001:db8:66::/64 { };\n};\nEOF\'');
  await onRouter('systemctl start radvd');
  const addresses = await onHost('ip -6 addr show eth0');
  return { sw, addresses, onHost };
}

const configured = (addresses: string): boolean => /inet6 2001:db8:66:/.test(addresses);

const POLICY = (...body: string[]) => ['ipv6 nd raguard policy GUARD', ...body, 'exit'];
const ATTACH = (command = 'ipv6 nd raguard attach-policy GUARD') => ['interface FastEthernet0/1', command, 'exit'];

describe('RA guard on a Cisco switch', () => {
  it('WITNESS: with no guard the host autoconfigures from the rogue router', async () => {
    const { addresses } = await lab();
    expect(configured(addresses)).toBe(true);
  });

  it('a policy with the default role (host) on the rogue port stops the advertisement', async () => {
    const { addresses } = await lab([...POLICY(), ...ATTACH()]);
    expect(configured(addresses)).toBe(false);
  });

  it('attach-policy with no policy name sets the host role and blocks too', async () => {
    const { addresses } = await lab(ATTACH('ipv6 nd raguard attach-policy'));
    expect(configured(addresses)).toBe(false);
  });

  it('the monitor role does not accept advertisements either', async () => {
    const { addresses } = await lab([...POLICY('device-role monitor'), ...ATTACH()]);
    expect(configured(addresses)).toBe(false);
  });

  it('WITNESS: the router role lets the advertisement through', async () => {
    const { addresses } = await lab([...POLICY('device-role router'), ...ATTACH()]);
    expect(configured(addresses)).toBe(true);
  });

  it('a trusted port accepts advertisements whatever the role', async () => {
    const { addresses } = await lab([...POLICY('device-role host', 'trusted-port'), ...ATTACH()]);
    expect(configured(addresses)).toBe(true);
  });

  it('vlan none inspects nothing, so the advertisement passes', async () => {
    const { addresses, sw } = await lab([...POLICY(), ...ATTACH('ipv6 nd raguard attach-policy GUARD vlan none')]);
    expect(String(await sw.executeCommand('show ipv6 nd raguard policy GUARD'))).toContain('Fa0/1        vlan none');
    expect(configured(addresses)).toBe(true);
  });

  it('vlan except 1 spares the port VLAN', async () => {
    const { addresses, sw } = await lab([...POLICY(), ...ATTACH('ipv6 nd raguard attach-policy GUARD vlan except 1')]);
    expect(String(await sw.executeCommand('show ipv6 nd raguard policy GUARD'))).toContain('Fa0/1        vlan except 1');
    expect(configured(addresses)).toBe(true);
  });

  it('vlan add 1 inspects the port VLAN', async () => {
    const { addresses, sw } = await lab([...POLICY(), ...ATTACH('ipv6 nd raguard attach-policy GUARD vlan add 1')]);
    expect(String(await sw.executeCommand('show ipv6 nd raguard policy GUARD'))).toContain('Fa0/1        vlan 1');
    expect(configured(addresses)).toBe(false);
  });

  it('no ipv6 nd raguard attach-policy removes the protection', async () => {
    const { addresses } = await lab([...POLICY(), ...ATTACH(), 'interface FastEthernet0/1', 'no ipv6 nd raguard attach-policy', 'exit']);
    expect(configured(addresses)).toBe(true);
  });

  it('show ipv6 nd raguard policy prints the role and the interfaces, in the manual layout', async () => {
    const { sw } = await lab([...POLICY('device-role host'), ...ATTACH()]);
    const shown = String(await sw.executeCommand('show ipv6 nd raguard policy GUARD'));
    expect(shown).toBe('Policy GUARD configuration:\n  device-role host\nPolicy applied on the following interfaces:\n  Fa0/1        vlan all');
  });
});
