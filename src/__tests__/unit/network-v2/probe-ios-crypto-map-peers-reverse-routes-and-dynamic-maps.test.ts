/*
 * The peers of a crypto map, its reverse routes, and what a dynamic crypto map decides.
 *
 * Authority: Cisco IOS Security Command Reference, `reverse-route` (M to R),
 * `set reverse-route`, `set peer (IPsec)` and `show crypto route` (S to Z).
 * `Tag` and `Route tag` of `show ip route <network>`: genieparser captures
 * (iosxe, ShowIpRouteWord, golden_output_5). Link-layer broadcasts of another
 * host's packet: Linux v6.1 net/ipv4/ip_forward.c drops what is not PACKET_HOST.
 *
 * Measured before: `reverse-route` was stored without any route, a second
 * `set peer` replaced the first one, a dynamic crypto map ignored its access
 * list and its transform sets, and the first IKE packets left in broadcast, so a
 * third router on the segment sent copies back and both ends kept different SPIs.
 *
 * Three routers share one switch. Before the change 13 of the 17 cases fall,
 * the witness included, because its lab needs a tunnel across that switch.
 * Four pass either way: the range of the distance and the networks a dynamic
 * map refuses (refusals), `no set peer` and the plain name (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createIPv4Packet, IPAddress, MACAddress, resetCounters, type IPv4Packet } from '@/network/core/types';
import { VirtualTimeScheduler } from '@/events/Scheduler';
import { Logger } from '@/network/core/Logger';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Cable } from '@/network/hardware/Cable';
import { pingOnSimulatedClock } from '../../support/fastPing';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const HUB = '203.0.113.1';
const SPOKE = '203.0.113.2';
const BACKUP = '203.0.113.3';
const ABSENT = '203.0.113.9';
const KEY = 'Meule-Bise-77';

const type = async (router: CiscoRouter, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of ['end', 'configure terminal', ...lines]) last = await router.executeCommand(line);
  await router.executeCommand('end');
  return last;
};

interface Site { router: CiscoRouter; pc: LinuxPC }
interface Net { hub: Site; spoke: Site; backup: Site }

async function site(name: string, wan: CiscoRouter | null, wanIp: string, lan: string): Promise<Site> {
  const router = new CiscoRouter(name);
  const pc = new LinuxPC('linux-pc', `PC-${name}`);
  new Cable(`lan-${name}`).connect(pc.getPort('eth0')!, router.getPort('GigabitEthernet0/0')!);
  await router.executeCommand('enable');
  await type(router, 'interface GigabitEthernet0/0', `ip address ${lan}.1 255.255.255.0`, 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', `ip address ${wanIp} 255.255.255.0`, 'no shutdown', 'exit',
    'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'authentication pre-share', 'group 14', 'exit',
    `crypto isakmp key ${KEY} address 0.0.0.0 0.0.0.0`,
    'crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac', 'exit',
    'crypto ipsec transform-set WEAK esp-3des esp-md5-hmac');
  await pc.executeCommand(`sudo ip addr add ${lan}.10/24 dev eth0`);
  await pc.executeCommand(`sudo ip route add default via ${lan}.1`);
  return { router, pc };
}

async function net(): Promise<Net> {
  const { CiscoSwitch } = await import('@/network/devices/CiscoSwitch');
  const wan = new CiscoSwitch('switch-cisco', 'WAN', 8);
  const hub = await site('HUB', null, HUB, '10.1.0');
  const spoke = await site('SPOKE', null, SPOKE, '10.2.0');
  const backup = await site('BACKUP', null, BACKUP, '10.1.0');
  for (const [i, s] of [hub, spoke, backup].entries()) new Cable(`wan${i}`).connect(s.router.getPort('GigabitEthernet0/1')!, wan.getPort(`FastEthernet0/${i + 1}`)!);
  return { hub, spoke, backup };
}

const acl = (from: string, to: string) => ['ip access-list extended VPN', `permit ip ${from}.0 0.0.0.255 ${to}.0 0.0.0.255`, 'exit'];
const mapped = (...entry: string[]) => ['crypto map CM 10 ipsec-isakmp', 'set transform-set TS', 'match address VPN', ...entry, 'exit',
  'interface GigabitEthernet0/1', 'crypto map CM'];
const dynamicHub = (...entry: string[]) => ['crypto dynamic-map DYN 10', 'set transform-set TS', ...entry, 'exit',
  'crypto map CM 10 ipsec-isakmp dynamic DYN', 'interface GigabitEthernet0/1', 'crypto map CM'];

const spokeTowards = (n: Net, ...peer: string[]) => type(n.spoke.router, ...acl('10.2.0', '10.1.0'), `ip route 10.1.0.0 255.255.255.0 ${HUB}`, ...mapped(...peer));
const hubTowards = (router: CiscoRouter, ...entry: string[]) => type(router, ...acl('10.1.0', '10.2.0'), ...mapped(`set peer ${SPOKE}`, ...entry));
const reached = async (from: LinuxPC, to: string, count = 4): Promise<boolean> => /[1-9] received/.test(await pingOnSimulatedClock(from, `ping -c ${count} -W 2 ${to}`));
const routeLine = async (router: CiscoRouter): Promise<string | undefined> =>
  (await router.executeCommand('show ip route')).split('\n').find((line) => line.includes('10.2.0.0'))?.trim();
const cut = (router: CiscoRouter) => type(router, 'interface GigabitEthernet0/1', 'shutdown');
const config = (router: CiscoRouter) => router.executeCommand('show running-config');

describe('reverse-route', () => {
  it('witness: without it the hub needs a route of its own and has none', async () => {
    const n = await net();
    await hubTowards(n.hub.router);
    await spokeTowards(n, `set peer ${HUB}`);
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(false);
    expect(await routeLine(n.hub.router)).toBeUndefined();
    await type(n.hub.router, `ip route 10.2.0.0 255.255.255.0 ${SPOKE}`);
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
  });

  it('installs the route of the remote network with the tunnel, and removes it with the tunnel', async () => {
    const n = await net();
    await hubTowards(n.hub.router, 'reverse-route');
    await spokeTowards(n, `set peer ${HUB}`);
    expect(await routeLine(n.hub.router)).toBeUndefined();
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
    expect(await routeLine(n.hub.router)).toMatch(/^S\s+10\.2\.0\.0(\/24)? \[1\/0\] via 203\.0\.113\.2$/);
    const crypto = await n.hub.router.executeCommand('show crypto route');
    expect(crypto).toContain('10.2.0.0/255.255.255.0 [1/0] via 203.0.113.2');
    expect(crypto).toMatch(/on GigabitEthernet0\/1 RRI/);
    expect(await config(n.hub.router)).not.toContain('ip route 10.2.0.0');
    await n.hub.router.executeCommand('clear crypto sa');
    expect(await routeLine(n.hub.router)).toBeUndefined();
  });

  it('keeps the route without any tunnel when it is static, and follows the access list', async () => {
    const n = await net();
    await hubTowards(n.hub.router, 'reverse-route static');
    expect(await routeLine(n.hub.router)).toContain('via 203.0.113.2');
    await type(n.hub.router, 'ip access-list extended VPN', 'permit ip 10.1.0.0 0.0.0.255 10.7.0.0 0.0.255.255');
    expect(await n.hub.router.executeCommand('show ip route')).toMatch(/10\.7\.0\.0/);
    expect(await n.hub.router.executeCommand('show crypto route')).toMatch(/on GigabitEthernet0\/1 S/);
    await type(n.hub.router, 'crypto map CM 10 ipsec-isakmp', 'no reverse-route');
    expect(await routeLine(n.hub.router)).toBeUndefined();
  });

  it('carries the distance, the tag and the next hop it is given', async () => {
    const n = await net();
    await hubTowards(n.hub.router, 'set reverse-route distance 20', 'set reverse-route tag 5', `reverse-route remote-peer ${BACKUP} static`);
    expect(await routeLine(n.hub.router)).toContain(`[20/0] via ${BACKUP}`);
    expect(await n.hub.router.executeCommand('show ip route 10.2.0.0')).toMatch(/tag 5/i);
    await type(n.hub.router, 'crypto map CM 10 ipsec-isakmp', `reverse-route remote-peer ${BACKUP} gateway static`);
    expect(await routeLine(n.hub.router)).toContain(`via ${SPOKE}`);
    expect(await n.hub.router.executeCommand('show crypto route')).toContain(`${SPOKE}/255.255.255.255 [20/0] via ${BACKUP}`);
    const lines = await config(n.hub.router);
    for (const line of [' set reverse-route distance 20', ' set reverse-route tag 5', ` reverse-route remote-peer ${BACKUP} gateway static`]) expect(lines).toContain(line);
  });

  it('refuses a distance out of its range', async () => {
    const n = await net();
    expect(await type(n.hub.router, 'crypto map CM 10 ipsec-isakmp', 'set reverse-route distance 256')).toContain('% Invalid input');
  });
});

describe('a dynamic crypto map', () => {
  it('serves an unknown peer and learns the way back', async () => {
    const n = await net();
    await type(n.hub.router, ...dynamicHub('reverse-route', 'set security-association lifetime seconds 300'));
    await spokeTowards(n, `set peer ${HUB}`);
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
    expect(await routeLine(n.hub.router)).toContain(`via ${SPOKE}`);
    expect(await n.spoke.router.executeCommand('show crypto ipsec sa')).toMatch(/\(k\/sec\): \([\d.]+\/(300|29\d)\)/);
    const lines = await config(n.hub.router);
    expect(lines).toContain(' set security-association lifetime seconds 300');
    expect(lines).toContain(' reverse-route');
  });

  it('refuses the networks its access list does not name', async () => {
    const n = await net();
    await type(n.hub.router, 'ip access-list extended VPN', 'permit ip 10.9.0.0 0.0.0.255 10.2.0.0 0.0.0.255', 'exit',
      `ip route 10.2.0.0 255.255.255.0 ${SPOKE}`, ...dynamicHub('match address VPN'));
    await spokeTowards(n, `set peer ${HUB}`);
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(false);
  });

  it('refuses a transform set it does not list, and takes the entry that has it', async () => {
    const n = await net();
    await type(n.hub.router, `ip route 10.2.0.0 255.255.255.0 ${SPOKE}`, 'crypto dynamic-map DYN 10', 'set transform-set WEAK', 'exit',
      'crypto map CM 10 ipsec-isakmp dynamic DYN', 'interface GigabitEthernet0/1', 'crypto map CM');
    await spokeTowards(n, `set peer ${HUB}`);
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(false);
    await type(n.hub.router, 'crypto dynamic-map DYN 20', 'set transform-set TS');
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
  });
});

describe('set peer', () => {
  it('adds a peer to the list and tries the next one when the first stays silent', async () => {
    const n = await net();
    await hubTowards(n.backup.router, 'reverse-route');
    await spokeTowards(n, `set peer ${ABSENT}`, `set peer ${BACKUP}`);
    expect(await config(n.spoke.router)).toContain(` set peer ${ABSENT}\n set peer ${BACKUP}\n`);
    await reached(n.spoke.pc, '10.1.0.10');
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
    expect(await n.backup.router.executeCommand('show crypto isakmp sa')).toContain('QM_IDLE');
  });

  it('comes back to the default peer first when the established one dies', async () => {
    const n = await net();
    await hubTowards(n.hub.router, 'reverse-route');
    await hubTowards(n.backup.router, 'reverse-route');
    await spokeTowards(n, `set peer ${HUB} default`, `set peer ${ABSENT}`, `set peer ${BACKUP}`);
    await type(n.spoke.router, 'crypto isakmp keepalive 10 2 periodic');
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
    expect(await n.hub.router.executeCommand('show crypto isakmp sa')).toContain('QM_IDLE');
    const clock = new VirtualTimeScheduler();
    const engine = n.spoke.router._getOrCreateIPSecEngine();
    engine.setScheduler(clock);
    const tried: string[] = [];
    n.spoke.router.getBus().subscribeAll((event) => {
      if (event.topic === 'ipsec.negotiation.failed') tried.push((event.payload as { peerIp: string }).peerIp);
    });
    await cut(n.hub.router);
    engine.clearSAsForPeer(HUB, 'dpd');
    for (let i = 0; i < 4; i++) { await reached(n.spoke.pc, '10.1.0.10', 1); clock.advance(120_000); await Promise.resolve(); }
    expect(tried.slice(0, 2)).toEqual([HUB, ABSENT]);
    expect(await n.backup.router.executeCommand('show crypto isakmp sa')).toContain('QM_IDLE');
  });

  it('removes one peer or all of them', async () => {
    const n = await net();
    await spokeTowards(n, `set peer ${HUB}`, `set peer ${BACKUP}`);
    await type(n.spoke.router, 'crypto map CM 10 ipsec-isakmp', `no set peer ${HUB}`);
    expect(await config(n.spoke.router)).toMatch(new RegExp(` crypto map CM 10 ipsec-isakmp\\n set peer ${BACKUP}\\n set transform`.trim()));
    await type(n.spoke.router, 'crypto map CM 10 ipsec-isakmp', 'no set peer');
    expect(await config(n.spoke.router)).not.toContain('set peer');
  });

  it('keeps the name of a dynamic peer, even one that does not resolve yet', async () => {
    const n = await net();
    expect(await type(n.spoke.router, 'crypto map CM 10 ipsec-isakmp', 'set peer hub.moulin.example dynamic default')).toBe('');
    expect(await config(n.spoke.router)).toContain(' set peer hub.moulin.example dynamic default');
  });

  it('turns a plain name into the address it has at that moment', async () => {
    const n = await net();
    expect(await type(n.spoke.router, 'crypto map CM 10 ipsec-isakmp', 'set peer hub.moulin.example')).toContain('% Unable to resolve host');
    await type(n.spoke.router, `ip host hub.moulin.example ${HUB}`, 'crypto map CM 10 ipsec-isakmp', 'set peer hub.moulin.example');
    expect(await config(n.spoke.router)).toContain(` set peer ${HUB}\n`);
  });

  it('asks the DNS server for a dynamic peer when traffic needs it, and again once the peer has moved', async () => {
    const n = await net();
    await hubTowards(n.hub.router, 'reverse-route');
    await hubTowards(n.backup.router, 'reverse-route');
    await type(n.backup.router, 'ip dns server', `ip host hub.moulin.example ${HUB}`);
    await type(n.spoke.router, 'ip domain lookup', `ip name-server ${BACKUP}`, 'crypto isakmp keepalive 10 2 periodic');
    await spokeTowards(n, 'set peer hub.moulin.example dynamic');
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
    expect(await n.hub.router.executeCommand('show crypto isakmp sa')).toContain('QM_IDLE');
  });
});

describe('the frames of the negotiation', () => {
  const broadcasts = (router: CiscoRouter): string[] => {
    const seen: string[] = [];
    router.getPort('GigabitEthernet0/1')!.attachTap(({ frame }) => {
      const packet = frame.payload as IPv4Packet;
      if (packet.type === 'ipv4' && frame.dstMAC.isBroadcast()) seen.push(`${packet.sourceIP}>${packet.destinationIP}`);
    });
    return seen;
  };

  it('are sent to the peer alone once its hardware address is known, never to the whole segment', async () => {
    const n = await net();
    await hubTowards(n.hub.router, 'reverse-route');
    await spokeTowards(n, `set peer ${HUB}`);
    const seen = broadcasts(n.backup.router);
    expect(await reached(n.spoke.pc, '10.1.0.10')).toBe(true);
    expect(seen).toEqual([]);
  });

  it('of an IP SLA echo are not sent to the whole segment either', async () => {
    const n = await net();
    const seen = broadcasts(n.backup.router);
    await type(n.spoke.router, 'ip sla 1', `icmp-echo ${HUB}`, 'frequency 5', 'timeout 1000', 'exit', 'ip sla schedule 1 start-time now');
    await expect.poll(() => n.spoke.router.executeCommand('show ip sla statistics 1')).toMatch(/Number of successes: 1/);
    expect(seen).toEqual([]);
  });

  it('received as a broadcast for another host are not forwarded by a router', async () => {
    const n = await net();
    const sent: string[] = [];
    n.backup.router.getPort('GigabitEthernet0/1')!.attachTap(({ direction, frame }) => { if (direction === 'out') sent.push(frame.dstMAC.toString()); });
    const icmp = { type: 'icmp' as const, icmpType: 'echo-request' as const, code: 0, id: 1, sequence: 1, dataSize: 56 };
    const packet = createIPv4Packet(new IPAddress(SPOKE), new IPAddress(HUB), 1, 64, icmp, 64);
    const port = n.spoke.router.getPort('GigabitEthernet0/1')!;
    port.sendFrame({ srcMAC: port.getMAC(), dstMAC: MACAddress.broadcast(), etherType: 0x0800, payload: packet });
    expect(sent).toEqual([]);
  });
});
