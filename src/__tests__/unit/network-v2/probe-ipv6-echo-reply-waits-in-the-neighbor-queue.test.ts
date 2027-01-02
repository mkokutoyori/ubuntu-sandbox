/**
 * Neighbor resolution of the IPv6 hosts (RFC 4861, 7.2.2 and 7.3.2).
 * Measured before: the first echo sent to a host that did not know the requester was answered one
 * microtask too late, so `ping` on an ASA printed `?!!!!`; a forwarder sent one solicitation only;
 * `ip -6 neigh`, `show ipv6 neighbor` and the other views showed REACHABLE for ever, because an
 * entry aged only when something read it by its address.
 * 3 of the 4 cases fall on the parent tree; WITNESS passes either way: it proves the lab.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Cable } from '@/network/hardware/Cable';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { ETHERTYPE_IPV6, type EthernetFrame, type ICMPv6Packet, type IPv6Packet, type NDPNeighborSolicitation } from '@/network/core/types';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { asaBridgeLab } from '@/__tests__/support/asaBridgeLab';
import { framesReceivedOn } from '@/__tests__/support/wireWatch';

const GATEWAY = '2001:db8:0:1::1';
const HOST = '2001:db8:0:1::10';

const solicitations = (frames: readonly EthernetFrame[], target: string): number => frames.filter(({ etherType, payload }) => {
  const message = etherType === ETHERTYPE_IPV6 ? (payload as IPv6Packet).payload as ICMPv6Packet : undefined;
  return message?.icmpType === 'neighbor-solicitation' && (message.ndp as NDPNeighborSolicitation).targetAddress.toString() === target;
}).length;

beforeEach(() => { restoreProductionDefaults(); });

describe('IPv6: the packet waits in the queue of the neighbor being resolved', () => {
  it('a host that does not know the requester yet answers the first echo like the others', async () => {
    const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', `ipv6 address ${GATEWAY}/64`, 'no shutdown', 'end');
    await lab.on(lab.inside, `sudo ip -6 addr add ${HOST}/64 dev eth0`);
    expect(lab.type(`ping ${HOST}`)).toContain('!!!!!');
  });

  it('a forwarder repeats its solicitation every second while nobody answers', async () => {
    const clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    const [left, router, right] = ['left', 'router', 'right'].map((name) => new LinuxPC('linux-pc', name));
    new Cable('a').connect(left.getPort('eth0')!, router.getPort('eth0')!);
    new Cable('b').connect(router.getPort('eth1')!, right.getPort('eth0')!);
    const on = (host: LinuxPC, line: string): Promise<string> => clock.advanceUntilSettled(host.executeCommand(line));
    await on(router, 'sudo ip -6 addr add 2001:db8:0:1::1/64 dev eth0');
    await on(router, 'sudo ip -6 addr add 2001:db8:0:2::1/64 dev eth1');
    await on(router, 'sudo sysctl -w net.ipv6.conf.all.forwarding=1');
    await on(left, 'sudo ip -6 addr add 2001:db8:0:1::10/64 dev eth0');
    await on(left, 'sudo ip -6 route add default via 2001:db8:0:1::1');
    const received = framesReceivedOn(right, 'eth0');
    const ping = left.executeCommand('ping -6 -c 1 -W 1 2001:db8:0:2::99');
    await clock.advanceBy(100);
    const first = solicitations(received, '2001:db8:0:2::99');
    await clock.advanceBy(5_000);
    await clock.advanceUntilSettled(ping);
    expect([first, solicitations(received, '2001:db8:0:2::99')]).toEqual([1, 2]);
  });

  it('a neighbor left alone for 30 seconds is shown STALE, without anyone asking for it', async () => {
    const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', `ipv6 address ${GATEWAY}/64`, 'no shutdown', 'end');
    await lab.on(lab.inside, `sudo ip -6 addr add ${HOST}/64 dev eth0`);
    await lab.on(lab.inside, `ping -6 -c 1 -W 1 ${GATEWAY}`);
    const shown = async (): Promise<string | undefined> => (await lab.on(lab.inside, 'ip -6 neigh')).split('\n').find((line) => line.startsWith(`${GATEWAY} `))?.trim().split(' ').pop();
    const before = await shown();
    lab.clock.advance(31_000);
    expect([before, await shown()]).toEqual(['REACHABLE', 'STALE']);
  });

  it('WITNESS: a neighbor that is already known answers every echo', async () => {
    const lab = asaBridgeLab('interface GigabitEthernet0/0', 'nameif inside', `ipv6 address ${GATEWAY}/64`, 'no shutdown', 'end');
    await lab.on(lab.inside, `sudo ip -6 addr add ${HOST}/64 dev eth0`);
    await lab.on(lab.inside, `ping -6 -c 1 -W 1 ${GATEWAY}`);
    expect(lab.type(`ping ${HOST}`)).toContain('!!!!!');
  });
});
