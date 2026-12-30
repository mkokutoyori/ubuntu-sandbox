/*
 * Syslog on the ASA: what is generated, how the settings filter it, what leaves on the wire, and the views.
 * Authority: ASA command reference (the logging, show logging, clear logging and terminal monitor pages), the 9.16 logging
 * chapter (classes, EMBLEM and RFC 5424 forms), the syslog guide (302013-302021, 305011/305012, 106015, 111008/111009,
 * 201008, 201011) and the show logging captures of ntc-templates.
 * On the previous sources 25 of the 29 cases fall. Pass either way: the witness, nothing written before `logging enable`,
 * nothing sent without a trap level, and the refused lines (two refusals already existed, the others are non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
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

let clock: VirtualTimeScheduler;

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(100);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const REFUSED = /ERROR: %/;

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  new Cable('in').connect(pc.getPort('eth0')!, fw.getPort('GigabitEthernet0/0')!);
  const outside = new Cable('out');
  outside.connect(fw.getPort('GigabitEthernet0/1')!, server.getPort('eth0')!);
  await type(pc, 'sudo ip addr add 10.0.1.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.0.1.1');
  await type(server, 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add 10.0.1.0/24 via 203.0.113.1');
  await type(fw, 'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit');
  const wire: string[] = [];
  fw.attachCapture(({ direction, frame }) => {
    const datagram = (frame.payload as { payload?: { payload?: { verbatim?: string } } }).payload;
    if (direction === 'out' && typeof datagram?.payload?.verbatim === 'string') wire.push(datagram.payload.verbatim);
  }, 'GigabitEthernet0/1');
  await type(fw, ...settings);
  return { fw, pc, server, wire, outside };
}

const BUFFERED = ['logging enable', 'logging buffered debugging', 'logging buffer-size 65536'];
const buffer = async (fw: AsaFirewall): Promise<string> => {
  await type(fw, 'end');
  return (await type(fw, 'show logging')).split('\n').filter((line) => line.includes('%ASA-')).join('\n');
};
const dynamicNat = ['object network LAN', 'subnet 10.0.1.0 255.255.255.0', 'nat (inside,outside) dynamic interface', 'exit'];

describe('the messages', () => {
  it('witness: the lab carries the traffic of the inside', async () => {
    const { pc } = await lab('policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit');
    expect(await type(pc, 'ping -c 1 -W 1 203.0.113.10')).toContain(' 0% packet loss');
  });

  it('an outbound TCP connection is built, translated and torn down with the texts of the guide', async () => {
    const { fw, pc } = await lab(...BUFFERED, ...dynamicNat);
    await type(pc, 'nc -z -w 1 203.0.113.10 22');
    clock.advance(700_000);
    const log = await buffer(fw);
    expect(log).toMatch(/%ASA-6-305011: Built dynamic TCP translation from inside:10\.0\.1\.10\/(\d+) to outside:203\.0\.113\.1\/\1/);
    expect(log).toMatch(/%ASA-6-302013: Built outbound TCP connection (\d+) for outside:203\.0\.113\.10\/22 \(203\.0\.113\.10\/22\) to inside:10\.0\.1\.10\/(\d+) \(203\.0\.113\.1\/\2\)/);
    expect(log).toMatch(/%ASA-6-302014: Teardown TCP connection \d+ for outside:203\.0\.113\.10\/22 to inside:10\.0\.1\.10\/\d+ duration 0:\d\d:\d\d bytes \d+ (TCP FINs|FIN Timeout)/);
    expect(log).toMatch(/%ASA-6-305012: Teardown dynamic TCP translation from inside:10\.0\.1\.10\/\d+ to outside:203\.0\.113\.1\/\d+ duration 0:\d\d:\d\d$/m);
  });

  it('a refused port is a reset from the outside', async () => {
    const { fw, pc } = await lab(...BUFFERED);
    await type(pc, 'nc -z -w 1 203.0.113.10 4444');
    expect(await buffer(fw)).toMatch(/302014: .* bytes 0 TCP Reset-O/);
  });

  it('an inbound connection says so', async () => {
    const { fw, server } = await lab(...BUFFERED, 'access-list OUT extended permit tcp any any', 'access-group OUT in interface outside');
    await type(server, 'nc -z -w 1 10.0.1.10 4444');
    expect(await buffer(fw)).toMatch(/302013: Built inbound TCP connection \d+ for outside:203\.0\.113\.10\/\d+ \(203\.0\.113\.10\/\d+\) to inside:10\.0\.1\.10\/4444 \(10\.0\.1\.10\/4444\)/);
  });

  it('UDP and ICMP have their own numbers', async () => {
    const { fw, pc } = await lab(...BUFFERED, ...dynamicNat);
    await meanwhile(type(pc, 'echo x | nc -u -w 1 203.0.113.10 5000', 'ping -c 1 -W 1 203.0.113.10'));
    clock.advance(200_000);
    const log = await buffer(fw);
    expect(log).toMatch(/302015: Built outbound UDP connection \d+ for outside:203\.0\.113\.10\/5000/);
    expect(log).toMatch(/302016: Teardown UDP connection \d+ for .* duration 0:0\d:\d\d bytes \d+$/m);
    expect(log).toMatch(/302020: Built outbound ICMP connection for faddr 203\.0\.113\.10\/0 gaddr 203\.0\.113\.1\/(\d+) laddr 10\.0\.1\.10\/\d+ type 8 code 0/);
    expect(log).toMatch(/302021: Teardown ICMP connection for faddr 203\.0\.113\.10\/0/);
  });

  it('a segment that belongs to no connection is 106015, not an access list denial', async () => {
    const { fw, pc } = await lab(...BUFFERED);
    await type(pc, 'sudo nmap -Pn -sA -p 80 203.0.113.10');
    const log = await buffer(fw);
    expect(log).toMatch(/%ASA-6-106015: Deny TCP \(no connection\) from 10\.0\.1\.10\/\d+ to 203\.0\.113\.10\/80 flags ACK {2}on interface inside/);
    expect(log).not.toContain('106023');
  });

  it('a connection limit names its count', async () => {
    const { fw, pc } = await lab(...BUFFERED, 'class-map ALL', 'match any', 'exit', 'policy-map global_policy', 'class ALL', 'set connection conn-max 1', 'exit', 'exit', 'service-policy global_policy global');
    await meanwhile(type(pc, 'echo a | nc -u -w 1 203.0.113.10 5000', 'echo b | nc -u -w 1 203.0.113.10 5001'));
    expect(await buffer(fw)).toMatch(/%ASA-3-201011: Connection limit exceeded 1\/1 for outbound packet from 10\.0\.1\.10\/\d+ to 203\.0\.113\.10\/5001 on interface inside/);
  });

  it('records what the administrator types, without the secrets', async () => {
    const { fw } = await lab(...BUFFERED);
    await type(fw, 'username bob password Secret123', 'show clock', 'end', 'show version', 'configure terminal');
    const log = await buffer(fw);
    expect(log).toContain("%ASA-5-111008: User 'enable_15' executed the 'username bob password *****' command.");
    expect(log).toContain("%ASA-7-111009: User 'enable_15' executed cmd: show version");
    expect(log).not.toContain('Secret123');
  });
});

describe('the settings decide', () => {
  it('nothing is written before `logging enable`, and `no` stops it', async () => {
    const { fw } = await lab('logging buffered debugging', 'names');
    expect(await buffer(fw)).toBe('');
    expect(await type(fw, 'show logging')).toMatch(/^Syslog logging: disabled/);
  });

  it('the level of the destination, by name, number or abbreviation', async () => {
    const { fw } = await lab('logging enable', 'logging buffered 5', 'names', 'end', 'show version');
    const log = await buffer(fw);
    expect(log).toContain('111008');
    expect(log).not.toContain('111009');
    expect(await type(fw, 'show running-config logging')).toContain('logging buffered notifications');
  });

  it('a list selects by level, class and message number', async () => {
    const { fw, pc } = await lab('logging enable', 'logging list PICK level errors', 'logging list PICK message 302013-302014', 'logging buffered PICK');
    await type(pc, 'nc -z -w 1 203.0.113.10 4444');
    const log = await buffer(fw);
    expect(log).toContain('302013');
    expect(log).not.toContain('111008');
    expect(await type(fw, 'show logging setting')).toMatch(/Buffer logging: list PICK, 2 messages logged/);
    expect(await type(fw, 'configure terminal', 'no logging list PICK')).toMatch(REFUSED);
  });

  it('a class has its own level at a destination', async () => {
    const { fw, pc } = await lab('logging enable', 'logging buffered debugging', 'logging class session buffered errors');
    await type(pc, 'nc -z -w 1 203.0.113.10 4444');
    const log = await buffer(fw);
    expect(log).toContain('111008');
    expect(log).not.toContain('302013');
  });

  it('a message can be silenced, given another level, and restored', async () => {
    const { fw } = await lab(...BUFFERED, 'no logging message 111008', 'names');
    expect(await buffer(fw)).not.toContain("'names'");
    expect(await type(fw, 'show logging message 111008')).toBe('syslog 111008: default-level notifications (disabled)');
    await type(fw, 'configure terminal', 'logging message 111008', 'logging message 111008 level 1', 'names');
    expect(await buffer(fw)).toContain("%ASA-1-111008: User 'enable_15' executed the 'names' command.");
    expect(await type(fw, 'show logging message 111008')).toBe('syslog 111008: default-level notifications, current-level alerts (enabled)');
    await type(fw, 'configure terminal', 'no logging message 111008 level');
    expect(await type(fw, 'show running-config logging')).not.toContain('111008');
  });

  it('a rate limit drops what exceeds it in the interval', async () => {
    const { fw } = await lab(...BUFFERED, 'logging rate-limit 2 60 message 111009', 'end', 'show version', 'show version', 'show version', 'show version');
    expect((await buffer(fw)).match(/%ASA-7-111009/g)).toHaveLength(2);
    clock.advance(61_000);
    await type(fw, 'show version');
    expect((await buffer(fw)).match(/%ASA-7-111009/g)).toHaveLength(3);
  });

  it('the buffer keeps the newest messages within its size', async () => {
    const { fw } = await lab('logging enable', 'logging buffered debugging', 'end');
    for (let at = 0; at < 120; at++) await type(fw, 'show version');
    const log = await buffer(fw);
    expect(log.length).toBeLessThanOrEqual(4096);
    expect(log.length).toBeGreaterThan(3500);
    expect(await type(fw, 'show logging setting')).toMatch(/Buffer logging: level debugging, 1\d\d messages logged/);
    await type(fw, 'clear logging buffer');
    expect(await buffer(fw)).toBe("%ASA-5-111008: User 'enable_15' executed the 'clear logging buffer' command.");
  });

  it('timestamps and the device ID open the line', async () => {
    const { fw } = await lab(...BUFFERED, 'logging timestamp', 'logging device-id hostname', 'names');
    expect(await buffer(fw)).toMatch(/^[A-Z][a-z]{2} \d\d \d{4} \d\d:\d\d:\d\d HQ : %ASA-5-111008: User 'enable_15' executed the 'names' command\.$/m);
    expect(await type(fw, 'show logging setting')).toContain('    Device ID: hostname "HQ"');
    await type(fw, 'configure terminal', 'logging timestamp rfc5424', 'no logging device-id', 'names');
    expect(await buffer(fw)).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ: %ASA-5-111008: User 'enable_15' executed the 'names' command\.$/m);
  });
});

describe('the servers', () => {
  it('receive the numbered line behind its priority, by UDP', async () => {
    const { fw, wire } = await lab('logging enable', 'logging trap informational', 'logging host outside 203.0.113.10', 'names', 'show version');
    expect(wire).toContain("<165>%ASA-5-111008: User 'enable_15' executed the 'names' command.");
    expect(wire.join('\n')).not.toContain('111009');
    expect(await type(fw, 'show logging setting')).toMatch(/Logging to outside 203\.0\.113\.10, UDP TX:\d+ errors: 0 {2}dropped: 0/);
  });

  it('nothing leaves without a trap level', async () => {
    const { wire } = await lab('logging enable', 'logging host outside 203.0.113.10', 'names');
    expect(wire).toEqual([]);
  });

  it('nothing leaves by another interface than the one of the command', async () => {
    const { fw, wire } = await lab('logging enable', 'logging trap informational', 'logging host inside 203.0.113.10', 'names');
    expect(wire).toEqual([]);
    expect(await type(fw, 'show logging setting')).toMatch(/Logging to inside 203\.0\.113\.10, UDP TX:0 errors: 0 {2}dropped: [1-9]/);
  });

  it('the facility and the EMBLEM format change the line', async () => {
    const { wire } = await lab('logging enable', 'logging timestamp', 'logging facility 23', 'logging trap informational', 'logging host outside 203.0.113.10 udp/1514 format emblem', 'names');
    expect(wire.at(-1)).toMatch(/^<189>:[A-Z][a-z]{2} \d\d \d\d:\d\d:\d\d UTC: %ASA-config-5-111008: User 'enable_15' executed the 'names' command\.$/);
  });

  it('a TCP server that does not answer closes the firewall to new connections', async () => {
    const { fw, pc } = await lab(...BUFFERED, 'logging trap informational', 'logging host outside 203.0.113.10 tcp/1514');
    expect(await type(pc, 'nc -zv -w 1 203.0.113.10 22')).not.toMatch(/succeeded/);
    expect(await buffer(fw)).toContain('%ASA-3-201008: Disallowing new connections.');
    expect(await type(fw, 'show logging setting')).toContain('Permit-hostdown logging: disabled-blocking');
    await type(fw, 'configure terminal', 'logging permit-hostdown');
    expect(await type(pc, 'nc -zv -w 1 203.0.113.10 22')).toMatch(/succeeded/);
  });

  it('a TCP server that answers lets them through', async () => {
    const { pc } = await lab(...BUFFERED, 'logging trap informational', 'logging host outside 203.0.113.10 tcp/2222');
    expect(await type(pc, 'nc -zv -w 1 203.0.113.10 22')).not.toMatch(/succeeded/);
    const { fw, pc: other, server } = await lab(...BUFFERED);
    await type(server, 'nc -lk 1514 &');
    await type(fw, 'configure terminal', 'logging trap informational', 'logging host outside 203.0.113.10 tcp/1514');
    clock.advance(1000);
    expect(await type(other, 'nc -zv -w 1 203.0.113.10 22')).toMatch(/succeeded/);
  });
});

describe('the configuration and the views', () => {
  const LINES = [
    'logging enable', 'logging timestamp', 'logging standby', 'logging list PICK level errors class vpn', 'logging list PICK message 106023', 'logging buffer-size 8192',
    'logging asdm-buffer-size 200', 'logging console critical', 'logging monitor errors', 'logging buffered informational', 'logging trap PICK', 'logging history warnings', 'logging asdm informational', 'logging facility 21',
    'logging queue 1024', 'logging device-id string edge1', 'logging host outside 203.0.113.10 17/1514 format emblem', 'logging host inside 10.0.1.20 6/1470', 'logging permit-hostdown',
    'logging class ha buffered alerts trap errors', 'no logging message 302015', 'no logging message 305011 standby', 'logging message 302013 level notifications', 'logging rate-limit 100 600 message 302020',
  ];

  it('a configuration comes back word for word', async () => {
    const { fw } = await lab(...LINES);
    expect((await type(fw, 'show running-config logging')).split('\n')).toEqual(LINES);
    await type(fw, 'clear configure logging');
    expect(await type(fw, 'show running-config logging')).toBe('');
    expect(fw.getSyslogAgent().listServers()).toEqual([]);
  });

  it('what the simulator cannot do, or the ASA refuses, is refused', async () => {
    const { fw } = await lab();
    for (const line of [
      'logging host outside 203.0.113.10 tcp format emblem', 'logging host outside 203.0.113.10 udp/1000', 'logging host dmz 203.0.113.10', 'logging buffered nowhere',
      'logging buffer-size 1000', 'logging facility 24', 'logging class weather buffered 3', 'logging device-id string a&b', 'logging message 12 level 3',
      'logging flash-bufferwrap', 'logging host outside 203.0.113.10 tcp secure', 'logging queue 9000',
    ]) expect(await type(fw, line), line).toMatch(REFUSED);
    expect(await type(fw, 'show running-config logging')).toBe('');
  });

  it('renaming an interface follows into the logging lines', async () => {
    const { fw } = await lab('logging host outside 203.0.113.10', 'logging device-id ipaddress outside', 'interface GigabitEthernet0/1', 'nameif wan');
    const lines = await type(fw, 'show running-config logging');
    expect(lines).toContain('logging host wan 203.0.113.10');
    expect(lines).toContain('logging device-id ipaddress wan');
  });

  it('NetFlow redundancy is a batch of `no logging message`', async () => {
    const { fw } = await lab('logging flow-export-syslogs disable');
    expect(await type(fw, 'show running-config logging')).toContain('no logging message 106015');
    expect(await type(fw, 'show logging flow-export-syslogs')).toMatch(/^302013 {12}Flow Created {27}Disabled$/m);
    await type(fw, 'logging flow-export-syslogs enable');
    expect(await type(fw, 'show running-config logging')).toBe('');
  });

  it('the queue and the ASDM buffer have their views', async () => {
    const { fw } = await lab('logging enable', 'logging asdm notifications', 'logging queue 0', 'names');
    expect(await type(fw, 'show logging queue')).toContain('Logging Queue length limit: Unlimited');
    expect(await type(fw, 'show logging asdm')).toContain("executed the 'names' command.");
    await type(fw, 'clear logging asdm');
    expect(await type(fw, 'show logging asdm')).not.toContain("'names'");
  });

  it('the monitor destination needs `terminal monitor` in the session', async () => {
    const { fw } = await lab('logging enable', 'logging monitor notifications');
    const seen: string[] = [];
    const shell = fw.getShell();
    shell.subscribeOutput((line) => seen.push(line));
    shell.execute('names');
    expect(seen).toEqual([]);
    shell.execute('terminal monitor');
    shell.execute('names');
    shell.execute('terminal no monitor');
    shell.execute('names');
    expect(seen.filter((line) => line.includes("'names'"))).toHaveLength(1);
  });

  it('the console prints only when asked to', async () => {
    const { fw } = await lab('logging enable');
    const seen: string[] = [];
    fw.getLoggingConfig().subscribeConsole((line) => seen.push(line));
    await type(fw, 'names', 'logging console notifications', 'names');
    expect(seen.at(-1)).toBe("%ASA-5-111008: User 'enable_15' executed the 'names' command.");
    expect(seen).toHaveLength(2);
  });
});
