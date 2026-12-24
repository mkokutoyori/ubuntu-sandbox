/**
 * NPTv6 (port of Linux net/ipv6/netfilter/ip6t_NPT.c, tag v6.1: prefix replacement, 16-bit
 * adjustment on word 3 up to /48 else the first word after bit 64 that is not 0xffff, 0xffff
 * becomes 0) and the stateful NAT66 table (DNAT with port forward, SNAT overload, echo ids).
 * New module: every case falls before the module exists; the witnesses that hold for any
 * implementation are the unchanged packet when nothing matches and the round trip.
 */
import { describe, it, expect } from 'vitest';
import { IPv6Address, createIPv6Packet, type IPv6Packet } from '@/network/core/types';
import { ipv6ToBigInt } from '@/network/core/Ipv6Arithmetic';
import { Nptv6Mapping, isValidNptv6Prefix } from '@/network/nat/nat66/Nptv6';
import { Nat66Table } from '@/network/nat/nat66/Nat66Table';

const address = (text: string) => new IPv6Address(text);
const prefix = (text: string, length: number) => ({ address: address(text), length });

function onesComplementSum(value: IPv6Address): number {
  let sum = 0;
  for (const word of value.getHextets()) {
    sum += word;
    while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  }
  return sum;
}

function tcp(source: string, destination: string, sourcePort: number, destinationPort: number): IPv6Packet {
  return createIPv6Packet(address(source), address(destination), 6, 64, {
    type: 'tcp', sourcePort, destinationPort, sequence: 1, acknowledgement: 0, dataOffset: 5,
    flags: { fin: false, syn: true, rst: false, psh: false, ack: false, urg: false, ece: false, cwr: false },
    window: 1000, checksum: 0, urgentPointer: 0, payload: [],
  }, 20);
}

describe('NPTv6 mapping', () => {
  const mapping = new Nptv6Mapping(prefix('fd00:1:2::', 48), prefix('2001:db8:aa::', 48));

  it('replaces the prefix and keeps the host part', () => {
    expect(mapping.map(address('fd00:1:2:5::10'))!.getHextets().slice(0, 3)).toEqual([0x2001, 0x0db8, 0x00aa]);
    expect(mapping.map(address('fd00:1:2:5::10'))!.getHextets().slice(4)).toEqual([0, 0, 0, 0x10]);
  });

  it('is checksum neutral', () => {
    const inside = address('fd00:1:2:5::10');
    expect(onesComplementSum(mapping.map(inside)!)).toBe(onesComplementSum(inside));
  });

  it('round trips through the inverse mapping', () => {
    const inside = address('fd00:1:2:7:1:2:3:4');
    const reverse = new Nptv6Mapping(prefix('2001:db8:aa::', 48), prefix('fd00:1:2::', 48));
    expect(reverse.map(mapping.map(inside)!)!.toString()).toBe(inside.toString());
  });

  it('adjusts the interface identifier above /48', () => {
    const long = new Nptv6Mapping(prefix('fd00:1:2:3::', 64), prefix('2001:db8:aa:bb::', 64));
    const inside = address('fd00:1:2:3:1:2:3:4');
    const outside = long.map(inside)!;
    expect(outside.getHextets()[3]).toBe(0x00bb);
    expect(onesComplementSum(outside)).toBe(onesComplementSum(inside));
  });

  it('refuses prefixes longer than 64 bits or with host bits', () => {
    expect(isValidNptv6Prefix(prefix('fd00::', 65))).toBe(false);
    expect(isValidNptv6Prefix(prefix('fd00:1::1', 48))).toBe(false);
    expect(isValidNptv6Prefix(prefix('fd00:1::', 48))).toBe(true);
  });
});

describe('Nat66Table', () => {
  const server = '2001:db8:200::50';
  const external = '2001:db8:100::50';
  const client = '2001:db8:ff::7';

  it('leaves unrelated traffic alone (witness)', () => {
    const table = new Nat66Table();
    const packet = tcp(client, server, 40000, 80);
    expect(table.ingress(packet)).toBe(packet);
  });

  it('translates the destination and restores the reply source', () => {
    const table = new Nat66Table();
    table.addMapping({ id: 'v', externalFrom: ipv6ToBigInt(address(external)), externalTo: ipv6ToBigInt(address(external)), mappedFrom: ipv6ToBigInt(address(server)), sources: [] });
    const inbound = table.ingress(tcp(client, external, 40000, 80));
    expect(inbound.destinationIP.toString()).toBe(address(server).toString());
    const reply = table.egress(tcp(server, client, 80, 40000));
    expect(reply.sourceIP.toString()).toBe(address(external).toString());
  });

  it('port forwards only the announced protocol and range', () => {
    const table = new Nat66Table();
    table.addMapping({
      id: 'v', externalFrom: ipv6ToBigInt(address(external)), externalTo: ipv6ToBigInt(address(external)), mappedFrom: ipv6ToBigInt(address(server)),
      portForward: { protocol: 'tcp', externalFrom: 80, externalTo: 80, mappedFrom: 8080 }, sources: [],
    });
    expect((table.ingress(tcp(client, external, 40000, 80)).payload as { destinationPort: number }).destinationPort).toBe(8080);
    const other = tcp(client, external, 40000, 81);
    expect(table.ingress(other)).toBe(other);
  });

  it('honours the source filter', () => {
    const table = new Nat66Table();
    table.addMapping({
      id: 'v', externalFrom: ipv6ToBigInt(address(external)), externalTo: ipv6ToBigInt(address(external)), mappedFrom: ipv6ToBigInt(address(server)),
      sources: [{ network: ipv6ToBigInt(address('2001:db8:aa::')), length: 48 }],
    });
    const refused = tcp(client, external, 1, 80);
    expect(table.ingress(refused)).toBe(refused);
    expect(table.ingress(tcp('2001:db8:aa::9', external, 1, 80)).destinationIP.toString()).toBe(address(server).toString());
  });

  it('source translates through a pool and restores the reply destination', () => {
    const table = new Nat66Table();
    const pool = { name: 'p', from: ipv6ToBigInt(address('2001:db8:1::10')), to: ipv6ToBigInt(address('2001:db8:1::11')) };
    const out = table.egress(tcp('fd00::5', server, 5000, 443), () => ({ kind: 'pool', pool }));
    expect(out.sourceIP.toString()).toBe(address('2001:db8:1::10').toString());
    const back = table.ingress(tcp(server, '2001:db8:1::10', 443, (out.payload as { sourcePort: number }).sourcePort));
    expect(back.destinationIP.toString()).toBe(address('fd00::5').toString());
  });

  it('keeps two inside hosts on the same port apart', () => {
    const table = new Nat66Table();
    const pool = { name: 'p', from: ipv6ToBigInt(address('2001:db8:1::10')), to: ipv6ToBigInt(address('2001:db8:1::10')) };
    const first = table.egress(tcp('fd00::5', server, 5000, 443), () => ({ kind: 'pool', pool }));
    const second = table.egress(tcp('fd00::6', server, 5000, 443), () => ({ kind: 'pool', pool }));
    expect((first.payload as { sourcePort: number }).sourcePort).not.toBe((second.payload as { sourcePort: number }).sourcePort);
  });
});
