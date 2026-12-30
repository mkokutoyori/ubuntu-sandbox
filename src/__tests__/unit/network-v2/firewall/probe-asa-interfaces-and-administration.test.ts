/*
 * ASA interfaces (sub-interfaces, states, views) and administration (enable, login, AAA, privileges, reload).
 *
 * Authorities: the ASA 9.16 general configuration guide (Getting Started, Basic Interface Configuration, VLAN Subinterfaces,
 * Management Access), official_docs/cisco/asa (interface, vlan, nameif, mtu, enable password, username, aaa authentication
 * console, aaa authorization command/exec, privilege, login, show curpriv), the ntc-templates captures of show interface,
 * show interface ip brief, show route and show arp, and the Cisco note 215792 for the user name kept after login.
 *
 * Measured before the change: `interface GigabitEthernet0/1.10`, `mtu`, `show interface`, `show route`, `show arp`,
 * `show ip address`, `login`, `privilege` and `show curpriv` did not exist; interfaces were up at boot; the enable password
 * was stored and never asked; SSH and Telnet opened without the aaa lines; a reload kept what was never saved.
 * Discriminated with git stash: 18 of the 19 cases fell; the witness (a named interface answers a ping) passed either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaShell } from '@/network/devices/firewall/vendors/asa/AsaShell';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { VtyInteraction } from '@/shell/interaction/VtyInteraction';
import { AsaTerminalSession } from '@/terminal/sessions/AsaTerminalSession';
import type { ICLIDevice } from '@/network';
import type { Equipment } from '@/network/equipment/Equipment';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

beforeEach(() => { restoreProductionDefaults(); });

async function play(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function asa(...lines: string[]): Promise<AsaFirewall> {
  const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
  await play(fw, 'enable', 'configure terminal', ...lines);
  return fw;
}

const INSIDE = ['interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit'];

async function hostOn(fw: AsaFirewall, address = '10.0.0.9'): Promise<LinuxPC> {
  const pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  buildConnection(pc, 'eth0', fw, 'GigabitEthernet0/0', 'ethernet');
  pc.getPort('eth0')!.configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
  return pc;
}

function dialogue(shell: AsaShell): (...answers: string[]) => Promise<string[]> {
  const vty = new VtyInteraction({ shell, device: null, run: (line) => shell.execute(line), settle: (out) => out });
  return async (...answers) => {
    const heard: string[] = [];
    for (const answer of answers) {
      const out = vty.lastPendingInput() === null ? await vty.execute(answer) : await vty.handleInput(answer);
      if (out) heard.push(out);
      const pending = vty.lastPendingInput();
      if (pending) heard.push(pending.promptText.trim());
    }
    return heard;
  };
}

describe('ASA interfaces', () => {
  it('witness: a named interface answers a ping', async () => {
    const pc = await hostOn(await asa(...INSIDE));
    expect(await play(pc, 'ping -c 1 10.0.0.1')).toContain('1 received');
  });

  it('a physical interface is shut down until no shutdown, a sub-interface is not', async () => {
    const fw = await asa('interface g0/1.10');
    expect(fw.getPrompt()).toBe('ASA1(config-subif)#');
    const config = await play(fw, 'show running-config interface');
    expect(config).toContain('interface GigabitEthernet0/1\n shutdown\n no nameif\n no security-level\n no ip address');
    expect(config).toContain('interface GigabitEthernet0/1.10\n no vlan\n no nameif');
  });

  it('two sub-interfaces route between two VLANs of a real trunk', async () => {
    const fw = await asa(
      'interface GigabitEthernet0/1', 'no shutdown',
      'interface gigabitethernet 0/1.10', 'vlan 10', 'nameif dmz1', 'security-level 50', 'ip address 10.10.0.1 255.255.255.0',
      'interface gigabitethernet 0/1.20', 'vlan 20', 'nameif dmz2', 'security-level 40', 'ip address 10.20.0.1 255.255.255.0', 'exit',
      'access-list ALL extended permit ip any any', 'access-group ALL global',
    );
    const sw = new CiscoSwitch('switch-cisco', 'SW1', 24, 0, 0);
    const [trunk, first, second] = sw.getPorts().map((port) => port.getName());
    await play(sw, 'enable', 'configure terminal', 'vlan 10', 'vlan 20', `interface ${trunk}`, 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'no shutdown',
      `interface ${first}`, 'switchport mode access', 'switchport access vlan 10', 'no shutdown', `interface ${second}`, 'switchport mode access', 'switchport access vlan 20', 'no shutdown', 'end');
    buildConnection(fw, 'GigabitEthernet0/1', sw, trunk, 'ethernet');
    const hosts = await Promise.all([[first, '10.10.0.9', '10.10.0.1'], [second, '10.20.0.9', '10.20.0.1']].map(async ([port, ip, gateway], at) => {
      const pc = new LinuxPC('linux-pc', `H${at}`, 0, 0);
      buildConnection(pc, 'eth0', sw, port, 'ethernet');
      pc.getPort('eth0')!.configureIP(new IPAddress(ip), new SubnetMask('255.255.255.0'));
      pc.setDefaultGateway(new IPAddress(gateway));
      return pc;
    }));
    expect(await play(hosts[0], 'ping -c 1 10.20.0.9')).toContain('1 received');

    const detail = await play(fw, 'show interface dmz1');
    expect(detail).toMatch(/^Interface GigabitEthernet0\/1\.10 "dmz1", is up, line protocol is up\n {2}Hardware is net_virtio, BW 1000 Mbps, DLY 10 usec\n\tVLAN identifier 10\n\tMAC address [0-9a-f.]{14}, MTU 1500\n\tIP address 10\.10\.0\.1, subnet mask 255\.255\.255\.0\n {2}Traffic Statistics for "dmz1":\n\t[1-9]/);
    expect(await play(fw, 'show arp')).toMatch(/^\tdmz1 10\.10\.0\.9 [0-9a-f.]{14} \d+$/m);

    await play(fw, 'interface GigabitEthernet0/1', 'shutdown', 'end');
    expect(await play(hosts[0], 'ping -c 1 -W 1 10.20.0.9')).not.toContain('1 received');
    expect(await play(fw, 'show interface ip brief')).toMatch(/GigabitEthernet0\/1\.10 +10\.10\.0\.1 +YES manual/);
  });

  it('a VLAN belongs to one sub-interface, and the name waits for it', async () => {
    const fw = await asa('interface g0/1.10');
    expect(await play(fw, 'nameif early')).toContain('ERROR');
    expect(await play(fw, 'vlan 10', 'interface g0/1.11', 'vlan 10')).toContain('ERROR');
    expect(await play(fw, 'vlan 4095')).toContain('ERROR');
    expect(await play(fw, 'interface g0/9.1')).toContain('ERROR');
    expect(await play(fw, 'exit', 'no interface g0/1.10')).toBe('');
    expect(await play(fw, 'show running-config interface')).not.toContain('0/1.10');
  });

  it('show interface ip brief and show ip address read as captured', async () => {
    const fw = await asa(...INSIDE);
    await hostOn(fw);
    const brief = (await play(fw, 'show int ip br')).split('\n');
    expect(brief[0]).toBe('Interface                  IP-Address      OK? Method Status                Protocol');
    expect(brief[1]).toBe('GigabitEthernet0/0         10.0.0.1        YES manual up                    up  ');
    expect(brief[2]).toBe('GigabitEthernet0/1         unassigned      YES unset  administratively down down');
    expect(await play(fw, 'show ip address')).toContain(
      'System IP Addresses:\nInterface                Name                   IP address      Subnet mask     Method\n'
      + 'GigabitEthernet0/0       inside                 10.0.0.1        255.255.255.0   manual');
  });

  it('show route lists static, connected and local routes, and follows the link', async () => {
    const fw = await asa(...INSIDE, 'route inside 0.0.0.0 0.0.0.0 10.0.0.254');
    await hostOn(fw);
    const routes = await play(fw, 'show route');
    expect(routes).toContain('Gateway of last resort is 10.0.0.254 to network 0.0.0.0\n\nS*       0.0.0.0 0.0.0.0 [1/0] via 10.0.0.254, inside');
    expect(routes).toContain('C        10.0.0.0 255.255.255.0 is directly connected, inside');
    expect(routes).toContain('L        10.0.0.1 255.255.255.255 is directly connected, inside');
    expect(await play(fw, 'interface g0/0', 'shutdown', 'show route')).toContain('Gateway of last resort is not set');
  });

  it('mtu, description, management-only and a new nameif keep what refers to the interface', async () => {
    const fw = await asa(...INSIDE, 'mtu inside 1400', 'route inside 192.0.2.0 255.255.255.0 10.0.0.254', 'ssh 10.0.0.0 255.255.255.0 inside',
      'interface g0/0', 'description LAN side', 'management-only', 'nameif lan', 'end');
    const config = await play(fw, 'show running-config');
    for (const line of ['mtu lan 1400', 'route lan 192.0.2.0 255.255.255.0 10.0.0.254 1', 'ssh 10.0.0.0 255.255.255.0 lan', ' description LAN side', ' management-only']) {
      expect(config.split('\n')).toContain(line);
    }
    expect(config).not.toContain('inside');
    expect(await play(fw, 'configure terminal', 'mtu lan 9999')).toContain('ERROR');
  });

  it('management-only lets nothing through', async () => {
    const lines = [...INSIDE, 'interface g0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit', 'arp outside 203.0.113.9 0050.56b0.0009'];
    const trace = 'packet-tracer input inside tcp 10.0.0.9 1000 203.0.113.9 80';
    expect(await play(await asa(...lines), 'exit', trace)).toContain('Action: allow');
    expect(await play(await asa(...lines, 'interface g0/0', 'management-only', 'end'), trace)).toContain('Action: drop');
  });
});

describe('ASA administration', () => {
  it('the first enable asks for a password to set, the next one asks for it', async () => {
    const fw = new AsaFirewall('firewall-cisco', 'ASA1', 0, 0);
    const first = new AsaShell(fw);
    expect(await dialogue(first)('enable', '', 'Aud1tBank', 'Aud1tBank')).toEqual([
      'Password:', 'The enable password is not set.  Please set it now.', 'Enter  Password:', 'Repeat Password:']);
    expect(first.getPrompt()).toBe('ASA1#');
    const second = new AsaShell(fw);
    const say = dialogue(second);
    expect(await say('en', 'no1', 'no2', 'no3')).toEqual(['Password:', 'Invalid password', 'Password:', 'Invalid password', 'Password:', 'Invalid password\nAccess denied.']);
    expect(second.getPrompt()).toBe('ASA1>');
    await say('enable', 'Aud1tBank');
    expect(second.getPrompt()).toBe('ASA1#');
  });

  it('show curpriv follows enable, disable and login', async () => {
    const fw = await asa('username pat password Aud1tBank privilege 7');
    expect(await play(fw, 'show curpriv')).toBe('Username : enable_15\nCurrent privilege level : 15\nCurrent Mode/s : P_PRIV P_CONF');
    expect(await play(fw, 'end', 'disable', 'show curpriv')).toBe('Username : enable_1\nCurrent privilege level : 1\nCurrent Mode/s : P_UNPR');
    const shell = new AsaShell(fw);
    expect(await dialogue(shell)('login', 'pat', 'Aud1tBank', 'show curpriv')).toEqual([
      'Username:', 'Password:', 'Username : pat\nCurrent privilege level : 7\nCurrent Mode/s : P_PRIV']);
  });

  it('command privilege levels decide only once local authorization is on', async () => {
    const fw = await asa('username pat password Aud1tBank privilege 5', 'privilege show level 5 mode exec command route');
    const say = async (...lines: string[]) => { const shell = new AsaShell(fw); return (await dialogue(shell)('login', 'pat', 'Aud1tBank', ...lines)).slice(2); };
    expect((await say('show arp', 'configure terminal')).join()).not.toContain('Command authorization failed');
    await play(fw, 'aaa authorization command LOCAL');
    expect((await say('show route'))[0]).toContain('Gateway of last resort');
    expect(await say('show arp')).toEqual(['Command authorization failed']);
    expect(await say('conf t')).toEqual(['Command authorization failed']);
    expect((await say('show version'))[0]).toContain('Adaptive Security Appliance');
  });

  it('ssh needs the aaa line, opens in user EXEC, and auto-enable changes that', async () => {
    const fw = await asa(...INSIDE, 'username pat password Aud1tBank privilege 15', 'ssh 10.0.0.0 255.255.255.0 inside');
    const pc = await hostOn(fw);
    const ask = (command: string) => pc.executeCommand(`ssh pat@10.0.0.1 "${command}"`, 'Aud1tBank\n');
    expect(await ask('show curpriv')).not.toContain('Username :');
    await play(fw, 'aaa authentication ssh console LOCAL');
    expect(await ask('show curpriv')).toContain('Username : pat\nCurrent privilege level : 1\nCurrent Mode/s : P_UNPR');
    await play(fw, 'aaa authorization exec LOCAL auto-enable');
    expect(await ask('show curpriv')).toContain('Username : pat\nCurrent privilege level : 15\nCurrent Mode/s : P_PRIV');
  });

  it('telnet asks for the login password alone, then for a user once aaa says so', async () => {
    const fw = await asa(...INSIDE, 'telnet 10.0.0.0 255.255.255.0 inside', 'username pat password Aud1tBank', 'enable password En4bleMe');
    const pc = await hostOn(fw);
    expect(await pc.executeCommand('telnet 10.0.0.1', 'anything\nshow version\nexit\n')).not.toContain('Adaptive Security');
    await play(fw, 'passwd L1nePass');
    const line = await pc.executeCommand('telnet 10.0.0.1', 'L1nePass\nenable\nEn4bleMe\nshow curpriv\nexit\n');
    expect(line).toContain('Username : enable_15');
    expect(line).not.toContain('Username: ');
    await play(fw, 'aaa authentication telnet console LOCAL');
    expect(await pc.executeCommand('telnet 10.0.0.1', 'pat\nAud1tBank\nshow curpriv\nexit\n')).toContain('Username : pat');
  });

  it('max-fail locks an account and clear unlocks it', async () => {
    const fw = await asa('username pat password Aud1tBank', 'aaa local authentication attempts max-fail 2');
    const attempt = (secret: string) => fw.authenticateAdmin('pat', secret);
    expect([attempt('x'), attempt('y'), attempt('Aud1tBank')]).toEqual([false, false, false]);
    expect(await play(fw, 'show aaa local user locked')).toMatch(/2 +Y +pat$/);
    await play(fw, 'clear aaa local user lockout username pat');
    expect(attempt('Aud1tBank')).toBe(true);
    await play(fw, 'no aaa local authentication attempts max-fail');
    for (let at = 0; at < 9; at++) attempt('x');
    expect(attempt('Aud1tBank')).toBe(true);
  });

  it('a user without a password cannot log in with one', async () => {
    const fw = await asa('username key privilege 15');
    expect([fw.authenticateAdmin('key', ''), fw.authenticateAdmin('key', '*')]).toEqual([false, false]);
    expect(await play(fw, 'show running-config username')).toBe('username key privilege 15');
  });

  it('the serial console asks for the user when aaa says so', async () => {
    const fw = await asa('username pat password Aud1tBank', 'aaa authentication serial console LOCAL', 'end');
    fw.markBootShown();
    const session = new AsaTerminalSession('t1', fw as unknown as ICLIDevice);
    await session.init();
    expect(JSON.stringify(session.currentInputMode)).toContain('Username: ');
    expect(fw.getPrompt()).toBe('ASA1>');
  });
});

describe('ASA configuration files', () => {
  it('a reload keeps the saved configuration and loses the rest', async () => {
    const fw = await asa(...INSIDE, 'copy running-config startup-config', 'interface g0/1', 'nameif outside', 'no shutdown', 'route inside 192.0.2.0 255.255.255.0 10.0.0.254');
    await play(fw, 'reload');
    expect(fw.getPrompt()).toBe('ASA1>');
    const config = await play(fw, 'enable', 'show running-config');
    expect(config).toContain('interface GigabitEthernet0/0\n nameif inside\n security-level 100\n ip address 10.0.0.1 255.255.255.0');
    expect(config).toContain('interface GigabitEthernet0/1\n shutdown\n no nameif');
    expect(config).not.toContain('192.0.2.0');
    expect(await play(fw, 'show interface ip brief')).toMatch(/GigabitEthernet0\/0 +10\.0\.0\.1 +YES CONFIG/);
  });

  it('clear configure all empties, copy startup-config running-config brings back', async () => {
    const fw = await asa(...INSIDE, 'username pat password Aud1tBank', 'interface g0/1.10', 'vlan 10', 'exit', 'write memory', 'clear configure all');
    const cleared = await play(fw, 'show running-config');
    for (const gone of ['inside', 'username', '0/1.10']) expect(cleared).not.toContain(gone);
    const back = await play(fw, 'copy startup-config running-config', 'show running-config');
    for (const present of [' nameif inside', 'username pat', ' vlan 10']) expect(back).toContain(present);
  });

  it('save and open give the same machine, accesses included', async () => {
    const fw = await asa(...INSIDE, 'interface g0/1.10', 'vlan 10', 'nameif dmz', 'security-level 50', 'ip address 10.10.0.1 255.255.255.0', 'exit', 'mtu dmz 1400',
      'enable password En4bleMe', 'enable password L3velFive level 5', 'passwd L1nePass', 'username pat password Aud1tBank privilege 5',
      'aaa authentication ssh console LOCAL', 'aaa authentication enable console LOCAL', 'aaa authorization command LOCAL', 'aaa authorization exec LOCAL auto-enable',
      'aaa local authentication attempts max-fail 4', 'privilege show level 5 mode exec command route', 'name 10.0.0.9 poste', 'arp inside 10.0.0.77 0011.2233.4455',
      'write memory', 'route inside 192.0.2.0 255.255.255.0 10.0.0.254', 'end');
    const { topology, warnings } = await reopen(fw);
    expect(warnings).toEqual([]);
    expect(await play(topology, 'enable', 'show running-config')).toBe(await play(fw, 'show running-config'));
    expect(await play(topology, 'show startup-config')).toBe(await play(fw, 'show startup-config'));
    expect(topology.authenticateAdmin('pat', 'Aud1tBank')).toBe(true);
  });
});

async function reopen(fw: AsaFirewall): Promise<{ topology: AsaFirewall; warnings: readonly unknown[] }> {
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[fw.getId(), fw]]), [])));
  const opened = await importTopology(saved);
  return { topology: [...opened.deviceInstances.values()][0] as AsaFirewall, warnings: opened.warnings ?? [] };
}
