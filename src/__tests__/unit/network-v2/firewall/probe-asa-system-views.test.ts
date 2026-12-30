/*
 * System views, sessions, ICMP to the box and pager of the ASA.
 * Authority: ASA command reference (show version, show cpu, show memory, show hostname, show history, show checksum, show
 * firewall, show mode, show ip address, who, kill, show ssh sessions, icmp, terminal pager, terminal width) and the show
 * version captures of ntc-templates for an ASAv.
 * On the previous sources 9 of the 10 cases fall; the ICMP witness passes either way.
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
    clock.advance(500);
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
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  new Cable('c').connect(fw.getPort('GigabitEthernet0/0')!, pc.getPort('eth0')!);
  await type(pc, 'sudo ip addr add 10.0.1.10/24 dev eth0', 'sudo ip link set eth0 up');
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit', ...settings);
  return { fw, pc };
}

describe('the machine describes itself', () => {
  it('show version counts the uptime, names the hardware and the last change', async () => {
    const { fw } = await lab('end');
    clock.advance(3 * 86_400_000 + 5 * 3_600_000);
    const view = await type(fw, 'show version');
    expect(view).toMatch(/^Cisco Adaptive Security Appliance Software Version 9\.16/);
    expect(view).toContain('\nHQ up 3 days 5 hours\n');
    expect(view).toContain('\nHardware:   ASAv, 8192 MB RAM, 1 CPU');
    expect(view).toMatch(/ 0: Ext: GigabitEthernet0\/0 {2}: address is [0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}/);
    expect(view).toContain(`Serial Number: ${fw.serialNumber()}`);
    expect(view).toMatch(/Configuration last modified by enable_15 at \d\d:\d\d:\d\d\.\d{3} UTC \w{3} \w{3} \d+ \d{4}$/);
  });

  it('memory adds up and the CPU has its three averages', async () => {
    const { fw } = await lab();
    const [, free, used, total] = /Free memory:\s+(\d+) bytes \(\d+%\)\nUsed memory:\s+(\d+) bytes \(\d+%\)\n-+\s+-+\nTotal memory:\s+(\d+) bytes \(100%\)/.exec(await type(fw, 'show memory'))!;
    expect(Number(free) + Number(used)).toBe(Number(total));
    expect(await type(fw, 'show cpu usage')).toMatch(/^CPU utilization for 5 seconds = \d+%; 1 minute: \d+%; 5 minutes: \d+%$/);
  });

  it('names, addresses, checksum and modes', async () => {
    const { fw } = await lab('dns server-group DefaultDNS', 'domain-name bank.example', 'exit');
    expect(await type(fw, 'show hostname')).toBe('HQ');
    expect(await type(fw, 'show hostname fqdn')).toBe('HQ.bank.example');
    expect(await type(fw, 'show ip address')).toMatch(/^System IP Addresses:\nInterface +Name +IP address +Subnet mask +Method\nGigabitEthernet0\/0 +inside +10\.0\.1\.1 +255\.255\.255\.0 +manual\nCurrent IP Addresses:\n/);
    const saved = /Cryptochecksum: ([0-9a-f ]+)/.exec(await type(fw, 'write memory'))![1].trim();
    expect(await type(fw, 'show checksum')).toBe(`Cryptochecksum: ${saved}`);
    expect(await type(fw, 'show firewall')).toBe('Firewall mode: Router');
    expect(await type(fw, 'show mode')).toBe('Security context mode: single');
  });

  it('the history keeps the last lines of the session', async () => {
    const { fw } = await lab('names');
    expect((await type(fw, 'show history')).split('\n').slice(-2)).toEqual(['  names', '  show history']);
    for (let at = 0; at < 30; at++) await type(fw, 'show mode');
    expect((await type(fw, 'show history')).split('\n')).toHaveLength(20);
  });
});

describe('the sessions', () => {
  it('who lists the Telnet clients and kill cuts one', async () => {
    const { fw, pc } = await lab('passwd Line2026', 'telnet 10.0.1.0 255.255.255.0 inside');
    expect(await type(fw, 'who')).toBe('');
    const socket = await (pc as unknown as { tcpConnect(host: string, port: number): Promise<{ state: string; write(data: string): void }> }).tcpConnect('10.0.1.1', 23);
    const settle = async (): Promise<void> => { for (let at = 0; at < 20; at++) await new Promise((resolve) => { setImmediate(resolve); }); };
    await settle();
    socket.write('Line2026\r\n');
    await settle();
    expect(await type(fw, 'who')).toBe('\t0: 10.0.1.10');
    expect(await type(fw, 'who 10.0.1.99')).toBe('');
    expect(await type(fw, 'kill 0')).toBe('');
    await settle();
    expect(socket.state).not.toBe('established');
    expect(await type(fw, 'who')).toBe('');
    expect(await type(fw, 'kill 0')).toMatch(REFUSED);
  });

  it('show ssh sessions reads what was negotiated', async () => {
    const { fw, pc } = await lab('username bob password Bob2026! privilege 15', 'aaa authentication ssh console LOCAL', 'aaa authorization exec LOCAL auto-enable', 'ssh 10.0.1.0 255.255.255.0 inside');
    const view = await pc.executeCommand('ssh bob@10.0.1.1 "show ssh sessions"', 'Bob2026!\n');
    expect(view).toMatch(/SID Client IP +Version Mode Encryption +Hmac +State +Username/);
    expect(view).toMatch(/0 {3}10\.0\.1\.10 +2\.0 +IN +\S+ +\S+ +SessionStarted +bob\r?\n +OUT +\S+ +\S+ +SessionStarted +bob/);
    expect(await type(fw, 'show ssh sessions')).not.toContain('bob');
  });
});

describe('icmp to the box', () => {
  const answers = async (pc: LinuxPC): Promise<boolean> => (await meanwhile(pc.executeCommand('ping -c 1 -W 1 10.0.1.1'))).includes(' 0% packet loss');

  it('witness: every ICMP packet is admitted without a rule', async () => {
    const { pc } = await lab();
    expect(await answers(pc)).toBe(true);
  });

  it('a permit list denies the rest, by source and by type', async () => {
    const { fw, pc } = await lab('icmp permit any unreachable inside');
    expect(await answers(pc)).toBe(false);
    await type(fw, 'icmp permit host 10.0.1.10 echo inside');
    expect(await answers(pc)).toBe(true);
    await type(fw, 'no icmp permit host 10.0.1.10 echo inside', 'icmp permit 10.0.2.0 255.255.255.0 inside');
    expect(await answers(pc)).toBe(false);
  });

  it('the rules come back, follow the interface name and refuse nonsense', async () => {
    const { fw } = await lab('icmp permit host 10.0.1.10 echo inside', 'icmp deny any inside', 'icmp unreachable rate-limit 50 burst-size 10');
    const lines = ['icmp unreachable rate-limit 50 burst-size 10', 'icmp permit host 10.0.1.10 echo inside', 'icmp deny any inside'];
    expect((await type(fw, 'show running-config icmp')).split('\n')).toEqual(lines);
    await type(fw, 'interface GigabitEthernet0/0', 'nameif lan', 'exit');
    expect(await type(fw, 'show running-config icmp')).toContain('icmp deny any lan');
    for (const line of ['icmp permit any dmz', 'icmp allow any lan', 'icmp unreachable rate-limit 0 burst-size 1']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'clear configure icmp');
    expect(await type(fw, 'show running-config icmp')).toBe('');
  });
});

describe('the pager', () => {
  it('has a default for everyone and a length for the session', async () => {
    const { fw } = await lab('pager lines 40', 'terminal width 120');
    expect(await type(fw, 'show pager')).toBe('pager lines 40');
    expect(await type(fw, 'show running-config pager')).toBe('pager lines 40');
    expect(await type(fw, 'show running-config terminal')).toBe('terminal width 120');
    await type(fw, 'terminal pager 0');
    expect(fw.getShell().pageLines()).toBe(0);
    expect(await type(fw, 'show pager')).toBe('no pager');
    expect(await type(fw, 'show running-config pager')).toBe('pager lines 40');
  });
});
