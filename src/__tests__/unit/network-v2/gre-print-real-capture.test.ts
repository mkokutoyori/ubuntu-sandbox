/**
 * GRE against tests/gre-heapoverflow-2.pcap and tests/gre-heapoverflow-2.out (-v) of the tcpdump 4.99.4 source tree: a fuzzed datagram whose GRE header
 * sets the checksum and routing flags and is cut inside the routing list, printed `GREv0, Flags [checksum present, routing present], sum 0x3030,
 * off 0x3030, (rtaf=0x3030) [|gre]`. Those 14 captured bytes and the real text are the authority for print-gre.c; the key, sequence, ip and asn routing
 * entries and version 1 are checked against the C structures (their case names say so). The encoder (gre/GreWire.ts) is checked against RFC 1701/2784
 * itself: the internet checksum of a GRE header with its checksum field, payload included, is zero.
 *
 * The enhanced-GRE case used to expect `gre-proto-0x880b`, which pinned the missing PPP printer as a contract; it now expects the PPP printer's slot to be called.
 *
 * Before the change the printer and the encoder did not exist: every case below falls (the modules are absent).
 */
import { describe, expect, it } from 'vitest';
import { greBytes } from '@/network/gre/GreWire';
import type { GrePacket } from '@/network/gre/types';
import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import { greText } from '@/network/devices/linux/network/tcpdump/TcpdumpGre';

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const inner = (protocol: number, bytes: readonly number[], length: number): string => `<${protocol.toString(16)}:${bytes.length}/${length}>`;
const ppp = (bytes: readonly number[], length: number): string => `<ppp:${bytes.length}/${length}>`;

function packet(over: Partial<GrePacket> = {}): GrePacket {
  return { type: 'gre', checksumPresent: false, keyPresent: false, sequencePresent: false, version: 0, protocolType: 0x0800, checksum: 0, key: null, sequence: null, payload: null, ...over } as GrePacket;
}

describe('GRE against a real capture', () => {
  it('prints the fuzzed datagram of the capture like tcpdump -v', () => {
    expect(greText(bytesOf('c030303030303030303030303030'), 12316, 1, false, inner, ppp))
      .toBe('GREv0, Flags [checksum present, routing present], sum 0x3030, off 0x3030, (rtaf=0x3030) [|gre]');
  });

  it('witness: the same bytes without -v keep the offset but drop the flags and the sum', () => {
    expect(greText(bytesOf('c030303030303030303030303030'), 12316, 0, false, inner, ppp)).toBe('GREv0, off 0x3030, (rtaf=0x3030) [|gre]');
  });

  it('prints key and sequence number from the structures of print-gre.c', () => {
    const bytes = [0x30, 0x00, 0x08, 0x00, 0, 0, 0, 5, 0, 0, 0, 7, 0x45, 0, 0, 20];
    expect(greText(bytes, bytes.length, 0, false, inner, ppp)).toBe('GREv0, key=0x5, seq 7, length 16: <800:4/4>');
  });

  it('prints the multi-line form and the protocol with -v and -e, from the structures of print-gre.c', () => {
    const bytes = [0x00, 0x00, 0x86, 0xdd, 0x60, 0, 0, 0];
    expect(greText(bytes, bytes.length, 1, true, inner, ppp)).toBe('GREv0, Flags [none], proto IPv6 (0x86dd), length 8\n\t<86dd:4/4>');
  });

  it('prints an IP source route entry with its offset mark, from the structures of print-gre.c', () => {
    const bytes = [0x40, 0x00, 0x08, 0x00, 0, 0, 0, 0, 0x08, 0x00, 4, 8, 10, 0, 0, 1, 10, 0, 0, 2, 0, 0, 0, 0];
    expect(greText(bytes, bytes.length, 0, false, inner, ppp)).toContain(', off 0x0, (rtaf=ip 10.0.0.1 *10.0.0.2)');
  });

  it('prints an unknown version like print-gre.c', () => {
    expect(greText([0x00, 0x05, 0, 0], 4, 0, false, inner, ppp)).toBe('GREv5 ERROR: unknown-version');
  });

  it('prints an enhanced GRE header (version 1) from the structures of print-gre.c', () => {
    const bytes = [0x30, 0x81, 0x88, 0x0b, 0, 0, 0, 9, 0, 0, 0, 3, 0, 0, 0, 4];
    expect(greText(bytes, bytes.length, 0, false, inner, ppp)).toBe('GREv1, call 9, seq 3, ack 4, length 16: <ppp:0/0>');
  });

  it('witness: the checksum of an encoded header, payload included, is zero', () => {
    const gre = packet({ checksumPresent: true, keyPresent: true, key: 42, sequencePresent: true, sequence: 1 });
    const bytes = greBytes(gre, [0x45, 0, 0, 20, 0, 0, 0, 0, 64, 1, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2]);
    expect(bytes.slice(0, 4)).toEqual([0xb0, 0x00, 0x08, 0x00]);
    expect(internetChecksum(bytes)).toBe(0);
  });
});
