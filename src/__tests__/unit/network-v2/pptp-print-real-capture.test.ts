/**
 * PPTP (TCP 1723, RFC 2637) and its enhanced GRE (version 1, PPP inside) against tests/pptp.pcap with pptp.out (plain) and pptp-v.out (-v) of the tcpdump 4.99.4
 * source tree: 23 frames of a call setup (SCCRQ, SCCRP, OCRQ, OCRP, SLI, ECHORQ/ECHORP, StopCCRQ and the rest) and the GRE data frames that carry an LCP
 * Configure-Request and an IPCP exchange. The captured frames and the text of the real tool are the authority for print-pptp.c, print-gre.c (gre_print_1) and, for the
 * PPP they carry, print-ppp.c; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. The cases built by hand from the C structures say so in their names.
 *
 * Measured with git stash on TcpdumpFormat.ts, TcpdumpTextProtocols.ts and TcpdumpGre.ts (the printers stay): 2 of 6 cases fall before the wiring, the two whole-capture
 * cases; the four that pass either way are the frame count and the three hand cases, which call the printer directly. Before the change the TCP segments printed no PPTP
 * and the GRE frames printed `gre-proto-0x880b`.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-pptp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { pptpText } from '@/network/devices/linux/network/tcpdump/TcpdumpPptp';

interface Vector { capture: string; hex: string; wireLength?: number; texts: { plain: string; verbose: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];

function render(text: 'plain' | 'verbose', flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    return { actual: formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, ''), expected: vector.texts[text] };
  });
}

describe('PPTP against a real capture', () => {
  it('holds the 23 frames of pptp.pcap', () => {
    expect(real.length).toBe(23);
  });

  for (const [text, flags] of [['plain', []], ['verbose', ['-v']]] as const) {
    it(`prints every frame like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(text, [...flags]);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }

  it('hand-built from print-pptp.c: an Echo-Request prints its identifier', () => {
    const bytes = [0, 16, 0, 1, 0x1a, 0x2b, 0x3c, 0x4d, 0, 5, 0, 0, 0, 0, 0, 7];
    expect(pptpText(bytes, 0)).toBe(': pptp CTRL_MSGTYPE=ECHORQ ID(7)');
  });

  it('hand-built from print-pptp.c: a wrong magic cookie is flagged and printed', () => {
    const bytes = [0, 16, 0, 1, 1, 2, 3, 4, 0, 5, 0, 0, 0, 0, 0, 7];
    expect(pptpText(bytes, 0)).toBe(': pptp UNEXPECTED Magic-Cookie!!(01020304) Magic-Cookie=01020304 CTRL_MSGTYPE=ECHORQ ID(7)');
  });

  it('hand-built from print-pptp.c: a message cut inside its body ends with the truncation mark', () => {
    expect(pptpText([0, 16, 0, 1, 0x1a, 0x2b, 0x3c, 0x4d, 0, 5, 0, 0, 0, 0], 0)).toBe(': pptp CTRL_MSGTYPE=ECHORQ [|pptp]');
  });
});
