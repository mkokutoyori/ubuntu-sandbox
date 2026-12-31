/*
 * Shun, basic threat detection and scanning threat detection of the ASA, and the message of a refused ICMP packet.
 * Authority: ASA command reference (shun, show shun, clear shun, threat-detection basic-threat, rate, scanning-threat, show
 * threat-detection rate, scanning-threat, shun) and the ASA syslog guide (313001, 401002, 401003, 401004).
 * On the previous sources every case falls but the witness (the ping crosses the firewall). The abbreviation case falls when `shun` exists and `sh` is
 * left to the ordinary rule: the reference types `sh runn pim` on an ASA (page pim bsr-candidate), so `sh` means `show`.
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

describe('shun', () => {
  it('witness: the ping crosses the firewall', async () => {
    const { pc } = await lab();
    expect(await reaches(pc)).toBe(true);
  });

  it('drops everything from the host, counts it and says it', async () => {
    const { fw, pc } = await lab();
    expect(await type(fw, 'shun 10.1.0.10')).toContain('Shun 10.1.0.10 successful');
    expect(await reaches(pc)).toBe(false);
    expect(await reaches(pc, '10.1.0.1')).toBe(false);
    expect(await type(fw, 'show shun')).toBe('shun (inside) 10.1.0.10 0.0.0.0 0 0 0');
    expect(await type(fw, 'show shun statistics')).toMatch(/^inside=ON, cnt=[1-9]\d*\noutside=OFF, cnt=0$/);
    expect(await type(fw, 'show asp drop')).toMatch(/Packet shunned \(shunned\) +[1-9]/);
    const log = await type(fw, 'show logging');
    expect(log).toContain('%ASA-4-401002: Shun added: 10.1.0.10 0.0.0.0 0 0');
    expect(log).toContain('%ASA-4-401004: Shunned packet: 10.1.0.10 ==> 10.2.0.10 on interface inside');
    await type(fw, 'no shun 10.1.0.10');
    expect(await reaches(pc)).toBe(true);
    expect(await type(fw, 'show logging')).toContain('%ASA-4-401003: Shun deleted: 10.1.0.10');
  });

  it('drops the connection it names and is cleared', async () => {
    const { fw, pc, server } = await lab();
    await type(server, 'nc -l -p 5000 &');
    const socket = await (pc as unknown as { tcpConnect(host: string, port: number): Promise<{ localPort: number } | null> }).tcpConnect('10.2.0.10', 5000);
    const port = /10\.1\.0\.10:(\d+)/.exec(await type(fw, 'show conn'))?.[1];
    expect(socket === null || port !== undefined).toBe(true);
    if (port !== undefined) {
      await type(fw, `shun 10.1.0.10 10.2.0.10 ${port} 5000 tcp`);
      expect(await type(fw, 'show conn')).not.toContain(`10.1.0.10:${port}`);
      expect(await type(fw, 'show shun')).toBe(`shun (inside) 10.1.0.10 10.2.0.10 ${port} 5000 6`);
    }
    await type(fw, 'clear shun');
    expect(await type(fw, 'show shun')).toBe('');
    expect(await type(fw, 'no shun 10.1.0.10')).toMatch(REFUSED);
  });
});

describe('the abbreviation of show', () => {
  it('stays `sh`, and `shu` is shun', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'sh shun statistics')).toBe(await type(fw, 'show shun statistics'));
    expect(fw.cliTabComplete('sh')).toBe('show ');
    expect(await type(fw, 'shu 10.1.0.10')).toContain('Shun 10.1.0.10 successful');
  });
});

describe('threat detection', () => {
  const SCAN = ['threat-detection rate scanning-threat rate-interval 600 average-rate 0 burst-rate 0'];

  it('counts what the lists refuse', async () => {
    const { fw, pc } = await lab('access-list NO extended deny icmp any any', 'access-group NO in interface inside');
    for (let at = 0; at < 3; at++) expect(await reaches(pc)).toBe(false);
    clock.advance(30_000);
    const view = await type(fw, 'show threat-detection rate acl-drop');
    expect(view).toMatch(/^ +Average\(eps\) +Current\(eps\) +Trigger +Total events\n {2}10-min ACL drop: +0 +0 +0 +3(\n|$)/);
    expect(await type(fw, 'show threat-detection rate')).toMatch(/10-min Firewall: +0 +0 +0 +3/);
    await type(fw, 'clear threat-detection rate');
    expect(await type(fw, 'show threat-detection rate')).not.toContain('ACL drop');
  });

  it('names a host that opens connections nobody answers, shuns it for a time, spares the exempted', async () => {
    const { fw, pc, server } = await lab(...SCAN, 'threat-detection scanning-threat shun', 'threat-detection scanning-threat shun duration 60');
    await type(server, 'sudo iptables -P INPUT DROP');
    for (let port = 1; port <= 45; port++) void (pc as unknown as { tcpConnect(host: string, port: number): Promise<unknown> }).tcpConnect('10.2.0.10', port);
    for (let at = 0; at < 66; at++) { clock.advance(1000); await type(fw, 'show conn'); }
    expect(await type(fw, 'show threat-detection scanning-threat')).toBe('Latest Target Host & Subnet List:\n    10.2.0.10 (outside)\nLatest Attacker Host & Subnet List:\n    10.1.0.10 (inside)');
    expect(await type(fw, 'show threat-detection shun')).toBe('Shunned Host List:\n(inside) src-ip=10.1.0.10 255.255.255.255');
    expect(await reaches(pc, '10.1.0.1')).toBe(false);
    clock.advance(90_000);
    expect(await type(fw, 'show threat-detection shun')).toBe('Shunned Host List:');
    expect(await reaches(pc, '10.1.0.1')).toBe(true);
  });

  it('renders, refuses and clears its configuration', async () => {
    const { fw } = await lab(...SCAN, 'threat-detection scanning-threat shun except ip-address 10.1.0.0 255.255.255.0');
    expect((await type(fw, 'show running-config threat-detection')).split('\n')).toEqual(['threat-detection basic-threat', ...SCAN, 'threat-detection statistics access-list', 'threat-detection scanning-threat shun', 'threat-detection scanning-threat shun except ip-address 10.1.0.0 255.255.255.0']);
    for (const line of ['threat-detection rate acl-drop rate-interval 10 average-rate 1 burst-rate 1', 'threat-detection rate other rate-interval 600 average-rate 1 burst-rate 1', 'threat-detection scanning-threat shun duration 5']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'no threat-detection basic-threat');
    expect(await type(fw, 'show running-config threat-detection')).toContain('no threat-detection basic-threat');
    await type(fw, 'clear configure threat-detection');
    expect(await type(fw, 'show running-config threat-detection')).toBe('threat-detection basic-threat\nthreat-detection statistics access-list');
  });
});

describe('an ICMP packet refused by the box', () => {
  it('leaves its message', async () => {
    const { fw, pc } = await lab('icmp deny any inside');
    expect(await reaches(pc, '10.1.0.1')).toBe(false);
    expect(await type(fw, 'show logging')).toContain('%ASA-3-313001: Denied ICMP type=8, code=0 from 10.1.0.10 on interface inside');
  });
});
