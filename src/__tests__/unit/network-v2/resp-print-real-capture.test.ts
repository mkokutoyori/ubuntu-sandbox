/**
 * RESP, the Redis serialisation protocol (TCP 6379, print-resp.c), against tests/resp_1_benchmark.pcap, resp_2_inline.pcap, resp_3_malicious.pcap and
 * resp_4_infiniteloop.pcapng (-vvv -e) with their .out files of the tcpdump 4.99.4 source tree: 328 frames of a redis-benchmark run, inline commands, bulk strings
 * and arrays with hostile lengths. The captured frames and the text of the real tool are the authority for print-resp.c; the frames are extracted by
 * scripts/tcpdump/extract_ethernet_frames.py. Measured with git stash on TcpdumpTextProtocols.ts alone: the 4 whole-capture cases fall before the wiring.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-resp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { respText } from '@/network/devices/linux/network/tcpdump/TcpdumpResp';

interface Vector { capture: string; hex: string; wireLength?: number; texts: Record<string, string> }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

function render(capture: string, text: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return (vectors as Vector[]).filter((vector) => vector.capture === capture).flatMap((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0));
    if (frame === null) return [];
    return [{ actual: formatFrame(frame, invocation.options, state).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, ''), expected: vector.texts[text] }];
  });
}

describe('RESP against real captures', () => {
  for (const [capture, text, flags] of [['resp_1', 'plain', []], ['resp_2', 'plain', []], ['resp_3', 'plain', []], ['resp_4', 'vvve', ['-vvv', '-e']]] as const) {
    it(`prints every frame of ${capture} like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(capture, text, [...flags]);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }

  it('hand-built from print-resp.c: a bulk string of two bytes and an integer', () => {
    const bytes = Array.from('*2\r\n$2\r\nhi\r\n:42\r\n').map((c) => c.charCodeAt(0));
    expect(respText(bytes, bytes.length)).toBe(': RESP "hi" "42"');
  });
});
