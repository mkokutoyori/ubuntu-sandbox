/*
 * Measured while building the BGP part of the Cisco book (two operators and a third network on one exchange LAN):
 *  - a route learned from a neighbour of the exchange was announced to another one with the announcer as next hop, where RFC 4271 section
 *    5.1.3 (« third party » NEXT_HOP) lets the two talk directly; the IOS command reference names these next hops (`set ip next-hop`);
 *  - `show ip bgp summary` had neither the table version line nor the version sent to each neighbour (always 0), its columns were not
 *    those of the reference (IOS IP Routing: BGP Command Reference, `show ip bgp summary`), and a session that had been up for an hour and
 *    fell said « never » instead of how long it has been down;
 *  - a refused TCP MD5 signature said nothing (`%TCP-6-BADAUTH`, same reference, `neighbor password`);
 *  - the running configuration wrote `bgp log-neighbor-changes` and `network` after the neighbours (`show running-config | section router
 *    bgp` in the same reference) and the password of a neighbour in clear under `service password-encryption`;
 *  - the metric a neighbour announced was passed on to the next AS (RFC 4271 section 5.1.4: MUST NOT be propagated to other neighboring
 *    ASes), and a missing metric was written 0;
 *  - a local preference set on arrival was obeyed but left blank in `show ip bgp`;
 *  - a `network` held by a static route whose `track` is down was still announced;
 *  - `show ip route PREFIX` named neither the AS, nor the tag, nor the neighbour of a BGP route, and gave Null0 the next hop 0.0.0.0.
 *
 * Before the fixes every case falls but « a next hop behind the announcer stays the announcer », which passes either way: it proves the
 * third party rule stops at the shared network.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;
beforeEach(() => { clock = new VirtualTimeScheduler(); __setDefaultScheduler(clock); });

const type = async (router: CiscoRouter, ...lines: string[]): Promise<void> => {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await router.executeCommand(line);
};

async function exchange() {
  const lan = new GenericSwitch('switch-generic', 'IX', 8);
  const [one, two, three] = [1, 2, 3].map((n) => new CiscoRouter(`R${n}`));
  for (const [index, router] of [one, two, three].entries()) {
    const n = index + 1;
    new Cable(`c${n}`).connect(router.getPort('GigabitEthernet0/0')!, lan.getPorts()[index]);
    await type(router, 'interface GigabitEthernet0/0', `ip address 198.18.0.${n} 255.255.255.0`, 'no shutdown', 'exit',
      `ip route 10.${n}.0.0 255.255.0.0 Null0`, `router bgp 6450${n}`, `network 10.${n}.0.0 mask 255.255.0.0`, `bgp router-id ${n}.${n}.${n}.${n}`, 'bgp log-neighbor-changes');
  }
  await type(one, 'router bgp 64501', 'neighbor 198.18.0.2 remote-as 64502');
  await type(two, 'router bgp 64502', 'neighbor 198.18.0.1 remote-as 64501', 'neighbor 198.18.0.3 remote-as 64503');
  await type(three, 'router bgp 64503', 'neighbor 198.18.0.2 remote-as 64502');
  clock.advance(180_000);
  return { one, two, three };
}

describe('BGP on an exchange LAN', () => {
  it('a route learned on the LAN keeps the next hop of the router that owns it', async () => {
    const { three } = await exchange();
    expect(await three.executeCommand('show ip bgp')).toMatch(/^\*> 10\.1\.0\.0\/16 +198\.18\.0\.1 .* 64502 64501 i$/m);
    expect(await three.executeCommand('show ip bgp')).toMatch(/^\*> 10\.2\.0\.0\/16 +198\.18\.0\.2 /m);
  });

  it('a next hop behind the announcer stays the announcer', async () => {
    const { one, two, three } = await exchange();
    await type(two, 'interface GigabitEthernet0/1', 'ip address 172.16.0.1 255.255.255.252', 'no shutdown');
    const four = new CiscoRouter('R4');
    new Cable('c4').connect(four.getPort('GigabitEthernet0/0')!, two.getPort('GigabitEthernet0/1')!);
    await type(four, 'interface GigabitEthernet0/0', 'ip address 172.16.0.2 255.255.255.252', 'no shutdown', 'exit', 'ip route 10.4.0.0 255.255.0.0 Null0',
      'router bgp 64504', 'network 10.4.0.0 mask 255.255.0.0', 'neighbor 172.16.0.1 remote-as 64502');
    await type(two, 'router bgp 64502', 'neighbor 172.16.0.2 remote-as 64504');
    clock.advance(180_000);
    for (const router of [one, three]) expect(await router.executeCommand('show ip bgp')).toMatch(/^\*> 10\.4\.0\.0\/16 +198\.18\.0\.2 /m);
  });

  it('the summary carries the table version, and the one sent to each neighbour', async () => {
    const { two } = await exchange();
    const lines = (await two.executeCommand('show ip bgp summary')).split('\n');
    expect(lines[0]).toBe('BGP router identifier 2.2.2.2, local AS number 64502');
    const version = /^BGP table version is (\d+), main routing table version \1$/.exec(lines[1])?.[1];
    expect(Number(version)).toBeGreaterThan(0);
    expect(lines[2]).toBe('Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd');
    expect(lines[3]).toMatch(new RegExp(`^198\\.18\\.0\\.1 {6}4 {8}64501 +\\d+ +\\d+ +${version} {4}0 {4}0 00:0\\d:\\d\\d {8}1$`));
  });

  it('a session that fell says since when, not « never »', async () => {
    const { one, two } = await exchange();
    await type(one, 'interface GigabitEthernet0/0', 'shutdown');
    clock.advance(300_000);
    const row = (await two.executeCommand('show ip bgp summary')).split('\n').find((line) => line.startsWith('198.18.0.1'));
    expect(row).toMatch(/ 00:0[1-5]:\d\d (?:Idle|Active|Connect)$/);
  });

  it('a neighbour that signs nothing, or signs with another password, is named in the log', async () => {
    const { one, two } = await exchange();
    await type(two, 'router bgp 64502', 'neighbor 198.18.0.1 password Canard');
    clock.advance(200_000);
    const log = await two.executeCommand('show logging');
    expect(log).toMatch(/%TCP-6-BADAUTH: No MD5 digest from 198\.18\.0\.1:\d+ to 198\.18\.0\.2:\d+/);
    await type(one, 'router bgp 64501', 'neighbor 198.18.0.2 password Cygne');
    clock.advance(200_000);
    expect(await two.executeCommand('show logging')).toMatch(/%TCP-6-BADAUTH: Invalid MD5 digest from 198\.18\.0\.1:\d+ to 198\.18\.0\.2:\d+/);
  });

  it('the metric of a neighbour stops at the next AS', async () => {
    const { one, two, three } = await exchange();
    await type(one, 'route-map COST permit 10', 'set metric 50', 'exit', 'router bgp 64501', 'neighbor 198.18.0.2 route-map COST out', 'end', 'clear ip bgp * soft out', 'configure terminal');
    clock.advance(60_000);
    expect(await two.executeCommand('show ip bgp')).toMatch(/^\*> 10\.1\.0\.0\/16 +198\.18\.0\.1 +50 +0 64501 i$/m);
    expect(await three.executeCommand('show ip bgp')).toMatch(/^\*> 10\.1\.0\.0\/16 +198\.18\.0\.1 +0 64502 64501 i$/m);
  });

  it('a local preference set on arrival is shown', async () => {
    const { two } = await exchange();
    await type(two, 'route-map HERE permit 10', 'set local-preference 200', 'exit', 'router bgp 64502', 'neighbor 198.18.0.1 route-map HERE in', 'end', 'clear ip bgp * soft in', 'configure terminal');
    clock.advance(60_000);
    expect(await two.executeCommand('show ip bgp')).toMatch(/^\*> 10\.1\.0\.0\/16 +198\.18\.0\.1 +0 +200 +0 64501 i$/m);
  });

  it('a network whose static route follows a dead track is withdrawn, and announced again', async () => {
    const { one, two } = await exchange();
    await type(one, 'interface GigabitEthernet0/1', 'ip address 10.9.9.1 255.255.255.0', 'no shutdown', 'exit', 'track 2 interface GigabitEthernet0/1 line-protocol', 'exit',
      'no ip route 10.1.0.0 255.255.0.0 Null0', 'ip route 10.1.0.0 255.255.0.0 Null0 track 2');
    clock.advance(60_000);
    expect(await two.executeCommand('show ip bgp')).not.toMatch(/10\.1\.0\.0/);
    const inside = new CiscoRouter('IN');
    new Cable('in').connect(inside.getPort('GigabitEthernet0/0')!, one.getPort('GigabitEthernet0/1')!);
    await type(inside, 'interface GigabitEthernet0/0', 'ip address 10.9.9.2 255.255.255.0', 'no shutdown');
    await clock.advanceBy(120_000);
    expect(await two.executeCommand('show ip bgp')).toMatch(/^\*> 10\.1\.0\.0\/16 /m);
  });

  it('the detail of a route names the AS, the neighbour and the discard interface', async () => {
    const { one, two } = await exchange();
    expect((await two.executeCommand('show ip route 10.1.0.1')).split('\n')).toEqual([
      'Routing entry for 10.1.0.0/16', '  Known via "bgp 64502", distance 20, metric 0', '  Tag 64501, type external',
      expect.stringMatching(/^ {2}Last update from 198\.18\.0\.1 \d\d:\d\d:\d\d ago$/), '  Routing Descriptor Blocks:',
      expect.stringMatching(/^ {2}\* 198\.18\.0\.1, from 198\.18\.0\.1, \d\d:\d\d:\d\d ago$/),
      '      Route metric is 0, traffic share count is 1', '      AS Hops 1', '      Route tag 64501',
    ]);
    expect((await one.executeCommand('show ip route 10.1.0.1')).split('\n')).toEqual([
      'Routing entry for 10.1.0.0/16', '  Known via "static", distance 1, metric 0 (connected)', '  Routing Descriptor Blocks:',
      '  * directly connected, via Null0', '      Route metric is 0, traffic share count is 1',
    ]);
  });

  it('the running configuration follows the order of IOS and hides the password', async () => {
    const { two } = await exchange();
    await type(two, 'service password-encryption', 'router bgp 64502', 'neighbor 198.18.0.1 password Canard');
    const bgp = (await two.executeCommand('show running-config | section router bgp')).split('\n').map((line) => line.trim()).filter((line) => line !== '!');
    expect(bgp).toEqual([
      'router bgp 64502', 'bgp router-id 2.2.2.2', 'bgp log-neighbor-changes', 'network 10.2.0.0 mask 255.255.0.0',
      'neighbor 198.18.0.1 remote-as 64501', expect.stringMatching(/^neighbor 198\.18\.0\.1 password 7 [0-9A-F]+$/), 'neighbor 198.18.0.3 remote-as 64503',
    ]);
  });
});
