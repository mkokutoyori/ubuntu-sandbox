/*
 * Every trap `snmp-server enable traps` names is sent when its event happens, and the three threshold commands decide.
 * Authority: CLI Book 1, ASA 9.16, SNMP chapter (table of the traps: what triggers each one and its objects), the command
 * reference (snmp cpu threshold rising, snmp interface threshold, remote-access threshold session-threshold-exceeded) and
 * the MIBs of github.com/cisco/cisco-mibs (CISCO-CONFIG-MAN, CISCO-UNIFIED-FIREWALL, CISCO-PROCESS, CISCO-ENHANCED-MEMPOOL,
 * CISCO-REMOTE-ACCESS-MONITOR, CISCO-IPSEC-FLOW-MONITOR, NAT and EVENT). The station is the ported net-snmp snmptrapd of a
 * Linux server; the processor and memory figures are the only ones set by hand.
 * On the previous sources 12 of the 13 cases fall. Passes either way: the witness.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { createIPv4Packet, ETHERTYPE_IPV4, IP_PROTO_UDP, IPAddress, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { hostBehind, IKEV2, reaches, twoSites } from '../../../support/asaTunnelLab';
import { dialling, PASSWORD, GROUP_KEY, remoteAccessLab, USER, XAUTH_CONN } from '../../../support/asaRemoteAccessLab';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
const MINUTE = 60_000;
const MGMT = ['interface GigabitEthernet0/3', 'nameif mgmt', 'ip address 10.9.9.1 255.255.255.0', 'no shutdown', 'exit'];
const STATION = 'snmp-server host mgmt 10.9.9.20 community s3cret version 2c';
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(500);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

async function station(fw: AsaFirewall) {
  const nms = new LinuxServer('linux-server', 'NMS', 0, 0);
  new Cable('mgmt').connect(fw.getPort('GigabitEthernet0/3')!, nms.getPort('eth0')!);
  await type(nms, 'sudo ip addr add 10.9.9.20/24 dev eth0', 'sudo ip link set eth0 up', "echo 'authCommunity log,execute,net s3cret' > /etc/snmp/snmptrapd.conf", 'snmptrapd -On -Lf /var/log/traps.log');
  return { nms, traps: (): Promise<string> => nms.executeCommand('cat /var/log/traps.log') };
}

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const { nms, traps } = await station(fw);
  await type(fw, 'enable', 'configure terminal', ...MGMT, ...settings);
  return { fw, nms, traps };
}

const inMib = (suffix: string): string => `.1.3.6.1.4.1.9.9.${suffix}`;
const sent = (log: string, oid: string): number => log.split(/[\t\n]/).filter((each) => each.endsWith(`= OID: ${oid}`)).length;
const CONFIGURED = inMib('43.2.0.1');
const RUNNING_CHANGED = inMib('43.2.0.2');
const FAILOVER = inMib('491.0.3');
const CPU = inMib('109.2.0.1');
const SESSIONS = inMib('392.0.1');
const TRIGGER = '.1.3.6.1.2.1.88.2.0.1';
const NAT = '.1.3.6.1.2.1.123.0.1';
const COLD = '.1.3.6.1.6.3.1.1.5.1';
const WARM = '.1.3.6.1.6.3.1.1.5.2';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

describe('the life of the agent and of its configuration', () => {
  it('witness: the station of this lab receives a link trap', async () => {
    const { fw, traps } = await lab(STATION);
    await type(fw, 'interface GigabitEthernet0/2', 'no shutdown');
    new Cable('spare').connect(fw.getPort('GigabitEthernet0/2')!, new LinuxPC('linux-pc', 'SPARE', 0, 0).getPort('eth0')!);
    expect(await traps()).toContain('.1.3.6.1.6.3.1.1.5.4');
  });

  it('starts cold with its first station and warm with a fresh one after the last was removed', async () => {
    const { fw, traps } = await lab(STATION);
    expect([sent(await traps(), COLD), sent(await traps(), WARM)]).toEqual([1, 0]);
    await type(fw, `no ${STATION}`, STATION);
    expect([sent(await traps(), COLD), sent(await traps(), WARM)]).toEqual([1, 1]);
    await type(fw, `no ${STATION}`, 'no snmp-server enable traps snmp warmstart', STATION);
    expect(sent(await traps(), WARM)).toBe(1);
  });

  it('leaving configuration mode sends one event, and a second when the configuration changed', async () => {
    const { fw, traps } = await lab(STATION, 'snmp-server enable traps config');
    expect(sent(await traps(), CONFIGURED)).toBe(0);
    await type(fw, 'end');
    expect([sent(await traps(), CONFIGURED), sent(await traps(), RUNNING_CHANGED)]).toEqual([1, 1]);
    expect(await traps()).toMatch(/\.43\.1\.1\.6\.1\.3\.1 = INTEGER: 1\t.*\.43\.1\.1\.6\.1\.4\.1 = INTEGER: 2\t.*\.43\.1\.1\.6\.1\.5\.1 = INTEGER: 3/);
    expect(await traps()).toMatch(/\.43\.1\.1\.1\.0 = Timeticks: .*\.43\.1\.1\.6\.1\.6\.1 = INTEGER: 3/);
    await type(fw, 'configure terminal', 'show clock', 'exit');
    expect([sent(await traps(), CONFIGURED), sent(await traps(), RUNNING_CHANGED)]).toEqual([2, 1]);
  });
});

describe('the thresholds', () => {
  it('the processor above its level during the whole period, once until it falls back', async () => {
    const { fw, traps } = await lab(STATION, 'snmp-server enable traps cpu threshold rising', 'snmp cpu threshold rising 75% 3');
    const cpu = vi.spyOn(fw.getSystemLoad(), 'cpuUsagePercent').mockReturnValue(75);
    clock.advance(5 * MINUTE);
    expect(sent(await traps(), CPU)).toBe(0);
    cpu.mockReturnValue(80);
    clock.advance(2 * MINUTE);
    expect(sent(await traps(), CPU)).toBe(0);
    clock.advance(4 * MINUTE);
    expect(sent(await traps(), CPU)).toBe(1);
    expect(await traps()).toMatch(/\.109\.1\.2\.4\.1\.2\.1\.1 = Gauge32: 75\t.*\.109\.1\.1\.1\.1\.10\.1 = Gauge32: 80\t.*\.109\.1\.2\.4\.1\.3\.1\.1 = Gauge32: 180/);
    cpu.mockReturnValue(10);
    clock.advance(MINUTE);
    cpu.mockReturnValue(97);
    clock.advance(3 * MINUTE);
    expect(sent(await traps(), CPU)).toBe(3);
  });

  it('the memory at 80 % of the total', async () => {
    const { fw, traps } = await lab(STATION, 'snmp-server enable traps memory-threshold');
    clock.advance(2 * MINUTE);
    expect(sent(await traps(), TRIGGER)).toBe(0);
    fw.getSystemLoad().addWorkload(() => ({ usedBytes: fw.getSystemLoad().cpuCount() * 7000 * 1024 * 1024, freeableBytes: 0 }));
    clock.advance(3 * MINUTE);
    expect(sent(await traps(), TRIGGER)).toBe(1);
    expect(await traps()).toMatch(/\.221\.1\.1\.1\.1\.3\.1\.1 = STRING: "System memory"/);
  });

  it('a physical interface above its share of the bandwidth', async () => {
    const { fw, traps } = await lab(STATION, 'snmp-server enable traps link-threshold', 'snmp interface threshold 30', 'interface GigabitEthernet0/2', 'speed 10', 'duplex full', 'no shutdown', 'exit');
    const port = fw.getPort('GigabitEthernet0/2')!;
    const pc = new LinuxPC('linux-pc', 'LOUD', 0, 0);
    new Cable('loud').connect(port, pc.getPort('eth0')!);
    const packet = createIPv4Packet(new IPAddress('10.7.7.1'), new IPAddress('10.7.7.2'), IP_PROTO_UDP, 64, { type: 'udp', sourcePort: 9, destinationPort: 9, length: 1480, checksum: 0, payload: 'x'.repeat(1472) } as never, 1480);
    const frame = { srcMAC: pc.getPort('eth0')!.getMAC(), dstMAC: new MACAddress('02:00:00:00:00:99'), etherType: ETHERTYPE_IPV4, payload: packet };
    const carried = (): number => port.getCounters().bytesIn;
    const fill = (bytes: number): void => { for (const until = carried() + bytes; carried() < until;) port.receiveFrame(frame); };
    const speed = port.getNegotiatedSpeed() * 1_000_000 * 60 / 8;
    fill(speed * 0.25);
    clock.advance(MINUTE);
    expect(sent(await traps(), TRIGGER)).toBe(0);
    fill(speed * 0.35);
    clock.advance(MINUTE);
    expect(sent(await traps(), TRIGGER)).toBe(1);
    expect(await traps()).toMatch(/\.31\.1\.1\.1\.6\.\d+ = Counter64: \d+\t.*\.31\.1\.1\.1\.15\.\d+ = Gauge32: 10/);
  });

  it('the commands keep what they accept and refuse the rest', async () => {
    const { fw } = await lab(STATION);
    for (const line of ['snmp cpu threshold rising 9 1', 'snmp cpu threshold rising 95 1', 'snmp cpu threshold rising 50 61', 'snmp interface threshold 29', 'snmp interface threshold 100', 'remote-access threshold session-threshold-exceeded 0']) {
      expect([line, REFUSED.test(await type(fw, line))]).toEqual([line, true]);
    }
    await type(fw, 'snmp cpu threshold rising 75% 30', 'snmp interface threshold 75%', 'remote-access threshold session-threshold-exceeded 1500');
    const kept = (await type(fw, 'show running-config')).split('\n').filter((line) => /^snmp |^remote-access/.test(line));
    expect(kept).toEqual(['snmp cpu threshold rising 75 30', 'snmp interface threshold 75', 'remote-access threshold session-threshold-exceeded 1500']);
    await type(fw, 'no snmp cpu threshold rising 75 30', 'no snmp interface threshold 75', 'no remote-access threshold session-threshold-exceeded');
    expect((await type(fw, 'show running-config')).split('\n').filter((line) => /^snmp |^remote-access/.test(line))).toEqual([]);
  });
});

describe('the traffic and the sessions', () => {
  it('a translation that finds no address is announced once in five minutes', async () => {
    const { fw, traps } = await lab(STATION, 'snmp-server enable traps nat packet-discard',
      'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.1.1.1 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit',
      'object network POOL', 'range 203.0.113.50 203.0.113.50', 'exit', 'nat (inside,outside) source dynamic any POOL', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    const lan = await hostBehind('A', fw.getPort('GigabitEthernet0/0')!, '10.1.1');
    const server = new LinuxServer('linux-server', 'WEB', 0, 0);
    new Cable('web').connect(server.getPort('eth0')!, fw.getPort('GigabitEthernet0/1')!);
    await type(server, 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up');
    expect(await meanwhile(reaches(lan, '203.0.113.10'))).toBe(true);
    expect(sent(await traps(), NAT)).toBe(0);
    await type(lan, 'sudo ip addr add 10.1.1.11/24 dev eth0');
    const second = (): Promise<string> => meanwhile(lan.executeCommand('ping -I 10.1.1.11 -c 1 -W 1 203.0.113.10'));
    expect(await second()).toContain('100% packet loss');
    await second();
    expect(sent(await traps(), NAT)).toBe(1);
    expect(await traps()).toMatch(/= OID: \.1\.3\.6\.1\.2\.1\.123\.0\.1\t\.1\.3\.6\.1\.2\.1\.2\.2\.1\.1\.(\d+) = INTEGER: \1/);
    clock.advance(5 * MINUTE);
    await second();
    expect(sent(await traps(), NAT)).toBe(2);
  });

  it('a unit announces the role it takes', async () => {
    const pair = ['failover lan interface FO GigabitEthernet0/2', 'failover interface ip FO 10.99.0.1 255.255.255.252 standby 10.99.0.2'];
    const one = await lab('interface GigabitEthernet0/3', 'ip address 10.9.9.1 255.255.255.0 standby 10.9.9.2', 'exit', 'no monitor-interface mgmt', STATION, 'snmp-server enable traps failover-state', 'failover lan unit primary', ...pair, 'failover');
    clock.advance(MINUTE);
    expect(sent(await one.traps(), FAILOVER)).toBe(1);
    expect(await one.traps()).toMatch(/\.491\.1\.4\.2\.1\.1\.1\.0 = INTEGER: 0\t.*\.491\.1\.4\.2\.1\.1\.3\.0 = INTEGER: 9/);
    const two = new AsaFirewall('firewall-cisco', 'PEER', 0, 0);
    new Cable('fo').connect(one.fw.getPort('GigabitEthernet0/2')!, two.getPort('GigabitEthernet0/2')!);
    await type(two, 'enable', 'configure terminal', 'failover lan unit secondary', ...pair, 'failover');
    clock.advance(MINUTE);
    expect(await type(one.fw, 'show failover')).toContain('Standby Ready');
    await type(one.fw, 'no failover active');
    clock.advance(MINUTE);
    expect(await one.traps()).toMatch(/\.491\.1\.4\.2\.1\.1\.3\.0 = INTEGER: 10/);
  });

  it('IKEv2 and IPsec tunnels have each their own traps', async () => {
    const { left, right } = await twoSites();
    const { traps } = await station(left.fw);
    left.run(...MGMT, STATION, 'snmp-server enable traps ikev2 start stop', 'snmp-server enable traps ipsec start stop', ...IKEV2('203.0.113.2'));
    right.run(...IKEV2('203.0.113.1'));
    expect(await meanwhile(reaches(left.host, '10.2.2.10'))).toBe(true);
    const counts = async (): Promise<number[]> => { const log = await traps(); return [1, 2, 7, 8].map((each) => sent(log, inMib(`171.2.0.${each}`))); };
    expect(await counts()).toEqual([1, 0, 1, 0]);
    expect(await traps()).toMatch(/\.171\.1\.3\.2\.1\.9\.1 = INTEGER: 28800\t.*\.171\.1\.3\.2\.1\.8\.1 = INTEGER: 4608000/);
    left.run('clear crypto ikev2 sa');
    expect(await counts()).toEqual([1, 1, 1, 1]);
  });

  it('`ipsec start` alone says nothing of the key exchange', async () => {
    const { left, right } = await twoSites();
    const { traps } = await station(left.fw);
    left.run(...MGMT, STATION, 'snmp-server enable traps ipsec start', ...IKEV2('203.0.113.2'));
    right.run(...IKEV2('203.0.113.1'));
    expect(await meanwhile(reaches(left.host, '10.2.2.10'))).toBe(true);
    const log = await traps();
    expect([1, 7].map((each) => sent(log, inMib(`171.2.0.${each}`)))).toEqual([0, 1]);
  });

  it('remote access sessions above the threshold', async () => {
    const remote = await remoteAccessLab();
    const { traps } = await station(remote.asa.fw);
    remote.asa.run(...MGMT, STATION, 'snmp-server enable traps remote-access session-threshold-exceeded', 'remote-access threshold session-threshold-exceeded 1');
    const secrets = [`: PSK "${GROUP_KEY}"`, `${USER} : XAUTH "${PASSWORD}"`];
    await dialling(await remote.laptop('203.0.113.50'), XAUTH_CONN(), secrets);
    expect(sent(await traps(), SESSIONS)).toBe(0);
    await dialling(await remote.laptop('203.0.113.51'), XAUTH_CONN(), secrets);
    expect(sent(await traps(), SESSIONS)).toBe(1);
    expect(await traps()).toMatch(/\.392\.1\.3\.1\.0 = Gauge32: 2\t.*\.392\.1\.3\.3\.0 = Gauge32: 1\t.*\.392\.1\.6\.1\.0 = INTEGER: 1/);
  });

  it('a lost BGP peer is a peer flap', async () => {
    const { fw, traps } = await lab(STATION, 'snmp-server enable traps peer-flap', 'interface GigabitEthernet0/1', 'nameif outside', 'security-level 100', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit',
      'router bgp 65001', 'address-family ipv4 unicast', 'neighbor 203.0.113.2 remote-as 65002', 'neighbor 203.0.113.2 activate', 'exit', 'exit');
    const router = new CiscoRouter('R2');
    new Cable('wan').connect(fw.getPort('GigabitEthernet0/1')!, router.getPort('GigabitEthernet0/1')!);
    await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/1', 'ip address 203.0.113.2 255.255.255.0', 'no shutdown', 'exit', 'router bgp 65002', 'neighbor 203.0.113.1 remote-as 65001', 'end');
    clock.advance(2 * MINUTE);
    expect(await type(fw, 'show bgp summary')).toMatch(/203\.0\.113\.2 .*\d\d:\d\d:\d\d +0/);
    expect(await traps()).not.toContain('.1.3.6.1.2.1.15.');
    await type(router, 'configure terminal', 'no router bgp 65002', 'end');
    clock.advance(MINUTE);
    const line = (await traps()).split('\n').find((each) => each.includes('.1.3.6.1.2.1.15.3.1.2.203.0.113.2'))!;
    expect(line).toContain('.1.3.6.1.2.1.15.3.1.14.203.0.113.2');
    expect(line).not.toContain('.1.3.6.1.2.1.15.3.1.7.');
  });
});
