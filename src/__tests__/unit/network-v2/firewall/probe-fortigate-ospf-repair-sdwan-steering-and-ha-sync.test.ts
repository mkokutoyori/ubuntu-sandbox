/*
 * Probe: four defects met while writing a repair exercise. Measured before the change:
 * - every commit of `config router ospf` left the previous OSPF engine running: it kept sending hellos that listed no neighbour, so an
 *   interface made passive and then active again never came back, the router staying in EXSTART while the FortiGate showed Full;
 * - `config system sdwan / config service / move` changed the configuration and not the order in which rules were tried; a session
 *   steered to a member that is not the best route lost its gateway from the second packet on; a manual rule kept choosing a dead member;
 * - the source check was always the strict one, although `strict-src-check` is disabled by default;
 * - a secondary re-applied the whole configuration of the primary at every heartbeat, five times a second.
 * Authority: FortiOS 7.6.2 administration guide (reverse path look-up: feasible path by default; SD-WAN rules), 7.6.7 CLI reference
 * (system settings, strict-src-check), the answers of a real 7.6.2 box (`diagnose sys sdwan service` is ambiguous: service4, service6).
 *
 * Discriminated on e75895920 with this file copied: 6 of 7 fall; the witness (the first rule carries the traffic over the
 * first member) passes either way.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Device { executeCommand(command: string): Promise<string> }

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Device, lines: readonly string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function pass(seconds: number): Promise<void> {
  for (let spent = 0; spent < seconds; spent += 0.5) {
    clock.advance(500);
    for (let turn = 0; turn < 4; turn++) await new Promise(resolve => setImmediate(resolve));
  }
}

async function whileClockRuns(answer: Promise<string>): Promise<string> {
  let settled = false;
  void answer.finally(() => { settled = true; });
  while (!settled) await pass(0.5);
  return answer;
}

const address = (iface: string, ip: string, mask: string): readonly string[] => [`edit ${iface}`, 'set mode static', `set ip ${ip} ${mask}`, 'set allowaccess ping', 'next'];

describe('OSPF after a repair', () => {
  it('an interface made passive, then active again, is adjacent on both sides', async () => {
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const router = new CiscoRouter('R', 0, 0);
    new Cable('a').connect(fw.getPort('wan1')!, router.getPort('GigabitEthernet0/0')!);
    await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 203.0.113.1 255.255.255.252', 'no shutdown', 'exit',
      'router ospf 1', 'router-id 10.255.255.254', 'network 203.0.113.0 0.0.0.3 area 0', 'end']);
    await type(fw, ['config system interface', ...address('wan1', '203.0.113.2', '255.255.255.252'), 'end',
      'config router ospf', 'set router-id 10.255.255.1', 'config area', 'edit 0.0.0.0', 'next', 'end',
      'config network', 'edit 1', 'set prefix 203.0.113.0 255.255.255.252', 'next', 'end', 'end']);
    await pass(60);
    await type(fw, ['config router ospf', 'set passive-interface wan1', 'end']);
    await pass(60);
    expect(await fw.executeCommand('get router info ospf neighbor')).not.toContain('Full');
    await type(fw, ['config router ospf', 'unset passive-interface', 'end']);
    await pass(60);
    expect(await fw.executeCommand('get router info ospf neighbor')).toContain('Full');
    expect(await router.executeCommand('show ip ospf neighbor')).toContain('FULL');
  });
});

async function twoLinks() {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const inside = new LinuxPC('linux-pc', 'INSIDE', 0, 0);
  const outside = new LinuxPC('linux-pc', 'OUTSIDE', 0, 0);
  const backbone = new GenericSwitch('switch-generic', 'CORE', 8, 0, 0);
  inside.powerOn();
  outside.powerOn();
  const operators: CiscoRouter[] = [];
  for (const [name, link, core] of [['A', '198.18.1.1', '100.64.0.1'], ['B', '198.18.2.1', '100.64.0.2']]) {
    const router = new CiscoRouter(name, 0, 0);
    await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0', `ip address ${link} 255.255.255.252`, 'no shutdown', 'exit',
      'interface GigabitEthernet0/1', `ip address ${core} 255.255.255.0`, 'no shutdown', 'end']);
    operators.push(router);
  }
  const [a, b] = operators;
  const core = backbone.getPorts();
  new Cable('1').connect(fw.getPort('port1')!, a.getPort('GigabitEthernet0/0')!);
  new Cable('2').connect(fw.getPort('port4')!, b.getPort('GigabitEthernet0/0')!);
  new Cable('3').connect(a.getPort('GigabitEthernet0/1')!, core[0]);
  new Cable('4').connect(b.getPort('GigabitEthernet0/1')!, core[1]);
  new Cable('5').connect(outside.getPorts()[0], core[2]);
  new Cable('6').connect(fw.getPort('port2')!, inside.getPorts()[0]);
  await type(outside, ['sudo ip addr add 100.64.0.10/24 dev eth0', 'sudo ip addr add 100.64.0.11/24 dev eth0', 'sudo ip link set eth0 up',
    'sudo ip route add 198.18.1.0/30 via 100.64.0.1', 'sudo ip route add 198.18.2.0/30 via 100.64.0.2']);
  await type(inside, ['sudo ip addr add 192.168.40.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 192.168.40.1']);
  await type(fw, ['config system interface', ...address('port1', '198.18.1.2', '255.255.255.252'), ...address('port4', '198.18.2.2', '255.255.255.252'),
    ...address('port2', '192.168.40.1', '255.255.255.0'), 'end',
    'config firewall address', 'edit BACKUP', 'set subnet 100.64.0.11 255.255.255.255', 'next', 'end',
    'config system sdwan', 'set status enable', 'config zone', 'edit WAN', 'next', 'end', 'config members',
    'edit 1', 'set interface port1', 'set zone WAN', 'set gateway 198.18.1.1', 'set priority 1', 'next',
    'edit 2', 'set interface port4', 'set zone WAN', 'set gateway 198.18.2.1', 'set priority 2', 'next', 'end',
    'config health-check', 'edit Q', 'set server 100.64.0.10', 'set protocol ping', 'set interval 500', 'set failtime 3', 'set recoverytime 3', 'set members 1 2', 'next', 'end',
    'config service', 'edit 1', 'set mode manual', 'set src all', 'set dst all', 'set priority-members 1 2', 'next',
    'edit 2', 'set mode manual', 'set src all', 'set dst BACKUP', 'set priority-members 2 1', 'next', 'end', 'end',
    'config router static', 'edit 1', 'set sdwan-zone WAN', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf port2', 'set dstintf WAN', 'set srcaddr all', 'set dstaddr all', 'set service ALL', 'set schedule always',
    'set action accept', 'set nat enable', 'next', 'end']);
  await pass(10);
  const path = (target: string): Promise<string> => whileClockRuns(inside.executeCommand(`traceroute -n -I -m 4 ${target}`));
  const moveFirst = (): Promise<string> => type(fw, ['config system sdwan', 'config service', 'move 2 before 1', 'end', 'end']);
  return { fw, inside, b, path, moveFirst };
}

describe('SD-WAN rules', () => {
  it('witness: the first rule carries the traffic over the first member', async () => {
    const { path } = await twoLinks();
    expect(await path('100.64.0.10')).toMatch(/2 {2}198\.18\.1\.1 [\s\S]*3 {2}100\.64\.0\.10 /);
  });

  it('`move` changes the rule that decides, and every packet of the session follows it', async () => {
    const { path, moveFirst } = await twoLinks();
    expect(await path('100.64.0.11')).toContain('198.18.1.1');
    await moveFirst();
    expect(await path('100.64.0.11')).toMatch(/2 {2}198\.18\.2\.1 +[\d.]+ ms +[\d.]+ ms +[\d.]+ ms[\s\S]*3 {2}100\.64\.0\.11 +[\d.]+ ms +[\d.]+ ms +[\d.]+ ms/);
  });

  it('a manual rule leaves a dead member for the next one', async () => {
    const { fw, b, path, moveFirst } = await twoLinks();
    await moveFirst();
    await type(b, ['enable', 'configure terminal', 'interface GigabitEthernet0/1', 'shutdown', 'end']);
    await pass(10);
    expect(await fw.executeCommand('diagnose sys sdwan service4 2')).toMatch(/port4 WAN\), dead[\s\S]*port1 WAN\), alive.*selected/);
    expect(await path('100.64.0.11')).toMatch(/198\.18\.1\.1 [\s\S]*3 {2}100\.64\.0\.11 /);
  });

  it('answers to `service4` as the real box does, and finds `service` ambiguous', async () => {
    const { fw } = await twoLinks();
    expect(await fw.executeCommand('diagnose sys sdwan service4')).toMatch(/^Service\(1\)[\s\S]*^Service\(2\)/m);
    expect(await fw.executeCommand('diagnose sys sdwan service')).toContain("ambiguous command before 'service'\nCommand fail. Return code -7");
  });

  it('with `strict-src-check enable` only the best route back is legitimate', async () => {
    const { fw, inside, moveFirst } = await twoLinks();
    await moveFirst();
    await type(fw, ['config system settings', 'set strict-src-check enable', 'end']);
    expect(await whileClockRuns(inside.executeCommand('ping -c 2 100.64.0.11'))).toContain(' 0 received');
  });
});

describe('an HA pair', () => {
  it('applies the configuration of the primary when it differs, not at every heartbeat', async () => {
    const members = ['A', 'B'].map(name => new FortiGate('firewall-fortinet', name, 0, 0));
    new Cable('hb').connect(members[0].getPort('port5')!, members[1].getPort('port5')!);
    for (const [index, member] of members.entries()) {
      await type(member, ['config system ha', 'set group-name PAIR', 'set mode a-p', 'set password Secret2026!', 'set hbdev port5 50', `set priority ${200 - index * 100}`, 'end']);
    }
    await pass(5);
    const secondary = members[1];
    await type(members[0], ['config firewall address', 'edit SYNCED', 'set subnet 10.1.1.1 255.255.255.255', 'next', 'end']);
    await pass(5);
    expect(await secondary.executeCommand('show firewall address SYNCED')).toContain('10.1.1.1');
    const changes = vi.spyOn(secondary.getPolicyStore(), 'insertAt');
    await type(members[0], ['config firewall policy', 'edit 7', 'set srcintf port1', 'set dstintf port2', 'set srcaddr all', 'set dstaddr all', 'set service ALL', 'set schedule always', 'set action accept', 'next', 'end']);
    await pass(5);
    expect(changes.mock.calls.length).toBe(1);
  });
});
