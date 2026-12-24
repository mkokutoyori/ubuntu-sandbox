/**
 * MS NLB heartbeat (EtherType 0x886f, print-msnlb.c) and Ethernet Configuration Testing Protocol "Loopback" (EtherType 0x9000, print-loopback.c) against tests/msnlb.pcap,
 * msnlb2.pcapng (heartbeats cut before their priority), and loopback.pcap with their .out files of the tcpdump 4.99.4 source tree: 10 frames. The captured frames and
 * the text of the real tool are the authority; the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py.
 *
 * Measured with git stash on TcpdumpFormat.ts alone (the printers stay): the 3 cases fall before the wiring.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-msnlb-loopback-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { capture: string; hex: string; wireLength?: number; texts: { plain: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

describe('MS NLB heartbeat and Loopback against real captures', () => {
  for (const capture of ['msnlb', 'msnlb2', 'loopback']) {
    it(`prints every frame of ${capture} like tcpdump -n`, () => {
      const invocation = parseInvocation(['-n']);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const state = new TcpdumpRenderState();
      const rendered = (vectors as Vector[]).filter((vector) => vector.capture === capture).map((vector) => {
        const bytes = bytesOf(vector.hex);
        const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
        return { actual: formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, ''), expected: vector.texts.plain };
      });
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }
});
