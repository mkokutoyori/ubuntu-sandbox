/**
 * IPv6 extension headers (hop-by-hop, destination options, routing with its type 0, 2 and 4 forms, and the walk of print-ip6.c) against the ipv6-routing-header,
 * ipv6-srh-*, ipv6-too-long-jumbo, ipv6hdr-heapoverflow, ipv6-next-header-oobr-* , ipv6-rthdr-oobr and ip6_frag_asan captures with their .out files of the tcpdump 4.99.4
 * source tree. The captured frames and the text of the real tool are the authority for print-ip6.c, print-ip6opts.c and print-rt6.c; the frames are extracted by
 * scripts/tcpdump/extract_ethernet_frames.py (which now also reads the raw IPv4 and IPv6 link types of the fuzzed captures). Measured with git stash on TcpdumpFormat.ts alone
 * (the printer stays): 11 of 12 cases fall before the wiring; ip6_frag_asan passes either way (the fragment printer already existed). Also fixed on the way: the checksum of an ICMPv6, UDP or TCP segment behind a routing header is checked
 * against the final destination, as nextproto6_cksum does, and IPv4-in-IP, IPv6-in-IP and Ethernet-in-IPv6 print their inner packet through the demux of print-ip-demux.c.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ip6ext-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { capture: string; hex: string; wireLength?: number; texts: Record<string, string> }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];

function render(capture: string, text: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.filter((vector) => vector.capture === capture).flatMap((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0));
    if (frame === null) return [];
    return [{ actual: formatFrame(frame, invocation.options, state).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, ''), expected: vector.texts[text] }];
  });
}

const CASES: readonly (readonly [string, string, string[]])[] = [
  ['ipv6-routing-header', 'verbose', ['-v']],
  ['ipv6-srh-ext-header', 'verbose', ['-v']],
  ['ipv6-srh-insert-cksum', 'verbose', ['-v']],
  ['ipv6-srh-ipproto-ether', 'verbose', ['-v']],
  ['ipv6-srh-ipproto-ether', 'ev', ['-ev']],
  ['ipv6-too-long-jumbo', 'verbose', ['-v']],
  ['ipv6hdr-heapoverflow', 'plain', []],
  ['ipv6hdr-heapoverflow', 'verbose', ['-v']],
  ['ipv6-next-header-oobr-1', 'plain', []],
  ['ipv6-next-header-oobr-2', 'plain', []],
  ['ipv6-rthdr-oobr', 'plain', []],
  ['ip6_frag_asan', 'verbose', ['-v']],
];

describe('IPv6 extension headers against real captures', () => {
  for (const [capture, text, flags] of CASES) {
    it(`prints every frame of ${capture} like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(capture, text, flags);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }
});
