/**
 * ISAKMP against the isakmp*, ikev2* and ikev1* captures of the tcpdump 4.99.4 source tree with their .out files (isakmp1, isakmp2, isakmp3 -v, isakmp5-v,
 * ikev2four at -v, -vvv and -vvvv, ikev2pI2-segfault with and without -v, isakmp-3948-oobr-2, isakmp-rfc3948-oobr (UDP 4500, NAT-T), isakmp-no-none-np -vvv -e,
 * isakmpv1-attr-oobr, isakmp-ikev1_n_print-oobr, ikev1_id_ipv6_addr_subnet-oobr and isakmp-various-oobr at -v): 66 frames of IKEv1 and IKEv2, the first ones
 * real, the others fuzzed. The captured frames and the text of the real tool are the authority for print-isakmp.c (RFC 2407, 2408, 5996); the frames are
 * extracted by scripts/tcpdump/extract_ethernet_frames.py, which now reads pcapng and the "[Error converting time]" records the fuzzed captures produce.
 * The cookie cache that tells initiator from responder is one per run, as the static table of the C is.
 *
 * Before the change UDP 500 and 4500 printed as bare UDP: every case falls. The witness is the IP header line of the first frame, which the existing printer
 * already writes.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-isakmp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { IsakmpCookies, isakmpNattText, isakmpText, type IsakmpContext } from '@/network/devices/linux/network/tcpdump/TcpdumpIsakmp';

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

const CASES: readonly (readonly [string, string, string[]])[] = [
  ['isakmp1', 'plain', []],
  ['isakmp2', 'plain', []],
  ['isakmp3', 'verbose', ['-v']],
  ['isakmp5-v', 'verbose', ['-v']],
  ['ikev2four', 'verbose', ['-v']],
  ['ikev2four', 'vvv', ['-vvv']],
  ['ikev2four', 'vvvv', ['-vvvv']],
  ['ikev2pI2', 'plain', []],
  ['ikev2pI2', 'verbose', ['-v']],
  ['isakmp-3948-oobr-2', 'plain', []],
  ['isakmp-rfc3948-oobr', 'plain', []],
  ['isakmp-no-none-np', 'vvvLink', ['-vvv', '-e']],
  ['isakmpv1-attr-oobr', 'verbose', ['-v']],
  ['isakmp-ikev1_n_print-oobr', 'verbose', ['-v']],
  ['ikev1_id_ipv6_addr_subnet-oobr', 'verbose', ['-v']],
  ['isakmp-various-oobr', 'verbose', ['-v']],
];

describe('ISAKMP and IKEv2 against real captures', () => {
  it('witness: the IP header line of the first IKEv1 frame is the one the existing printer writes', () => {
    expect(render('isakmp5-v', 'verbose', ['-v'])[0].actual).toMatch(/^IP \(tos 0xc0, ttl 255, id 101, offset 0, flags \[none\], proto UDP \(17\), length 176\)\n/);
  });

  it('holds the 66 frames of the captures', () => {
    expect(new Set(real.map((vector) => vector.capture)).size).toBe(13);
    expect(real.length).toBe(66);
  });

  for (const [capture, text, flags] of CASES) {
    it(`prints every frame of ${capture} like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(capture, text, flags);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }

  const context = (verbose: number): IsakmpContext => ({
    verbose, numeric: true, cookies: new IsakmpCookies(), ipVersion: 4, source: '10.0.0.1', destination: '10.0.0.2',
    host: (address) => address, protocolName: () => null,
  });

  it('hand-built from print-isakmp.c: a NAT-T keep-alive is one byte 0xff', () => {
    expect(isakmpNattText([0xff], 1, context(0), () => '')).toBe('isakmp-nat-keep-alive');
  });

  it('hand-built from print-isakmp.c: fewer than 4 bytes on UDP 4500 end with the RFC 3948 truncation mark', () => {
    expect(isakmpNattText([1, 2], 2, context(0), () => '')).toBe(' [|isakmp_rfc3948]');
  });

  it('hand-built from print-isakmp.c: a datagram shorter than the ISAKMP header is cut', () => {
    expect(isakmpText([0, 1, 2], 3, context(0))).toBe(' [|isakmp]');
  });

  it('hand-built from print-isakmp.c: an all-zero initiator cookie stays unknown, because the static cache starts full of zero cookies', () => {
    const header = [...new Array(16).fill(0), 0, 0x10, 2, 0, 0, 0, 0, 0, 0, 0, 0, 28];
    expect(isakmpText(header, 28, context(0))).toBe('isakmp: phase 1 ? ident');
  });
});
