/*
 * Active/Standby failover on the ASA.
 * Authority: ASA command reference (failover, failover lan/link/interface/key/mac address/polltime/interface-policy,
 * failover exec, monitor-interface, prompt, write standby, show failover and its forms), the 9.16 failover chapter
 * (which unit becomes active, what is replicated), the syslog guide (104001-104004) and the show failover captures of
 * ntc-templates. Everything between the units crosses the failover cable as frames: the severed cable proves it.
 * On the previous sources 25 of the 26 cases fall; the witness (one unit without failover carries the traffic) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

const LINK = (unit: string, ...more: string[]): string[] => [
  `failover lan unit ${unit}`, 'failover lan interface FOLINK GigabitEthernet0/2', 'failover link FOLINK GigabitEthernet0/2',
  'failover interface ip FOLINK 10.99.0.1 255.255.255.252 standby 10.99.0.2', ...more, 'failover',
];

const DATA = [
  'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0 standby 10.0.1.2', 'no shutdown',
  'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0 standby 203.0.113.2', 'no shutdown', 'exit',
  'access-list OUT extended permit icmp any any', 'access-group OUT in interface outside',
];

let clock: VirtualTimeScheduler;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function pair(options: { data?: readonly string[]; primary?: string[]; secondary?: string[]; starts?: boolean } = {}) {
  const one = new AsaFirewall('firewall-cisco', 'ASA-1', 0, 0);
  const two = new AsaFirewall('firewall-cisco', 'ASA-2', 0, 0);
  const lan = new GenericSwitch('switch-generic', 'LAN', 8, 0, 0);
  const wan = new GenericSwitch('switch-generic', 'WAN', 8, 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  const cables: Record<string, Cable> = {};
  const plug = (name: string, a: { getPort(n: string): unknown }, pa: string, b: { getPort(n: string): unknown }, pb: string): void => {
    cables[name] = new Cable(name);
    cables[name].connect(a.getPort(pa) as never, b.getPort(pb) as never);
  };
  plug('fo', one, 'GigabitEthernet0/2', two, 'GigabitEthernet0/2');
  plug('in1', one, 'GigabitEthernet0/0', lan, 'eth0');
  plug('in2', two, 'GigabitEthernet0/0', lan, 'eth1');
  plug('pc', pc, 'eth0', lan, 'eth2');
  plug('out1', one, 'GigabitEthernet0/1', wan, 'eth0');
  plug('out2', two, 'GigabitEthernet0/1', wan, 'eth1');
  plug('srv', server, 'eth0', wan, 'eth2');
  await type(pc, 'sudo ip addr add 10.0.1.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.0.1.1');
  await type(server, 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add 10.0.1.0/24 via 203.0.113.1');
  for (const unit of [one, two]) await type(unit, 'enable', 'configure terminal');
  await type(one, ...(options.data ?? DATA));
  if (options.starts !== false) {
    await type(one, ...LINK('primary', ...options.primary ?? []));
    clock.advance(20_000);
    await type(two, ...LINK('secondary', ...options.secondary ?? []));
    clock.advance(12_000);
  }
  return { one, two, pc, server, wan, cables };
}

const state = async (unit: AsaFirewall): Promise<string> => /This host: (.*)$/m.exec(await type(unit, 'enable', 'show failover'))?.[1] ?? '';
const reaches = async (pc: LinuxPC): Promise<boolean> => / 0% packet loss/.test(await pc.executeCommand('ping -c 1 -W 1 203.0.113.10'));

describe('the pair forms', () => {
  it('witness: without failover the first unit alone carries the traffic', async () => {
    const { one, two, pc } = await pair({ starts: false, data: DATA.map((line) => line.replace(/ standby .*/, '')) });
    expect(await reaches(pc)).toBe(true);
    expect(await two.executeCommand('show running-config interface GigabitEthernet0/0')).toContain('no nameif');
    expect(one.getInterfaceTable().get('GigabitEthernet0/0')?.ip).toBe('10.0.1.1');
  });

  it('makes the primary active and the secondary standby, and the traffic still passes', async () => {
    const { one, two, pc } = await pair();
    expect(await state(one)).toBe('Primary - Active');
    expect(await state(two)).toBe('Secondary - Standby Ready');
    expect(await reaches(pc)).toBe(true);
  });

  it('copies the configuration to the standby, except its own unit role', async () => {
    const { one, two } = await pair();
    const text = async (unit: AsaFirewall) => (await unit.executeCommand('show running-config')).split('\n').filter((line) => !line.startsWith('failover lan unit')).join('\n');
    expect(await text(two)).toBe(await text(one));
    expect(await two.executeCommand('show running-config failover')).toContain('failover lan unit secondary');
    expect(await two.executeCommand('show running-config interface GigabitEthernet0/0')).toContain(' ip address 10.0.1.1 255.255.255.0 standby 10.0.1.2');
    expect(two.getInterfaceTable().get('GigabitEthernet0/0')?.ip).toBe('10.0.1.2');
  });

  it('answers on both addresses, each unit with the MAC address of its role', async () => {
    const { one, two, pc } = await pair();
    const before = one.getPort('GigabitEthernet0/0')!.getMAC().toString();
    expect(await pc.executeCommand('ping -c 1 10.0.1.1')).toContain(' 0% packet loss');
    expect(await pc.executeCommand('ping -c 1 10.0.1.2')).toContain(' 0% packet loss');
    await type(two, 'failover active');
    expect(two.getPort('GigabitEthernet0/0')!.getMAC().toString()).toBe(before);
    expect(one.getPort('GigabitEthernet0/0')!.getMAC().toString()).not.toBe(before);
  });

  it('prints show failover with the layout of the captures', async () => {
    const { one } = await pair();
    const text = await one.executeCommand('show failover');
    for (const line of [
      'Failover On', 'Failover unit Primary', 'Failover LAN Interface: FOLINK GigabitEthernet0/2 (up)', 'Reconnect timeout 0:00:00',
      'Unit Poll frequency 1 seconds, holdtime 15 seconds', 'Interface Poll frequency 5 seconds, holdtime 25 seconds', 'Interface Policy 1',
      '        This host: Primary - Active', '                  Interface inside (10.0.1.1): Normal (Monitored)',
      '        Other host: Secondary - Standby Ready', '                  Interface outside (203.0.113.2): Normal (Monitored)',
      'Stateful Failover Logical Update Statistics', '        Link : FOLINK GigabitEthernet0/2 (up)',
      '        Stateful Obj    xmit       xerr       rcv        rerr',
    ]) expect(text.split('\n')).toContain(line);
    expect(text).toMatch(/^Last Failover at: \d\d:\d\d:\d\d UTC \w{3} \d{1,2} \d{4}$/m);
  });

  it('keeps the history of each unit', async () => {
    const { one, two } = await pair();
    expect(await one.executeCommand('show failover history')).toMatch(/Negotiation +Just Active +No Active unit found\n[\s\S]*Active Config Applied +Active +No Active unit found/);
    expect(await two.executeCommand('show failover history')).toMatch(/Negotiation +Cold Standby +Detected an Active mate[\s\S]*Bulk Sync +Standby Ready +Detected an Active mate/);
  });

  it('elects the primary when both units start together', async () => {
    const { one, two } = await pair();
    await type(one, 'write memory');
    for (const unit of [one, two]) unit.powerOff();
    two.powerOn();
    one.powerOn();
    clock.advance(20_000);
    expect(await state(one)).toBe('Primary - Active');
    expect(await state(two)).toBe('Secondary - Standby Ready');
  });

  it('refuses to pair two units whose keys differ', async () => {
    const { one, two } = await pair({ primary: ['failover key alpha'], secondary: ['failover key beta'] });
    clock.advance(20_000);
    expect(await state(one)).toBe('Primary - Active');
    expect(await state(two)).toBe('Secondary - Active');
    expect(await one.executeCommand('show running-config failover')).toContain('failover key *****');
  });
});

