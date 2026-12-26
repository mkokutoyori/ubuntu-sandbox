/*
 * Defects met while writing the security part of the Cisco book (chapters 28 to 37).
 *
 * Authorities: Catalyst 9600 command reference 17.15 (`switchport nonegotiate`: the port trunks or not according to the mode, refused in
 * dynamic mode), IOS security command reference (`show ip interface`: `IP verify source reachable-via RX, allow default`), iputils
 * 20211215 arping.c (`-s` binds the source, `-q` prints nothing).
 *
 * Measured on 074ddf1fb: 10 of 12 cases fall. Two pass either way: `witness: the trunk and the access port carry the lab` proves the lab, and
 * `a stranger is still refused behind the trusted bundle` proves that trust did not open the access ports.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { __setDefaultScheduler, getDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';

interface Typed { executeCommand(line: string): Promise<string> }

async function type(device: Typed, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

const configure = (device: Typed, ...lines: string[]): Promise<string> => type(device, 'enable', 'configure terminal', ...lines, 'end');
const advance = (ms: number): void => { (getDefaultScheduler() as VirtualTimeScheduler).advance(ms); };
const cable = (a: { getPort(n: string): unknown }, pa: string, b: { getPort(n: string): unknown }, pb: string): void => {
  new Cable(`${pa}-${pb}-${Math.random()}`).connect(a.getPort(pa) as never, b.getPort(pb) as never);
};

async function whileTimePasses(answer: Promise<string>): Promise<string> {
  let settled = false;
  void answer.finally(() => { settled = true; });
  for (let i = 0; i < 400 && !settled; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    advance(100);
  }
  return answer;
}

interface Lab { core: CiscoSwitch; access: CiscoSwitch; server: LinuxPC; guest: LinuxPC }

const TRUST = ['ip dhcp snooping trust', 'ip arp inspection trust', 'exit'];

async function bundledLab(): Promise<Lab> {
  const core = new CiscoSwitch('switch-cisco', 'CORE', 26);
  const access = new CiscoSwitch('switch-cisco', 'ACCESS', 26);
  const server = new LinuxPC('linux-pc', 'SERVER');
  const guest = new LinuxPC('linux-pc', 'GUEST');
  cable(core, 'FastEthernet0/21', access, 'FastEthernet0/21');
  cable(core, 'FastEthernet0/22', access, 'FastEthernet0/22');
  cable(core, 'FastEthernet0/1', server, 'eth0');
  cable(access, 'FastEthernet0/1', guest, 'eth0');
  for (const sw of [core, access]) {
    await configure(sw, 'vlan 40', 'exit', 'interface range FastEthernet0/21 - 22', 'channel-group 1 mode active', 'exit',
      'interface Port-channel1', 'switchport mode trunk', 'exit', 'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 40');
  }
  await type(server, 'sudo ip addr add 10.1.40.1/24 dev eth0', 'sudo ip link set eth0 up');
  await type(guest, 'sudo ip addr add 10.1.40.20/24 dev eth0', 'sudo ip link set eth0 up');
  advance(60_000);
  return { core, access, server, guest };
}

const guestCard = (lab: Lab): string => lab.guest.getPort('eth0')!.getMAC().toCiscoString();

async function inspected(lab: Lab, ...accessLists: string[]): Promise<void> {
  await configure(lab.core, 'ip dhcp snooping', 'ip dhcp snooping vlan 40', 'ip arp inspection vlan 40', 'interface Port-channel1', ...TRUST,
    'interface FastEthernet0/1', ...TRUST);
  await configure(lab.access, ...accessLists, 'ip dhcp snooping', 'ip dhcp snooping vlan 40', 'ip arp inspection vlan 40', 'interface Port-channel1', ...TRUST);
}

const listed = (lab: Lab): string[] => ['arp access-list FIXED', `permit ip host 10.1.40.20 mac host ${guestCard(lab)}`, 'exit', 'ip arp inspection filter FIXED vlan 40'];

describe('the locks of a Catalyst access port', () => {
  beforeEach(() => { __setDefaultScheduler(new VirtualTimeScheduler()); });

  it('witness: the trunk and the access port carry the lab', async () => {
    const { guest } = await bundledLab();
    expect(await guest.executeCommand('ping -c 1 10.1.40.1')).toContain(' 0% packet loss');
  });

  it('switchport nonegotiate leaves an access port in access mode', async () => {
    const { access, guest } = await bundledLab();
    await configure(access, 'interface FastEthernet0/1', 'switchport nonegotiate');
    const view = await access.executeCommand('show interfaces FastEthernet0/1 switchport');
    expect(view).toContain('Operational Mode: static access');
    expect(view).toContain('Negotiation of Trunking: Off');
    expect(await guest.executeCommand('ping -c 1 10.1.40.1')).toContain(' 0% packet loss');
  });

  it('switchport nonegotiate is refused in dynamic mode', async () => {
    const { access } = await bundledLab();
    expect(await type(access, 'enable', 'configure terminal', 'interface FastEthernet0/2', 'switchport mode dynamic auto', 'switchport nonegotiate'))
      .toBe("Command rejected: Conflict between 'nonegotiate' and 'dynamic' status on this interface: Fa0/2");
  });

  it('the trust of a Port-channel covers the frames its members receive', async () => {
    const lab = await bundledLab();
    await inspected(lab, ...listed(lab));
    await lab.guest.executeCommand('sudo ip neigh flush dev eth0');
    expect(await whileTimePasses(lab.guest.executeCommand('ping -c 1 10.1.40.1'))).toContain(' 0% packet loss');
  });

  it('the trust of a Port-channel is written in the running-config', async () => {
    const lab = await bundledLab();
    await inspected(lab);
    expect(await lab.access.executeCommand('show running-config')).toMatch(/interface Port-channel1\n(?: .*\n)* ip arp inspection trust\n ip dhcp snooping trust\n/);
  });

  it('a stranger is still refused behind the trusted bundle', async () => {
    const lab = await bundledLab();
    await inspected(lab);
    await lab.guest.executeCommand('sudo ip neigh flush dev eth0');
    expect(await whileTimePasses(lab.guest.executeCommand('ping -c 1 -W 1 10.1.40.1'))).toContain('100% packet loss');
  });

  it('a refused ARP is logged once, by the SW_DAI facility', async () => {
    const lab = await bundledLab();
    await inspected(lab);
    await whileTimePasses(lab.guest.executeCommand('sudo arping -c 1 -U -I eth0 10.1.40.20'));
    const lines = (await lab.access.executeCommand('show logging')).split('\n').filter((line) => line.includes('Invalid ARP'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('%SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs (Req) on Fa0/1, vlan 40.');
  });

  it('a violation is counted in the VLAN of the port, logged once, and does not become a link flap', async () => {
    const lab = await bundledLab();
    await configure(lab.access, 'interface FastEthernet0/1', 'switchport port-security', 'switchport port-security mac-address sticky');
    await whileTimePasses(lab.guest.executeCommand('sudo arping -c 1 -U -I eth0 10.1.40.20'));
    await type(lab.guest, 'sudo ip link set eth0 down', 'sudo ip link set eth0 address 02:22:22:22:22:02', 'sudo ip link set eth0 up');
    await whileTimePasses(lab.guest.executeCommand('sudo arping -c 1 -U -I eth0 10.1.40.20'));
    for (let i = 0; i < 4; i++) await type(lab.guest, 'sudo ip link set eth0 down', 'sudo ip link set eth0 up');
    const log = await lab.access.executeCommand('show logging');
    expect(log.match(/PSECURE_VIOLATION/g)).toHaveLength(1);
    expect(log).toContain('%PM-4-ERR_DISABLE: psecure-violation error detected on Fa0/1, putting Fa0/1 in err-disable state');
    expect(log).not.toContain('link-flap');
    expect(await lab.access.executeCommand('show port-security interface FastEthernet0/1')).toContain('Last Source Address:Vlan   : 0222.2222.2202:40');
  });
});

describe('what is addressed to the router itself', () => {
  beforeEach(() => { __setDefaultScheduler(new VirtualTimeScheduler()); });

  async function routed(): Promise<{ router: CiscoRouter; host: LinuxPC }> {
    const router = new CiscoRouter('R1');
    const host = new LinuxPC('linux-pc', 'HOST');
    cable(router, 'GigabitEthernet0/0', host, 'eth0');
    await configure(router, 'interface GigabitEthernet0/0', 'ip address 10.9.0.1 255.255.255.0', 'no shutdown');
    await type(host, 'sudo ip addr add 10.9.0.2/24 dev eth0', 'sudo ip link set eth0 up');
    return { router, host };
  }

  it('an input policy of the control plane polices the pings it matches', async () => {
    const { router, host } = await routed();
    await configure(router, 'access-list 150 permit icmp any any', 'class-map match-all PINGS', 'match access-group 150', 'exit', 'policy-map CPU',
      'class PINGS', 'police 8000 conform-action transmit exceed-action drop', 'exit', 'exit', 'control-plane', 'service-policy input CPU');
    expect(await whileTimePasses(host.executeCommand('ping -q -s 1000 -c 20 -i 0.2 10.9.0.1'))).not.toContain(' 0% packet loss');
    expect(await router.executeCommand('show policy-map control-plane')).toMatch(/Class-map: PINGS \(match-all\)[\s\S]*exceeded [1-9]\d* packets/);
  });

  it('show ip interface says that uRPF may use the default route', async () => {
    const { router } = await routed();
    await configure(router, 'interface GigabitEthernet0/0', 'ip verify unicast source reachable-via rx allow-default');
    expect(await router.executeCommand('show ip interface GigabitEthernet0/0')).toContain('  IP verify source reachable-via RX, allow default');
  });
});

describe('arping, options -s and -q', () => {
  it('-s sends from an address of the machine, and only from one', async () => {
    const { guest } = await (async () => { __setDefaultScheduler(new VirtualTimeScheduler()); return bundledLab(); })();
    expect(await whileTimePasses(guest.executeCommand('sudo arping -c 1 -U -s 10.1.40.20 -I eth0 10.1.40.1'))).toContain('ARPING 10.1.40.1 from 10.1.40.20 eth0');
    expect(await whileTimePasses(guest.executeCommand('sudo arping -c 1 -U -s 10.1.40.99 -I eth0 10.1.40.1'))).toBe('arping: bind: Cannot assign requested address');
  });

  it('-q prints nothing', async () => {
    __setDefaultScheduler(new VirtualTimeScheduler());
    const { guest } = await bundledLab();
    expect(await whileTimePasses(guest.executeCommand('sudo arping -q -c 1 -U -I eth0 10.1.40.20'))).toBe('');
  });
});
