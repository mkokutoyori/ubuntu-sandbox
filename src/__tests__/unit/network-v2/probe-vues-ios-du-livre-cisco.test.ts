/**
 * Probe — the IOS and Catalyst views the Cisco book prints, measured while
 * the museum network was being built.
 *
 * Authority: `show vlan brief`, `show mac address-table`, `show interfaces
 * trunk`, `show standby` captures of networktocode/ntc-templates
 * (tests/cisco_ios/…), and official_docs/cisco (IOS XE Catalyst 9600).
 * An empty `show ip nat translations` printing nothing is what IOS 15 does;
 * no capture of an empty table is available, only the absence of one.
 *
 * Discriminated by running this file on 6836a1867: 14 of 15 cases fall.
 * WITNESS: « le lien agrégé est monté », which passes either way and proves
 * that the two switches really bundle their links.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { getDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

async function cli(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = String(await device.executeCommand(line));
  return last;
}

let clock: VirtualTimeScheduler;
beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  expect(getDefaultScheduler()).toBe(clock);
});

function link(a: { getPort(name: string): unknown }, portA: string, b: { getPort(name: string): unknown }, portB: string): void {
  new Cable(`${portA}-${portB}`).connect(a.getPort(portA) as never, b.getPort(portB) as never);
}

const TRUNK = ['switchport trunk encapsulation dot1q', 'switchport mode trunk', 'channel-group 1 mode active', 'end'];

async function bundledSwitches(): Promise<{ core: CiscoSwitch; access: CiscoSwitch; desk: LinuxPC }> {
  const core = new CiscoSwitch('switch-cisco', 'CORE', 24);
  const access = new CiscoSwitch('switch-cisco', 'ACCESS', 24);
  const desk = new LinuxPC('linux-pc', 'DESK');
  link(core, 'FastEthernet0/21', access, 'FastEthernet0/21');
  link(core, 'FastEthernet0/22', access, 'FastEthernet0/22');
  link(desk, 'eth0', access, 'FastEthernet0/1');
  for (const sw of [core, access]) await cli(sw, 'enable', 'configure terminal', 'interface range FastEthernet0/21 - 22', ...TRUNK);
  await cli(core, 'configure terminal', 'interface vlan 1', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'end');
  await cli(desk, 'sudo ip addr add 10.0.0.9/24 dev eth0', 'sudo ip link set eth0 up');
  clock.advance(60_000);
  await cli(desk, 'ping -c 1 10.0.0.1');
  return { core, access, desk };
}

describe('Catalyst — VLAN', () => {
  it('`show vlan brief` imprime les VLAN 1002 à 1005 et quatre ports par ligne', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 24);
    const view = await cli(sw, 'enable', 'show vlan brief');
    expect(view).toMatch(/^1 {4}default +active {4}Fa0\/1, Fa0\/2, Fa0\/3, Fa0\/4$/m);
    expect(view).toMatch(/^1002 fddi-default +act\/unsup *$/m);
    expect(view).toMatch(/^1005 trnet-default +act\/unsup *$/m);
  });

  it('`vlan 10,20` entre dans config-vlan et y refuse `name`', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 24);
    await cli(sw, 'enable', 'configure terminal', 'vlan 10,20');
    expect(sw.getPrompt()).toContain('(config-vlan)#');
    expect(await cli(sw, 'name DEUX')).toContain('% Invalid input');
  });
});

describe('Catalyst — agrégat', () => {
  it('TEMOIN : le lien agrégé est monté', async () => {
    const { core } = await bundledSwitches();
    expect(await cli(core, 'show etherchannel summary')).toMatch(/Po1\(SU\).*Fa0\/21\(P\).*Fa0\/22\(P\)/);
  });

  it('`show interfaces trunk` nomme Po1, pas ses membres', async () => {
    const { core } = await bundledSwitches();
    const view = await cli(core, 'show interfaces trunk');
    expect(view).toMatch(/^Po1 /m);
    expect(view).not.toMatch(/^Fa0\/2[12] /m);
  });

  it('la table MAC apprend le poste derrière Po1', async () => {
    const { core } = await bundledSwitches();
    expect(await cli(core, 'show mac address-table dynamic')).toMatch(/DYNAMIC {5}Po1$/m);
  });
});

describe('Catalyst — filtres de la table MAC', () => {
  it('`address` accepte l’écriture H.H.H', async () => {
    const { core, desk } = await bundledSwitches();
    const mac = desk.getPort('eth0')!.getMAC().toString().replace(/:/g, '').replace(/(.{4})(?=.)/g, '$1.');
    expect(await cli(core, `show mac address-table address ${mac}`)).toContain(`${mac}    DYNAMIC     Po1`);
  });

  it('`interface Fa0/2` ne rend pas ce qui est derrière Fa0/21', async () => {
    const sw = new CiscoSwitch('switch-cisco', 'SW', 24);
    sw.addStaticMAC('02:00:00:00:00:01', 1, 'FastEthernet0/21');
    expect(await cli(sw, 'enable', 'show mac address-table interface FastEthernet0/2')).not.toContain('Fa0/21');
  });
});

describe('IOS — aide, refus et bannière', () => {
  it('la configuration refusée au niveau 1 porte le caret sous son premier mot', async () => {
    const router = new CiscoRouter('R1');
    expect(await cli(router, 'configure terminal'))
      .toBe(`${' '.repeat(router.getPrompt().length)}^\n% Invalid input detected at '^' marker.`);
  });

  it('`?` décrit les familles de commandes avec les mots d’IOS', async () => {
    const router = new CiscoRouter('R1');
    expect(router.cliHelp('')).toMatch(/^ {2}show +Show running system information$/m);
  });

  it('une bannière d’une ligne se relit sur une ligne', async () => {
    expect(await cli(new CiscoRouter('R1'), 'enable', 'configure terminal', 'banner motd #Acces reserve#', 'end',
      'show running-config | include banner')).toBe('banner motd ^CAcces reserve^C');
  });
});

describe('IOS — NAT et DHCP', () => {
  it('une table de traductions vide n’imprime rien', async () => {
    expect(await cli(new CiscoRouter('R1'), 'enable', 'show ip nat translations')).toBe('');
  });

  it('`show ip dhcp pool` s’arrête au tableau des sous-réseaux', async () => {
    const view = await cli(new CiscoRouter('R1'), 'enable', 'configure terminal', 'ip dhcp pool LAN',
      'network 10.0.0.0 255.255.255.0', 'default-router 10.0.0.1', 'end', 'show ip dhcp pool');
    expect(view.split('\n').at(-1)).toMatch(/^ 10\.0\.0\.1 .*\/ *254$/);
  });

  it('le commutateur serveur DHCP n’offre pas l’adresse de sa propre interface', async () => {
    const { core, desk } = await bundledSwitches();
    await cli(core, 'configure terminal', 'interface vlan 1', 'ip address 10.0.0.1 255.255.255.0', 'exit',
      'ip dhcp pool LAN', 'network 10.0.0.0 255.255.255.0', 'end');
    await cli(desk, 'sudo ip addr flush dev eth0', 'sudo dhclient eth0');
    clock.advance(10_000);
    expect(await cli(core, 'show ip dhcp binding')).toMatch(/^10\.0\.0\.2 /m);
  });
});

describe('IOS — HSRP et OSPF', () => {
  it('un routeur actif garde sa place et ne journalise qu’un changement', async () => {
    const router = new CiscoRouter('R1');
    const peer = new CiscoRouter('R2');
    link(router, 'GigabitEthernet0/0', peer, 'GigabitEthernet0/0');
    await cli(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0',
      'no shutdown', 'standby 1 ip 10.0.0.1', 'end');
    clock.advance(120_000);
    const view = await cli(router, 'show standby');
    expect(view).toMatch(/^ {2}State is Active$/m);
    expect(view).toMatch(/^ {4}[12] state changes?, last state change /m);
    const lines = (await cli(router, 'show logging')).split('\n').filter((line) => line.includes('%HSRP'));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBeLessThan(4);
  });

  it('`passive-interface default` garde ses exceptions dans la configuration', async () => {
    const running = await cli(new CiscoRouter('R1'), 'enable', 'configure terminal', 'interface GigabitEthernet0/0',
      'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0',
      'passive-interface default', 'no passive-interface GigabitEthernet0/0', 'end', 'show running-config');
    expect(running).toContain(' passive-interface default\n no passive-interface GigabitEthernet0/0');
  });
});
