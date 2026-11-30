/**
 * LISP against tests/lisp_eid_notify.pcap, lisp_eid_register.pcap and lisp_ipv6.pcap with their .out files (-v) of the tcpdump 4.99.4 source tree: eight
 * Map-Notify and Map-Register control datagrams (UDP 4342) with IPv4 and IPv6 EID prefixes, one to two locators each, SHA1 authentication data, the I bit
 * with its xTR-ID and Site-ID, and one packet with trailing data and one whose last record is cut. The captured bytes and the text of the real tool are the
 * authority for print-lisp.c (RFC 6830); the packets are extracted by scripts/tcpdump/extract_udp_vectors.py. The cases built by hand from the C structures say so
 * in their names.
 *
 * Before the change the printer did not exist: every case below falls. The witness is the non-verbose Map-Notify, which prints one line of counts.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-lisp-vectors-4.99.4.json';
import { isLispControlPort, lispText } from '@/network/devices/linux/network/tcpdump/TcpdumpLisp';

interface Vector { capture: string; length: number; hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const numeric = (address: string): string => address;

describe('LISP against a real capture', () => {
  it('witness: the non-verbose Map-Notify prints its counts on one line', () => {
    const first = real[0];
    expect(lispText(bytesOf(first.hex), first.length, false, numeric)).toBe('LISP-Map-Notify, 3 record(s),\n EID 10.30.1.100/32, 1 locator(s) LOC 20.20.8.253\n EID 10.30.1.96/32, 2 locator(s) LOC 20.20.8.251 LOC 20.20.8.252\n EID 10.30.1.80/32, 1 locator(s) LOC 20.20.8.239');
  });

  it('prints the eight datagrams like tcpdump -v', () => {
    expect(real).toHaveLength(8);
    const wrong = real.flatMap((vector, index) => {
      const actual = lispText(bytesOf(vector.hex), vector.length, true, numeric);
      return actual === vector.text ? [] : [`${vector.capture} #${index}\n${actual}\n--- expected\n${vector.text}`];
    });
    expect(wrong).toEqual([]);
  });

  it('listens on the control port 4342 only', () => {
    expect([4342, 4341].map(isLispControlPort)).toEqual([true, false]);
  });

  it('prints only the type of the messages it does not decode, from print-lisp.c', () => {
    const request = [0x10, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(lispText(request, request.length, true, numeric)).toBe('LISP-Map-Request,');
    expect(lispText([0xb0, ...new Array<number>(15).fill(0)], 16, false, numeric)).toBe('unknown-type-11,');
  });

  it('marks a record count of zero and an I bit without room for the ids invalid, from print-lisp.c', () => {
    const empty = [0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(lispText(empty, empty.length, false, numeric)).toBe('LISP-Map-Notify, 0 record(s), (invalid)');
    const noRoom = [0x48, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 32, 0, 0, 0, 0, 0, 1, 10, 0, 0, 1, 0, 0, 0, 0];
    expect(lispText(noRoom, noRoom.length, false, numeric)).toBe('LISP-Map-Notify, 1 record(s),\n EID 10.0.0.1/32, 0 locator(s) (invalid)');
  });

  it('stops at an EID of an address family it does not know, from print-lisp.c', () => {
    const record = [0, 0, 5, 0xa0, 1, 24, 0, 0, 0, 0, 0, 16, 10, 0, 0, 1];
    const message = [0x40, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...record];
    expect(lispText(message, message.length, false, numeric)).toBe('LISP-Map-Notify, 1 record(s),\n');
  });

  it('marks a header cut short truncated, from print-lisp.c', () => {
    expect(lispText([0x40, 0, 0, 1], 16, false, numeric)).toBe(' [|lisp]');
  });
});
