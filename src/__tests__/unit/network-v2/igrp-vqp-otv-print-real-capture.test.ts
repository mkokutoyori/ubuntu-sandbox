/**
 * IGRP, VQP and OTV against tests/igrp-oobr.pcap, vqp-oobr.pcap (-v), otv-heapoverflow-1.pcap and otv-heapoverflow-2.pcap with their .out files of the tcpdump
 * 4.99.4 source tree: 22 frames (one fuzzed IGRP request cut mid-entry, one fuzzed VQP response, twenty frames of a capture whose last datagram is OTV on UDP
 * 8472, cut after the instance in the first file and after the overlay in the second). The captured frames and the text of the real tool are the authority for
 * print-igrp.c, print-vqp.c and print-otv.c; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. The cases built by hand from the C
 * structures (an update with a route per class, a VQP response with its objects) say so in their names.
 *
 * Measured with git stash on TcpdumpFormat.ts alone (the three printers stay): 4 of 12 cases fall before the wiring, the four real-capture cases. The eight that pass
 * either way are the witness (the nine UDP lines the existing printer already writes) and the seven hand cases, which call the printers directly and so cannot see the wiring.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-igrp-vqp-otv-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { igrpText } from '@/network/devices/linux/network/tcpdump/TcpdumpIgrp';
import { vqpText } from '@/network/devices/linux/network/tcpdump/TcpdumpVqp';
import { otvText } from '@/network/devices/linux/network/tcpdump/TcpdumpOtv';

interface Vector { capture: string; hex: string; wireLength?: number; texts: Record<string, string> }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];

function render(capture: string, text: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.filter((vector) => vector.capture === capture).map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    return { actual: formatFrame(frame, invocation.options, state).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, ''), expected: vector.texts[text] };
  });
}

const names = { host: (address: string) => address, ether: (mac: string) => mac };

describe('IGRP, VQP and OTV against real captures', () => {
  it('witness: the nine UDP lines of the OTV captures that precede the OTV datagram are the ones the existing printer writes', () => {
    const rendered = render('otv-heapoverflow-1', 'plain', []);
    expect(rendered.slice(0, 9).every(({ actual, expected }) => actual === expected)).toBe(true);
  });

  for (const [capture, text, flags] of [['igrp-oobr', 'verbose', ['-v']], ['vqp-oobr', 'verbose', ['-v']], ['otv-heapoverflow-1', 'plain', []], ['otv-heapoverflow-2', 'plain', []]] as const) {
    it(`prints every frame of ${capture} like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(capture, text, [...flags]);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }

  it('hand-built from print-igrp.c: an update lists interior, system and exterior routes with their metric', () => {
    const entry = (net: number[], delay: number, bandwidth: number) => [...net, 0, 0, delay, 0, 0, bandwidth & 255, 5, 220, 255, 1, 3];
    const bytes = [0x11, 1, 0, 7, 0, 1, 0, 1, 0, 1, 0, 0, ...entry([10, 0, 0], 2, 100), ...entry([20, 0, 0], 3, 50), ...entry([30, 0, 0], 4, 20)];
    expect(igrpText(bytes, bytes.length, 0)).toBe(
      'igrp: update V1 edit=1 AS=7 (1/1/1) *.10.0.0 d=20 b=100000 r=255 l=1 M=102 mtu=1500 in 3 hops 20.0.0.0 d=30 b=200000 r=255 l=1 M=53 mtu=1500 in 3 hops X30.0.0.0 d=40 b=500000 r=255 l=1 M=24 mtu=1500 in 3 hops',
    );
  });

  it('hand-built from print-igrp.c: bytes left after the routes are reported and the packet is invalid', () => {
    const bytes = [0x12, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    expect(igrpText(bytes, bytes.length, 0)).toBe('igrp: request V1 edit=0 AS=1 (0/0/0) [extra bytes 14] (invalid)');
  });

  it('hand-built from print-vqp.c: a version other than 1 is refused in one line', () => {
    expect(vqpText([2, 1, 0, 1, 0, 0, 0, 1], 8, 0, names)).toBe('VQP version 2 packet not supported');
  });

  it('hand-built from print-vqp.c: the short form names the message and the error code', () => {
    expect(vqpText([1, 2, 3, 1, 0, 0, 0, 1], 8, 0, names)).toBe('VQPv1 Response, VLAN Message, error-code Access denied (3), length 8');
  });

  it('hand-built from print-vqp.c: -v decodes an address object and a name object', () => {
    const bytes = [1, 1, 0, 2, 0, 0, 0, 9, 0, 0, 0x0c, 1, 0, 4, 10, 1, 2, 3, 0, 0, 0x0c, 3, 0, 3, 0x61, 0x62, 0x63];
    expect(vqpText(bytes, bytes.length, 1, names)).toBe(
      '\n\tVQPv1, Request, Join Port Message, error-code No error (0), seq 0x00000009, items 2, length 27'
      + '\n\t  Client IP Address Object (0x00000c01), length 4, value: 10.1.2.3 (0x0a010203)'
      + '\n\t  VLAN Name Object (0x00000c03), length 3, value: abc',
    );
  });

  it('hand-built from print-otv.c: a header shorter than 8 bytes is invalid', () => {
    expect(otvText([0x08, 0, 0, 1], 4, () => '')).toBe('OTV, [length 4 < 8] (invalid)');
  });

  it('hand-built from print-otv.c: flags, overlay, instance, then the inner Ethernet frame', () => {
    expect(otvText([0x08, 0, 0, 1, 0, 0, 2, 0, 9], 9, (inner, length) => `inner ${inner.length}/${length}`)).toBe('OTV, flags [I] (0x08), overlay 1, instance 2\ninner 1/1');
  });
});
