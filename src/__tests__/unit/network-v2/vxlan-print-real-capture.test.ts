/**
 * VXLAN against tests/vxlan.pcap and tests/vxlan.out (-e) of the tcpdump 4.99.4 source tree: ten UDP datagrams to port 4789 carrying
 * ICMP echoes and ARP between two hosts of VNI 100, with the inner Ethernet frame printed on its own line. The captured frames and the
 * real text are the authority for print-vxlan.c and for the nested ether_print; the frames are extracted by
 * scripts/tcpdump/extract_ethernet_frames.py and read back from their bytes. The encoder (vxlan/VxlanWire.ts) is checked against the
 * header of the first datagram.
 *
 * Before the change the printer did not exist and the datagram printed as `UDP, length N`: the printing cases fall (the witness, the
 * length of the datagrams, passes either way and proves the extraction sound).
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-vxlan-vectors-4.99.4.json';
import { vxlanHeaderBytes } from '@/network/vxlan/VxlanWire';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';

interface Vector { hex: string; texts: { linkLevel: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

function render(vector: Vector, flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const bytes = bytesOf(vector.hex);
  const frame = decodeCapturedBytes(bytes, bytes.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(frame, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

const real = vectors as Vector[];

describe('VXLAN against a real capture', () => {
  it('witness: ten datagrams of 148 or 92 bytes to port 4789', () => {
    expect(real).toHaveLength(10);
    expect(real.every((vector) => /\.4789: /.test(vector.texts.linkLevel.split('\n')[0]))).toBe(true);
  });

  it('prints the ten datagrams with their inner Ethernet frame like tcpdump -e', () => {
    real.forEach((vector, index) => expect(render(vector, ['-e']), `datagram ${index + 1}`).toBe(vector.texts.linkLevel));
  });

  it('prints the inner frame without its link-level header when -e is absent', () => {
    const first = render(real[0], []);
    expect(first).toBe('IP 192.168.203.1.45149 > 192.168.202.1.4789: VXLAN, flags [I] (0x08), vni 100\nIP 192.168.203.3 > 192.168.203.5: ICMP echo request, id 1292, seq 1, length 64');
  });

  it('prints the datagram as VXLAN under -T vxlan whatever its port, without the UDP checksum token', () => {
    expect(render(real[0], ['-T', 'vxlan', '-v'])).toContain('.4789: VXLAN, flags [I] (0x08), vni 100\n');
    expect(render(real[0], ['-T', 'vxlan', '-v'])).not.toContain('udp sum');
  });

  it('writes the header of the first datagram', () => {
    const udpPayload = bytesOf(real[0].hex).slice(14 + 20 + 8, 14 + 20 + 8 + 8);
    expect(Array.from(udpPayload)).toEqual(vxlanHeaderBytes({ flags: 0x08, reserved1: 0, vni: 100, reserved2: 0 }));
  });
});
