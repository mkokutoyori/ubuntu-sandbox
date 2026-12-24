/**
 * The LDP printer against what the real tcpdump 4.99.4 printed.
 *
 * The datagrams come from tests/mpls-ldp-hello.pcap (a link Hello with its Common Hello Parameters, IPv4 Transport Address and Configuration
 * Sequence Number, over PPP), ldp-infinite-loop.pcap (five datagrams of 18 bytes that the C printer once looped on, printed as nothing),
 * and ldp_tlv_print-oobr.pcap (a fuzzed Hello whose TLV lengths run past the datagram, which must print its first lines and the truncation marker)
 * with their outputs (fixture tcpdump-ldp-vectors-4.99.4.json, extracted by scripts/tcpdump/extract_udp_vectors.py; each entry carries the
 * verbosity of the original run and the UDP length declared by the capture). They are the authority; print-ldp.c (same tag) is the reference
 * for the forms the captures do not hold: the status, address list, label mapping and session parameters of a real session.
 *
 * Before the change the printer did not exist: the module is absent and all datagram cases fall. The witnesses are the version refusal and the
 * 18-byte datagram, which print without any table.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ldp-vectors-4.99.4.json';
import { ldpText } from '@/network/devices/linux/network/tcpdump/TcpdumpLdp';

interface Vector { capture: string; length: number; verbose: number; hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

describe('LDP printer against real captures', () => {
  (vectors as Vector[]).forEach((vector, index) => {
    it(`prints datagram ${index + 1} of ${vector.capture} as the real tool did`, () => {
      expect(ldpText(bytesOf(vector.hex), vector.length, vector.verbose, (address) => address)).toBe(vector.text);
    });
  });

  it('witness: a version other than 1 is refused', () => {
    const bytes = [0, 2, 0, 20, 1, 1, 1, 1, 0, 0, ...new Array<number>(20).fill(0)];
    expect(ldpText(bytes, bytes.length, 0, (address) => address)).toBe('LDP version 2 packet not supported');
  });

  it('prints the one-line header without verbose', () => {
    const bytes = [0, 1, 0, 30, 10, 1, 0, 2, 0, 0, ...new Array<number>(30).fill(0)];
    expect(ldpText(bytes, bytes.length, 0, (address) => address)).toBe('LDP, Label-Space-ID: 10.1.0.2:0, pdu-length: 30');
  });
});
