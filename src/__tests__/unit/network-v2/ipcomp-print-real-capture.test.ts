/**
 * IPComp (IP protocol 108, RFC 3173) against tests/ipcomp-heapoverflow.pcap and its .out (-v) of the tcpdump 4.99.4 source tree: a fuzzed IPv4 datagram of
 * protocol Compressed IP whose capture ends before the compression parameter index, printed ` [|ipcomp]` after the two addresses. The frame and the real
 * text are the authority for print-ipcomp.c; the printed form `IPComp(cpi=0x%04x)` is checked against the C source (the hand case says so).
 *
 * Measured with git stash on TcpdumpFormat.ts alone: the real case falls before the wiring; the hand case calls the printer directly and passes either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ipcomp-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { ipcompText } from '@/network/devices/linux/network/tcpdump/TcpdumpIpcomp';

interface Vector { hex: string; wireLength?: number; texts: { verbose: string } }

describe('IPComp against a real capture', () => {
  it('prints the fuzzed frame of ipcomp-heapoverflow like tcpdump -n -v', () => {
    const invocation = parseInvocation(['-n', '-v']);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const [vector] = vectors as Vector[];
    const bytes = Uint8Array.from((vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    const actual = formatFrame(frame, invocation.options, new TcpdumpRenderState()).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, '');
    expect(actual).toBe(vector.texts.verbose);
  });

  it('hand-built from print-ipcomp.c: the compression parameter index is printed on four hexadecimal digits', () => {
    expect(ipcompText([4, 0, 0x00, 0x2a])).toBe('IPComp(cpi=0x002a)');
  });
});
