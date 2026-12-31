/*
 * Traffic statistics of the ASA threat detection by access list entry, host, port and protocol. Authority: ASA command reference
 * (threat-detection statistics, show threat-detection statistics host|port|protocol|top). Before the change the commands were refused:
 * every case falls but the witness (the ping).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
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
    clock.advance(200);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const [pc, server] = ['PC', 'SRV'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  new Cable('b').connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  await type(pc, 'sudo ip addr add 10.1.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.1.0.1');
  await type(server, 'sudo ip addr add 10.2.0.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.2.0.1');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown', 'interface GigabitEthernet0/1', 'nameif outside', 'ip address 10.2.0.1 255.255.255.0', 'no shutdown', 'exit',
    'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit', 'logging enable', 'logging buffered debugging', ...settings);
  return { fw, pc, server };
}

const reaches = async (pc: LinuxPC, target = '10.2.0.10'): Promise<boolean> => (await meanwhile(type(pc, `ping -c 1 -W 1 ${target}`))).includes(' 0% packet loss');

const HEADER = `${'Average(eps)'.padStart(38)}    Current(eps) Trigger         Total events`;
const ALL = 'threat-detection statistics';
const inside = ['access-list IN extended permit icmp any4 any4', 'access-list IN remark note', 'access-list IN extended permit tcp any4 any4 eq 5000', 'access-list IN extended deny ip any4 any4', 'access-group IN in interface inside'];
const connects = (pc: LinuxPC, port: number): Promise<unknown> => (pc as unknown as { tcpConnect(host: string, port: number): Promise<unknown> }).tcpConnect('10.2.0.10', port);

describe('threat-detection statistics', () => {
  it('witness: the ping crosses the firewall', async () => {
    expect(await reaches((await lab()).pc)).toBe(true);
  });

  it('counts what each host, port and protocol carries', async () => {
    const { fw, pc } = await lab(`${ALL} host number-of-rate 3`, `${ALL} port`, `${ALL} protocol`);
    expect(await reaches(pc)).toBe(true);
    const hosts = (await type(fw, `show ${ALL} host`)).split('\n');
    expect(hosts[0]).toBe(HEADER);
    expect(hosts[1]).toBe('Host:10.1.0.10: tot-ses:1 act-ses:0 fw-drop:0 insp-drop:0 null-ses:0 bad-acc:0');
    expect(hosts.slice(2, 5).map((line) => line.replace(/ +/g, ' '))).toEqual([' 1-hour Sent byte: 0 0 0 84', ' 8-hour Sent byte: 0 0 0 84', ' 24-hour Sent byte: 0 0 0 84']);
    expect(hosts[2]).toHaveLength(HEADER.length);
    expect(hosts.filter((line) => line.includes('Recv pkts'))).toHaveLength(6);
    expect(await type(fw, `show ${ALL} host 10.2.0.0 255.255.255.0`)).not.toContain('Host:10.1.0.10');
    const icmp = (await type(fw, `show ${ALL} protocol icmp`)).split('\n').map((line) => line.replace(/ +/g, ' '));
    expect(icmp.slice(1)).toEqual(['ICMP: tot-ses:0 act-ses:0', ' 1-hour Sent byte: 0 0 0 84', ' 1-hour Sent pkts: 0 0 0 1', ' 1-hour Recv byte: 0 0 0 84', ' 1-hour Recv pkts: 0 0 0 1']);
    expect(await type(fw, `show ${ALL} port`)).toBe('');
    expect(await type(fw, `show ${ALL} min-display-rate 5 protocol`)).not.toContain('byte');
  });

  it('counts the sessions of a port, those without an answer and the later attempts', async () => {
    const { fw, pc, server } = await lab(`${ALL} host`, `${ALL} port`);
    await type(server, 'sudo iptables -P INPUT DROP');
    void connects(pc, 9000);
    void connects(pc, 80);
    for (let at = 0; at < 75; at++) { clock.advance(1000); await type(fw, 'show conn'); }
    expect(await type(fw, `show ${ALL} host 10.2.0.10`)).toMatch(/Host:10\.2\.0\.10: tot-ses:\d+ act-ses:\d+ fw-drop:0 insp-drop:0 null-ses:[1-9]/);
    void connects(pc, 80);
    clock.advance(100);
    expect(await type(fw, `show ${ALL} host 10.2.0.10`)).toMatch(/bad-acc:[1-9]/);
    expect(await type(fw, `show ${ALL} port 80`)).toMatch(/\n80\/HTTP: tot-ses:[1-9]/);
    expect(await type(fw, `show ${ALL} port 8000-9999`)).toMatch(/\nPort-8191-65535: tot-ses:[1-9]/);
  });

  it('forgets a host silent for ten minutes', async () => {
    const { fw, pc } = await lab(`${ALL} host`);
    await reaches(pc);
    clock.advance(590_000);
    expect(await type(fw, `show ${ALL} host`)).toContain('Host:10.1.0.10');
    clock.advance(11_000);
    expect(await type(fw, `show ${ALL} host`)).toBe('');
  });

  it('ranks the access list entries without any setting, by line', async () => {
    const { fw, pc } = await lab(...inside);
    for (let at = 0; at < 3; at++) await reaches(pc);
    void connects(pc, 22);
    clock.advance(100);
    const top = (await type(fw, `show ${ALL} top access-list rate-1`)).split('\n');
    expect(top[0]).toBe('                   Top    Average(eps)    Current(eps) Trigger         Total events');
    expect(top[1]).toBe('  1-hour ACL hits:');
    expect(top[2]).toBe(`               IN/1[0]${'0'.padStart(16)}${'0'.padStart(16)}${'0'.padStart(8)}${'3'.padStart(21)}`);
    expect(top[3].trim()).toMatch(/^IN\/4\[1\]/);
    expect(await type(fw, `show ${ALL} top access-list`)).toMatch(/ 1-hour ACL hits:[^]* 8-hour ACL hits:[^]*24-hour ACL hits:/);
    expect(await type(fw, `show ${ALL} top host`)).toBe('');
  });

  it('ranks hosts, ports and protocols', async () => {
    const { fw, pc } = await lab(ALL);
    await reaches(pc);
    void connects(pc, 80);
    clock.advance(100);
    const services = (await type(fw, `show ${ALL} top port-protocol`)).split('\n');
    expect(services[0]).toMatch(/^Top {10}Name {3}Id {4}Average/);
    expect(services.some((line) => line.startsWith(' 1           ICMP * 1 '))).toBe(true);
    expect(services.some((line) => /^ [12] {11}HTTP {3}80 /.test(line))).toBe(true);
    expect(services.some((line) => /TCP|UDP/.test(line))).toBe(false);
    expect(services.at(-1)).toBe('Note: Id preceded by * denotes the Id is an IP protocol type');
    expect(await type(fw, `show ${ALL} top host rate-1`)).toMatch(/ 1-hour Sent byte:\n {10}10\.1\.0\.10\[0\] /);
  });

  it('ranks the servers attacked by connections that TCP Intercept answers', async () => {
    const { fw, pc, server } = await lab('class-map WEB', 'match port tcp eq www', 'policy-map global_policy', 'class WEB', 'set connection embryonic-conn-max 1', 'exit', 'exit', `${ALL} tcp-intercept rate-interval 5`);
    await type(server, 'sudo iptables -P INPUT DROP');
    for (let at = 0; at < 4; at++) void connects(pc, 80);
    clock.advance(12_000);
    const top = (await type(fw, `show ${ALL} top tcp-intercept`)).split('\n');
    expect(top.slice(0, 2)).toEqual(['Top 10 protected servers under attack (sorted by average rate)', 'Monitoring window size: 5 mins    Sampling interval: 10 secs']);
    expect(top[4]).toMatch(/^1 {4}10\.2\.0\.10:80 outside 0 0 [1-9]\d* 10\.1\.0\.10 \(\d+ secs ago\)$/);
    expect(await type(fw, `show ${ALL} top tcp-intercept long`)).toContain('10.2.0.10:80 (10.2.0.10:80) outside');
    expect((await type(fw, `show ${ALL} top tcp-intercept detail`)).split('\n')).toHaveLength(11);
    expect(await type(fw, 'show running-config threat-detection')).toContain('threat-detection statistics tcp-intercept rate-interval 5 burst-rate 400 average-rate 200');
    await type(fw, 'clear threat-detection statistics');
    expect((await type(fw, `show ${ALL} top tcp-intercept`)).split('\n')).toHaveLength(4);
  });

  it('renders, refuses and clears its settings', async () => {
    const { fw } = await lab();
    const shown = async (): Promise<string[]> => (await type(fw, 'show running-config threat-detection')).split('\n').slice(1);
    await type(fw, `${ALL} host number-of-rate 2`, `${ALL} port`);
    expect(await shown()).toEqual([`${ALL} access-list`, `${ALL} host number-of-rate 2`, `${ALL} port`]);
    await type(fw, ALL);
    expect(await shown()).toEqual([ALL, `${ALL} host number-of-rate 2`]);
    await type(fw, `no ${ALL}`);
    expect(await shown()).toEqual([`no ${ALL} access-list`]);
    for (const line of [`${ALL} host number-of-rate 4`, `${ALL} access-list number-of-rate 2`, `${ALL} tcp-intercept burst-rate 5`, `${ALL} other`]) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'clear configure threat-detection');
    expect(await shown()).toEqual([`${ALL} access-list`]);
  });
});
