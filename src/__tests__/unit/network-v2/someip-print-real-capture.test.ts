/**
 * SOME/IP (UDP 30490 and `-T someip`, print-someip.c) against tests/someip1.pcap (three notifications) and someip2.pcap (a request without return) with their .out
 * files of the tcpdump 4.99.4 source tree. The real tool ends each line with a newline of its own, which the extracted text drops with the blank line that follows it;
 * the comparison trims the end of both sides. The captured frames and the text of the real tool are the authority for print-someip.c. Measured with git stash on
 * TcpdumpFormat.ts and TcpdumpCli.ts alone: the 2 cases fall before the wiring.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-someip-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { someipText } from '@/network/devices/linux/network/tcpdump/TcpdumpSomeip';

interface Vector { capture: string; hex: string; wireLength?: number; texts: { plain: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

describe('SOME/IP against real captures', () => {
  for (const capture of ['someip1', 'someip2']) {
    it(`prints every frame of ${capture} like tcpdump -n`, () => {
      const invocation = parseInvocation(['-n']);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const state = new TcpdumpRenderState();
      const rendered = (vectors as Vector[]).filter((vector) => vector.capture === capture).map((vector) => {
        const bytes = bytesOf(vector.hex);
        const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
        return { actual: formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, '').trimEnd(), expected: vector.texts.plain.trimEnd() };
      });
      expect(rendered.length).toBeGreaterThan(0);
      for (const { actual, expected } of rendered) expect(actual).toBe(expected);
    });
  }

  it('hand-built from print-someip.c: a message shorter than the 16-byte header is invalid', () => {
    expect(someipText([0, 1, 2, 3], 4)).toBe('SOMEIP (invalid)');
  });
});
