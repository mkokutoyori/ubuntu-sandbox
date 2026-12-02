/**
 * Probe — Private VLAN views on a Catalyst (official_docs Catalyst 9600:
 * `show vlan private-vlan`, `switchport mode private-vlan host|promiscuous`,
 * `switchport private-vlan host-association|mapping`). The forwarding rules
 * already existed; two VIEWS contradicted them: `show running-config` showed a
 * host port as a plain access port in the secondary VLAN, and
 * `show vlan private-vlan` was unknown (`show vlan` printed an empty table).
 * Discriminated with `git stash push -q -- src/network`: 4 of 5 cases fall on
 * the base. Pass either way: the isolation witness (forwarding was right).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab() {
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
  const hosts = [1, 2, 3].map((i) => new LinuxPC('linux-pc', `H${i}`));
  hosts.forEach((host, i) => {
    new Cable(`c${i}`).connect(host.getPorts()[0], sw.getPort(`FastEthernet0/${i + 1}`)!);
    host.getPorts()[0].configureIP(new IPAddress(`10.5.5.${i + 1}`), new SubnetMask('255.255.255.0'));
  });
  for (const line of ['enable', 'configure terminal', 'vlan 101', 'private-vlan isolated', 'exit', 'vlan 100', 'private-vlan primary',
    'private-vlan association 101', 'exit', 'interface FastEthernet0/1', 'switchport mode private-vlan promiscuous',
    'switchport private-vlan mapping 100 101', 'exit', 'interface range FastEthernet0/2 - 3', 'switchport mode private-vlan host',
    'switchport private-vlan host-association 100 101', 'end']) await sw.executeCommand(line);
  return { sw, hosts };
}

describe('private VLAN views', () => {
  it('witness: two isolated hosts cannot reach each other, both reach the promiscuous port', async () => {
    const { hosts } = await lab();
    expect(await hosts[1].executeCommand('ping -c1 -W1 10.5.5.3')).toMatch(/0 received|100% packet loss/);
    expect(await hosts[1].executeCommand('ping -c1 -W1 10.5.5.1')).toMatch(/1 received/);
  });

  it('show vlan private-vlan lists the association with its ports', async () => {
    const { sw } = await lab();
    const out = await sw.executeCommand('show vlan private-vlan');
    expect(out).toContain('Primary Secondary Type              Ports');
    expect(out).toMatch(/^100     101       isolated          Fa0\/1, Fa0\/2, Fa0\/3$/m);
  });

  it('show vlan carries the same table', async () => {
    const { sw } = await lab();
    expect(await sw.executeCommand('show vlan')).toMatch(/^100     101       isolated /m);
  });

  it('running-config renders the host port as a private-vlan host', async () => {
    const { sw } = await lab();
    const out = await sw.executeCommand('show running-config interface FastEthernet0/2');
    expect(out).toContain(' switchport mode private-vlan host');
    expect(out).toContain(' switchport private-vlan host-association 100 101');
    expect(out).not.toContain('switchport access vlan');
  });

  it('running-config renders the promiscuous mapping', async () => {
    const { sw } = await lab();
    const out = await sw.executeCommand('show running-config interface FastEthernet0/1');
    expect(out).toContain(' switchport mode private-vlan promiscuous');
    expect(out).toContain(' switchport private-vlan mapping 100 101');
  });
});
