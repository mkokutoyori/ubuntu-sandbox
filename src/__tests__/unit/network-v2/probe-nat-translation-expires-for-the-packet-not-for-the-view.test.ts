/*
 * `ip nat translation udp-timeout 60` (Cisco IOS IP Addressing Command Reference : « the timeout value for UDP translations », au-dela
 * duquel la traduction est retiree). MESURE avant correctif : l'entree n'expirait qu'au moment ou quelqu'un tapait `show ip nat
 * translations` ; sans cette commande, un datagramme venu de l'exterieur traversait encore une traduction morte depuis longtemps.
 * Avant correctif (git stash), 1 cas tombe sur 3 ; passent dans les deux etats : le TEMOIN (dans le delai, la reponse entre) et le
 * trafic regulier, qui garde l'entree en vie.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { NATEngine } from '@/network/devices/router/NATEngine';
import { IPAddress, IP_PROTO_UDP, createIPv4Packet } from '@/network/core/types';
import type { IPv4Packet, UDPPacket } from '@/network/core/types';

const INSIDE = '192.168.1.21';
const PUBLIC = '203.0.113.6';
const SERVER = '203.0.113.2';

const datagram = (source: string, destination: string): IPv4Packet => {
  const udp: UDPPacket = { type: 'udp', sourcePort: 4500, destinationPort: 4500, length: 9, checksum: 0, payload: new Uint8Array([0xff]) };
  return createIPv4Packet(new IPAddress(source), new IPAddress(destination), IP_PROTO_UDP, 64, udp, udp.length);
};

let clock: VirtualTimeScheduler;
let nat: NATEngine;
const leaves = () => nat.translateOutbound(datagram(INSIDE, SERVER), 'wan', 'lan');
const comesBack = () => nat.translateInbound(datagram(SERVER, PUBLIC), 'wan')?.destinationIP.toString();

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  nat = new NATEngine();
  nat.setInterfaceIPFn((name) => (name === 'wan' ? PUBLIC : '192.168.1.1'));
  nat.setInsideInterface('lan');
  nat.setOutsideInterface('wan');
  nat.addDynamicRule({ aclId: 1, type: 'overload', interfaceName: 'wan', overload: true });
  nat.setTimeouts({ udp: 60_000 });
  leaves();
});

describe('a UDP translation whose timeout is 60 seconds', () => {
  it('WITNESS: lets the answer in within the delay', () => {
    clock.advance(30_000);
    expect(comesBack()).toBe(INSIDE);
  });

  it('no longer lets anything in once it has expired, whether or not somebody displayed the table', () => {
    clock.advance(61_000);
    expect(comesBack()).not.toBe(INSIDE);
  });

  it('is kept alive by traffic', () => {
    for (let i = 0; i < 5; i++) {
      clock.advance(40_000);
      leaves();
    }
    expect(comesBack()).toBe(INSIDE);
  });
});
