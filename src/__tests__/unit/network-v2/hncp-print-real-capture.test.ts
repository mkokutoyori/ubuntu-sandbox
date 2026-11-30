/**
 * HNCP (UDP 8231, RFC 7787 and 7788) against tests/hncp.pcap (-vvv), hncp_prefix-oobr.pcap (-vvv), hncp_dhcpv4data-oobr.pcap and hncp_dhcpv6data-oobr.pcap (-v) with
 * their .out files of the tcpdump 4.99.4 source tree: the real capture and three fuzzed ones that bend the prefix, DHCPv4 and DHCPv6 records. The captured frames
 * and the text of the real tool are the authority for print-hncp.c; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py.
 *
 * The two fuzzed captures whose IP header declares a length the wire does not hold (hncp_dhcpv4data-oobr: `truncated-ip - 231 bytes missing!`; hncp_dhcpv6data-oobr: an
 * IPv6 payload length the UDP header contradicts) stay `it.fails`: the printer's own lines are right, the gap is the TODO.md entry "un paquet dont la longueur ECRITE
 * depasse la longueur du fil", and closing it turns these two into failures to flip.
 *
 * Measured with git stash on TcpdumpFormat.ts alone (the printer stays): 2 of 8 cases fall before the wiring, hncp and hncp_prefix-oobr. The six that pass either way are
 * the two `it.fails` above (they fail both ways), the witness (the IP header line of the first frame) and the three hand cases, which call the printer directly.
 * The wiring also puts the UDP port dispatch back in the order of print-udp.c, which the two fuzzed captures need: their source port is a RADIUS port and print-udp.c
 * tries HNCP first.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-hncp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { hncpText } from '@/network/devices/linux/network/tcpdump/TcpdumpHncp';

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

const names = { host: (address: string) => address };

describe('HNCP against real captures', () => {
  it('witness: the IP header line of the first frame is the one the existing printer writes', () => {
    expect(render('hncp', 'vvv', ['-vvv'])[0].actual).toMatch(/^IP6? \(/);
  });

  const pendingOnWrittenLength = new Set(['hncp_dhcpv4data-oobr', 'hncp_dhcpv6data-oobr']);
  for (const [capture, text, flags] of [['hncp', 'vvv', ['-vvv']], ['hncp_prefix-oobr', 'vvv', ['-vvv']], ['hncp_dhcpv4data-oobr', 'verbose', ['-v']], ['hncp_dhcpv6data-oobr', 'verbose', ['-v']]] as const) {
    const register = pendingOnWrittenLength.has(capture) ? it.fails : it;
    register(`prints every frame of ${capture} like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(capture, text, [...flags]);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }

  it('hand-built from print-hncp.c: a request for the network state prints its type and size', () => {
    expect(hncpText([0, 1, 0, 0], 4, 3, names)).toBe('hncp (4)\n\tRequest network state (4)');
  });

  it('hand-built from print-hncp.c: without -v the records of the first level come out in line', () => {
    expect(hncpText([0, 1, 0, 0, 0, 1, 0, 0], 8, 0, names)).toBe('hncp (8) Request network state (x2)');
  });

  it('hand-built from print-hncp.c: a header cut inside a record ends with the truncation mark', () => {
    expect(hncpText([0, 4], 8, 3, names)).toBe('hncp (8)\n\t [|hncp]');
  });
});
