/*
 * Administration utilities of the ASA: login history, quota of administrative sessions, levels of SSH ciphers, TCP resets for the
 * denied connections. Authority: ASA command reference (aaa authentication login-history, show aaa login-history, quota
 * management-session, show quota management-session, ssh cipher encryption|integrity, service resetinbound|resetoutbound).
 * Before the change the commands were refused and a denied connection was always silent: every case falls but the witness (the login).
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

const ADMIN = ['ssh 10.1.0.0 255.255.255.0 inside', 'username dora password Remote2026! privilege 7', 'aaa authentication ssh console LOCAL', 'crypto key generate rsa modulus 2048'];
const ssh = (pc: LinuxPC, password = 'Remote2026!', options = ''): Promise<string> => meanwhile(pc.executeCommand(`ssh ${options} dora@10.1.0.1 "show curpriv"`, `${password}\n`));
const refusal = async (pc: LinuxPC, target: string, port: number): Promise<string> => meanwhile(pc.executeCommand(`nc -z -v -w 2 ${target} ${port}`));

describe('administrators', () => {
  it('witness: an administrator logs in', async () => {
    expect(await ssh((await lab(...ADMIN)).pc)).toContain('Username : dora');
  });

  it('keeps the history of the logins', async () => {
    const { fw, pc } = await lab(...ADMIN, 'aaa authentication login-history duration 1');
    await ssh(pc, 'nope');
    await ssh(pc);
    const shown = (await type(fw, 'show aaa login-history dora')).split('\n').map((line) => line.replace(/ {2,}/g, ' | '));
    expect(shown[0]).toBe('Login history for user: | dora');
    expect(shown[1]).toBe('Logins in last | 1 days: | 1');
    expect(shown[2]).toMatch(/^Last successful login: \| \d\d:\d\d:\d\d UTC \w{3} \d+ \d{4} from 10\.1\.0\.10$/);
    expect(shown[3]).toBe('Failures since last login: | 0');
    expect(shown[4]).toMatch(/^Last failed login: \| .* from 10\.1\.0\.10$/);
    expect(shown[5]).toBe('Privilege level: | 7');
    await type(fw, 'username dora password Remote2026! privilege 9');
    await ssh(pc);
    expect(await type(fw, 'show aaa login-history')).toContain('Privilege level changed from 7 to 9 at:');
    clock.advance(86_460_000);
    expect(await type(fw, 'show aaa login-history')).toBe('');
    await type(fw, 'no aaa authentication login-history');
    await ssh(pc);
    expect(await type(fw, 'show aaa login-history')).toBe('');
    expect(await type(fw, 'show running-config aaa')).toContain('no aaa authentication login-history');
  });

  it('limits the sessions, and lists them', async () => {
    const { fw } = await lab(...ADMIN, 'quota management-session ssh 1');
    fw.getAdminSessions().open({ username: 'cisco', type: 'CLI', transport: 'ssh' });
    expect(await type(fw, 'show quota management-session')).toMatch(/^#Sessions +ConnectionType +Username\n1 +SSH +cisco$/);
    expect(await type(fw, 'show running-config quota')).toBe('quota management-session ssh 1');
    for (const line of ['quota management-session 16', 'quota management-session ssh 6', 'quota management-session user 0']) expect(await type(fw, line), line).toMatch(REFUSED);
  });

  it('refuses a login over the quota, and accepts it again without it', async () => {
    const { fw, pc } = await lab(...ADMIN, 'quota management-session ssh 1');
    fw.getAdminSessions().open({ username: 'cisco', type: 'CLI', transport: 'ssh' });
    expect(await ssh(pc)).not.toContain('Username : dora');
    await type(fw, 'no quota management-session ssh 1');
    expect(await ssh(pc)).toContain('Username : dora');
  });

  it('offers the ciphers of the level', async () => {
    const { fw, pc } = await lab(...ADMIN, 'ssh cipher encryption high', 'ssh cipher integrity fips');
    expect(await ssh(pc, undefined, '-o Ciphers=aes128-ctr')).toMatch(/no matching cipher found/);
    expect(await ssh(pc, undefined, '-o Ciphers=aes256-ctr')).toContain('Username : dora');
    expect(await type(fw, 'show running-config ssh')).toMatch(/ssh cipher encryption high\nssh cipher integrity fips/);
    await type(fw, 'no ssh cipher encryption');
    expect(await ssh(pc, undefined, '-o Ciphers=aes128-ctr')).toContain('Username : dora');
    expect(await type(fw, 'ssh cipher encryption strong')).toMatch(REFUSED);
  });
});

describe('resets of the denied connections', () => {
  const DENY = ['access-list IN extended deny tcp any4 any4 eq 81', 'access-list IN extended permit ip any4 any4', 'access-group IN in interface inside'];

  it('answers the inside by default, and stays silent when told so', async () => {
    const { fw, pc } = await lab(...DENY);
    expect(await refusal(pc, '10.2.0.10', 81)).toContain('refused');
    await type(fw, 'no service resetoutbound');
    expect(await refusal(pc, '10.2.0.10', 81)).toContain('timed out');
    await type(fw, 'service resetoutbound interface inside');
    expect(await refusal(pc, '10.2.0.10', 81)).toContain('refused');
    expect((await type(fw, 'show running-config service')).split('\n')).toEqual(['no service resetoutbound', 'service resetoutbound interface inside']);
    await type(fw, 'clear configure service');
    expect(await type(fw, 'show running-config service')).toBe('');
    expect(await refusal(pc, '10.2.0.10', 81)).toContain('refused');
  });

  it('is silent for the outside until service resetinbound', async () => {
    const { fw, server } = await lab();
    expect(await refusal(server, '10.1.0.10', 81)).toContain('timed out');
    await type(fw, 'service resetinbound');
    expect(await refusal(server, '10.1.0.10', 81)).toContain('refused');
    await type(fw, 'no service resetinbound interface outside');
    expect(await refusal(server, '10.1.0.10', 81)).toContain('timed out');
    expect(await type(fw, 'service resetinbound interface dmz')).toMatch(REFUSED);
  });
});
