/**
 * OSPFv3 against tests/ospf6_print_lshdr-oobr.pcap and tests/ospf6_print_lshdr-oobr.out (-vv) of the tcpdump 4.99.4 source tree: 15 IPv6
 * datagrams of next header 89, the Hellos of a router and the LS-Update packets a fuzzer cut short. The captured bytes and the text of
 * the real tool are the authority for print-ospf6.c and for the Hello the simulator writes (RFC 5340 A.3.2, with the IPv6 pseudo-header
 * checksum); the packets are extracted by scripts/tcpdump/extract_ipv6_vectors.py. The cases built by hand from the C structures
 * (database description, requests, acknowledgements, LSAs) say so in their names.
 *
 * Before the change the printer and the encoder did not exist: every case below falls (the modules are absent). The witness is the
 * checksum: the internet checksum of the pseudo-header and a real Hello is zero, which proves the vectors and the pseudo-header builder sound.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ospf6-vectors-4.99.4.json';
import { ospfv3PacketBytes } from '@/network/ospf/Ospf3Wire';
import type { OSPFv3HelloPacket } from '@/network/ospf/types';
import { onesComplement, pushBytesAsWords, pushPseudoHeader } from '@/network/layers/transport/L4Checksum';
import { ospf6Text } from '@/network/devices/linux/network/tcpdump/TcpdumpOspf6';

interface Vector { hex: string; length: number; source: string; destination: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const name = (address: string): string => address;
const stripped = (text: string): string => text.replace(/^IP6 \(.*?\) \S+ > \S+: /, '');

describe('OSPFv3 against a real capture', () => {
  it('witness: the checksum of a real Hello with its pseudo-header is zero', () => {
    const hello = real[0];
    const words: number[] = [];
    pushPseudoHeader(words, hello.source, hello.destination, 89, hello.length);
    pushBytesAsWords(words, bytesOf(hello.hex));
    expect(onesComplement(words)).toBe(0);
  });

  it('prints the 15 packets like tcpdump -vv', () => {
    real.forEach((vector, index) => {
      const bytes = bytesOf(vector.hex);
      expect(ospf6Text(bytes, vector.length, 2, name), `packet ${index + 1}`).toBe(stripped(vector.text));
    });
  });

  it('writes the first Hello of the capture from the packet the engine builds, byte for byte', () => {
    const hello: OSPFv3HelloPacket = {
      type: 'ospf', version: 3, packetType: 1, routerId: '1.1.1.1', areaId: '0.0.0.1', interfaceId: 5, priority: 1, options: 0x13,
      helloInterval: 10, deadInterval: 40, designatedRouter: '0.0.0.0', backupDesignatedRouter: '0.0.0.0', neighbors: [],
    } as OSPFv3HelloPacket;
    expect(ospfv3PacketBytes(hello, real[0].source, real[0].destination)).toEqual(bytesOf(real[0].hex));
  });

  it('prints the one line of tcpdump without -v', () => {
    const bytes = bytesOf(real[0].hex);
    expect(ospf6Text(bytes, real[0].length, 0, name)).toBe('OSPFv3, Hello, length 36');
  });

  it('prints a Database Description from the structures of print-ospf6.c', () => {
    const bytes = [3, 2, 0, 28, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0x13, 0x05, 0xdc, 0, 0x07, 0, 0, 0, 0x2a];
    expect(ospf6Text(bytes, bytes.length, 1, name)).toBe(
      'OSPFv3, Database Description, length 28\n\tRouter-ID 1.1.1.1, Area 0.0.0.1\n\tOptions [V6, External, Router], DD Flags [Init, More, Master], MTU 1500, DD-Sequence 0x0000002a',
    );
  });

  it('prints a Link State Acknowledgement header from the structures of print-ospf6.c', () => {
    const header = [0, 5, 0x20, 0x01, 0, 0, 0, 0, 1, 1, 1, 1, 0x80, 0, 0, 1, 0xab, 0xcd, 0, 20];
    const bytes = [3, 5, 0, 36, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, ...header];
    expect(ospf6Text(bytes, bytes.length, 2, name)).toBe(
      'OSPFv3, LS-Ack, length 36\n\tRouter-ID 1.1.1.1, Backbone Area\n\t  Advertising Router 1.1.1.1, seq 0x80000001, age 5s, length 0\n\t    Router LSA (1), Area Local Scope, LSA-ID 0.0.0.0',
    );
  });

  it('prints an unknown packet type like print-ospf6.c', () => {
    expect(ospf6Text([3, 9, 0, 16], 16, 1, name)).toBe('OSPFv3, unknown packet type (9), length 16');
  });

  it('marks a Hello cut inside its fixed part', () => {
    const bytes = bytesOf(real[0].hex).slice(0, 26);
    expect(ospf6Text(bytes, real[0].length, 1, name)).toMatch(/\[\|ospf3\]$/);
  });
});
