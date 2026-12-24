/**
 * print-geonet.c and print-calm-fast.c at tcpdump 4.99.4 (EtherTypes 0x8947 and 0x0707 for GeoNetworking, 0x1111 for CALM FAST). Real captures of the tests tree: geonet_and_calm_fast.pcap
 * (-vv, 100 frames: beacons, a CAM carried by BTP-A over a multi-hop topologically-scoped broadcast, a CALM FAST frame) and geonet-mac-lookup-heapoverflow.pcap (-v, a fuzzed header whose
 * position vector runs past the capture); calm-fast-mac-lookup-heapoverflow.pcap is a Frame Relay capture (link type 107) and waits for print-fr.c. The printers write after the Ethernet header,
 * with the source MAC address as "src:". Measured with git stash on TcpdumpFormat.ts, CaptureFrame.ts and WireDecoder.ts: the 101 real frames fall, the direct printer cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-geonet-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { calmFastText, geonetText } from '@/network/devices/linux/network/tcpdump/TcpdumpGeonet';

function half(value: number): number[] {
  return [(value >> 8) & 255, value & 255];
}

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function commonHeader(nextHeader: number, headerType: number, headerSubtype: number, payload = 0, hopLimit = 1): number[] {
  return [(1 << 4) | nextHeader, (headerType << 4) | headerSubtype, 0, 0, ...half(payload), 0, hopLimit, 0, 0, 0, 0x0c, 0x42, 0x6d, 0x54, 0, ...word(0), ...word(0x1234), ...word(0x5678), 0, 0, 0, 0, 0, 0, 0, 0];
}

function render(frame: number[], flags: string[]): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), frame.length, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('GeoNetworking and CALM FAST real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has 101 frames', () => {
    expect(real.length).toBe(101);
  });

  it('prints every frame like the real tool', () => {
    const mismatches: string[] = [];
    for (const [index, vector] of real.entries()) {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      const actual = formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      if (actual !== vector.texts.default) mismatches.push(`${vector.capture} #${index + 1}`);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('GeoNetworking, built from print-geonet.c', () => {
  it('hand-built: a beacon prints its common header and the long position vector', () => {
    expect(geonetText(commonHeader(0, 1, 0), 36, 0, '00:0c:42:6d:54:db')).toBe(
      'GeoNet src:00:0c:42:6d:54:db; v:1 NH:0-Any HT:1-0-Beacon HopLim:1 Payload:0 GN_ADDR:00:00:00:0c:42:6d:54:00 lat:4660 lon:22136',
    );
  });

  it('hand-built: without a source address the word src is left out', () => {
    expect(geonetText(commonHeader(0, 1, 0), 36, 0, null)).toContain('GeoNet ; v:1');
  });

  it('hand-built: the header type and subtype are named together', () => {
    expect(geonetText(commonHeader(0, 4, 1), 36, 0, 'x')).toContain('HT:4-1-GeoBroadcastRect');
    expect(geonetText(commonHeader(0, 6, 1), 36, 0, 'x')).toContain('HT:6-1-LocService-Reply');
    expect(geonetText(commonHeader(0, 9, 3), 36, 0, 'x')).toContain('HT:9-3-Unknown');
    expect(geonetText(commonHeader(7, 2, 0), 36, 0, 'x')).toContain('NH:7-Unknown');
  });

  it('hand-built: a BTP-A beacon prints the ports and the ITS PDU header', () => {
    const bytes = [...commonHeader(1, 1, 0), ...half(2001), ...half(0), 2, 1, 9, 9];
    expect(geonetText(bytes, bytes.length, 0, 'x')).toContain('; BTP Dst:2001 Src:0; ItsPduHeader v:2 t:1-DENM');
  });

  it('hand-built: an ITS message type without a name is printed with its number', () => {
    const bytes = [...commonHeader(2, 0, 0), ...half(5), ...half(6), 1, 77];
    expect(geonetText(bytes, bytes.length, 0, 'x')).toContain('ItsPduHeader v:1 t:77-unknown (77)');
  });

  it('hand-built: the ITS header is not read when fewer than two bytes follow the BTP header', () => {
    const bytes = [...commonHeader(1, 1, 0), ...half(1), ...half(2), 9];
    expect(geonetText(bytes, bytes.length, 0, 'x')).toBe(`GeoNet src:x; v:1 NH:1-BTP-A HT:1-0-Beacon HopLim:1 Payload:0 GN_ADDR:00:00:00:0c:42:6d:54:00 lat:4660 lon:22136; BTP Dst:1 Src:2`);
  });

  it('hand-built: a message shorter than the common header is invalid', () => {
    expect(geonetText([1, 2, 3], 3, 0, 'x')).toBe('GeoNet src:x;  (common header length 3 < 36) (invalid)');
  });

  it('hand-built: a BTP header cut short is invalid', () => {
    const bytes = [...commonHeader(1, 1, 0), 1, 2];
    expect(geonetText(bytes, bytes.length, 0, 'x')).toContain(' (BTP length 2 < 4) (invalid)');
  });

  it('hand-built: at -v the user data is dumped, and a dump beyond the capture is truncated', () => {
    const bytes = [...commonHeader(0, 1, 0), 0x41, 0x42];
    expect(geonetText(bytes, bytes.length, 1, 'x')).toMatch(/\n\t0x0000:  4142 +AB$/);
    expect(geonetText(bytes, bytes.length + 4, 1, 'x')).toMatch(/AB \[\|geonet\]$/);
  });

  it('hand-built: a position vector cut by the capture is truncated after the lines already printed', () => {
    expect(geonetText(commonHeader(0, 1, 0).slice(0, 22), 36, 0, 'x')).toBe('GeoNet src:x; v:1 NH:0-Any HT:1-0-Beacon HopLim:1 Payload:0 GN_ADDR:00:00:00:0c:42:6d:54:00  [|geonet]');
  });
});

describe('CALM FAST, built from print-calm-fast.c', () => {
  it('hand-built: the network references are printed after the source', () => {
    expect(calmFastText([3, 4], 2, 0, 'aa')).toBe('CALM FAST src:aa; SrcNwref:3; DstNwref:4; ');
  });

  it('hand-built: a frame shorter than two bytes is invalid', () => {
    expect(calmFastText([3], 1, 0, 'aa')).toBe('CALM FAST src:aa;  (length 1 < 2) (invalid)');
  });

  it('hand-built: at -v the rest of the frame is dumped, and a dump beyond the capture is truncated', () => {
    expect(calmFastText([3, 4, 0x41, 0x42], 4, 1, null)).toMatch(/^CALM FAST; SrcNwref:3; DstNwref:4; \n\t0x0000:  4142 +AB$/);
    expect(calmFastText([3, 4, 0x41, 0x42], 8, 1, null)).toMatch(/AB \[\|calm_fast\]$/);
  });
});

describe('GeoNetworking through the Ethernet layer', () => {
  const ethernet = (type: number): number[] => [1, 2, 3, 4, 5, 6, 0, 0x0c, 0x42, 0x6d, 0x54, 0xdb, ...half(type)];

  it('wiring: EtherType 0x8947 is read by the GeoNetworking printer with the source MAC', () => {
    expect(render([...ethernet(0x8947), ...commonHeader(0, 1, 0)], [])).toBe(
      'GeoNet src:00:0c:42:6d:54:db; v:1 NH:0-Any HT:1-0-Beacon HopLim:1 Payload:0 GN_ADDR:00:00:00:0c:42:6d:54:00 lat:4660 lon:22136',
    );
  });

  it('wiring: the old EtherType 0x0707 and CALM FAST 0x1111 reach their printers', () => {
    expect(render([...ethernet(0x0707), ...commonHeader(0, 1, 0)], [])).toContain('GeoNet src:');
    expect(render([...ethernet(0x1111), 7, 8], [])).toBe('CALM FAST src:00:0c:42:6d:54:db; SrcNwref:7; DstNwref:8; ');
  });

  it('wiring: with -e the Ethernet header precedes the printer text', () => {
    expect(render([...ethernet(0x1111), 7, 8], ['-e'])).toBe('00:0c:42:6d:54:db > 01:02:03:04:05:06, ethertype CALM FAST (0x1111), length 16: CALM FAST src:00:0c:42:6d:54:db; SrcNwref:7; DstNwref:8; ');
  });
});
