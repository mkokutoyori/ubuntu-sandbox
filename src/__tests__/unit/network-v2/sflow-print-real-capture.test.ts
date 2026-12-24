/**
 * sFlow against tests/sflow_multiple_counter_30_pdus.pcap with sflow_multiple_counter_30_pdus-nv.out and sflow_multiple_counter_30_pdus.out (-v) and
 * tests/sflow-print-v6.pcap with sflow-print-v6.out (-vvv) of the tcpdump 4.99.4 source tree: 85 datagrams to UDP port 6343 (sFlow version 5, IPv4 and IPv6
 * agents, flow samples with raw packet, Ethernet frame and extended switch records, counter samples with generic, Ethernet, VLAN and processor
 * counters, expanded forms, datagrams of unsupported versions). The captured bytes and the text of the real tool are the authority for print-sflow.c; the
 * packets are extracted by scripts/tcpdump/extract_udp_vectors.py. The cases built by hand from the C structures say so in their names.
 *
 * Before the change the printer did not exist: every case below falls. The witness is the unsupported-version datagram, which prints one
 * sentence the same way at every verbosity.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-sflow-vectors-4.99.4.json';
import { isSflowPort, sflowText } from '@/network/devices/linux/network/tcpdump/TcpdumpSflow';

interface Vector { capture: string; length: number; hex: string; text: string; verbose: number }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const numeric = (address: string): string => address;
const withoutChecksum = (text: string): string => text.replace(/^\[bad udp cksum [^\]]*\] /, '');

describe('sFlow against a real capture', () => {
  it('witness: a datagram of an unsupported version prints one sentence', () => {
    const unsupported = real.find((vector) => vector.text.startsWith('sFlow version'))!;
    expect(sflowText(bytesOf(unsupported.hex), unsupported.length, 0, numeric)).toBe(withoutChecksum(unsupported.text));
  });

  it('prints the 85 datagrams like tcpdump, plain, -v and -vvv', () => {
    expect(real).toHaveLength(85);
    const wrong = real.flatMap((vector, index) => {
      const actual = sflowText(bytesOf(vector.hex), vector.length, vector.verbose, numeric);
      return actual === withoutChecksum(vector.text) ? [] : [`${vector.capture} #${index}\n${actual}\n--- expected\n${withoutChecksum(vector.text)}`];
    });
    expect(wrong.slice(0, 2)).toEqual([]);
  });

  it('listens on port 6343 only', () => {
    expect([6343, 6344].map(isSflowPort)).toEqual([true, false]);
  });

  it('marks a datagram shorter than its agent header invalid, from print-sflow.c', () => {
    const header = [0, 0, 0, 5, 0, 0, 0, 1, 10, 0, 0, 1];
    expect(sflowText(header, 12, 0, numeric)).toBe('sFlowv5 [length 12 < 28] (invalid)');
  });

  it('stops at a sample of type zero, from print-sflow.c', () => {
    const datagram = [0, 0, 0, 5, 0, 0, 0, 1, 10, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 9, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 4, 1, 2, 3, 4];
    expect(sflowText(datagram, datagram.length, 1, numeric)).toBe('sFlowv5, IPv4 agent 10.0.0.1, agent-id 2, seqnum 1, uptime 9, samples 1, length 40\n\tUnknown (0), length 4,');
  });
});