describe('the roles move', () => {
  it('fails over when the active unit loses its power, and does not come back by itself', async () => {
    const { one, two, pc } = await pair();
    await type(one, 'write memory');
    one.powerOff();
    clock.advance(14_000);
    expect(await state(two)).toBe('Secondary - Standby Ready');
    clock.advance(3_000);
    expect(await state(two)).toBe('Secondary - Active');
    expect(await reaches(pc)).toBe(true);
    expect(await two.executeCommand('show failover history')).toContain('HELLO not heard from mate');
    one.powerOn();
    clock.advance(20_000);
    expect(await state(one)).toBe('Primary - Standby Ready');
    expect(await state(two)).toBe('Secondary - Active');
    expect(await reaches(pc)).toBe(true);
  });

  it('fails over when a monitored interface of the active unit goes down, and marks it failed', async () => {
    const { one, two, pc, cables } = await pair();
    cables.in1.disconnect();
    clock.advance(1_000);
    expect(await state(two)).toBe('Secondary - Active');
    expect(await state(one)).toBe('Primary - Failed');
    expect(await reaches(pc)).toBe(true);
    expect(await two.executeCommand('show failover')).toContain('Interface inside (10.0.1.2): No Link');
    expect(await two.executeCommand('show failover state')).toMatch(/Failed +Interface Failure +\d\d:/);
  });

  it('ignores an interface that is not monitored', async () => {
    const { one, two, cables } = await pair();
    await type(one, 'no monitor-interface inside');
    cables.in1.disconnect();
    clock.advance(30_000);
    expect(await state(one)).toBe('Primary - Active');
    expect(await state(two)).toBe('Secondary - Standby Ready');
    expect(await one.executeCommand('show failover')).toContain('Interface inside (10.0.1.1): No Link (Not-Monitored)');
  });

  it('waits for the number of failures of the interface policy', async () => {
    const { one, two, cables } = await pair();
    await type(one, 'failover interface-policy 2');
    cables.in1.disconnect();
    clock.advance(30_000);
    expect(await state(one)).toBe('Primary - Active');
    cables.out1.disconnect();
    clock.advance(1_000);
    expect(await state(two)).toBe('Secondary - Active');
  });

  it('does not switch when only the failover link is lost, as long as the data interfaces hear each other', async () => {
    const { one, two, cables } = await pair();
    cables.fo.disconnect();
    clock.advance(60_000);
    expect(await state(one)).toBe('Primary - Active');
    expect(await state(two)).toBe('Secondary - Standby Ready');
    one.powerOff();
    clock.advance(40_000);
    expect(await state(two)).toBe('Secondary - Active');
  });

  it('obeys failover active and no failover active, and logs 104001 and 104002', async () => {
    const { one, two, pc } = await pair();
    await type(one, 'logging enable', 'logging buffered informational');
    await type(two, 'failover active');
    expect([await state(one), await state(two)]).toEqual(['Primary - Standby Ready', 'Secondary - Active']);
    expect(await one.executeCommand('show logging')).toContain('%ASA-1-104002: (Primary) Switching to STANDBY - Other unit wants me Standby.');
    expect(await reaches(pc)).toBe(true);
    await type(two, 'no failover active');
    expect([await state(one), await state(two)]).toEqual(['Primary - Active', 'Secondary - Standby Ready']);
    expect(await one.executeCommand('show logging')).toContain('%ASA-1-104001: (Primary) Switching to ACTIVE - Other unit wants me Active.');
    expect(await reaches(pc)).toBe(true);
  });

  it('detects the silence at the poll and hold times configured', async () => {
    const { one, two } = await pair({ primary: ['failover polltime unit msec 200 holdtime msec 800'], secondary: ['failover polltime unit msec 200 holdtime msec 800'] });
    one.powerOff();
    clock.advance(1_200);
    expect(await state(two)).toBe('Secondary - Active');
  });
});

