/**
 * print-mobile.c at tcpdump 4.99.4 (IPv4 mobility, IP protocol 55) reached from print-ip-demux.c. The tests directory of that tree holds no capture of it, so every case is
 * built from the structure and the format strings of mobile_print, and says so in its name: a transcription check, not a comparison with the real tool. Kept from the C: the
 * checksum covers 8 bytes, or 12 when the old-source flag (0x0080 of the protocol word) is set, and the old source is printed only with -v. Measured with git stash on
 * TcpdumpFormat.ts: the wiring case falls, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import { mobileText } from '@/network/devices/linux/network/tcpdump/TcpdumpMobile';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

function ipv4Frame(protocol: number, payload: number[]): number[] {
  const total = 20 + payload.length;
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, 0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, protocol, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const bytes = Uint8Array.from(frame);
  const decoded = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

const plain = [0x06, 0x00, 0xef, 0xf6, 10, 0, 0, 9];
const withOldSource = [0x06, 0x80, 0xe5, 0x75, 10, 0, 0, 9, 10, 0, 0, 1];
const name = (address: string): string => address;

describe('IPv4 mobility, built from the C of tcpdump 4.99.4', () => {
  it('hand-built from print-mobile.c: without -v only the flag is printed', () => {
    expect(mobileText(plain, 8, 0, name)).toBe('mobile: [] ');
  });

  it('hand-built from print-mobile.c: -v adds the original destination and protocol', () => {
    expect(mobileText(plain, 8, 1, name)).toBe('mobile: [] > 10.0.0.9 (oproto=6)');
  });

  it('hand-built from print-mobile.c: the old source is shown with -v only, and the flag with or without', () => {
    expect(mobileText(withOldSource, 12, 0, name)).toBe('mobile: [S] ');
    expect(mobileText(withOldSource, 12, 1, name)).toBe('mobile: [S] 10.0.0.1 > 10.0.0.9 (oproto=6)');
  });

  it('hand-built from print-mobile.c: a wrong checksum prints the stored value', () => {
    expect(mobileText([0x06, 0x00, 0, 0, 10, 0, 0, 9], 8, 0, name)).toBe('mobile: []  (bad checksum 0)');
  });

  it('hand-built from print-mobile.c: the checksum of a header with an old source covers its twelve bytes', () => {
    expect(mobileText([0x06, 0x80, 0xef, 0x76, 10, 0, 0, 9, 10, 0, 0, 1], 12, 0, name)).toBe('mobile: [S]  (bad checksum 61302)');
  });

  it('hand-built from print-mobile.c: fewer than eight bytes is the truncation mark', () => {
    expect(mobileText([6, 0, 0, 0], 4, 0, name)).toBe(' [|mobile]');
    expect(mobileText(plain, 7, 0, name)).toBe(' [|mobile]');
  });

  it('wiring: an IPv4 datagram of protocol 55 is printed by the mobility printer', () => {
    expect(render(ipv4Frame(55, plain), ['-v']).split('\n')[1]).toBe('    10.0.0.1 > 10.0.0.2: mobile: [] > 10.0.0.9 (oproto=6)');
    expect(render(ipv4Frame(55, plain), [])).toBe('IP 10.0.0.1 > 10.0.0.2: mobile: [] ');
  });
});
