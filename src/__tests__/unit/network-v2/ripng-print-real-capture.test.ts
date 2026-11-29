/**
 * RIPng against tests/hoobr_ripng_print.pcap and its .out of the tcpdump 4.99.4 source tree (one fuzzed IPv4 datagram on UDP 521 whose version byte is 48:
 * "ripng [version 48, must be 1] (invalid)"), plus cases built by hand from the C structures of print-ripng.c (request dump, request and response entries with tag
 * and metric, -vv one entry per line, a length that is not a whole number of entries, an unknown command, a cut capture). The hand cases say so in their names;
 * no other RIPng capture exists in the source tree.
 *
 * Before the change every case printed as bare UDP: all of them fall. The witness is the real capture, whose expected text is copied from the real .out.
 */
import { describe, expect, it } from 'vitest';
import { ripngText } from '@/network/devices/linux/network/tcpdump/TcpdumpRipng';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

const name = (address: string): string => address;

function entry(prefix: string, tag: number, length: number, metric: number): number[] {
  const bytes = prefix.split(':').flatMap((group) => [parseInt(group.padStart(4, '0').slice(0, 2), 16), parseInt(group.padStart(4, '0').slice(2), 16)]);
  return [...bytes, tag >> 8, tag & 255, length, metric];
}

const NET = entry('2001:0db8:0000:0000:0000:0000:0000:0000'.replace(/:0000/g, ':0').replace('2001:0db8', '2001:db8'), 0, 32, 3);

describe('RIPng, print-ripng.c', () => {
  it('the real capture hoobr_ripng_print prints the version refusal', () => {
    const hex = '30303030303030303030303008004530303030300000301130303030303030303030020930300020303001303030303030';
    const bytes = Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
    const invocation = parseInvocation(['-n']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    const text = formatFrame(frame, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
    expect(text).toContain('ripng [version 48, must be 1] (invalid)');
  });

  it('hand-built: a request for the whole table prints "dump"', () => {
    const dest = new Array(16).fill(0);
    expect(ripngText([1, 1, 0, 0, ...dest, 0, 0, 0, 16], 24, 0, name)).toBe(' ripng-req dump');
  });

  it('hand-built: a response lists prefix, tag and metric', () => {
    const bytes = [2, 1, 0, 0, ...entry('2001:db8:0:0:0:0:0:0', 0, 32, 3), ...entry('fe80:0:0:0:0:0:0:0', 7, 10, 0)];
    expect(ripngText(bytes, bytes.length, 0, name)).toBe(' ripng-resp 2: 2001:db8::/32 (3) fe80::/10 [7]');
  });

  it('hand-built: -vv prints one entry per line', () => {
    const bytes = [2, 1, 0, 0, ...NET];
    expect(ripngText(bytes, bytes.length, 2, name)).toBe(' ripng-resp 1:\n\t2001:db8::/32 (3)');
  });

  it('hand-built: a length that is not a whole number of entries is invalid', () => {
    const bytes = [2, 1, 0, 0, ...NET, 9, 9];
    expect(ripngText(bytes, bytes.length, 0, name)).toBe(' ripng-resp 1[26]: 2001:db8::/32 (3) (invalid)');
  });

  it('hand-built: an unknown command is invalid', () => {
    expect(ripngText([9, 1, 0, 0], 4, 0, name)).toBe(' ripng-9 ?? 4 (invalid)');
  });

  it('hand-built: a cut capture ends with [|ripng] after the entries that were whole', () => {
    const bytes = [2, 1, 0, 0, ...NET, ...NET.slice(0, 10)];
    expect(ripngText(bytes, 44, 0, name)).toBe(' ripng-resp 2: 2001:db8::/32 (3)  [|ripng]');
  });
});