describe('the standby follows', () => {
  it('repeats each command of the active unit in its context, and refuses to be silent about its own', async () => {
    const { one, two } = await pair();
    await type(one, 'object network WEB', 'host 10.0.1.80', 'exit', 'hostname EDGE', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    expect(await two.executeCommand('show running-config object')).toContain('object network WEB\n host 10.0.1.80');
    expect(await two.executeCommand('show running-config policy-map')).toContain('  inspect icmp');
    expect(two.getName()).toBe('EDGE');
    await type(one, 'no object network WEB');
    expect(await two.executeCommand('show running-config object')).not.toContain('WEB');
    expect(await type(two, 'access-list LOCAL extended permit ip any any')).toContain('Configuration Replication is NOT performed from Standby unit to Active unit.');
    expect(await one.executeCommand('show running-config access-list')).not.toContain('LOCAL');
  });

  it('gets the whole configuration back with write standby', async () => {
    const { one, two } = await pair();
    await type(two, 'access-list LOCAL extended permit ip any any');
    expect(await one.executeCommand('write standby')).toContain('End Configuration Replication to mate');
    expect(await two.executeCommand('show running-config access-list')).not.toContain('LOCAL');
  });

  it('runs a command on the mate and returns its answer', async () => {
    const { one } = await pair();
    expect(await one.executeCommand('failover exec mate show failover')).toContain('Failover unit Secondary');
    expect(await one.executeCommand('failover exec active show failover')).toContain('Failover unit Primary');
    expect(await one.executeCommand('show failover exec mate')).toBe('Standby unit Failover EXEC is at config mode');
    await type(one, 'failover exec mate interface GigabitEthernet0/3');
    expect(await one.executeCommand('show failover exec mate')).toBe('Standby unit Failover EXEC is at interface sub-command mode');
  });

  const TRANSLATED = [...DATA, 'object network LAN', 'subnet 10.0.1.0 255.255.255.0', 'nat (inside,outside) dynamic interface', 'exit'];

  async function conversation(port: number, primary: string[]) {
    const units = await pair({ data: TRANSLATED, primary });
    units.server.getTcpStack().listen(port, { onAccept: (socket) => { socket.onData((chunk) => { socket.write(`echo ${chunk.toString()}`); }); } });
    const heard: string[] = [];
    const socket = await units.pc.tcpConnect('203.0.113.10', port);
    socket!.onData((chunk) => { heard.push(chunk.toString()); });
    socket!.write('one');
    clock.advance(2_000);
    return { ...units, heard, socket: socket! };
  }

  it('keeps a translated TCP connection open across the switch, through the stateful link', async () => {
    const { one, two, heard, socket } = await conversation(9000, []);
    expect(heard).toEqual(['echo one']);
    expect(await two.executeCommand('show conn')).toContain(':9000');
    expect(await two.executeCommand('show xlate')).toContain('203.0.113.1/');
    expect(await one.executeCommand('show failover')).toMatch(/TCP conn +1 +0 +0 +0\n/);
    one.powerOff();
    clock.advance(17_000);
    socket.write('two');
    clock.advance(5_000);
    expect(heard).toEqual(['echo one', 'echo two']);
  });

  it('replicates a web connection only with failover replication http', async () => {
    const without = await conversation(80, []);
    expect(await without.one.executeCommand('show conn')).toContain(':80');
    expect(await without.two.executeCommand('show conn')).not.toContain(':80');
    const replicated = await conversation(80, ['failover replication http']);
    expect(await replicated.two.executeCommand('show conn')).toContain(':80');
  });

  it('routes with OSPF from the active unit, and the unit that takes over becomes the neighbour', async () => {
    const { one, two, wan } = await pair({ data: [...DATA, 'router ospf 1', 'network 203.0.113.0 255.255.255.0 area 0', 'network 10.0.1.0 255.255.255.0 area 0', 'exit'] });
    const router = new CiscoRouter('router-cisco', 'R1');
    new Cable('r1').connect(router.getPort('GigabitEthernet0/0')!, wan.getPort('eth3')!);
    await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 203.0.113.20 255.255.255.0', 'no shutdown',
      'interface Loopback0', 'ip address 172.16.0.1 255.255.255.0', 'router ospf 1', 'network 0.0.0.0 255.255.255.255 area 0', 'end');
    clock.advance(60_000);
    expect(await router.executeCommand('show ip ospf neighbor')).toMatch(/FULL.*203\.0\.113\.1 /);
    expect(await one.executeCommand('show ospf neighbor')).toContain('203.0.113.20');
    expect(await two.executeCommand('show ospf neighbor')).not.toContain('203.0.113.20');
    expect(await two.executeCommand('show route')).toContain('172.16.0.1');
    await type(two, 'failover active');
    expect(await two.executeCommand('show route')).toContain('172.16.0.1');
    clock.advance(60_000);
    expect(await two.executeCommand('show ospf neighbor')).toContain('203.0.113.20');
    expect(await one.executeCommand('show ospf neighbor')).not.toContain('203.0.113.20');
    expect(await two.executeCommand('show route')).toContain('172.16.0.1');
    await type(two, 'failover mac address GigabitEthernet0/3 0000.1111.2222 0000.1111.3333');
    expect(await two.executeCommand('show ospf neighbor')).toContain('203.0.113.20');
  });

  it('shows the state and the priority in the prompt', async () => {
    const { one, two } = await pair();
    await type(one, 'prompt hostname priority state');
    expect(one.getPrompt()).toBe('ASA-1/pri/act(config)#');
    expect(two.getPrompt()).toBe('ASA-1/sec/stby(config)#');
  });

  it('serves DHCP from the active unit only', async () => {
    const lab = await pair();
    const { one, two } = lab;
    await type(one, 'dhcpd address 10.0.1.100-10.0.1.110 inside', 'dhcpd enable inside');
    expect(await two.executeCommand('show running-config dhcpd')).toContain('dhcpd enable inside');
    const { pc } = lab;
    await type(pc, 'sudo ip addr flush dev eth0', 'sudo dhclient eth0');
    expect(await one.executeCommand('show dhcpd binding')).toContain('10.0.1.100');
    expect(await two.executeCommand('show dhcpd binding')).not.toContain('10.0.1.100');
  });
});

