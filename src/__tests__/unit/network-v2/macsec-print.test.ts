/**
 * print-macsec.c and the MACsec branch of print-ether.c at tcpdump 4.99.4 (IEEE 802.1AE, EtherType 0x88e5, read with -e). Seven real captures of the tests tree: macsec-encrypted,
 * macsec-changed, macsec-integonly, macsec-snap, macsec-short-shorter, macsec-short-longer and macsec-short-valid. Frames are built from the C for the cases the captures do not reach and
 * say so in their names. Kept from the C: the header is printed only under -e (without it an encrypted payload prints the addresses and "802.1AE MACsec," itself, an integrity-only
 * payload prints as the inner frame alone), the flag letters come out in the order E, C, S, B, I with no separator, the 16-byte ICV is cut from an unencrypted payload, and a short
 * length larger than what is left is a truncation. Measured with git stash on TcpdumpFormat.ts, CaptureFrame.ts and WireDecoder.ts: the real records and the wiring cases fall, the direct
 * parser cases pass either way.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-macsec-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { hexAndAsciiLines } from '@/network/devices/linux/network/tcpdump/TcpdumpHex';
import { macsecParse } from '@/network/devices/linux/network/tcpdump/TcpdumpMacsec';

const context = { linkLevel: true, source: 'a', destination: 'b', dumpSuppressed: false };

function word(value: number): number[] {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

const SCI = [0x2e, 0xb7, 0x3f, 0x39, 0x95, 0xc3, 0x00, 0x01];

function udpPacket(): number[] {
  const payload = [1, 2, 3, 4];
  const total = 28 + payload.length;
  const ip = [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 17, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2];
  const udp = [0x23, 0x28, 0x1a, 0x0a, 0, 8 + payload.length, 0, 0];
  return [...ip, ...udp, ...payload];
}

function secured(tci: number, shortLength: number, secureData: number[], icv = Array(16).fill(0xee)): number[] {
  const sci = tci & 0x20 ? SCI : [];
  return [0x3e, 0x6f, 0xf3, 0x74, 0x23, 0x7c, 0x2e, 0xb7, 0x3f, 0x39, 0x95, 0xc3, 0x88, 0xe5, tci, shortLength, ...word(9), ...sci, ...secureData, ...icv];
}

function render(frame: number[], flags: string[], wireLength = frame.length): string {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const decoded = decodeCapturedBytes(Uint8Array.from(frame), wireLength, 'eth0', 'in', new Date(0))!;
  return formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
}

describe('MACsec real captures of tcpdump 4.99.4', () => {
  const real = vectors as { capture: string; hex: string; wireLength?: number; args: string[]; texts: { default: string } }[];

  it('has seven records', () => {
    expect(real.length).toBe(7);
  });

  it('prints every record like the real tool', () => {
    const mismatches: string[] = [];
    for (const vector of real) {
      const frame = (vector.hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
      const invocation = parseInvocation(['-n', ...vector.args]);
      if (invocation.kind !== 'capture') throw new Error('options refused');
      const decoded = decodeCapturedBytes(Uint8Array.from(frame), vector.wireLength ?? frame.length, 'eth0', 'in', new Date(0))!;
      const actual = formatFrame(decoded, invocation.options, new TcpdumpRenderState()).replace(/^\d\d:\d\d:\d\d\.\d+ /, '');
      if (actual !== vector.texts.default) mismatches.push(vector.capture);
    }
    expect(mismatches).toEqual([]);
  });
});

describe('MACsec, built from print-macsec.c', () => {
  it('hand-built: the secure channel flag adds the identifier and the flag letters keep their order', () => {
    const header = 'an 1, pn 9, flags ECSBI, sl 5, sci 2eb73f3995c30001, ';
    const payload = [0x7d, 5, ...word(9), ...SCI, ...Array(8).fill(0)];
    payload[0] = 0x7d | 1;
    expect(macsecParse(payload, payload.length, context).text.endsWith(hexAndAsciiLines(payload.slice(14), '\n\t'))).toBe(true);
    expect(macsecParse(payload, payload.length, context).text.startsWith(header)).toBe(true);
  });

  it('hand-built: no flag at all is called none', () => {
    const result = macsecParse([0x00, 0, ...word(1), 0x08, 0x00, ...Array(16).fill(0)], 24, context);
    expect(result.text).toBe('an 0, pn 1, flags none, ');
    expect(result.inner?.bytes).toEqual([0x08, 0x00]);
  });

  it('hand-built: a version bit is invalid', () => {
    expect(macsecParse([0x80, 0, 0, 0, 0, 1, 0, 0], 8, context).text).toBe(' (invalid)');
  });

  it('hand-built: bits above the short length field are invalid', () => {
    expect(macsecParse([0x00, 0x40, 0, 0, 0, 1, 0, 0], 8, context).text).toBe(' (invalid)');
  });

  it('hand-built: less than the security tag is truncated', () => {
    expect(macsecParse([0x00, 0, 0], 3, context).text).toBe(' [|macsec]');
    expect(macsecParse([0x20, 0, 0, 0, 0, 1, 0, 0], 8, context).text).toBe(' [|macsec]');
  });

  it('hand-built: an unencrypted payload shorter than the ICV is truncated after the header', () => {
    expect(macsecParse([0x00, 0, 0, 0, 0, 1, 0x08, 0x00, 1, 2], 10, context).text).toBe('an 0, pn 1, flags none,  [|macsec]');
  });

  it('hand-built: a short length larger than what is left is truncated', () => {
    const body = [0x08, 0x00, ...Array(16).fill(0)];
    expect(macsecParse([0x00, 30, ...word(1), ...body], 6 + body.length, context).text).toBe('an 0, pn 1, flags none, sl 30,  [|macsec]');
  });

  it('hand-built: the short length cuts the inner bytes and the ICV is removed', () => {
    const body = [0x08, 0x00, 1, 2, 3, 4, 0xaa, 0xaa, ...Array(16).fill(0)];
    const result = macsecParse([0x00, 6, ...word(1), ...body], 6 + body.length, context);
    expect(result.inner?.bytes).toEqual([0x08, 0x00, 1, 2, 3, 4]);
    expect(result.inner?.length).toBe(6);
  });

  it('hand-built: -e prints the header then the inner EtherType, without -e only the inner frame', () => {
    const frame = secured(0x20, 0, [0x08, 0x00, ...udpPacket()]);
    expect(render(frame, ['-e'])).toBe(
      '2e:b7:3f:39:95:c3 > 3e:6f:f3:74:23:7c, ethertype 802.1AE MACsec (0x88e5), length 78: an 0, pn 9, flags I, sci 2eb73f3995c30001, ethertype IPv4 (0x0800), 10.0.0.1.9000 > 10.0.0.2.6666: UDP, length 4',
    );
    expect(render(frame, [])).toBe('IP 10.0.0.1.9000 > 10.0.0.2.6666: UDP, length 4');
  });

  it('hand-built: an encrypted payload without -e names the addresses and the protocol itself', () => {
    const frame = secured(0x2c, 0, [1, 2, 3, 4]);
    const output = render(frame, []);
    expect(output.startsWith('2e:b7:3f:39:95:c3 > 3e:6f:f3:74:23:7c 802.1AE MACsec, an 0, pn 9, flags ECI, sci 2eb73f3995c30001, \n\t0x0000:')).toBe(true);
  });

  it('hand-built: -x takes the place of the default print of an encrypted payload', () => {
    const frame = secured(0x2c, 0, [1, 2, 3, 4]);
    expect(render(frame, ['-e']).split('\n\t0x0000:').length).toBe(2);
    expect(render(frame, ['-e', '-x']).includes('\n\t0x0000:')).toBe(true);
  });
});
