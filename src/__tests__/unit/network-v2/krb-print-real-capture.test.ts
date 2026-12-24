/**
 * Kerberos over UDP (ports 88 and 750) against the datagrams of tests/babel_update_oobr.pcap with babel_update_oobr.out of the tcpdump 4.99.4 source tree
 * that print-udp.c hands to krb_print: fuzzed Kerberos 4 datagrams cut at 27 bytes (KDC_REQUEST in both byte orders with a name, an instance and a realm
 * run into the cut, APPL_REQUEST_MUTUAL, and datagrams whose first byte names no version, for which the real tool prints nothing). The captured bytes and
 * the text of the real tool are the authority for print-krb.c; the packets are extracted by scripts/tcpdump/extract_udp_vectors.py. The Kerberos 4 replies and
 * errors, which the capture does not hold, are built from the C structures and say so in their names. Kerberos 5 prints " v5" and nothing else
 * ("Decode ASN.1 here someday"), so there is no more to check against.
 *
 * Before the change the printer did not exist: the datagrams that print a version fall, the ones that print nothing pass either way (the witness is
 * the version-less datagram, which proves the extraction pairs frames and texts correctly).
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-krb-vectors-4.99.4.json';
import { isKerberosPort, krbText } from '@/network/devices/linux/network/tcpdump/TcpdumpKrb';

interface Vector { capture: string; length: number; hex: string; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const withoutChecksum = (text: string): string => text.replace(/^\[bad udp cksum [^\]]*\] /, '');
const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

describe('Kerberos over UDP against a real capture', () => {
  it('witness: a datagram whose first byte is no version prints nothing', () => {
    const silent = real.find((vector) => vector.text === '')!;
    expect(krbText(bytesOf(silent.hex))).toBe('');
  });

  it('prints every Kerberos datagram of the capture like tcpdump', () => {
    expect(real.length).toBe(92);
    expect(real.filter((vector) => vector.text.includes('v4')).length).toBeGreaterThan(10);
    const wrong = real.flatMap((vector, index) => {
      const actual = krbText(bytesOf(vector.hex));
      return actual === withoutChecksum(vector.text) ? [] : [`#${index}\n${JSON.stringify(actual)}\n--- expected\n${JSON.stringify(withoutChecksum(vector.text))}`];
    });
    expect(wrong).toEqual([]);
  });

  it('listens on ports 88 and 750 only', () => {
    expect([88, 750, 749].map(isKerberosPort)).toEqual([true, true, false]);
  });

  it('prints Kerberos 5 as a bare version and versions 1 to 3 likewise, from print-krb.c', () => {
    expect(krbText([106, 0x82])).toBe(' v5');
    expect(krbText([107])).toBe(' v5');
    expect(krbText([2, 2])).toBe(' v2');
  });

  it('marks an empty datagram cut, from print-krb.c', () => {
    expect(krbText([])).toBe(' [|krb]');
  });

  it('prints a Kerberos 4 KDC reply with its ticket length, in both byte orders, from print-krb.c', () => {
    const body = [...ascii('alice'), 0, 0, ...ascii('EXAMPLE'), 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0x01, 0x02];
    expect(krbText([4, 4, ...body])).toBe(' v4 be KDC_REPLY: alice.@EXAMPLE (258)');
    expect(krbText([4, 5, ...body])).toBe(' v4 le KDC_REPLY: alice.@EXAMPLE (513)');
  });

  it('prints a Kerberos 4 error reply with its name, from print-krb.c', () => {
    const body = [...ascii('bob'), 0, ...ascii('inst'), 0, ...ascii('REALM'), 0, 0, 0, 0, 0, 0, 8, 0, 0, ...ascii('no such user'), 0];
    expect(krbText([4, 10, ...body])).toBe(' v4 be ERR_REPLY: bob.inst@REALM PRINCIPAL_UNKNOWN no such user');
    const unknown = [...ascii('bob'), 0, 0, ...ascii('R'), 0, 0, 0, 0, 0, 0, 99, 0, 0, 0];
    expect(krbText([4, 10, ...unknown])).toBe(' v4 be ERR_REPLY: bob.@R #99 ');
  });

  it('prints a Kerberos 4 application request, from print-krb.c', () => {
    expect(krbText([4, 6, 3, ...ascii('REALM'), 0, 7, 9])).toBe(' v4 be APPL_REQUEST: v3 REALM (7) (9)');
  });

  it('names an unknown message type with its number and marks a cut name, from print-krb.c', () => {
    expect(krbText([4, 0x22])).toBe(' v4 be #34: (unknown)');
    expect(krbText([4, 2, 0, 0, ...ascii('abc')])).toBe(' v4 be KDC_REQUEST: .@abc [|krb]');
  });
});
