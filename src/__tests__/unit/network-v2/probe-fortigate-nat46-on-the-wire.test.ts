/**
 * FortiGate: NAT46 the FortiOS 7.6 way, with real frames: an IPv4-only host crosses the firewall to an IPv6-only
 * server.
 *
 * Authority: answers typed on a FortiOS 7.6.2 build3462 image (the NAT46 and policy `get` corpora of
 * `firewall/probe-fortios-syntax-differential.test.ts`), its `diagnose debug flow` (`find DNAT46`, then the route to naf.root, which decides
 * whether the packet crosses) and the 7.6 Administration Guide (429055, 157495). The box carries no licence and drops the packet once it
 * reaches naf.root, so the two session lists follow the ones measured for NAT64, families swapped. RFC 7915 for the translation itself.
 *
 * Measured before the fix (commit 2e0dc1358): `set nat46 enable` was refused on a virtual IP and on a policy, and a policy facing a virtual IP
 * with central NAT on had to name it, which the box forbids.
 *
 * 16 cases, 12 fall on 2e0dc1358. The four that pass either way: the witness (the server answers in IPv6), the two refusals (nothing crossed at
 * all before the fix; the cases that translate bound them) and the deletion of the routes, which did not exist.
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

const SERVER_V6 = '2000:172:16:200::55';
const EXTERNAL = '10.1.100.55';
const HOST_V4 = '10.1.100.11';
const POOL_V6 = '2000:172:16:201::1';

type Cli = { executeCommand(c: string): Promise<string> };

async function run(device: Cli, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

const vip = (...extra: string[]) => [
  'config firewall vip', 'edit vip46', `set extip ${EXTERNAL}`, 'set extintf port1', 'set nat44 disable', 'set nat46 enable',
  `set ipv6-mappedip ${SERVER_V6}`, ...extra, 'next', 'end',
];
const pool = (name = 'pool46', first = POOL_V6, last = first, ...extra: string[]) => [
  'config firewall ippool6', `edit ${name}`, `set startip ${first}`, `set endip ${last}`, 'set nat46 enable', ...extra, 'next', 'end',
];
const policy = (...extra: string[]) => [
  'config firewall policy', 'edit 1', 'set name nat46', 'set srcintf port1', 'set dstintf wan1', 'set action accept', 'set nat46 enable',
  'set srcaddr all', 'set dstaddr vip46', 'set srcaddr6 all', 'set dstaddr6 all', 'set schedule always', 'set service ALL',
  'set ippool enable', 'set poolname6 pool46', ...extra, 'next', 'end',
];

async function lab(config: readonly string[]) {
  const sw4 = new GenericSwitch('switch-generic', 'sw4', 8, 0, 0);
  const sw6 = new GenericSwitch('switch-generic', 'sw6', 8, 0, 0);
  const fw = createDevice('firewall-fortinet', 0, 0) as unknown as Cli & { getPort(n: string): never };
  const pc = new LinuxPC('linux-pc', 'V4ONLY', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV6', 0, 0);
  new Cable('1').connect(pc.getPorts()[0], sw4.getPorts()[0]);
  new Cable('2').connect(sw4.getPorts()[7], fw.getPort('port1'));
  new Cable('3').connect(fw.getPort('wan1'), sw6.getPorts()[0]);
  new Cable('4').connect(srv.getPorts()[0], sw6.getPorts()[1]);
  pc.getPorts()[0].configureIP(new IPAddress(HOST_V4), new SubnetMask('255.255.255.0'));
  pc.setDefaultGateway(new IPAddress('10.1.100.1'));
  await run(srv, [
    'systemctl start nginx', `sudo ip -6 addr add ${SERVER_V6}/64 dev eth0`, 'sudo ip -6 route add default via 2000:172:16:200::1',
  ]);
  await run(fw, [
    'config system interface', 'edit port1', 'set mode static', 'set ip 10.1.100.1 255.255.255.0', 'set allowaccess ping', 'next',
    'edit wan1', 'set mode static', 'config ipv6', 'set ip6-address 2000:172:16:200::1/64', 'end', 'next', 'end', ...config,
  ]);
  return { fw, pc, srv, sw4 };
}

const page = (pc: Cli, target: string) => pc.executeCommand(`curl -s -m 5 'http://${target}/'`);

describe('FortiGate NAT46 through a virtual IP', () => {
  it('witness: the server answers in IPv6 on its own segment', async () => {
    const { fw } = await lab([]);
    expect(await fw.executeCommand(`execute ping6 ${SERVER_V6}`)).toContain(SERVER_V6);
  });

  it('fetches the page of the IPv6 server at its IPv4 address', async () => {
    const { pc } = await lab([...vip(), ...pool(), ...policy()]);
    expect(await page(pc, EXTERNAL)).toMatch(/nginx/i);
  });

  it('answers a ping, and an echo larger than the link MTU', async () => {
    const { pc } = await lab([...vip(), ...pool(), ...policy()]);
    expect(await pc.executeCommand(`ping -c 2 ${EXTERNAL}`)).toContain('2 received');
    expect(await pc.executeCommand(`ping -c 1 -s 3000 ${EXTERNAL}`)).toContain('1 received');
  });

  it('tells the client the IPv6 path leaves 1480 bytes to an IPv4 datagram that may not be fragmented', async () => {
    const { pc } = await lab([...vip(), ...pool(), ...policy()]);
    expect(await pc.executeCommand(`ping -M do -c 1 -s 1452 ${EXTERNAL}`)).toContain('1 received');
    expect(await pc.executeCommand(`ping -M do -c 1 -s 1472 ${EXTERNAL}`)).toMatch(/mtu ?= ?1480/);
  });

  it('port forwarding: only the external port is served, and it reaches ipv6-mappedport', async () => {
    const { pc } = await lab([...vip('set portforward enable', 'set extport 8080', 'set ipv6-mappedport 80'), ...pool(), ...policy()]);
    expect(await page(pc, `${EXTERNAL}:8080`)).toMatch(/nginx/i);
    expect(await page(pc, EXTERNAL)).not.toMatch(/nginx/i);
  });

  it('src-filter and extintf decide who the virtual IP serves', async () => {
    for (const [filter, served] of [['10.1.100.0/24', true], ['10.1.100.10-10.1.100.12', true], ['10.9.9.0/24', false]] as const) {
      const { pc } = await lab([...vip(`set src-filter ${filter}`), ...pool(), ...policy()]);
      expect(await pc.executeCommand(`ping -c 1 -W 1 ${EXTERNAL}`)).toContain(served ? '1 received' : '0 received');
    }
    const elsewhere = await lab([...vip('set extintf wan1'), ...pool(), ...policy()]);
    expect(await elsewhere.pc.executeCommand(`ping -c 1 -W 1 ${EXTERNAL}`)).toContain('0 received');
  }, 30000);

  it('keeps nat44 on: the address translated first is the one that crosses to IPv6', async () => {
    const { fw, pc } = await lab([
      'config firewall vip', 'edit vip46', `set extip ${EXTERNAL}`, 'set extintf port1', 'set nat46 enable', 'set mappedip 192.168.46.77',
      `set ipv6-mappedip ${SERVER_V6}`, 'next', 'end', ...pool(), ...policy(),
    ]);
    expect(await fw.executeCommand('get router info routing-table static')).toContain('192.168.46.77/32 [1/0] is directly connected, naf.root');
    expect(await page(pc, EXTERNAL)).toMatch(/nginx/i);
    expect(await pc.executeCommand(`ping -c 1 ${EXTERNAL}`)).toContain('1 received');
  });

  it('refuses the flow with a deny, a closed service, or no virtual IP', async () => {
    const attempts = [
      [...vip(), ...pool(), ...policy('set action deny')],
      [...vip(), ...pool(), ...policy('set service DNS')],
      [...pool(), ...policy()],
    ];
    for (const config of attempts) {
      const { pc } = await lab(config);
      expect(await page(pc, EXTERNAL)).not.toMatch(/nginx/i);
    }
  }, 30000);

  it('a policy without nat46 does not carry the flow', async () => {
    const plain = ['config firewall policy', 'edit 1', 'set name plain', 'set srcintf port1', 'set dstintf wan1', 'set action accept',
      'set srcaddr all', 'set dstaddr vip46', 'set schedule always', 'set service ALL', 'next', 'end'];
    const { pc } = await lab([...vip(), ...pool(), ...plain]);
    expect(await page(pc, EXTERNAL)).not.toMatch(/nginx/i);
  });
});

describe('FortiGate NAT46 routes to naf.root', () => {
  it('the external address and the pool are routed there, and nothing crosses without them', async () => {
    const { fw } = await lab([...vip(), ...pool('pool46', '2000:172:16:201::', '2000:172:16:201::7'), ...policy()]);
    expect(await fw.executeCommand('get router info routing-table static')).toContain(`${EXTERNAL}/32 [1/0] is directly connected, naf.root`);
    expect(await fw.executeCommand('get router info6 routing-table')).toMatch(/S\s+2000:172:16:201::\/125 \[1\/0\] via ::, naf\.root, [\d:]+, \[1024\/0\]/);
    const unroutedVip = await lab([...vip('set add-nat46-route disable'), ...pool(), ...policy()]);
    expect(await unroutedVip.pc.executeCommand(`ping -c 1 -W 1 ${EXTERNAL}`)).toContain('0 received');
    const unroutedPool = await lab([...vip(), ...pool('pool46', POOL_V6, POOL_V6, 'set add-nat46-route disable'), ...policy()]);
    expect(await unroutedPool.pc.executeCommand(`ping -c 1 -W 1 ${EXTERNAL}`)).toContain('0 received');
  }, 30000);

  it('deleting the virtual IP or the pool takes its route away', async () => {
    const { fw } = await lab([...vip(), ...pool()]);
    await run(fw, ['config firewall vip', 'delete vip46', 'end', 'config firewall ippool6', 'delete pool46', 'end']);
    expect(await fw.executeCommand('get router info routing-table static')).not.toContain('naf.root');
    expect(await fw.executeCommand('get router info6 routing-table')).not.toContain('naf.root');
  });
});

describe('FortiGate NAT46 sessions', () => {
  it('one session per family, each naming the other as its peer', async () => {
    const { fw, pc } = await lab([...vip(), ...pool(), ...policy()]);
    await pc.executeCommand(`ping -c 1 ${EXTERNAL}`);
    const v4 = await fw.executeCommand('diagnose sys session list');
    const v6 = await fw.executeCommand('diagnose sys session6 list');
    expect(v4).toMatch(new RegExp(`hook=pre dir=org act=noop ${HOST_V4}:\\d+->${EXTERNAL}:8\\(0\\.0\\.0\\.0:0\\)`));
    expect(v4).toMatch(new RegExp(`peer=${POOL_V6}:\\d+->${SERVER_V6}:128 naf=1`));
    expect(v6).toMatch(new RegExp(`hook=pre dir=org act=noop ${POOL_V6}:\\d+->${SERVER_V6}:128\\(:::0\\)`));
    expect(v6).toMatch(new RegExp(`peer=${EXTERNAL}:\\d+->${HOST_V4}:0 naf=2`));
  });

  it('debug flow names the IPv6 server and the route to naf.root', async () => {
    const { fw, pc } = await lab([...vip('set portforward enable', 'set extport 8080', 'set ipv6-mappedport 80'), ...pool(), ...policy()]);
    await run(fw, ['diagnose debug flow filter port 8080', 'diagnose debug flow trace start 1', 'diagnose debug enable']);
    await page(pc, `${EXTERNAL}:8080`);
    const seen = await fw.executeCommand('diagnose debug enable');
    expect(seen).toContain('func=get_vip46_addr line=1150 msg="find DNAT46: IP-2000:0172:0016:0200:0000:0000:0000:0055, port-80"');
    expect(seen).toContain('via naf.root');
  });

  it('counts the frames of both directions, and clearing one leg takes the other with it', async () => {
    const { fw, pc } = await lab([...vip(), ...pool(), ...policy()]);
    await pc.executeCommand(`ping -c 3 ${EXTERNAL}`);
    expect(await fw.executeCommand('diagnose sys session list')).toMatch(/org=\d+\/3\/1 reply=\d+\/3\/1/);
    expect(await fw.executeCommand('diagnose sys session6 list')).toMatch(/org=\d+\/3\/1 reply=\d+\/3\/1/);
    await fw.executeCommand('diagnose sys session clear');
    expect(await fw.executeCommand('diagnose sys session6 list')).toMatch(/total session6?:? 0/);
  });

  it('two clients that pick the same port share one pool address without colliding', async () => {
    const { fw, pc, sw4 } = await lab([...vip(), ...pool(), ...policy()]);
    const other = new LinuxPC('linux-pc', 'OTHER', 0, 0);
    new Cable('5').connect(other.getPorts()[0], sw4.getPorts()[1]);
    other.getPorts()[0].configureIP(new IPAddress('10.1.100.12'), new SubnetMask('255.255.255.0'));
    other.setDefaultGateway(new IPAddress('10.1.100.1'));
    for (const client of [pc, other]) expect(await client.executeCommand(`curl -s -m 5 --local-port 40000 http://${EXTERNAL}/`)).toMatch(/nginx/i);
    const list = await fw.executeCommand('diagnose sys session6 list');
    const identifiers = [...list.matchAll(new RegExp(`dir=org act=noop ${POOL_V6}:(\\d+)->`, 'g'))].map(found => found[1]);
    expect(identifiers).toContain('40000');
    expect(new Set(identifiers).size).toBe(2);
  });
});

describe('FortiGate NAT46 with central NAT', () => {
  it('the pool comes from the central map, not from the policy', async () => {
    const central = ['config system settings', 'set central-nat enable', 'end'];
    const rule = ['config firewall policy', 'edit 1', 'set name nat46', 'set srcintf port1', 'set dstintf wan1', 'set action accept', 'set nat46 enable',
      'set srcaddr all', 'set dstaddr all', 'set srcaddr6 all', 'set dstaddr6 all', 'set schedule always', 'set service ALL', 'next', 'end'];
    const map = ['config firewall central-snat-map', 'edit 1', 'set nat46 enable', 'set srcintf port1', 'set orig-addr all', 'set dst-addr all',
      'set nat-ippool6 pool46', 'next', 'end'];
    const without = await lab([...central, ...vip(), ...pool(), ...rule]);
    expect(await without.pc.executeCommand(`ping -c 1 -W 1 ${EXTERNAL}`)).toContain('0 received');
    const mapped = await lab([...central, ...vip(), ...pool(), ...rule, ...map]);
    expect(await mapped.pc.executeCommand(`ping -c 1 ${EXTERNAL}`)).toContain('1 received');
  }, 30000);
});