describe('the grammar', () => {
  it('refuses what the documentation refuses', async () => {
    const { one } = await pair({ starts: false });
    for (const line of [
      'failover lan interface FO GigabitEthernet0/0', 'failover interface ip NONE 10.9.0.1 255.255.255.0 standby 10.9.0.2', 'failover polltime unit 5 holdtime 10',
      'failover polltime interface 5 holdtime 20', 'failover interface-policy 101%', 'failover key hex 1234', 'monitor-interface dmz', 'failover polltime link-state msec 200',
    ]) expect(await one.executeCommand(line), line).toContain('ERROR');
    await type(one, 'interface GigabitEthernet0/0');
    expect(await one.executeCommand('ip address 10.0.1.1 255.255.255.0 standby 10.0.2.2')).toContain('ERROR');
  });

  it('keeps the settings in the running configuration and gives them back after a save', async () => {
    const { one } = await pair({ starts: false });
    await type(one, ...LINK('primary', 'failover polltime interface 3 holdtime 15', 'failover interface-policy 50%', 'failover replication http', 'failover timeout 12:30:00'), 'no failover');
    const lines = await one.executeCommand('show running-config failover');
    for (const line of [
      'no failover', 'failover lan unit primary', 'failover lan interface FOLINK GigabitEthernet0/2', 'failover polltime interface 3 holdtime 15', 'failover interface-policy 50%',
      'failover replication http', 'failover link FOLINK GigabitEthernet0/2', 'failover interface ip FOLINK 10.99.0.1 255.255.255.252 standby 10.99.0.2', 'failover timeout 12:30:00',
    ]) expect(lines.split('\n')).toContain(line);
    await type(one, 'write memory');
    one.powerOff();
    one.powerOn();
    expect(await type(one, 'enable', 'show running-config failover')).toBe(lines);
  });

  it('says that nothing can run on a mate when failover is off', async () => {
    const { one } = await pair({ starts: false });
    expect(await one.executeCommand('failover exec mate show failover')).toBe('ERROR: Cannot execute command on mate because failover is disabled');
    expect(await one.executeCommand('show failover')).toMatch(/^Failover Off\n/);
  });
});
