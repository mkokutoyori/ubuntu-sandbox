/**
 * dns-zlip-1/2/3.pcap of the tcpdump 4.99.4 tests tree (printf_z.tests): UDP datagrams to port 53 whose UDP length leaves no DNS message at all. print_domain() names its protocol with
 * nd_print_protocol ("domain", no brackets) before " [length 0 < 12] (invalid)"; the printer wrote " [|domain]" there, a truncation marker for a message that is not truncated. Measured with
 * git stash on TcpdumpDomain.ts: the three captures fall.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-dns-zlip-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

describe('DNS datagrams with no message, real captures of tcpdump 4.99.4', () => {
  for (const vector of vectors as { capture: string; hex: string; wireLength?: number; texts: { default: string } }[]) {
    it(`prints ${vector.capture} like the real tool`, () => {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n']);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
    });
  }
});
