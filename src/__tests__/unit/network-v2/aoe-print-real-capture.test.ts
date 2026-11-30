/**
 * ATA over Ethernet (EtherType 0x88a2, print-aoe.c) against tests/AoE_Linux.pcap (with aoe_1.out plain and aoe_1-v.out at -v: configuration queries and ATA commands of a
 * Linux initiator and target) and aoe-oobr-1.pcap (-v, fuzzed) of the tcpdump 4.99.4 source tree. The captured frames and the text of the real tool are the authority;
 * the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. Measured with git stash on the wiring: every case falls before it.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-aoe-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { capture: string; hex: string; wireLength?: number; texts: Record<string, string> }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

function render(capture: string, text: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return (vectors as Vector[]).filter((vector) => vector.capture === capture).map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    return { actual: formatFrame(frame, invocation.options, state).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, ''), expected: vector.texts[text] };
  });
}

describe('AoE against real captures', () => {
  for (const [capture, text, flags] of [['AoE_Linux', 'plain', []], ['AoE_Linux', 'verbose', ['-v']], ['aoe-oobr-1', 'verbose', ['-v']]] as const) {
    it(`prints every frame of ${capture} like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(capture, text, [...flags]);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }
});
