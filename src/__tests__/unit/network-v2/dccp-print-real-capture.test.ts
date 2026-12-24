/**
 * DCCP (IP protocol 33, RFC 4340) against dccp_partial_csum_v4_simple, dccp_partial_csum_v4_longer, dccp_partial_csum_v6_simple, dccp_partial_csum_v6_longer
 * (real captures with partial checksum coverage) and dccp_options-oobr (a fuzzed one) with their .out files (-vv) of the tcpdump 4.99.4 source tree: the
 * connection set-up, data and ack packets, the option list and the checksum computed over the coverage the header declares. The captured frames and the text of
 * the real tool are the authority for print-dccp.c; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. The captures also hold frames the
 * DCCP printer does not own (802.3 Null Information frames, IPv6 neighbour traffic); the comparison is made on the lines that carry DCCP. Measured with git
 * stash on TcpdumpFormat.ts alone (the printer stays): the 5 cases fall before the wiring.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-dccp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { capture: string; hex: string; wireLength?: number; texts: { vv: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];

function render(capture: string): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', '-vv']);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.filter((vector) => vector.capture === capture).flatMap((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0));
    if (frame === null || !vector.texts.vv.includes('DCCP')) return [];
    return [{ actual: formatFrame(frame, invocation.options, state).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, ''), expected: vector.texts.vv }];
  });
}

describe('DCCP against real captures', () => {
  for (const capture of ['dccp_partial_csum_v4_simple', 'dccp_partial_csum_v4_longer', 'dccp_partial_csum_v6_simple', 'dccp_partial_csum_v6_longer', 'dccp_options-oobr']) {
    it(`prints every DCCP frame of ${capture} like tcpdump -n -vv`, () => {
      const rendered = render(capture);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }
});
