/**
 * Defects met while writing the administration part of the Cisco book.
 *
 * Measured on one lab (two Catalysts joined by an EtherChannel, one Linux
 * administrator, one Linux stranger) before the fixes:
 *  - a bundle never carried the periodic BPDU: Max Age (20 s) later the
 *    downstream switch forgot the root it hears through Port-channel1;
 *  - `line vty 0 15` typed after `line vty 0 4` left two overlapping blocks,
 *    and lines 0 to 4 kept `transport input all` and the line password;
 *  - `banner motd` came back from the running-config with `end` and
 *    `configure terminal` inside its text;
 *  - telnet showed the MOTD after the password instead of before it, and a
 *    Catalyst did not print "User Access Verification";
 *  - an ACE marked `log` on a Catalyst wrote nothing;
 *  - `crypto key generate rsa` typed twice kept two pairs of one name;
 *  - `ssh` typed on a Catalyst ignored the address of its SVI.
 *
 * Eight cases. On 6836a1867 seven fall; on 074ddf1fb, where the bundle BPDU and the banner were already repaired, five do. The witness
 * (`the bundle forms and the administrator reaches the switch`) passes either way: it proves the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { ciscoConfigReplayLines } from '@/network/devices/shells/cisco/ciscoConfigReplay';
import { getDefaultScheduler, __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';

const BANNER = 'Acces reserve au personnel';

interface Lab { root: CiscoSwitch; access: CiscoSwitch; admin: LinuxPC; stranger: LinuxPC }

async function type(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

const advance = (ms: number): void => { (getDefaultScheduler() as VirtualTimeScheduler).advance(ms); };

const link = (a: CiscoSwitch, portA: string, b: { getPort(name: string): unknown }, portB: string): void => {
  new Cable(`${a.getName()}-${portA}-${portB}`).connect(a.getPort(portA)!, b.getPort(portB) as never);
};

async function lab(): Promise<Lab> {
  const root = new CiscoSwitch('switch-cisco', 'ROOT', 24, 0, 0);
  const access = new CiscoSwitch('switch-cisco', 'ACCESS', 24, 0, 0);
  const admin = new LinuxPC('linux-pc', 'ADMIN', 0, 0);
  const stranger = new LinuxPC('linux-pc', 'STRANGER', 0, 0);
  link(root, 'FastEthernet0/21', access, 'FastEthernet0/21');
  link(root, 'FastEthernet0/22', access, 'FastEthernet0/22');
  link(access, 'FastEthernet0/1', admin, 'eth0');
  link(access, 'FastEthernet0/2', stranger, 'eth0');
  for (const device of [root, access]) {
    await type(device, 'enable', 'configure terminal', 'spanning-tree mode rapid-pvst', 'interface range FastEthernet0/21 - 22',
      'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'channel-group 1 mode active', 'end');
  }
  await type(root, 'configure terminal', 'spanning-tree vlan 1 root primary', 'end');
  await type(access, 'configure terminal', 'hostname ACCESS', `banner motd # ${BANNER} #`, 'interface vlan 1',
    'ip address 10.9.0.3 255.255.255.0', 'no shutdown', 'line vty 0 4', 'password orvalle', 'login', 'transport input all', 'end');
  await type(admin, 'sudo ip addr add 10.9.0.10/24 dev eth0', 'sudo ip link set eth0 up');
  await type(stranger, 'sudo ip addr add 10.9.0.66/24 dev eth0', 'sudo ip link set eth0 up');
  advance(40_000);
  return { root, access, admin, stranger };
}

describe('remote access and bundled spanning-tree on a Catalyst', () => {
  let net: Lab;
  beforeEach(async () => {
    __setDefaultScheduler(new VirtualTimeScheduler());
    net = await lab();
  });

  it('witness: the bundle forms and the administrator reaches the switch', async () => {
    expect(await type(net.access, 'show etherchannel summary')).toMatch(/Po1\(SU\)\s+LACP\s+Fa0\/21\(P\)\s+Fa0\/22\(P\)/);
    expect(await type(net.admin, 'ping -c 1 10.9.0.3')).toContain('1 received');
  });

  it('keeps hearing the root through the bundle after Max Age', async () => {
    advance(60_000);
    const view = await type(net.access, 'show spanning-tree vlan 1');
    expect(view).toMatch(/Po1\s+Root FWD/);
    expect(view).not.toContain('This bridge is the root');
  });

  it('splits an overlapping vty range instead of keeping two answers for one line', async () => {
    await type(net.access, 'configure terminal', 'line vty 0 15', 'login local', 'transport input ssh', 'end');
    const lines = await type(net.access, 'show running-config | section line vty');
    expect(lines).toMatch(/line vty 0 4\n(?: .*\n)* login local\n transport input ssh/);
    expect(lines).toMatch(/line vty 5 15\n(?: .*\n)* login local\n transport input ssh/);
    expect(lines).not.toContain('transport input all');
    expect(await type(net.admin, 'telnet 10.9.0.3')).toContain('Connection refused');
  });

  it('reads its own banner back from the running-config', async () => {
    const replayed = ciscoConfigReplayLines(await type(net.access, 'show running-config'));
    expect(replayed).toContain(`banner motd ^C ${BANNER} ^C`);
  });

  it('shows the message of the day, then the verification header, then the prompt', async () => {
    const seen = await type(net.admin, 'telnet 10.9.0.3');
    expect(seen.indexOf(BANNER)).toBeGreaterThan(-1);
    expect(seen.indexOf('User Access Verification')).toBeGreaterThan(seen.indexOf(BANNER));
    expect(seen.indexOf('Password:')).toBeGreaterThan(seen.indexOf('User Access Verification'));
  });

  it('writes the refusal of an access-class marked log', async () => {
    await type(net.access, 'configure terminal', 'ip access-list standard ADMINS', 'permit host 10.9.0.10', 'deny any log', 'exit',
      'line vty 0 4', 'access-class ADMINS in', 'end');
    await type(net.stranger, 'telnet 10.9.0.3');
    expect(await type(net.access, 'show logging')).toContain('%SEC-6-IPACCESSLOGS: list ADMINS denied 10.9.0.66 1 packet');
  });

  it('replaces a key pair of the same name', async () => {
    await type(net.access, 'configure terminal', 'ip domain-name orvalle.lan', 'crypto key generate rsa modulus 1024', 'crypto key generate rsa modulus 2048', 'end');
    expect((await type(net.access, 'show crypto key mypubkey rsa')).match(/Key name:/g)).toHaveLength(1);
    expect(await type(net.access, 'show ip ssh')).toContain('2048 bits');
  });

  it('dials out from the address of its SVI', async () => {
    expect(await type(net.access, 'ssh -l admin 10.9.0.10')).not.toContain('No usable interface IP');
  });
});
