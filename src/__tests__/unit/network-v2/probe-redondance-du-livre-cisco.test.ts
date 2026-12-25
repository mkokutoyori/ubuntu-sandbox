/**
 * Probe — redundancy as the Cisco book teaches it: EtherChannel under
 * spanning-tree, HSRP object tracking, PortFast, and the logs and views that
 * report them.
 *
 * Measured on the base: a Port-channel never SENT a BPDU, so its peer forgot
 * the root behind it after Max Age and both ends believed they were
 * designated; `standby … track <object>` was stored and never evaluated;
 * `show ip route <address>` answered the default route, where IOS says the
 * network is not in table.
 *
 * Authority: networktocode/ntc-templates captures (`show standby`), the
 * Catalyst 3750/4500 system message guides (EC-5-BUNDLE, EC-5-UNBUNDLE),
 * logs reproduced on community.cisco.com (OSPF-5-ADJCHG, PortFast warning).
 *
 * Discriminated by running this file on 6836a1867: 9 of 10 cases fall.
 * WITNESS: « le poste joint l'autre bout du lien agrégé », which passes
 * either way and proves that the two switches really carry traffic.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import type { Port } from '@/network/hardware/Port';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }
interface Wired { getPort(name: string): Port | undefined }

async function cli(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = String(await device.executeCommand(line));
  return last;
}

let clock: VirtualTimeScheduler;
beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

function link(a: Wired, portA: string, b: Wired, portB: string): void {
  new Cable(`${portA}-${portB}`).connect(a.getPort(portA)!, b.getPort(portB)!);
}

async function bundledSwitches(): Promise<{ core: CiscoSwitch; access: CiscoSwitch; desk: LinuxPC }> {
  const core = new CiscoSwitch('switch-cisco', 'CORE', 24);
  const access = new CiscoSwitch('switch-cisco', 'ACCESS', 24);
  const desk = new LinuxPC('linux-pc', 'DESK');
  link(core, 'FastEthernet0/21', access, 'FastEthernet0/21');
  link(core, 'FastEthernet0/22', access, 'FastEthernet0/22');
  link(desk, 'eth0', access, 'FastEthernet0/1');
  for (const sw of [core, access]) {
    await cli(sw, 'enable', 'configure terminal', 'spanning-tree mode rapid-pvst', 'interface range FastEthernet0/21 - 22',
      'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'channel-group 1 mode active', 'end');
  }
  await cli(core, 'configure terminal', 'spanning-tree vlan 1 root primary', 'interface vlan 1', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'end');
  await cli(desk, 'sudo ip addr add 10.0.0.9/24 dev eth0');
  clock.advance(90_000);
  return { core, access, desk };
}

describe('EtherChannel et spanning-tree', () => {
  it('TEMOIN : le poste joint l’autre bout du lien agrégé', async () => {
    const { desk } = await bundledSwitches();
    const answer = cli(desk, 'ping -c 2 10.0.0.1');
    for (let second = 0; second < 10; second += 1) {
      await new Promise<void>((resolve) => { setImmediate(resolve); });
      clock.advance(1_000);
    }
    expect(await answer).toMatch(/, 0% packet loss/);
  });

  it('le Port-channel reste port racine bien après Max Age, avec le coût de deux liens', async () => {
    const { access } = await bundledSwitches();
    expect(await cli(access, 'show spanning-tree vlan 1')).toMatch(/^Po1 +Root FWD 12 /m);
  });

  it('un membre éteint en face est `D`, sort de la vue STP, et l’agrégat reste racine', async () => {
    const { core, access } = await bundledSwitches();
    await cli(core, 'configure terminal', 'interface FastEthernet0/21', 'shutdown', 'end');
    expect(await cli(access, 'show etherchannel summary')).toMatch(/Po1\(SU\) .*Fa0\/21\(D\) +Fa0\/22\(P\)/);
    const tree = await cli(access, 'show spanning-tree vlan 1');
    expect(tree).toMatch(/^Po1 +Root FWD 19 /m);
    expect(tree).not.toMatch(/^Fa0\/21 /m);
  });

  it('le départ d’un membre est journalisé une fois, dans les mots du guide Catalyst', async () => {
    const { core } = await bundledSwitches();
    await cli(core, 'configure terminal', 'interface FastEthernet0/21', 'shutdown', 'end');
    const lines = (await cli(core, 'show logging')).split('\n').filter((line) => line.includes('UNBUNDLE'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('%EC-5-UNBUNDLE: Interface FastEthernet0/21 left the port-channel Port-channel1');
  });

  it('le Port-channel reprend la configuration du premier membre', async () => {
    const { core } = await bundledSwitches();
    expect(await cli(core, 'show running-config interface Port-channel1')).toMatch(/interface Port-channel1\n(?: .*\n)* switchport mode trunk/);
  });
});

describe('HSRP suit un objet', () => {
  it('l’objet tombé abaisse la priorité et la doublure prend la place, puis la rend', async () => {
    const active = new CiscoRouter('R1');
    const standby = new CiscoRouter('R2');
    const provider = new CiscoRouter('R3');
    link(active, 'GigabitEthernet0/0', standby, 'GigabitEthernet0/0');
    link(active, 'GigabitEthernet0/1', provider, 'GigabitEthernet0/1');
    await cli(provider, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'no shutdown', 'end');
    await cli(active, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'no shutdown', 'exit',
      'track 1 interface GigabitEthernet0/1 line-protocol', 'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0',
      'no shutdown', 'standby 1 ip 10.0.0.1', 'standby 1 priority 110', 'standby 1 preempt', 'standby 1 track 1 decrement 20', 'end');
    await cli(standby, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.3 255.255.255.0',
      'no shutdown', 'standby 1 ip 10.0.0.1', 'standby 1 preempt', 'end');
    clock.advance(30_000);
    expect(await cli(active, 'show standby')).toMatch(/State is Active[\s\S]*Track object 1 state Up decrement 20/);
    await cli(active, 'configure terminal', 'interface GigabitEthernet0/1', 'shutdown', 'end');
    clock.advance(15_000);
    expect(await cli(active, 'show standby')).toMatch(/Priority 90 \(configured 110\)\n {4}Track object 1 state Down decrement 20/);
    expect(await cli(standby, 'show standby')).toContain('State is Active');
    await cli(active, 'configure terminal', 'interface GigabitEthernet0/1', 'no shutdown', 'end');
    clock.advance(15_000);
    expect(await cli(active, 'show standby')).toContain('State is Active');
  });
});

describe('les autres vues', () => {
  it('PortFast avertit, une seule fois pour une plage', async () => {
    const answer = await cli(new CiscoSwitch('switch-cisco', 'SW', 24), 'enable', 'configure terminal',
      'interface range FastEthernet0/1 - 3', 'spanning-tree portfast');
    expect(answer.match(/%Warning/g)).toHaveLength(1);
    expect(answer).toContain('%Portfast will be configured in 3 interfaces due to the range command');
  });

  it('`show ip route <adresse>` ne rend pas la route par défaut', async () => {
    const router = new CiscoRouter('R1');
    const peer = new CiscoRouter('R2');
    link(router, 'GigabitEthernet0/0', peer, 'GigabitEthernet0/0');
    await cli(peer, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'no shutdown', 'end');
    await cli(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0',
      'no shutdown', 'exit', 'ip route 0.0.0.0 0.0.0.0 10.0.0.1', 'end');
    expect(await cli(router, 'show ip route 10.9.0.0')).toBe('% Subnet not in table');
    expect(await cli(router, 'show ip route 198.51.100.1')).toBe('% Network not in table');
  });

  it('un voisin OSPF perdu se lit `from FULL to DOWN, Neighbor Down: Interface down or detached`', async () => {
    const r1 = new CiscoRouter('R1');
    const r2 = new CiscoRouter('R2');
    link(r1, 'GigabitEthernet0/0', r2, 'GigabitEthernet0/0');
    for (const [router, host] of [[r1, 1], [r2, 2]] as const) {
      await cli(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', `ip address 10.0.0.${host} 255.255.255.0`,
        'no shutdown', 'router ospf 1', `router-id ${host}.${host}.${host}.${host}`, 'network 10.0.0.0 0.0.0.255 area 0', 'end');
    }
    clock.advance(60_000);
    await cli(r1, 'configure terminal', 'interface GigabitEthernet0/0', 'shutdown', 'end');
    expect(await cli(r1, 'show logging')).toContain(
      '%OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on GigabitEthernet0/0 from FULL to DOWN, Neighbor Down: Interface down or detached');
  });

  it('un poste Windows rendu à DHCP demande aussitôt son adresse', async () => {
    const { core, access } = await bundledSwitches();
    const windows = new WindowsPC('windows-pc', 'PC');
    link(windows, 'eth0', access, 'FastEthernet0/2');
    await cli(core, 'configure terminal', 'ip dhcp pool LAN', 'network 10.0.0.0 255.255.255.0', 'default-router 10.0.0.1', 'end');
    clock.advance(60_000);
    await cli(windows, 'netsh interface ipv4 set address name="Ethernet 0" source=dhcp');
    expect(await cli(windows, 'ipconfig')).toMatch(/IPv4 Address[. ]+: 10\.0\.0\.\d+/);
  });
});
