/**
 * DVMRP and mtrace, the IGMP message types 0x13, 0x1e and 0x1f, against tests/mrinfo_query.pcap with dvmrp.out and tests/mtrace.pcap with mtrace.out of the
 * tcpdump 4.99.4 source tree (an Ask-neighbors2 and its Neighbors2 reply with two interfaces, one of them the querier; an mtrace query and its answer). The
 * captured bytes and the text of the real tool are the authority for print-dvmrp.c and for print_mtrace of print-igmp.c; the packets are extracted by
 * scripts/tcpdump/extract_ipv4_vectors.py. The cases built by hand from the C structures (probe, report, prune, graft, old neighbours, the length refusals)
 * say so in their names.
 *
 * Before the change the four real datagrams printed "igmp-19" and "igmp-31": every real case falls. The witness is the IGMP v2 report, which the printer
 * wrote right before and after.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-igmp-extensions-vectors-4.99.4.json';
import { igmpText } from '@/network/devices/linux/network/tcpdump/TcpdumpIgmp';

interface Vector { capture: string; hex: string; length: number; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const numeric = (address: string): string => address;
const stripped = (text: string): string => text.replace(/^IP \S+ > \S+: /, '');

describe('DVMRP and mtrace against a real capture', () => {
  it('witness: an IGMP v2 report still prints as before', () => {
    expect(igmpText([0x16, 0, 0, 0, 224, 0, 0, 5], 8, 0, false, numeric)).toBe('igmp v2 report 224.0.0.5');
  });

  it('prints the four real datagrams like tcpdump -n', () => {
    expect(real).toHaveLength(4);
    real.forEach((vector, index) => {
      expect(igmpText(bytesOf(vector.hex), vector.length, 0, false, numeric), `${vector.capture} #${index}`).toBe(stripped(vector.text));
    });
  });

  it('prints a Probe with its generation id at -v and the neighbours at -vv, from print-dvmrp.c', () => {
    const message = [0x13, 1, 0, 0, 0, 0, 0xff, 0x0b, 0, 0, 0x12, 0x34, 10, 0, 0, 1, 10, 0, 0, 2];
    expect(igmpText(message, message.length, 0, false, numeric)).toBe('igmp dvmrp Probe');
    expect(igmpText(message, message.length, 1, false, numeric)).toMatch(/^igmp dvmrp Probe genid 4660/);
    expect(igmpText(message, message.length, 2, false, numeric)).toMatch(/^igmp dvmrp Probe\n\tgenid 4660\n\tneighbor 10\.0\.0\.1\n\tneighbor 10\.0\.0\.2/);
  });

  it('prints a Report with its masks and metrics at -vv only, from print-dvmrp.c', () => {
    const message = [0x13, 2, 0, 0, 0, 0, 0, 0, 255, 0, 0, 10, 1, 1, 11, 2, 0x82];
    expect(igmpText(message, message.length, 1, false, numeric)).toBe('igmp dvmrp Report bad igmp cksum 0!');
    expect(igmpText(message, message.length, 2, false, numeric)).toBe(
      'igmp dvmrp Report\n\tMask 255.255.0.0\n\t  10.1.0.0 metric 1\n\t  11.2.0.0 metric 2 bad igmp cksum 0!',
    );
  });

  it('prints a Prune with its timer and a Graft and its acknowledgement, from print-dvmrp.c', () => {
    const prune = [0x13, 7, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1, 224, 1, 1, 1, 0, 0, 0x0e, 0x10];
    expect(igmpText(prune, prune.length, 0, false, numeric)).toBe('igmp dvmrp Prune src 10.0.0.1 grp 224.1.1.1 timer 1h');
    expect(igmpText([0x13, 8, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1, 224, 1, 1, 1], 16, 0, false, numeric)).toBe('igmp dvmrp Graft src 10.0.0.1 grp 224.1.1.1');
    expect(igmpText([0x13, 9, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1, 224, 1, 1, 1], 16, 0, false, numeric)).toBe('igmp dvmrp Graft-ACK src 10.0.0.1 grp 224.1.1.1');
  });

  it('prints the old neighbour list, from print-dvmrp.c', () => {
    const message = [0x13, 4, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1, 3, 1, 1, 10, 0, 0, 2];
    expect(igmpText(message, message.length, 0, false, numeric)).toBe('igmp dvmrp Neighbors(old) [10.0.0.1 -> 10.0.0.2, (3/1)]');
  });

  it('writes every flag of a Neighbors2 entry in the order of print-dvmrp.c', () => {
    const message = [0x13, 6, 0, 0, 0, 0, 3, 0, 10, 0, 0, 1, 1, 1, 0x73, 1, 10, 0, 0, 2];
    expect(igmpText(message, message.length, 0, false, numeric)).toBe('igmp dvmrp Neighbors2 (v 0.3): [10.0.0.1 -> 10.0.0.2 (1/1/tunnel/srcrt/querier/disabled/down)]');
  });

  it('refuses short bodies in the words of print-dvmrp.c', () => {
    expect(igmpText([0x13, 6, 0, 0, 0, 0, 0, 0, 1, 2], 10, 0, false, numeric)).toBe('igmp dvmrp Neighbors2 (v 0.0): [length 2 < 8] (invalid)');
    expect(igmpText([0x13, 4, 0, 0, 0, 0, 0, 0, 1, 2], 10, 0, false, numeric)).toBe('igmp dvmrp Neighbors(old) [length 2 < 7] (invalid)');
    expect(igmpText([0x13, 1, 0, 0], 4, 0, false, numeric)).toBe('igmp dvmrp [len 4]');
  });

  it('names an unknown DVMRP type and marks a cut capture, from print-dvmrp.c', () => {
    expect(igmpText([0x13, 99, 0, 0, 0, 0, 0, 0], 8, 0, false, numeric)).toBe('igmp dvmrp [type 99]');
    expect(igmpText([0x13, 7, 0, 0, 0, 0, 0, 0, 10, 0], 20, 0, false, numeric)).toBe('igmp dvmrp Prune [|dvmrp]');
  });

  it('adds with-ttl to an mtrace whose reply address is a group, from print_mtrace', () => {
    const query = [0x1f, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, 224, 0, 1, 1, 64, 0, 0, 9];
    expect(igmpText(query, query.length, 0, false, numeric)).toBe('mtrace 9: 10.0.0.1 to 10.0.0.2 reply-to 224.0.1.1 with-ttl 64');
    expect(igmpText([0x1e, 0, 0, 0, 0, 0, 0, 0], 8, 0, false, numeric)).toBe(' [invalid len 8]');
  });
});
