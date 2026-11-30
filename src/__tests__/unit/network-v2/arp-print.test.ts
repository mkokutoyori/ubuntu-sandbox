/**
 * print-arp.c at tcpdump 4.99.4 (arp_print and atmarp_print, EtherType 0x0806). Real captures of the tests tree: arp-too-long-tha.pcap (-v, a fuzzed packet whose hardware length is 14) and the first
 * 300 packets of arp-oobr.pcap (-vvv -e, fuzzed: unknown operations dumped in hexadecimal, hardware lengths other than 6, a truncated header), 301 records. The IPoIB capture of ipoib-print.test.ts
 * carries two InfiniBand ARP packets (hardware length 20). Messages are built from the structures and format strings of print-arp.c for the cases the captures do not reach and say so in their
 * names: reverse and inverse requests and replies, protocol types other than IPv4, a protocol length other than 4, a hardware length of 0, Frame Relay addresses (DLCI through q922_string of
 * print-fr.c), InfiniBand addresses, ATM ARP, the hexadecimal dump of an unknown operation and the truncation mark. Measured with git stash on TcpdumpFormat.ts: the real records that carry
 * an unusual hardware length or an unknown operation fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-arp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { arpText, type ArpContext } from '@/network/devices/linux/network/tcpdump/TcpdumpArp';

describe('ARP real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has 301 records', () => {
    expect(real.length).toBe(301);
  });

  it('prints every record like the real tool', () => {
    const states: Record<string, TcpdumpRenderState> = {};
    const mismatches: string[] = [];
    for (const [index, vector] of real.entries()) {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      states[vector.capture] ??= new TcpdumpRenderState();
      const actual = formatFrame(decoded, invocation.options, states[vector.capture]).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      if (actual !== vector.texts.default) mismatches.push(`${vector.capture} #${index + 1}`);
    }
    expect(mismatches).toEqual([]);
  });
});

const context = (verbose = 0, linkLevel = false): ArpContext => ({ linkLevel, verbose, host: (address) => address, ether: (address) => address });
const word = (value: number): number[] => [value >> 8, value & 255];

function arp(hrd: number, pro: number, hln: number, pln: number, op: number, sha: number[], spa: number[], tha: number[], tpa: number[]): number[] {
  return [...word(hrd), ...word(pro), hln, pln, ...word(op), ...sha, ...spa, ...tha, ...tpa];
}

const mac = (last: number): number[] => [1, 2, 3, 4, 5, last];
const ip = (last: number): number[] => [10, 0, 0, last];
const standard = (op: number): number[] => arp(1, 0x0800, 6, 4, op, mac(6), ip(1), mac(7), ip(2));
const text = (bytes: number[], verbose = 0, linkLevel = false): string => arpText(bytes, bytes.length, context(verbose, linkLevel));

describe('ARP messages, built from print-arp.c', () => {
  it('hand-built: a request without a target hardware address, a request with one and a reply', () => {
    expect(text(arp(1, 0x0800, 6, 4, 1, mac(6), ip(1), [0, 0, 0, 0, 0, 0], ip(2)))).toBe('ARP, Request who-has 10.0.0.2 tell 10.0.0.1, length 28');
    expect(text(standard(1))).toBe('ARP, Request who-has 10.0.0.2 (01:02:03:04:05:07) tell 10.0.0.1, length 28');
    expect(text(standard(2))).toBe('ARP, Reply 10.0.0.1 is-at 01:02:03:04:05:06, length 28');
  });

  it('hand-built: -v names the hardware and protocol types, -e drops the ARP word', () => {
    expect(text(standard(2), 1)).toBe('ARP, Ethernet (len 6), IPv4 (len 4), Reply 10.0.0.1 is-at 01:02:03:04:05:06, length 28');
    expect(text(standard(2), 0, true)).toBe('Reply 10.0.0.1 is-at 01:02:03:04:05:06, length 28');
  });

  it('hand-built: reverse and inverse requests and replies', () => {
    expect(text(standard(3))).toBe('ARP, Reverse Request who-is 01:02:03:04:05:07 tell 01:02:03:04:05:06, length 28');
    expect(text(standard(4))).toBe('ARP, Reverse Reply 01:02:03:04:05:07 at 10.0.0.2, length 28');
    expect(text(standard(8))).toBe('ARP, Inverse Request who-is 01:02:03:04:05:07 tell 01:02:03:04:05:06, length 28');
    expect(text(standard(9))).toBe('ARP, Inverse Reply 01:02:03:04:05:06 at 10.0.0.1, length 28');
  });

  it('hand-built: a protocol that is not IPv4, a protocol length other than 4 and a hardware length of 0 print the types and stop', () => {
    expect(text(arp(1, 0x86dd, 6, 16, 1, mac(6), new Array(16).fill(1), mac(7), new Array(16).fill(2)))).toBe('ARP, Ethernet (len 6), IPv6 (len 16), length 52');
    expect(text(arp(1, 0x0800, 6, 3, 1, mac(6), [1, 2, 3], mac(7), [4, 5, 6]))).toBe('ARP, Ethernet (len 6), IPv4 (len 3), length 26');
    expect(text(arp(1, 0x0800, 0, 4, 1, [], ip(1), [], ip(2)))).toBe('ARP, Ethernet (len 0), IPv4 (len 4), length 16');
  });

  it('hand-built: an unknown hardware type or protocol type prints its number', () => {
    expect(text(arp(99, 0x0800, 6, 4, 1, mac(6), ip(1), mac(7), ip(2)), 1)).toContain('Unknown Hardware (99) (len 6), IPv4 (len 4), Request');
    expect(text(arp(1, 0x4321, 6, 4, 1, mac(6), ip(1), mac(7), ip(2)))).toBe('ARP, Ethernet (len 6), Unknown Protocol (0x4321) (len 4), length 28');
  });

  it('hand-built: an unknown operation dumps the packet in hexadecimal and has no length', () => {
    expect(text(standard(77))).toBe('ARP, Unknown (77) \n\t0x0000:  0001 0800 0604 004d 0102 0304 0506 0a00  .......M........\n\t0x0010:  0001 0102 0304 0507 0a00 0002            ............');
  });

  it('hand-built: InfiniBand hardware addresses are twenty colon-separated bytes', () => {
    const target = new Array(20).fill(0);
    target[19] = 9;
    const infiniband = arp(32, 0x0800, 20, 4, 1, new Array(20).fill(0xaa), ip(1), target, ip(2));
    expect(text(infiniband, 1)).toBe('ARP, InfiniBand (len 20), IPv4 (len 4), Request who-has 10.0.0.2 (00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:09) tell 10.0.0.1, length 56');
  });

  it('hand-built: Frame Relay addresses are DLCIs, through q922_string', () => {
    expect(text(arp(15, 0x0800, 2, 4, 2, [0x04, 0x21], ip(1), [0, 0], ip(2)))).toBe('ARP, Reply 10.0.0.1 is-at DLCI 18, length 20');
    expect(text(arp(15, 0x0800, 2, 4, 2, [0x05, 0x21], ip(1), [0, 0], ip(2)))).toBe('ARP, Reply 10.0.0.1 is-at <Invalid DLCI>, length 20');
  });

  it('hand-built: ATM ARP prints the request, the ATM number and the sub-address', () => {
    const header = [...word(19), ...word(0x0800), 20, 0, ...word(1), 4, 0, 0, 4];
    expect(text([...header, ...new Array(20).fill(0x39), ...ip(1), ...ip(2)])).toBe('ARP, Request who-has 10.0.0.2 tell 10.0.0.1, length 40');
    const reply = [...word(19), ...word(0x0800), 20, 0, ...word(2), 4, 0, 0, 4, ...new Array(20).fill(0x39), ...ip(1), ...ip(2)];
    expect(text(reply)).toBe('ARP, Reply 10.0.0.1 is-at 39:39:39:39:39:39:39:39:39:39:39:39:39:39:39:39:39:39:39:39, length 40');
    expect(text([...word(19), ...word(0x0800), 0, 0, ...word(2), 4, 0, 0, 4, ...ip(1), ...ip(2)], 1)).toBe('ARP, ATM, IPv4 (len 4/4), Reply 10.0.0.1 is-at <No address>, length 20');
  });

  it('hand-built: a packet cut before its fixed fields or its protocol addresses is the truncation mark', () => {
    expect(text(standard(1).slice(0, 5))).toBe(' [|arp]');
    expect(text(standard(1).slice(0, 20))).toBe(' [|arp]');
  });
});
