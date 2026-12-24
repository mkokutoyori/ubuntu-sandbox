/**
 * print-carp.c at tcpdump 4.99.4, reached only with -T carp on IP protocol 112 (print-ip-demux.c: IPPROTO_VRRP prints CARP when the packet type is forced, VRRP otherwise). The tests tree
 * has no CARP capture, so every case is built from carp_print(): the header line, the [ttl=N!] note, the advertise fields, the checksum check at -v and the 64-bit counter. Under -T carp
 * a UDP datagram prints only its address head (the switch of udp_print() has no CARP case and returns). Measured with git stash on TcpdumpFormat.ts and TcpdumpCli.ts: the four wiring cases fall;
 * the witness (VRRP without -T carp) and the eight direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { carpText } from '@/network/devices/linux/network/tcpdump/TcpdumpCarp';
import { internetChecksum } from '@/network/layers/transport/L4Checksum';

function advertisement(first = 0x21, checksum?: number): number[] {
  const bytes = [first, 5, 3, 7, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2];
  const sum = checksum ?? internetChecksum(bytes);
  bytes[6] = sum >> 8;
  bytes[7] = sum & 255;
  return bytes;
}

function frameOf(protocol: number, ttl: number, payload: number[]): number[] {
  const total = 20 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, ttl, protocol, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  return [0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0x08, 0x00, ...ip, ...payload];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('CARP, from print-carp.c', () => {
  it('hand-built: an advertisement prints its fields and the 64-bit counter', () => {
    expect(carpText(advertisement(), 16, 255, 0)).toBe('CARPv2-advertise 16: vhid=5 advbase=1 advskew=3 authlen=7 counter=258');
  });

  it('hand-built: a TTL other than 255 is flagged before the fields', () => {
    expect(carpText(advertisement(), 16, 64, 0)).toBe('CARPv2-advertise 16: [ttl=64!] vhid=5 advbase=1 advskew=3 authlen=7 counter=258');
  });

  it('hand-built: another version or type stops after the header line', () => {
    expect(carpText(advertisement(0x31), 16, 255, 0)).toBe('CARPv3-advertise 16: ');
    expect(carpText(advertisement(0x22), 16, 255, 0)).toBe('CARPv2-unknown 16: ');
  });

  it('hand-built: at -v a wrong checksum is reported with the value found in the packet', () => {
    expect(carpText(advertisement(0x21, 0x1234), 16, 255, 1)).toBe('CARPv2-advertise 16: vhid=5 advbase=1 advskew=3 authlen=7  (bad carp cksum 1234!)counter=258');
  });

  it('hand-built: a valid checksum is not reported, and without -v it is not checked', () => {
    expect(carpText(advertisement(), 16, 255, 1)).toBe('CARPv2-advertise 16: vhid=5 advbase=1 advskew=3 authlen=7 counter=258');
    expect(carpText(advertisement(0x21, 0x1234), 16, 255, 0)).toBe('CARPv2-advertise 16: vhid=5 advbase=1 advskew=3 authlen=7 counter=258');
  });

  it('hand-built: a counter with the high bit set keeps its 64-bit value', () => {
    const bytes = advertisement();
    for (let i = 8; i < 16; i++) bytes[i] = 0xff;
    expect(carpText(bytes, 16, 255, 0)).toContain('counter=18446744073709551615');
  });

  it('hand-built: a packet cut before the fields is truncated after the header line', () => {
    expect(carpText([0x21, 5, 3], 16, 255, 0)).toBe('CARPv2-advertise 16:  [|carp]');
    expect(carpText([], 16, 255, 0)).toBe(' [|carp]');
  });

  it('hand-built: a counter cut short prints the fields already read, then truncates', () => {
    expect(carpText(advertisement().slice(0, 12), 16, 255, 0)).toBe('CARPv2-advertise 16: vhid=5 advbase=1 advskew=3 authlen=7  [|carp]');
  });
});

describe('CARP through the IP layer', () => {
  it('wiring: -T carp prints protocol 112 as CARP', () => {
    expect(render(frameOf(112, 255, advertisement()), ['-T', 'carp'])).toBe('IP 10.0.0.1 > 10.0.0.2: CARPv2-advertise 16: vhid=5 advbase=1 advskew=3 authlen=7 counter=258');
  });

  it('wiring: the TTL of the IP header is the one checked', () => {
    expect(render(frameOf(112, 1, advertisement()), ['-T', 'carp'])).toContain('CARPv2-advertise 16: [ttl=1!] vhid=5');
  });

  it('wiring: the checksum is checked at -v', () => {
    expect(render(frameOf(112, 255, advertisement(0x21, 0x1234)), ['-T', 'carp', '-v'])).toContain('authlen=7  (bad carp cksum 1234!)counter=258');
  });

  it('witness: without -T carp the same packet is read by the VRRP printer', () => {
    const text = render(frameOf(112, 255, advertisement()), []);
    expect(text).not.toContain('CARP');
    expect(text).toContain('VRRP');
  });

  it('wiring: under -T carp a UDP datagram prints only its address head', () => {
    const udp = [0x03, 0xe8, 0x07, 0xd0, 0, 12, 0, 0, 1, 2, 3, 4];
    expect(render(frameOf(17, 64, udp), ['-T', 'carp'])).toBe('IP 10.0.0.1.1000 > 10.0.0.2.2000: ');
  });
});
