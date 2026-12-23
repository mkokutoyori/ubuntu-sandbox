/**
 * FortiGate: NAT64 and DNS64 the FortiOS 7.6 way, with real frames: an IPv6-only host crosses the firewall to an
 * IPv4-only server.
 *
 * Authority: FortiOS 7.6.2 Administration Guide on docs.fortinet.com, "NAT46 and NAT64 policy and routing
 * configurations" (157495), "NAT64 policy and DNS64 (DNS proxy)" (443324), "Port block allocation with NAT64"
 * (907617), and the 7.6.7 CLI reference (firewall vip6, firewall ippool, system dns64).
 *
 * Measured before the fix (commit a40aa0454): the translation prefix came from `config system nat64`, a table that
 * left FortiOS after 6.0 (a 7.6.2 box answers `command parse error before 'nat64'`); `vip6` had neither
 * `embedded-ipv4-address` nor `ipv4-mappedip`, so the configuration of the guide was refused; the pool had no
 * `add-nat64-route`; `config system dns64` was stored and never read; a private IPv4 server was unreachable under
 * 64:ff9b::/96 although the guide reaches 172.16.200.55 that way; no session of the IPv4 side existed.
 *
 * The DNS64 answers (status, TTL, a name with only an AAAA) were read on a 7.6.2 box queried over UDP; the refusals of the tables are pinned
 * by the NAT64 corpus of `firewall/probe-fortios-syntax-differential.test.ts`.
 *
 * The lab gives its server the private address of the guide. 19 cases, 17 fall on a40aa0454. The two
 * that pass either way: the witness (the server answers in IPv4) and the refusals (nothing crossed at all before the fix; the cases that
 * translate bound them).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { createDevice, resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const SERVER_V4 = '172.16.200.55';
const SERVER_V6 = '64:ff9b::ac10:c837';
const HOST_V6 = '2001:db8:1::10';

type Cli = { executeCommand(c: string): Promise<string> };

async function run(device: Cli, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

const EMBEDDED_VIP = [
  'config firewall vip6', 'edit vip64', 'set extip 64:ff9b::-64:ff9b::ffff:ffff', 'set nat66 disable', 'set nat64 enable',
  'set embedded-ipv4-address enable', 'next', 'end',
];
const mappedVip = (...extra: string[]) => [
  'config firewall vip6', 'edit vip64', 'set extip 2001:db8:77::55', 'set nat66 disable', 'set nat64 enable',
  `set ipv4-mappedip ${SERVER_V4}`, ...extra, 'next', 'end',
];
const pool = (name: string, address: string, ...extra: string[]) => [
  'config firewall ippool', `edit ${name}`, `set startip ${address}`, `set endip ${address}`, 'set nat64 enable', ...extra, 'next', 'end',
];
const POOL = pool('pool64', '172.16.201.8');
const policy = (...extra: string[]) => [
  'config firewall policy', 'edit 1', 'set name nat64', 'set srcintf port1', 'set dstintf wan1', 'set action accept', 'set nat64 enable',
  'set srcaddr all', 'set dstaddr all', 'set srcaddr6 all', 'set dstaddr6 vip64', 'set schedule always', 'set service ALL',
  'set ippool enable', 'set poolname pool64', ...extra, 'next', 'end',
];
const DNS = [
  'config system dns-server', 'edit port1', 'next', 'end',
  'config system dns-database', 'edit lab', 'set domain lab.test', 'config dns-entry',
  'edit 1', 'set hostname www', `set ip ${SERVER_V4}`, 'next',
  'edit 2', 'set hostname both', `set ip ${SERVER_V4}`, 'next',
  'edit 3', 'set type AAAA', 'set hostname both', 'set ipv6 2001:db8:9::9', 'next',
  'edit 4', 'set type AAAA', 'set hostname six', 'set ipv6 2001:db8:9::9', 'next', 'end', 'next', 'end',
];
const dns64 = (...lines: string[]) => ['config system dns64', ...lines, 'end'];

async function lab(config: readonly string[]) {
  const sw6 = new GenericSwitch('switch-generic', 'sw6', 8, 0, 0);
  const sw4 = new GenericSwitch('switch-generic', 'sw4', 8, 0, 0);
  const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli & { getPort(n: string): unknown };
  const pc = new LinuxPC('linux-pc', 'V6ONLY', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV4', 0, 0);
  new Cable('1').connect(pc.getPorts()[0], sw6.getPorts()[0]);
  new Cable('2').connect(sw6.getPorts()[7], fw.getPort('port1') as never);
  new Cable('3').connect(fw.getPort('wan1') as never, sw4.getPorts()[0]);
  new Cable('4').connect(srv.getPorts()[0], sw4.getPorts()[1]);
  srv.getPorts()[0].configureIP(new IPAddress(SERVER_V4), new SubnetMask('255.255.255.0'));
  srv.setDefaultGateway(new IPAddress('172.16.200.2'));
  await srv.executeCommand('systemctl start nginx');
  await run(fw, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 10.9.9.1 255.255.255.0',
    'config ipv6', 'set ip6-address 2001:db8:1::1/64', 'end', 'next',
    'edit wan1', 'set mode static', 'set ip 172.16.200.2 255.255.255.0', 'set allowaccess ping', 'next', 'end', ...config,
  ]);
  await run(pc, [
    `sudo ip -6 addr add ${HOST_V6}/64 dev eth0`, 'sudo ip -6 route add default via 2001:db8:1::1',
    "sudo sh -c 'echo nameserver 2001:db8:1::1 > /etc/resolv.conf'",
  ]);
  return { fw, pc, srv };
}

const page = (pc: Cli, target: string) => pc.executeCommand(`curl -s -m 5 'http://${target}/'`);

describe('FortiGate NAT64 through a virtual IP', () => {
  it('witness: the server answers a request that arrives in IPv4 on its own segment', async () => {
    const { fw } = await lab([]);
    expect(await fw.executeCommand(`execute ping ${SERVER_V4}`)).toContain(`bytes from ${SERVER_V4}`);
  });

  it('embedded-ipv4-address: the page crosses toward the private server its lower 32 bits name', async () => {
    const { pc } = await lab([...EMBEDDED_VIP, ...POOL, ...policy()]);
    expect(await page(pc, `[${SERVER_V6}]`)).toMatch(/nginx/i);
  });

  it('answers a ping, and an echo larger than the link MTU fragmented in both directions', async () => {
    const { pc } = await lab([...EMBEDDED_VIP, ...POOL, ...policy()]);
    expect(await pc.executeCommand(`ping -6 -c 2 ${SERVER_V6}`)).toContain('2 received');
    expect(await pc.executeCommand(`ping -6 -c 1 -s 3000 ${SERVER_V6}`)).toContain('1 received');
  });

  it('ipv4-mappedip: the external address stands for the mapped server', async () => {
    const { pc } = await lab([...mappedVip(), ...POOL, ...policy()]);
    expect(await page(pc, '[2001:db8:77::55]')).toMatch(/nginx/i);
  });

  it('port forwarding: only the external port is served, and it reaches ipv4-mappedport', async () => {
    const { pc } = await lab([...mappedVip('set portforward enable', 'set extport 8080', 'set ipv4-mappedport 80'), ...POOL, ...policy()]);
    expect(await page(pc, '[2001:db8:77::55]:8080')).toMatch(/nginx/i);
    expect(await page(pc, '[2001:db8:77::55]')).not.toMatch(/nginx/i);
  });

  it('refuses the flow without a virtual IP, without nat64 in the policy, with a plain pool, or with a deny', async () => {
    const attempts = [
      [...POOL, ...policy()],
      [...EMBEDDED_VIP, ...POOL, ...policy('set nat64 disable')],
      [...EMBEDDED_VIP, ...POOL, ...policy(), 'config firewall ippool', 'edit pool64', 'set nat64 disable', 'next', 'end'],
      [...EMBEDDED_VIP, ...POOL, ...policy('set action deny')],
    ];
    for (const config of attempts) {
      const { pc } = await lab(config);
      expect(await page(pc, `[${SERVER_V6}]`)).not.toMatch(/nginx/i);
    }
  }, 60000);

  it('add-nat64-route: the pool is routed to naf.root, and without that route the answers are not translated', async () => {
    const routed = await lab([...EMBEDDED_VIP, ...POOL, ...policy()]);
    expect(await routed.fw.executeCommand('get router info routing-table static')).toContain('172.16.201.8/32 [1/0] is directly connected, naf.root');
    const bare = await lab([...EMBEDDED_VIP, ...pool('pool64', '172.16.201.8', 'set add-nat64-route disable'), ...policy()]);
    expect(await bare.fw.executeCommand('get router info routing-table static')).not.toContain('naf.root');
    expect(await bare.pc.executeCommand(`ping -6 -c 1 -W 1 ${SERVER_V6}`)).toContain('0 received');
  }, 30000);
});

describe('FortiGate NAT64 as a 7.6.2 box answers', () => {
  it('the external range of a virtual IP is routed to naf.root, and is not served without that route', async () => {
    const routed = await lab([...EMBEDDED_VIP, ...POOL, ...policy()]);
    expect(await routed.fw.executeCommand('get router info6 routing-table')).toMatch(/S\s+64:ff9b::\/96 \[1\/0\] via ::, naf\.root, [\d:]+, \[1024\/0\]/);
    const bare = await lab([...EMBEDDED_VIP.slice(0, -2), 'set add-nat64-route disable', 'next', 'end', ...POOL, ...policy()]);
    expect(await bare.pc.executeCommand(`ping -6 -c 1 -W 1 ${SERVER_V6}`)).toContain('0 received');
  }, 30000);

  it('refuses a pool or an external range that is not a subnet', async () => {
    const { fw } = await lab([]);
    await run(fw, ['config firewall ippool', 'edit p', 'set startip 172.16.201.1', 'set endip 172.16.201.2', 'set nat64 enable']);
    expect(await fw.executeCommand('next')).toContain('IP range must be a subnet for NAT64');
    await run(fw, ['end', 'config firewall vip6', 'edit v', 'set extip 2001:db8:200::1-2001:db8:200::ff', 'set nat66 disable', 'set nat64 enable', 'set embedded-ipv4-address enable']);
    expect(await fw.executeCommand('next')).toContain('extip range must be a subnet in order to add NAT64 route');
  });

  it('subnet-broadcast-in-ippool disable keeps the two ends of the subnet out of the pool', async () => {
    const range = (...extra: string[]) => ['config firewall ippool', 'edit pool64', 'set type port-block-allocation', 'set startip 172.16.201.8', 'set endip 172.16.201.11', 'set nat64 enable', ...extra, 'next', 'end'];
    for (const [extra, address] of [[[], '172.16.201.8'], [['set subnet-broadcast-in-ippool disable'], '172.16.201.9']] as const) {
      const { fw, pc } = await lab([...EMBEDDED_VIP, ...range(...extra), ...policy()]);
      expect(await pc.executeCommand(`ping -6 -c 1 ${SERVER_V6}`)).toContain('1 received');
      expect(await fw.executeCommand('diagnose firewall ippool list nat-ip')).toBe(`NAT-IP ${address}, pba=1, use=3`);
    }
  }, 30000);
});

describe('FortiGate NAT64 sessions', () => {
  it('one session per family, each naming the other as its peer', async () => {
    const { fw, pc } = await lab([...EMBEDDED_VIP, ...POOL, ...policy()]);
    await pc.executeCommand(`ping -6 -c 1 ${SERVER_V6}`);
    const v6 = await fw.executeCommand('diagnose sys session6 list');
    const v4 = await fw.executeCommand('diagnose sys session list');
    expect(v6).toMatch(new RegExp(`hook=pre dir=org act=noop ${HOST_V6}:\\d+->${SERVER_V6}:128\\(:::0\\)`));
    expect(v6).toMatch(new RegExp(`peer=172\\.16\\.201\\.8:\\d+->${SERVER_V4}:8 naf=1`));
    expect(v4).toMatch(new RegExp(`hook=pre dir=org act=noop 172\\.16\\.201\\.8:\\d+->${SERVER_V4}:8\\(0\\.0\\.0\\.0:0\\)`));
    expect(v4).toMatch(new RegExp(`peer=${SERVER_V6}:\\d+->${HOST_V6}:129 naf=2`));
  });

  it('clearing one leg takes the other with it and gives the port back', async () => {
    const { fw, pc } = await lab([...EMBEDDED_VIP, ...pool('pool64', '172.16.201.8', 'set type port-block-allocation'), ...policy()]);
    await pc.executeCommand(`ping -6 -c 1 ${SERVER_V6}`);
    expect(await fw.executeCommand('diagnose firewall ippool list pba')).toBe(`user ${HOST_V6}, 172.16.201.8, 5117-5244, idx=0, use=3`);
    await fw.executeCommand('diagnose sys session6 clear');
    expect(await fw.executeCommand('diagnose sys session list')).toContain('total session 0');
    expect(await fw.executeCommand('diagnose firewall ippool list pba')).toContain('use=2');
  });

  it('a full port block hands the next flow to the second pool of the policy', async () => {
    const block = ['set type port-block-allocation', 'set block-size 64', 'set num-blocks-per-user 1'];
    const { fw, pc } = await lab([...EMBEDDED_VIP, ...pool('pool64', '172.16.201.8', ...block), ...pool('second', '172.16.201.9', ...block),
      ...policy('set poolname pool64 second')]);
    for (let echo = 0; echo < 66; echo++) await pc.executeCommand(`ping -6 -c 1 ${SERVER_V6}`);
    expect((await fw.executeCommand('diagnose firewall ippool list pba')).split('\n')).toEqual([
      `user ${HOST_V6}, 172.16.201.8, 5117-5180, idx=0, use=66`, `user ${HOST_V6}, 172.16.201.9, 5117-5180, idx=0, use=4`,
    ]);
  }, 60000);
});

describe('FortiGate DNS64', () => {
  it('synthesises an AAAA from the A of a name, and the page is fetched by that name', async () => {
    const { pc } = await lab([...EMBEDDED_VIP, ...POOL, ...policy(), ...DNS, ...dns64('set status enable')]);
    expect(await pc.executeCommand('dig www.lab.test AAAA +short')).toBe(SERVER_V6);
    expect(await page(pc, 'www.lab.test')).toMatch(/nginx/i);
  });

  it('synthesises nothing while the status is disabled', async () => {
    const { pc } = await lab([...DNS, ...dns64('set dns64-prefix 2001:db8:64::/96')]);
    expect(await pc.executeCommand('dig www.lab.test A +short')).toBe(SERVER_V4);
    expect(await pc.executeCommand('dig www.lab.test AAAA +short')).toBe('');
  });

  it('always-synthesize-aaaa-record decides whether a native AAAA wins', async () => {
    const always = await lab([...DNS, ...dns64('set status enable')]);
    expect(await always.pc.executeCommand('dig both.lab.test AAAA +short')).toBe(SERVER_V6);
    const native = await lab([...DNS, ...dns64('set status enable', 'set always-synthesize-aaaa-record disable')]);
    expect(await native.pc.executeCommand('dig both.lab.test AAAA +short')).toBe('2001:db8:9::9');
    expect(await native.pc.executeCommand('dig www.lab.test AAAA +short')).toBe(SERVER_V6);
  });

  it('answers the box gave: the TTL of the A is kept, and a name with only an AAAA does not exist while synthesis is forced', async () => {
    const { fw, pc } = await lab([...DNS, ...dns64('set status enable')]);
    expect(await pc.executeCommand('dig both.lab.test AAAA +noall +answer')).toMatch(/\s86400\s+IN\s+AAAA\s+64:ff9b::ac10:c837/);
    expect(await pc.executeCommand('dig six.lab.test AAAA')).toMatch(/status: NXDOMAIN[^]*ANSWER: 0, AUTHORITY: 0/);
    await run(fw, dns64('set always-synthesize-aaaa-record disable'));
    expect(await pc.executeCommand('dig six.lab.test AAAA +short')).toBe('2001:db8:9::9');
  });

  it('uses the prefix of dns64-prefix, its host bits ignored as the box takes them', async () => {
    const { pc } = await lab([...DNS, ...dns64('set status enable', 'set dns64-prefix 2001:db8:64::1/96')]);
    expect(await pc.executeCommand('dig www.lab.test AAAA +short')).toBe('2001:db8:64::ac10:c837');
  });
});

describe('config system nat64', () => {
  it('no longer exists, as on a 7.6.2 box', async () => {
    const { fw } = await lab([]);
    expect(await fw.executeCommand('config system nat64')).toContain("command parse error before 'nat64'");
  });
});
