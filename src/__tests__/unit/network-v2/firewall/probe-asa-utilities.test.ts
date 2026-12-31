/*
 * Utilities of the ASA that the routers already had: scheduled reload, command aliases, ARP timeout, MAC
 * address of an interface, traffic and performance views, terminal settings, regular expression test.
 * Authority: ASA command reference (reload, show reload, command-alias, arp timeout, mac-address, show
 * traffic, show perfmon, perfmon, show terminal, test regex). Before the change the commands were refused:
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

describe('reload', () => {
  it('witness: the ping crosses the firewall', async () => {
    expect(await reaches((await lab()).pc)).toBe(true);
  });

  it('waits for its time, says so, and can be cancelled', async () => {
    const { fw } = await lab('hostname EDGE');
    expect(await type(fw, 'show reload')).toBe('No reload is scheduled.');
    expect(await type(fw, 'reload in 1:30 noconfirm')).toMatch(/^Reload scheduled for \d\d:\d\d:\d\d UTC \w{3} \w{3} \d+ \(in 1 hour and 30 minutes\)$/);
    await type(fw, 'reload cancel');
    clock.advance(6_000_000);
    expect(fw.getName()).toBe('EDGE');
    expect(await type(fw, 'reload cancel')).toMatch(REFUSED);
    await type(fw, 'reload in 2 save-config noconfirm');
    await type(fw, 'configure terminal', 'hostname LOST');
    clock.advance(121_000);
    expect(fw.getName()).toBe('EDGE');
    await type(fw, 'enable');
    expect(await type(fw, 'show reload')).toBe('No reload is scheduled.');
  });

  it('takes a time of day within 24 hours, and refuses the rest', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'reload at 00:00 noconfirm')).toMatch(/^Reload scheduled for 00:00:00 UTC/);
    for (const line of ['reload in 25:00', 'reload in 0', 'reload at 24:00', 'reload tomorrow', 'reload reason']) expect(await type(fw, line), line).toMatch(/ERROR: %/);
  });
});

describe('command-alias', () => {
  it('runs the original command, keeps the default aliases and shows them in the help', async () => {
    const { fw } = await lab('hostname EDGE', 'command-alias exec sv show version', 'command-alias configure nat6 object network', 'end');
    expect(await type(fw, 'sv')).toBe(await type(fw, 'show version'));
    expect(await type(fw, 's version')).toBe(await type(fw, 'show version'));
    expect(fw.cliHelp('lo')).toContain('*lo=logout');
    expect(await type(fw, 'configure terminal', 'show running-config command-alias')).toBe('command-alias exec sv show version\ncommand-alias configure nat6 object network');
    await type(fw, 'nat6 WEB');
    expect(fw.getPrompt()).toContain('config-network-object');
    await type(fw, 'exit', 'no command-alias exec sv show version', 'end');
    expect(await type(fw, 'sv')).toMatch(REFUSED);
  });
});

describe('neighbours', () => {
  it('forgets the ARP entries after the time given', async () => {
    const { fw, pc } = await lab('arp timeout 60');
    await reaches(pc);
    expect(await type(fw, 'show arp')).toContain('10.1.0.10');
    clock.advance(61_000);
    expect(await type(fw, 'show arp')).not.toContain('10.1.0.10');
    expect(await type(fw, 'show running-config arp')).toBe('arp timeout 60');
    expect(await type(fw, 'arp timeout 30')).toMatch(REFUSED);
  });

  it('gives an interface another MAC address, seen by its neighbours', async () => {
    const { fw, pc } = await lab('interface GigabitEthernet0/0', 'mac-address 000C.F142.4CDE', 'exit');
    expect(await reaches(pc)).toBe(true);
    expect(await type(pc, 'ip neigh')).toContain('10.1.0.1 dev eth0 lladdr 00:0c:f1:42:4c:de');
    expect(await type(fw, 'show running-config interface GigabitEthernet0/0')).toContain(' mac-address 000c.f142.4cde');
    await type(fw, 'interface GigabitEthernet0/0');
    for (const line of ['mac-address 0100.5e00.0001', 'mac-address 00:0c:f1:42:4c:de']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'no mac-address');
    expect(await reaches(pc)).toBe(true);
    expect(await type(pc, 'ip neigh')).not.toContain('00:0c:f1:42:4c:de');
  });
});

describe('views', () => {
  it('shows the traffic since the last clear', async () => {
    const { fw, pc } = await lab();
    await reaches(pc);
    expect(await type(fw, 'show traffic')).toMatch(/^inside:\n\treceived \(in \d+\.\d{3} secs\):\n\t\t[1-9]\d* packets\t[1-9]\d* bytes\n\t\t\d+ pkts\/sec\t\d+ bytes\/sec\n\ttransmitted/);
    await type(fw, 'clear traffic');
    expect(await type(fw, 'show traffic')).toMatch(/^inside:\n\treceived [^\n]*\n\t\t0 packets\t0 bytes/);
  });

  it('shows the performance, at once or on the console', async () => {
    const { fw, pc } = await lab();
    for (let at = 0; at < 5; at++) await reaches(pc);
    await type(fw, 'perfmon interval 1');
    expect((await type(fw, 'show perfmon')).split('\n').slice(0, 3)).toEqual(['PERFMON STATS:    Current      Average', 'Xlates               0/s          0/s', expect.stringMatching(/^Connections {8,}\d+\/s {8,}\d+\/s$/)]);
    expect(await type(fw, 'perfmon settings')).toBe('interval: 1 (seconds)\nquiet');
    const printed: string[] = [];
    fw.printOnConsole((line) => printed.push(line));
    await type(fw, 'perfmon verbose');
    clock.advance(1100);
    expect(printed[0]).toBe('PERFMON STATS:    Current      Average');
    await type(fw, 'perfmon quiet');
    printed.length = 0;
    clock.advance(5000);
    expect(printed).toEqual([]);
  });

  it('shows the terminal and tests an expression', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'show terminal')).toBe('Width = 80, no monitor\nterminal interactive');
    expect(await type(fw, 'test regex farscape scape')).toBe('INFO: Regular expression match succeeded.');
    expect(await type(fw, 'test regex farscape scaper')).toBe('INFO: Regular expression match failed.');
  });
});
