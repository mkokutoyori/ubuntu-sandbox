/**
 * Geneve against tests/geneve.pcap with tests/geneve-vv.out (-vv), geneve-vni.out (filter "geneve 0xb") and geneve-tcp.out (filter "geneve && tcp") of the
 * tcpdump 4.99.4 source tree: 39 IPv4 datagrams to UDP port 6081 carrying Ethernet-less IPv4 (ICMP and an SSH session) with a Critical flag and a 4-byte
 * option on one of the two VNIs. The captured bytes and the text of the real tool are the authority for print-geneve.c; the filter keyword is the
 * libpcap 1.10.4 gencode.c one: after `geneve` every later primitive is evaluated on the encapsulated packet, which is how "geneve && tcp" selects 33 of
 * the 39 frames although the outer packets are all UDP. The cases built by hand from the C structures say so in their names.
 *
 * Before the change the printer and the keyword did not exist: the -vv case falls on frame 1, the vni case reaches no frame (the filter is a syntax
 * error), the tcp case likewise. The witness is the count: 39 captured, 20 on VNI 0xb, 33 inner TCP, read off the real outputs themselves. Measured on
 * the way: the inner TCP flow must share the conversation table of the outer packet, or the relative seq and ack of the inner SSH session print absolute
 * (`seq 397610160` where tcpdump prints `seq 1`); the nested render state now shares it for VXLAN and GRE too.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-geneve-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { compileFilter } from '@/network/devices/linux/network/tcpdump/TcpdumpFilter';
import { geneveText, isGenevePort } from '@/network/devices/linux/network/tcpdump/TcpdumpGeneve';

interface Vector { hex: string; texts: { verbose: string } }
const real = vectors as { frames: Vector[]; vni: string[]; tcp: string[] };

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

function render(flags: string[], filter: string[] = []): string[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const compiled = filter.length === 0 ? null : compileFilter(filter);
  if (compiled !== null && 'message' in compiled) throw new Error(compiled.message);
  const state = new TcpdumpRenderState();
  return real.frames.flatMap((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
    if (compiled !== null && 'predicate' in compiled && !compiled.predicate(frame)) return [];
    return [formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, '')];
  });
}

describe('Geneve against a real capture', () => {
  it('witness: 39 frames, 20 on VNI 0xb, 33 of inner TCP, as the real outputs count them', () => {
    expect([real.frames.length, real.vni.length, real.tcp.length]).toEqual([39, 20, 33]);
  });

  it('prints every frame like tcpdump -n -vv', () => {
    const actual = render(['-vv']);
    expect(actual.map((text, index) => (text === real.frames[index].texts.verbose ? null : `#${index}\n${text}`)).filter((x) => x !== null)).toEqual([]);
  });

  it('selects the 20 frames of VNI 0xb with "geneve 0xb" and prints them like tcpdump -n', () => {
    expect(render([], ['geneve', '0xb'])).toEqual(real.vni);
  });

  it('selects the 33 frames of inner TCP with "geneve && tcp" and prints them like tcpdump -n', () => {
    expect(render([], ['geneve', '&&', 'tcp'])).toEqual(real.tcp);
  });

  it('shows no frame for a VNI nobody uses and for "tcp" on the outer packet', () => {
    expect(render([], ['geneve', '0xc'])).toEqual([]);
    expect(render([], ['tcp'])).toEqual([]);
  });

  it('refuses a VNI above 24 bits in the words of gencode.c', () => {
    const compiled = compileFilter(['geneve', '16777216']);
    expect('message' in compiled ? compiled.message : '').toBe('tcpdump: Geneve VNI 16777216 greater than maximum 16777215');
  });

  it('listens on port 6081 only', () => {
    expect([6081, 6082].map(isGenevePort)).toEqual([true, false]);
  });

  it('names the protocol with -e, from print-geneve.c', () => {
    const header = [0, 0, 0x08, 0x00, 0, 0, 0x0b, 0];
    expect(geneveText(header, 8, 0, true, () => 'IP')).toBe('Geneve, Flags [none], vni 0xb, proto IPv4 (0x0800): IP');
  });

  it('prints the flags without a separator and the reserved byte, from print-geneve.c', () => {
    const header = [0, 0xc0, 0x65, 0x58, 0, 0, 0x0b, 5];
    expect(geneveText(header, 8, 0, false, (protocol) => `inner 0x${protocol.toString(16)}`)).toBe('Geneve, Flags [OC], vni 0xb, rsvd 0x5: inner 0x6558');
  });

  it('refuses a datagram shorter than the header and an unknown version, from print-geneve.c', () => {
    expect(geneveText([0, 0, 0], 3, 0, false, () => '')).toBe('Geneve [length 3 < 8] (invalid)');
    expect(geneveText([0x40, 0, 0, 0, 0, 0, 0, 0], 8, 0, false, () => '')).toBe('Geneve ERROR: unknown-version 1');
  });

  it('counts the option bytes missing and marks a bad option length, from print-geneve.c', () => {
    expect(geneveText([2, 0, 8, 0, 0, 0, 1, 0], 8, 0, false, () => '')).toBe('Geneve, Flags [none], vni 0x1 truncated-geneve - 8 bytes missing');
    const option = [0, 0, 0x80, 0x04, ...new Array<number>(12).fill(0)];
    expect(geneveText([4, 0, 8, 0, 0, 0, 1, 0, ...option], 24, 1, false, () => '')).toContain('options [class Standard (0x0) type 0x80(C) len 20 [bad length]]');
  });

  it('names an unknown protocol type by the Geneve label through the shared encapsulation decoder', () => {
    const header = [0, 0, 0x12, 0x34, 0, 0, 1, 0];
    const wrong = geneveText(header, 8, 0, false, (protocol) => `geneve-proto-0x${protocol.toString(16)}`);
    expect(wrong).toBe('Geneve, Flags [none], vni 0x1: geneve-proto-0x1234');
  });
});
