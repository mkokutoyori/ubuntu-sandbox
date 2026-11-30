/**
 * eigrp-tlv-oobr.pcap of the tcpdump 4.99.4 tests tree (printf_z.tests, -vvv -e): a fuzzed EIGRP Hello whose TLV lengths run far past the capture. print-eigrp.c prints every line it has
 * produced (the header, each TLV line, the dumps) and only then " [|eigrp]"; the printer kept its text in a local that the truncation exception discarded, so the whole packet printed as
 * " [|eigrp]". Measured with git stash on TcpdumpEigrp.ts: the capture falls.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-eigrp-oobr-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { eigrpText } from '@/network/devices/linux/network/tcpdump/TcpdumpEigrp';

describe('EIGRP truncated in the middle of its TLVs', () => {
  const [vector] = vectors as { hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('prints eigrp-tlv-oobr like the real tool', () => {
    const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    const invocation = parseInvocation(['-n', ...vector.args]);
    if (invocation.kind !== 'capture') throw new Error('options refused');
    const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
    expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
  });

  it('hand-built: a Hello cut inside its first TLV keeps the header lines and marks the truncation', () => {
    const bytes = [2, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0, 1, 0, 12, 0, 1];
    expect(eigrpText(bytes, 32, 1, (address) => address)).toBe(
      '\n\tEIGRP v2, opcode: Hello (5), chksum: 0x0000, Flags: [none]\n\tseq: 0x00000000, ack: 0x00000000, VRID: 0, AS: 100, length: 12'
      + '\n\t  General Parameters TLV (0x0001), length: 12 [|eigrp]',
    );
  });
});
