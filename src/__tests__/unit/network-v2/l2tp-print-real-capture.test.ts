/**
 * L2TP (UDP 1701, RFC 2661) against tests/l2tp-avp-overflow.pcap (-v) and its .out of the tcpdump 4.99.4 source tree: twenty fuzzed datagrams that carry control
 * messages whose AVP lengths overflow, ACCM and vendor attributes, and two that are not L2TP at all. The captured frames and the text of the real tool are the
 * authority for print-l2tp.c; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. The cases built by hand from the C structures (a
 * Start-Control-Connection-Request, a zero-length body, a data message that carries PPP, an L2F header) say so in their names.
 *
 * Measured with git stash on TcpdumpFormat.ts alone (the printer stays): 1 of 7 cases falls before the wiring, the real capture; the six that pass either way are the frame
 * count and the five hand cases, which call the printer directly.
 *
 * The real cases compare the lines that carry the L2TP text, not the whole frame: the IP header of these fuzzed datagrams declares lengths the wire does not hold
 * (TODO.md, "un paquet dont la longueur ECRITE depasse la longueur du fil") and two of the twenty records are Ethernet frames cut before their header, which the
 * decoder does not take.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-l2tp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { l2tpText } from '@/network/devices/linux/network/tcpdump/TcpdumpL2tp';
import type { PppContext } from '@/network/devices/linux/network/tcpdump/TcpdumpPpp';

interface Vector { capture: string; hex: string; wireLength?: number; texts: { verbose: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const ppp: PppContext = { verbose: 0, linkLevel: false, numeric: true, host: (a) => a, ether: (m) => m, inner: () => '' };
const real = vectors as Vector[];

function render(): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', '-v']);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.flatMap((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0));
    if (frame === null) return [];
    return [{ actual: formatFrame(frame, invocation.options, state).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, ''), expected: vector.texts.verbose }];
  });
}

const l2tpLines = (text: string): string => text.split('\n').filter((line) => line.includes('l2tp:') || line.includes('l2f:')).join('\n');

describe('L2TP against a real capture', () => {
  it('holds the twenty frames of l2tp-avp-overflow', () => {
    expect(real.length).toBe(20);
  });

  it('prints the L2TP line of every frame that carries one like tcpdump -n -v', () => {
    const rendered = render().filter(({ expected }) => expected.includes('l2tp:'));
    expect(rendered.length).toBeGreaterThan(10);
    const wrong = rendered.flatMap(({ actual, expected }, index) => (l2tpLines(actual) === l2tpLines(expected) ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
    expect(wrong.slice(0, 2)).toEqual([]);
  });

  it('hand-built from print-l2tp.c: a Start-Control-Connection-Request lists its AVPs', () => {
    const avp = (mandatory: boolean, type: number, value: number[]) => [(mandatory ? 0x80 : 0) | ((6 + value.length) >> 8), (6 + value.length) & 0xff, 0, 0, 0, type, ...value];
    const body = [...avp(true, 0, [0, 1]), ...avp(true, 2, [1, 0]), ...avp(true, 3, [0, 0, 0, 3]), ...avp(false, 7, [0x72, 0x31])];
    const bytes = [0xc8, 0x02, 0, 12 + body.length, 0, 0, 0, 0, 0, 1, 0, 0, ...body];
    expect(l2tpText(bytes, bytes.length, ppp)).toBe(' l2tp:[TLS](0/0)Ns=1,Nr=0 *MSGTYPE(SCCRQ) *PROTO_VER(1.0) *FRAMING_CAP(AS) HOST_NAME(r1)');
  });

  it('hand-built from print-l2tp.c: a control message without a body is a zero-length-body acknowledgement', () => {
    expect(l2tpText([0xc8, 0x02, 0, 12, 0, 0, 0, 0, 0, 1, 0, 2], 12, ppp)).toBe(' l2tp:[TLS](0/0)Ns=1,Nr=2 ZLB');
  });

  it('hand-built from print-l2tp.c: an L2F header is announced and nothing else is read', () => {
    expect(l2tpText([0x00, 0x01], 2, ppp)).toBe(' l2f:');
  });

  it('hand-built from print-l2tp.c: a data message hands its payload to the PPP printer between braces', () => {
    const bytes = [0x40, 0x02, 0, 14, 0, 5, 0, 6, 0xff, 0x03, 0xc0, 0x21, 5, 1];
    expect(l2tpText(bytes, bytes.length, ppp)).toContain(' l2tp:[L](5/6) {LCP, ');
  });

  it('hand-built from print-l2tp.c: a length field larger than the datagram is reported', () => {
    expect(l2tpText([0xc8, 0x02, 0, 99, 0, 0, 0, 0, 0, 1, 0, 2], 12, ppp)).toBe(' l2tp:[TLS](0/0)Ns=1,Nr=2 Length 99 larger than packet');
  });
});
