/**
 * print-bcm-li.c at tcpdump 4.99.4 (Broadcom lawful-intercept shim, UDP source port 49152, reached from print-udp.c). Real capture of the tests tree: bcm-li.pcap read without and with -v (71
 * records each: undecided, IPv4, IPv6 and Ethernet payloads, one of them behind PPPoE, one with an unknown payload). Messages are built from the shim layout and the format strings of print-bcm-li.c
 * for the cases the capture does not reach and say so in their names: the direction, packet type and subtype names, the 22-bit intercept identifier, a packet type with no printer (`(invalid)`),
 * a datagram shorter than the shim, a capture cut inside the payload. Measured with git stash on TcpdumpFormat.ts: the 142 real records fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-bcmli-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { bcmLiText, type BcmLiPayload } from '@/network/devices/linux/network/tcpdump/TcpdumpBcmLi';

describe('Broadcom lawful-intercept shim real capture of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has 142 records', () => {
    expect(real.length).toBe(142);
  });

  it('prints every record like the real tool', () => {
    const states: Record<string, TcpdumpRenderState> = {};
    const mismatches: string[] = [];
    for (const [index, vector] of real.entries()) {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      states[vector.capture] ??= new TcpdumpRenderState();
      const actual = formatFrame(decoded, invocation.options, states[vector.capture]).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      if (actual !== vector.texts.default) mismatches.push(`${vector.capture} #${index + 1}`);
    }
    expect(mismatches).toEqual([]);
  });
});

function shim(direction: number, type: number, subtype: number, identifier: number): number[] {
  const value = ((direction << 29) | (type << 25) | (subtype << 22) | identifier) >>> 0;
  return [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

const printer = (kind: BcmLiPayload, payload: readonly number[], length: number): string => `<${kind} ${payload.length}/${length}>`;
const text = (bytes: number[], verbose = 0, length = bytes.length): string => bcmLiText(bytes, length, verbose, printer);

describe('Broadcom lawful-intercept messages, built from print-bcm-li.c', () => {
  it('hand-built: the shim line names the direction, the packet type, the subtype and the intercept identifier', () => {
    expect(text(shim(3, 4, 2, 66666))).toBe('BCM-LI-SHIM: direction ingress, pkt-type undecided, pkt-subtype double VLAN tag, li-id 66666');
    expect(text(shim(2, 7, 1, 1))).toBe('BCM-LI-SHIM: direction egress, pkt-type ethernet, pkt-subtype single VLAN tag, li-id 1');
    expect(text(shim(1, 6, 3, 0x3fffff))).toBe('BCM-LI-SHIM: direction unused, pkt-type ipv6, pkt-subtype untagged, li-id 4194303');
    expect(text(shim(0, 9, 0, 5))).toBe('BCM-LI-SHIM: direction unknown, pkt-type unknown, pkt-subtype unknown, li-id 5');
  });

  it('hand-built: -v puts the shim on its own line and hands the payload to the printer of its type', () => {
    expect(text([...shim(2, 7, 1, 1), 1, 2, 3], 1)).toBe('\n    BCM-LI-SHIM: direction egress, pkt-type ethernet, pkt-subtype single VLAN tag, li-id 1\n    <ethernet 3/3>');
    expect(text([...shim(2, 5, 1, 1), 1, 2], 1)).toContain('<ipv4 2/2>');
    expect(text([...shim(2, 6, 1, 1), 1, 2], 1)).toContain('<ipv6 2/2>');
  });

  it('hand-built: an undecided payload is guessed from its first nibble', () => {
    expect(text([...shim(3, 4, 3, 7), 0x45, 0], 1)).toContain('<ipv4 2/2>');
    expect(text([...shim(3, 4, 3, 7), 0x60, 0], 1)).toContain('<ipv6 2/2>');
    expect(text([...shim(3, 4, 3, 7), 0x10, 0], 1)).toMatch(/li-id 7\n    unknown payload$/);
  });

  it('hand-built: a packet type with no printer is invalid with -v only', () => {
    expect(text([...shim(3, 9, 3, 7), 1], 1)).toMatch(/li-id 7\n     \(invalid\)$/);
    expect(text([...shim(3, 9, 3, 7), 1], 0)).not.toContain('invalid');
  });

  it('hand-built: a datagram shorter than the shim is invalid, and a cut inside the shim is the truncation mark', () => {
    expect(text([1, 2, 3])).toBe(' (length 3 < 4) (invalid)');
    expect(text([1, 2], 0, 40)).toBe(' [|bcm_li]');
  });
});
