/*
 * Probe — a configuration line typed twice is kept once. Reported: "notre solution ne gere pas bien le doublon de configuration sur les
 * equipements Cisco". Measured by typing each command of a router and a switch configuration twice and counting the repeated lines of
 * `show running-config`: ACL entries (numbered, named, standard, extended, IPv6, on the router and on the switch), a static route entered
 * before and after its interface was addressed, an IPv6 static route, `ip dhcp excluded-address` (and the VRP `excluded-ip-address` that
 * shares its store), `ip nat inside source list ... overload`, an object-group member, `snmp-server host`, `aaa authentication login`, and the
 * interface `spanning-tree` knobs of a Catalyst were all listed twice.
 * Authorities: the IOS Security Command Reference M-R, permit (IP): "if a user tries to enter an entry that is a duplicate of an entry already
 * on the list, no changes occur" (also with an explicit sequence number); object-group network: duplicates only through nested groups; the
 * IOS XE 17.15 reference, ipv6 access-list: "Duplicate remark statements can no longer be configured"; snmp-server host: "each succeeding
 * command overwrites the previous command" for the same host and kind of notification.
 * Discriminated with git stash of the eleven source files: 17 of the 20 cases fall before the fix, every case named "kept once" or
 * "replaces". The three WITNESSES pass either way: two DIFFERENT entries are both kept, which proves the probe counts real lines and the
 * fix does not merge distinct configuration.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

interface Cli { executeCommand(command: string): Promise<string> | string }

async function type(device: Cli, commands: readonly string[]): Promise<string[]> {
  const outputs: string[] = [];
  for (const command of commands) outputs.push(String(await device.executeCommand(command)));
  return outputs;
}

function count(text: string, line: string): number {
  return text.split('\n').filter((l) => l.trimEnd() === line).length;
}

async function router(): Promise<CiscoRouter> {
  const r = new CiscoRouter('R1');
  await type(r, ['enable', 'configure terminal']);
  return r;
}

async function runningConfig(device: Cli): Promise<string> {
  await type(device, ['end']);
  const text = String(await device.executeCommand('show running-config'));
  await type(device, ['configure terminal']);
  return text;
}

describe('Cisco router: access lists', () => {
  it('a numbered standard entry typed twice is kept once', async () => {
    const r = await router();
    await type(r, ['access-list 1 permit 192.168.1.0 0.0.0.255', 'access-list 1 permit 192.168.1.0 0.0.0.255']);
    expect(count(await runningConfig(r), 'access-list 1 permit 192.168.1.0 0.0.0.255')).toBe(1);
  });

  it('WITNESS: two different entries of one list are both kept', async () => {
    const r = await router();
    await type(r, ['access-list 1 permit 192.168.1.0 0.0.0.255', 'access-list 1 permit 192.168.2.0 0.0.0.255']);
    const config = await runningConfig(r);
    expect(count(config, 'access-list 1 permit 192.168.1.0 0.0.0.255')).toBe(1);
    expect(count(config, 'access-list 1 permit 192.168.2.0 0.0.0.255')).toBe(1);
  });

  it('a numbered extended entry typed twice is kept once', async () => {
    const r = await router();
    await type(r, ['access-list 100 permit tcp any any eq 80', 'access-list 100 permit tcp any any eq 80']);
    expect(count(await runningConfig(r), 'access-list 100 permit tcp any any eq www')).toBe(1);
  });

  it('a named extended entry typed twice is kept once, even under another sequence number', async () => {
    const r = await router();
    await type(r, ['ip access-list extended WEB', 'permit icmp any any', 'permit tcp any any eq 443', 'permit icmp any any', '100 permit icmp any any', 'exit']);
    await type(r, ['end']);
    const shown = String(await r.executeCommand('show access-lists WEB'));
    expect(shown.split('\n').filter((l) => /permit icmp any any$/.test(l))).toEqual(['    10 permit icmp any any']);
    expect(shown).toContain('20 permit tcp any any eq 443');
  });

  it('a named standard entry typed twice is kept once', async () => {
    const r = await router();
    await type(r, ['ip access-list standard MGMT', 'permit 10.0.0.0 0.0.0.255', 'permit 10.0.0.0 0.0.0.255', 'exit']);
    expect(count(await runningConfig(r), ' permit 10.0.0.0 0.0.0.255')).toBe(1);
  });

  it('an IPv6 entry and an IPv6 remark typed twice are kept once', async () => {
    const r = await router();
    await type(r, ['ipv6 unicast-routing', 'ipv6 access-list V6', 'remark edge filter', 'permit ipv6 any any', 'remark edge filter', 'permit ipv6 any any', 'exit']);
    const config = await runningConfig(r);
    expect(count(config, ' permit ipv6 any any')).toBe(1);
    expect(count(config, ' remark edge filter')).toBe(1);
  });

  it('an object-group member typed twice is kept once', async () => {
    const r = await router();
    await type(r, ['object-group network SRV', 'host 10.0.0.5', 'host 10.0.0.5', 'host 10.0.0.6', 'exit']);
    const config = await runningConfig(r);
    expect(count(config, ' host 10.0.0.5')).toBe(1);
    expect(count(config, ' host 10.0.0.6')).toBe(1);
  });
});

describe('Cisco router: routes, DHCP, NAT, SNMP, AAA', () => {
  it('a static route entered before and after its next hop became connected is kept once', async () => {
    const r = await router();
    await type(r, ['ip route 192.168.5.0 255.255.255.0 10.0.0.253',
      'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
      'ip route 192.168.5.0 255.255.255.0 10.0.0.253']);
    expect(count(await runningConfig(r), 'ip route 192.168.5.0 255.255.255.0 10.0.0.253')).toBe(1);
  });

  it('WITNESS: two routes to one prefix through two next hops are both kept', async () => {
    const r = await router();
    await type(r, ['interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
      'ip route 192.168.5.0 255.255.255.0 10.0.0.253', 'ip route 192.168.5.0 255.255.255.0 10.0.0.252']);
    const config = await runningConfig(r);
    expect(count(config, 'ip route 192.168.5.0 255.255.255.0 10.0.0.253')).toBe(1);
    expect(count(config, 'ip route 192.168.5.0 255.255.255.0 10.0.0.252')).toBe(1);
  });

  it('an IPv6 static route typed twice is kept once', async () => {
    const r = await router();
    await type(r, ['ipv6 unicast-routing', 'interface GigabitEthernet0/0', 'ipv6 address 2001:db8::1/64', 'no shutdown', 'exit',
      'ipv6 route 2001:db8:5::/64 2001:db8::9', 'ipv6 route 2001:db8:5::/64 2001:db8::9']);
    expect(count(await runningConfig(r), 'ipv6 route 2001:db8:5::/64 2001:db8::9')).toBe(1);
  });

  it('ip dhcp excluded-address typed twice is kept once', async () => {
    const r = await router();
    await type(r, ['ip dhcp excluded-address 10.0.0.1 10.0.0.10', 'ip dhcp excluded-address 10.0.0.1 10.0.0.10']);
    expect(count(await runningConfig(r), 'ip dhcp excluded-address 10.0.0.1 10.0.0.10')).toBe(1);
  });

  it('ip nat inside source list ... overload typed twice is kept once', async () => {
    const r = await router();
    await type(r, ['interface GigabitEthernet0/1', 'ip address 203.0.113.2 255.255.255.0', 'ip nat outside', 'no shutdown', 'exit',
      'access-list 1 permit 10.0.0.0 0.0.0.255',
      'ip nat inside source list 1 interface GigabitEthernet0/1 overload',
      'ip nat inside source list 1 interface GigabitEthernet0/1 overload']);
    expect(count(await runningConfig(r), 'ip nat inside source list 1 interface GigabitEthernet0/1 overload')).toBe(1);
  });

  it('snmp-server host typed twice is kept once, and a new community for the same host replaces the old one', async () => {
    const r = await router();
    await type(r, ['snmp-server host 10.0.0.52 public', 'snmp-server host 10.0.0.52 public']);
    expect(count(await runningConfig(r), 'snmp-server host 10.0.0.52 version 1 public')).toBe(1);
    await type(r, ['snmp-server host 10.0.0.52 private']);
    const config = await runningConfig(r);
    expect(count(config, 'snmp-server host 10.0.0.52 version 1 private')).toBe(1);
    expect(count(config, 'snmp-server host 10.0.0.52 version 1 public')).toBe(0);
  });

  it('WITNESS: two SNMP hosts are both kept', async () => {
    const r = await router();
    await type(r, ['snmp-server host 10.0.0.52 public', 'snmp-server host 10.0.0.53 public']);
    const config = await runningConfig(r);
    expect(count(config, 'snmp-server host 10.0.0.52 version 1 public')).toBe(1);
    expect(count(config, 'snmp-server host 10.0.0.53 version 1 public')).toBe(1);
  });

  it('aaa authentication login default typed again replaces the method list', async () => {
    const r = await router();
    await type(r, ['aaa new-model', 'aaa authentication login default local', 'aaa authentication login default local',
      'aaa authentication login default group radius local']);
    const config = await runningConfig(r);
    expect(count(config, 'aaa authentication login default local')).toBe(0);
    expect(count(config, 'aaa authentication login default group radius local')).toBe(1);
  });
});

describe('Cisco switch', () => {
  async function catalyst(): Promise<CiscoSwitch> {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 26, 100, 0);
    await type(sw, ['enable', 'configure terminal']);
    return sw;
  }

  it('an interface spanning-tree knob typed twice is kept once, and a new value replaces the old one', async () => {
    const sw = await catalyst();
    await type(sw, ['interface FastEthernet0/1', 'spanning-tree portfast', 'spanning-tree portfast',
      'spanning-tree bpduguard enable', 'spanning-tree bpduguard enable', 'spanning-tree cost 10', 'spanning-tree cost 20', 'exit']);
    const config = await runningConfig(sw);
    expect(count(config, ' spanning-tree portfast')).toBe(1);
    expect(count(config, ' spanning-tree bpduguard enable')).toBe(1);
    expect(count(config, ' spanning-tree cost 10')).toBe(0);
    expect(count(config, ' spanning-tree cost 20')).toBe(1);
  });

  it('no spanning-tree vlan 10 cost forgets the VLAN 10 line only', async () => {
    const sw = await catalyst();
    await type(sw, ['vlan 10', 'exit', 'vlan 20', 'exit', 'interface FastEthernet0/24', 'switchport mode trunk',
      'spanning-tree vlan 10 cost 5', 'spanning-tree vlan 20 cost 7', 'no spanning-tree vlan 10 cost', 'exit']);
    const config = await runningConfig(sw);
    expect(count(config, ' spanning-tree vlan 10 cost 5')).toBe(0);
    expect(count(config, ' spanning-tree vlan 20 cost 7')).toBe(1);
  });

  it('a numbered access-list entry typed twice on the switch is kept once', async () => {
    const sw = await catalyst();
    await type(sw, ['access-list 10 permit 10.0.0.0 0.0.0.255', 'access-list 10 permit 10.0.0.0 0.0.0.255']);
    expect(count(await runningConfig(sw), 'access-list 10 permit 10.0.0.0 0.0.0.255')).toBe(1);
  });

  it('snmp-server host typed twice on the switch is kept once', async () => {
    const sw = await catalyst();
    await type(sw, ['snmp-server host 10.0.0.52 public', 'snmp-server host 10.0.0.52 public']);
    expect(count(await runningConfig(sw), 'snmp-server host 10.0.0.52 version 1 public')).toBe(1);
  });
});

describe('Huawei router (the DHCP store is shared)', () => {
  it('excluded-ip-address typed twice is kept once', async () => {
    const r = new HuaweiRouter('R1');
    await type(r, ['system-view', 'dhcp enable', 'ip pool P', 'network 10.0.0.0 mask 255.255.255.0', 'gateway-list 10.0.0.1',
      'excluded-ip-address 10.0.0.2 10.0.0.9', 'excluded-ip-address 10.0.0.2 10.0.0.9', 'quit', 'quit']);
    const config = String(await r.executeCommand('display current-configuration'));
    expect(config.split('\n').filter((l) => l.includes('10.0.0.2 10.0.0.9'))).toHaveLength(1);
  });
});
