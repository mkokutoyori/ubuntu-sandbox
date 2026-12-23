/**
 * Measured on the reference box (FortiOS 7.6.2 build3462, corpora of `probe-fortios-syntax-differential` and separate questions typed on it):
 * a nested `abort` leaves one level only; `edit 0` takes the number of entries plus one; a secret is a ciphertext of constant length in `show`
 * and `*` in `get`; `grep -f` prints the whole block with a mark; a RIP key without its two lifetimes is discarded with -56; `session-ttl`
 * refuses a second entry for the same protocol; a VIP prints its fields per type and a load balancer without `server-type` is discarded; the
 * SSL-VPN portal leaves the factory on port 443; the DLP file patterns, the two EMS addresses and `peertype any` exist from the factory;
 * a tunnel creates its entry in `system interface` (`type tunnel`) and removes it; a one-time schedule without `start` is accepted; the syslog `interface` opens with `interface-select-method specify`.
 * The layout of `get router info rip database` comes from docs.fortinet.com (basic RIP example).
 * Discrimination: 20 of the 23 cases fall on the commit before. The three that pass either way are WITNESSES: a key within its lifetime lets RIP
 * learn the route, an unlimited policy passes the traffic its EMS twin stops, and a schedule with both bounds is active between them.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { setHintsEnabled } from '@/network/devices/firewall/vendors/fortios/FortiMessages';
import { makeOnetimeSchedule, scheduleActiveAt } from '@/network/devices/firewall/model/ScheduleObject';
import { TimeZone } from '@/network/core/time/TimeZone';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';

beforeEach(() => { setHintsEnabled(false); });

const firewall = (name = 'FGT', x = 0): FortiGate => new FortiGate('firewall-fortinet', name, x, 0);

async function answers(fw: FortiGate, ...lines: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const line of lines) out.push((await fw.executeCommand(line)).trim());
  return out;
}

const last = async (fw: FortiGate, ...lines: string[]): Promise<string> => (await answers(fw, ...lines)).at(-1)!;

const ALWAYS = '00:00:00 1 1 2000 infinite';
const EXPIRED = '00:00:00 1 1 2000 00:00:00 1 1 2001';

async function ripPair(accept: string): Promise<{ routes: string; database: string }> {
  const a = firewall('A');
  const b = firewall('B', 200);
  new Cable('ab').connect(a.getPort('port2')!, b.getPort('port2')!);
  const chain = (lifetime: string): string[] => ['config router key-chain', 'edit "kc"', 'config key', 'edit 1', 'set key-string "aaa"',
    `set accept-lifetime ${lifetime}`, `set send-lifetime ${ALWAYS}`, 'next', 'end', 'next', 'end'];
  const rip = (networks: string[]): string[] => ['config router rip', 'set version 2', 'config network',
    ...networks.flatMap((network, index) => [`edit ${index + 1}`, `set prefix ${network}`, 'next']), 'end',
    'config interface', 'edit port2', 'set auth-mode md5', 'set auth-keychain "kc"', 'next', 'end', 'end'];
  await answers(a, ...chain(ALWAYS), 'config system interface', 'edit port1', 'set ip 172.16.0.1 255.255.0.0', 'next',
    'edit port2', 'set ip 10.9.0.1 255.255.255.0', 'next', 'end', ...rip(['10.9.0.0 255.255.255.0', '172.16.0.0 255.255.0.0']));
  await answers(b, ...chain(accept), 'config system interface', 'edit port2', 'set ip 10.9.0.2 255.255.255.0', 'next', 'end', ...rip(['10.9.0.0 255.255.255.0']));
  return { routes: await b.executeCommand('get router info routing-table all'), database: await b.executeCommand('get router info rip database') };
}

async function pingThrough(source: string): Promise<string> {
  const fw = firewall();
  const client = new LinuxPC('linux-pc', 'CLIENT', 0, 0);
  const server = new LinuxPC('linux-pc', 'SERVER', 400, 0);
  new Cable('c').connect(client.getPort('eth0')!, fw.getPort('port2')!);
  new Cable('s').connect(server.getPort('eth0')!, fw.getPort('port3')!);
  await answers(fw, 'config system interface', 'edit port2', 'set ip 10.1.0.1 255.255.255.0', 'next', 'edit port3', 'set ip 10.2.0.1 255.255.255.0', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf port2', 'set dstintf port3', `set srcaddr "${source}"`, 'set dstaddr all', 'set action accept',
    'set schedule always', 'set service ALL', 'next', 'end');
  await client.executeCommand('sudo ip addr add 10.1.0.10/24 dev eth0');
  await client.executeCommand('sudo ip route add default via 10.1.0.1');
  await server.executeCommand('sudo ip addr add 10.2.0.10/24 dev eth0');
  await server.executeCommand('sudo ip route add default via 10.2.0.1');
  return client.executeCommand('ping -c 1 -W 1 10.2.0.10');
}

describe('the configuration shell', () => {
  it('a nested abort leaves one level only', async () => {
    const reply = await last(firewall(), 'config firewall address', 'edit "a1"', 'config tagging', 'edit "t1"', 'abort', 'get');
    expect(reply).toContain('name                : a1');
  });

  it('edit 0 takes the number of entries plus one', async () => {
    const reply = await last(firewall(), 'config system session-ttl', 'config port', 'edit 80', 'set protocol 6', 'set start-port 80', 'set end-port 80',
      'set timeout 300', 'next', 'edit 0', 'show');
    expect(reply).toContain('edit 2');
  });

  it('session-ttl refuses a second entry for the same protocol', async () => {
    const entry = ['edit 0', 'set protocol 6', 'set start-port 80', 'set end-port 80', 'set timeout 300', 'next'];
    const reply = await last(firewall(), 'config system session-ttl', 'config port', ...entry, ...entry);
    expect(reply).toContain('protocol 6 in table entry 2 has been configured in entry 1');
    expect(reply).toContain('object check operator error, -5, discard the setting');
  });

  it('a secret is a ciphertext of constant length in show and a star in get', async () => {
    const lengths: number[] = [];
    for (const secret of ['abcdefgh', 'a much longer passphrase']) {
      const fw = firewall();
      const shown = await last(fw, 'config user local', 'edit "u1"', 'set type password', `set passwd "${secret}"`, 'show');
      lengths.push(/ENC (\S+)/.exec(shown)![1].length);
      expect(await fw.executeCommand('get')).toContain('passwd              : *');
    }
    expect(lengths[0]).toBe(lengths[1]);
  });

  it('grep -f prints the block of the matching line with a mark', async () => {
    const reply = await last(firewall(), 'show system interface | grep -f "edit \\"port3\\""');
    expect(reply).toContain('config system interface');
    expect(reply).toMatch(/edit "port3" <---/);
    expect(reply).not.toContain('edit "port4"');
  });

  it('the syslog interface opens with interface-select-method specify', async () => {
    const out = await answers(firewall(), 'config log syslogd setting', 'set status enable', 'set interface port1', 'set interface-select-method specify', 'set interface port1');
    expect(out[2]).toContain("command parse error before 'interface'");
    expect(out[4]).toBe('');
  });
});

describe('RIP key chains', () => {
  it('a key without its lifetimes is discarded', async () => {
    const reply = await last(firewall(), 'config router key-chain', 'edit "kc"', 'config key', 'edit 1', 'set key-string "aaa"', 'next');
    expect(reply).toContain('accept-lifetime must be set');
    expect(reply).toContain('object set operator error, -56 discard the setting');
  });

  it('WITNESS: a key within its lifetime lets RIP learn the route', async () => {
    expect((await ripPair(ALWAYS)).routes).toContain('172.16.0.0');
  });

  it('an expired accept lifetime refuses the update', async () => {
    expect((await ripPair(EXPIRED)).routes).not.toContain('172.16.0.0');
  });

  it('get router info rip database lists the learned network and its neighbour', async () => {
    const { database } = await ripPair(ALWAYS);
    expect(database).toContain('Codes: R - RIP, Rc - RIP connected, Rs - RIP static, K - Kernel,');
    expect(database).toMatch(/^R +172\.16\.0\.0\/16 +10\.9\.0\.1 +2 10\.9\.0\.1 +port2/m);
  });
});

describe('virtual IPs', () => {
  it('a static VIP prints its QUIC block and neither a status nor real servers', async () => {
    const reply = await last(firewall(), 'config firewall vip', 'edit "v1"', 'get');
    expect(reply).toContain('quic:');
    expect(reply).toContain('nat44               : enable');
    expect(reply).not.toContain('realservers:');
    expect(reply).not.toContain('status ');
  });

  it('a load balancer without a server-type is discarded', async () => {
    const reply = await last(firewall(), 'config firewall vip', 'edit "v1"', 'set type server-load-balance', 'set extip 192.0.2.1', 'set extintf port1', 'next');
    expect(reply).toContain("Attribute 'server-type' MUST be set.");
  });

  it('server-type http brings extport 80', async () => {
    const reply = await last(firewall(), 'config firewall vip', 'edit "v1"', 'set type server-load-balance', 'set server-type http', 'get');
    expect(reply).toContain('extport             : 80');
  });
});

describe('factory settings', () => {
  it('the SSL-VPN portal is on port 443, the DLP patterns exist and can be deleted, a phase 1 shows peertype any', async () => {
    const fw = firewall();
    expect(await last(fw, 'show vpn ssl settings')).toContain('set port 443');
    expect(await last(fw, 'show dlp filepattern')).toContain('set name "all_executables"');
    expect(await last(fw, 'config dlp filepattern', 'delete 1')).toBe('');
    await fw.executeCommand('end');
    expect(await last(fw, 'config vpn ipsec phase1', 'edit "p1"', 'show')).toContain('set peertype any');
  });

  it('WITNESS: a policy with an unrestricted source passes the ping', async () => {
    expect(await pingThrough('all')).toContain('1 received');
  });

  it('a policy whose source is an EMS address nobody filled matches nothing', async () => {
    expect(await last(firewall(), 'show firewall address EMS_ALL_UNKNOWN_CLIENTS')).toContain('set sub-type ems-tag');
    expect(await pingThrough('EMS_ALL_UNKNOWN_CLIENTS')).toContain('0 received');
  });
});

describe('interfaces a tunnel creates', () => {
  it('a phase 1 appears in system interface with their parent, and leave with the tunnel', async () => {
    const fw = firewall();
    await answers(fw, 'config vpn ipsec phase1-interface', 'edit "VPN-A"', 'set interface "wan1"', 'set remote-gw 203.0.113.9', 'set psksecret abcdefgh', 'next', 'end');
    const shown = await last(fw, 'show system interface VPN-A');
    expect(shown).toMatch(/edit "VPN-A"\n +set vdom "root"\n +set type tunnel\n +set snmp-index \d+\n +set interface "wan1"\n +next/);
    await answers(fw, 'config vpn ipsec phase1-interface', 'delete "VPN-A"', 'end');
    expect(await last(fw, 'show system interface VPN-A')).toContain('entry is not found in table');
  });

  it('a saved configuration with a tunnel address reopens without a refused line', async () => {
    const fw = firewall();
    await answers(fw, 'config vpn ipsec phase1-interface', 'edit "VPN-A"', 'set interface "wan1"', 'set remote-gw 203.0.113.9', 'set psksecret abcdefgh', 'next', 'end',
      'config system interface', 'edit "VPN-A"', 'set ip 10.0.0.1 255.255.255.255', 'set remote-ip 10.0.0.2 255.255.255.255', 'next', 'end');
    const back = firewall('BACK', 200);
    expect(await back.replayConfig(fw.getRunningConfig())).toEqual([]);
    expect(await back.executeCommand('show system interface VPN-A')).toContain('set ip 10.0.0.1 255.255.255.255');
  });

  it('a configuration saved before the tunnel entry existed still reopens', async () => {
    const back = firewall();
    expect(await back.replayConfig(['config system interface', 'edit "VPN-A"', 'set vdom "root"', 'set ip 10.0.0.1 255.255.255.255', 'next', 'end',
      'config vpn ipsec phase1-interface', 'edit "VPN-A"', 'set interface "wan1"', 'set remote-gw 203.0.113.9', 'set psksecret abcdefgh', 'next', 'end'].join('\n'))).toEqual([]);
    expect(await back.executeCommand('show system interface VPN-A')).toContain('set type tunnel');
  });
});

describe('one-time schedules', () => {
  const zone = TimeZone.UTC;
  const noon = Date.UTC(2030, 0, 1, 12);

  it('WITNESS: a schedule with both bounds is active between them', () => {
    expect(scheduleActiveAt(makeOnetimeSchedule('s', '10:00 2030/01/01', '14:00 2030/01/01')!, noon, zone)).toBe(true);
  });

  it('a schedule without a start is accepted and never active', async () => {
    expect(await last(firewall(), 'config firewall schedule onetime', 'edit "s"', 'set end 14:00 2030/01/01', 'next')).toBe('');
    expect(scheduleActiveAt(makeOnetimeSchedule('s', '', '14:00 2030/01/01')!, noon, zone)).toBe(false);
  });
});

describe('diagnose views', () => {
  it('the SD-WAN neighbour status answers', async () => {
    expect(await last(firewall(), 'diagnose sys sdwan neighbor')).toContain('SD-WAN neighbor status: hold-down(disable), hold-down-time(0), hold_boot_time(0)');
  });

  it('link-monitor interface counts the sessions of the port', async () => {
    expect(await last(firewall(), 'diagnose sys link-monitor interface port1')).toMatch(/^Interface\(port1\): state\(up, since .*session count\(IPv4:0, IPv6:0\)/);
  });
});
