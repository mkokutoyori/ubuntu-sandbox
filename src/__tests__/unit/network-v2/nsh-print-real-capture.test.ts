/**
 * NSH and VXLAN-GPE against tests/nsh.pcap with nsh.out and nsh-vvv.out and tests/nsh-over-vxlan-gpe.pcap with nsh-over-vxlan-gpe.out, -v.out, -vv.out and
 * -vvv.out of the tcpdump 4.99.4 source tree: one Ethernet frame of EtherType 0x894F carrying a type 1 context (four context headers) and an IPv4 packet,
 * and one VXLAN-GPE datagram (port 4790, flags I, VNI 16777215) carrying an NSH header of metadata type 2 with two TLVs and an IPv4 packet; six outputs between
 * plain and -vvv. The captured bytes and the text of the real tool are the authority for print-nsh.c and print-vxlan-gpe.c (RFC 8300 and
 * draft-ietf-nvo3-vxlan-gpe); the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. The cases built by hand from the C structures say so
 * in their names.
 *
 * Before the change the EtherType 0x894F frame printed as an unknown EtherType and the port 4790 datagram as bare UDP: every real case falls. The witness
 * is the inner IPv4 packet, which the existing printer already wrote byte for byte.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-nsh-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { nshText } from '@/network/devices/linux/network/tcpdump/TcpdumpNsh';
import { vxlanGpeText } from '@/network/devices/linux/network/tcpdump/TcpdumpVxlan';

interface Vector { capture: string; hex: string; texts: Record<string, string> }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];
const FLAGS: Record<string, string[]> = { plain: [], v: ['-v'], vv: ['-vv'], vvv: ['-vvv'] };

function render(capture: string, level: string): string {
  const invocation = parseInvocation(['-n', ...FLAGS[level]]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const vector = real.find((candidate) => candidate.capture === capture)!;
  const bytes = bytesOf(vector.hex);
  const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(frame, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('NSH and VXLAN-GPE against a real capture', () => {
  it('witness: the inner IPv4 packet of the NSH frame prints as the existing printer writes it', () => {
    expect(render('nsh', 'plain')).toContain('IP 10.0.8.3.52229 > 10.13.13.13.8000: UDP, length 6');
  });

  for (const level of ['plain', 'vvv']) {
    it(`prints the NSH frame like tcpdump -n${level === 'plain' ? '' : ` -${level}`}`, () => {
      const vector = real.find((candidate) => candidate.capture === 'nsh')!;
      expect(render('nsh', level)).toBe(vector.texts[level]);
    });
  }

  for (const level of ['plain', 'v', 'vv', 'vvv']) {
    it(`prints the NSH-over-VXLAN-GPE frame like tcpdump -n${level === 'plain' ? '' : ` -${level}`}`, () => {
      const vector = real.find((candidate) => candidate.capture === 'nsh-over-vxlan-gpe')!;
      expect(render('nsh-over-vxlan-gpe', level)).toBe(vector.texts[level]);
    });
  }

  it('refuses a packet shorter than its two headers and counts the missing words, from print-nsh.c', () => {
    expect(nshText([0, 0, 0, 0x01, 0], 5, 0, () => '')).toBe(' (packet length 5 < 8) (invalid)');
    expect(nshText([0, 0x0a, 0x01, 0x01, 0, 0, 0, 0], 8, 0, () => '')).toBe('NSH, flags [none],  (too many headers for packet length 8) (invalid)');
  });

  it('stops after the version when it is not 0, from print-nsh.c', () => {
    expect(nshText([0x40, 0x06, 0x01, 0x01, 0, 0, 1, 1], 8, 2, () => '')).toBe('NSH, ver 1, ');
  });

  it('names the O flag and an unknown next protocol, from print-nsh.c', () => {
    const header = [0x20, 0x02, 0x01, 0x77, 0, 0, 7, 9];
    expect(nshText(header, 8, 0, () => '')).toBe('NSH, flags [O], service-path-id 0x000007, service-index 0x9: ERROR: unknown-next-protocol');
  });

  it('refuses a type 1 context of the wrong length at -vvv, from print-nsh.c', () => {
    const header = [0x00, 0x04, 0x01, 0x01, 0, 0, 7, 9, 0, 0, 0, 1, 0, 0, 0, 2];
    expect(nshText(header, 16, 3, () => '')).toContain('md type 1, next-protocol IPv4, service-path-id 0x000007, service-index 0x9 (invalid length for the MD type) (invalid)');
  });

  it('refuses a VXLAN-GPE datagram shorter than its header and an unknown next protocol, from print-vxlan-gpe.c', () => {
    expect(vxlanGpeText([8, 0, 0], 3, 0, () => '')).toBe('VXLAN-GPE,  (len 3 < 8) (invalid)');
    expect(vxlanGpeText([8, 0, 0, 9, 0, 0, 5, 0], 8, 0, () => '')).toBe('VXLAN-GPE, flags [I], vni 5: ERROR: unknown-next-protocol (invalid)');
  });

  it('writes the GPE flags without a separator, from print-vxlan-gpe.c', () => {
    expect(vxlanGpeText([0x0f, 0, 0, 1, 0, 0, 5, 0], 8, 1, (next) => `next ${next}`)).toBe('VXLAN-GPE, flags [IPBO], vni 5\n    next 1');
  });
});
