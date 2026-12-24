/**
 * Opaque LSAs of OSPFv2 in print-ospf.c at tcpdump 4.99.4: Traffic Engineering (RFC 3630 with the GMPLS and Diffserv-TE sub-TLVs), Graceful restart (RFC 3623) and Router Information. The
 * tests tree has them in ospf-gmpls.pcap (three LS-Updates, -v) and ospf2-seg-fault-1.pcapng (a Bandwidth Constraints sub-TLV that is too short), both from printf_z.tests, which the first
 * extraction of vectors had not read; before this change the printer wrote "Opaque-Type unknown LSA" and no body. The other TLVs are built from the C and say so in their names. Measured with git
 * stash on TcpdumpOspf.ts: the four real captures fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-ospf-opaque-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { opaqueLsaText } from '@/network/devices/linux/network/tcpdump/TcpdumpOspfOpaque';

const same = (address: string): string => address;

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function half(value: number): number[] {
  return [(value >> 8) & 255, value & 255];
}

function tlv(type: number, body: number[]): number[] {
  const padding = (4 - (body.length % 4)) % 4;
  return [...half(type), ...half(body.length), ...body, ...Array(padding).fill(0)];
}

function float(value: number): number[] {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  return [view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)];
}

function print(type: number, bytes: number[], verbose = 1): { text: string; complete: boolean } {
  return opaqueLsaText(type, bytes, 0, bytes.length, verbose, same);
}

describe('OSPFv2 opaque LSAs, real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has four LS-Updates', () => {
    expect(real.length).toBe(4);
  });

  for (const [index, vector] of real.entries()) {
    it(`prints ${vector.capture} (${index + 1}) like the real tool`, () => {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      expect(formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')).toBe(vector.texts.default);
    });
  }
});

describe('OSPFv2 opaque LSAs, built from print-ospf.c', () => {
  it('hand-built: a graceful restart LSA prints its period, reason and interface address', () => {
    const body = [...tlv(1, word(120)), ...tlv(2, [3]), ...tlv(3, [10, 0, 0, 1])];
    expect(print(3, body)).toEqual({
      text: '\n\t    Grace Period TLV (1), length 4, value: 120s'
        + '\n\t    Graceful restart Reason TLV (2), length 1, value: Control Processor Switch (3)'
        + '\n\t    IPv4 interface address TLV (3), length 4, value: 10.0.0.1',
      complete: true,
    });
  });

  it('hand-built: a graceful restart TLV longer than the LSA stops the walk', () => {
    expect(print(3, [...half(1), ...half(8), ...word(1)])).toEqual({
      text: '\n\t    Grace Period TLV (1), length 8, value: \n\t    Bogus length 8 > 4',
      complete: false,
    });
  });

  it('hand-built: a graceful restart period of the wrong size is refused', () => {
    expect(print(3, tlv(1, [1, 2])).text).toBe('\n\t    Grace Period TLV (1), length 2, value: \n\t    Bogus length 2 != 4');
  });

  it('hand-built: a router information LSA lists the capability names', () => {
    expect(print(4, tlv(1, word(0x90)))).toEqual({
      text: '\n\t    Router Capabilities TLV (1), length: 4, value: Capabilities: graceful restart capable, Traffic engineering',
      complete: true,
    });
  });

  it('hand-built: a Traffic Engineering router address TLV prints the address', () => {
    expect(print(1, tlv(1, [10, 9, 9, 9]))).toEqual({ text: '\n\t    Router Address TLV (1), length: 4, 10.9.9.9', complete: true });
  });

  it('hand-built: link sub-TLVs of protection, administrative group, bandwidth and shared risk groups', () => {
    const link = [
      ...tlv(14, [0x12, 0, 0, 0]), ...tlv(9, word(5)), ...tlv(6, float(125000)), ...tlv(16, [...word(7), ...word(8)]),
    ];
    expect(print(1, tlv(2, link)).text).toBe(
      `\n\t    Link TLV (2), length: ${link.length}`
      + '\n\t      Link Protection Type subTLV (14), length: 4, Unprotected, Dedicated 1+1'
      + '\n\t      Administrative Group subTLV (9), length: 4, 0x00000005'
      + '\n\t      Maximum Bandwidth subTLV (6), length: 4, 1.000 Mbps'
      + '\n\t      Shared Risk Link Group subTLV (16), length: 8\n\t\t  Shared risk group: 7, 8',
    );
  });

  it('hand-built: a sub-TLV of the wrong size is invalid after its own wording', () => {
    expect(print(1, tlv(2, tlv(9, [1, 2]))).text).toBe('\n\t    Link TLV (2), length: 8\n\t      Administrative Group subTLV (9), length: 2 != 4 (invalid)');
  });

  it('hand-built: the Bandwidth Constraints sub-TLV names its model and the classes', () => {
    const body = tlv(17, [1, 0, 0, 0, ...float(125000), ...float(250000)]);
    expect(print(1, tlv(2, body)).text).toContain(
      '\n\t\tBandwidth Constraints Model ID: Maximum allocation (1)\n\t\t  Bandwidth constraint CT0: 1.000 Mbps\n\t\t  Bandwidth constraint CT1: 2.000 Mbps',
    );
  });

  it('hand-built: an opaque type without a decoder is dumped in hexadecimal unless -vv adds the generic dump', () => {
    expect(print(9, [1, 2, 3, 4]).text).toBe('\n\t    0x0000:  0102 0304');
    expect(print(9, [1, 2, 3, 4], 2).text).toBe('');
  });

  it('hand-built: an LSA body cut by the capture raises the truncation', () => {
    expect(() => opaqueLsaText(1, [0, 2, 0, 12, 0, 1], 0, 16, 1, same)).toThrow();
  });
});
