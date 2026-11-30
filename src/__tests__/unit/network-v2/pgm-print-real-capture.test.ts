/**
 * PGM against tests/pgm_zmtp1.pcap with pgmv.out, epgm_zmtp1.pcap with epgmv.out (-T pgm), pgm_poll_polr.pcap and the four fuzzed pgm_*_asan captures with their
 * .out files (-v) of the tcpdump 4.99.4 source tree: native PGM (IP protocol 113) and PGM in UDP (-T pgm), carrying SPM, ODATA, RDATA, POLL, POLR, NAK, NCF and
 * ACK messages, option lists, and the options and group addresses a fuzzer cut or bent. The captured frames and the text of the real tool are the authority
 * for print-pgm.c (RFC 3208); the frames are extracted by scripts/tcpdump/extract_ethernet_frames.py. The ZMTP/1.0 printing of print-zmtp1.c that
 * `-T pgm_zmtp1` adds is not ported: these captures are read as plain PGM. The cases built by hand from the C structures say so in their names.
 *
 * Before the change native PGM printed as an unknown protocol and `-T pgm` was refused: every real case falls. The witness is the IP header line of the same
 * frames, which the existing printer already writes. Measured on the way, from the fuzzed captures: the IP header of -v omits `ttl` when it is 0 and writes a bad
 * checksum as `bad cksum 5959 (->9eb9)!` (the stored value and the value it should hold, both unpadded hexadecimal), where the simulator wrote `ttl 0` and `bad ip cksum 0x5959!`;
 * for a message type with no body (SPMR, unknown) the C reads the options from the start of the PGM header, which the port keeps.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-pgm-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { pgmText } from '@/network/devices/linux/network/tcpdump/TcpdumpPgm';

interface Vector { capture: string; hex: string; wireLength?: number; texts: { verbose: string } }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const real = vectors as Vector[];
const context = { native: false, sourceIp: '10.0.0.1', destinationIp: '10.0.0.2', host: (address: string) => address, port: (port: number) => String(port) };

function render(capture: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return real.filter((vector) => vector.capture === capture).map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    return { actual: formatFrame(frame, invocation.options, state).replace(/^\d\d:\d\d:\d\d\.\d+ /, ''), expected: vector.texts.verbose };
  });
}

describe('PGM against a real capture', () => {
  it('witness: the IP header line of the first native frame is the one the existing printer writes', () => {
    expect(render('pgmv', ['-v'])[0].actual).toMatch(/^IP \(tos 0xb8, ttl 16, id 0, offset 0, flags \[DF\], proto PGM \(113\), length 56\)\n/);
  });

  for (const [capture, flags] of [['pgmv', ['-v']], ['epgmv', ['-v', '-T', 'pgm']], ['pgm_poll_polr', ['-v']], ['pgm_opts_asan', ['-v']], ['pgm_opts_asan_2', ['-v']], ['pgm_opts_asan_3', ['-v']], ['pgm_group_addr_asan', ['-v']]] as const) {
    it(`prints every frame of ${capture} like tcpdump -n ${flags.join(' ')}`, () => {
      const rendered = render(capture, [...flags]);
      expect(rendered.length).toBeGreaterThan(0);
      const wrong = rendered.flatMap(({ actual, expected }, index) => (actual === expected ? [] : [`#${index}\n${actual}\n--- expected\n${expected}`]));
      expect(wrong.slice(0, 2)).toEqual([]);
    });
  }

  it('prints a header cut before its ports with the two addresses and the truncation mark, from print-pgm.c', () => {
    expect(pgmText([0, 1], 20, false, context)).toBe('10.0.0.1 > 10.0.0.2: [|pgm]');
  });

  it('prints one line without -v, from print-pgm.c', () => {
    const header = [0x34, 0x08, 0x15, 0xbb, 4, 0, 0, 0, 1, 2, 3, 4, 5, 6, 0, 0];
    expect(pgmText(header, 16, false, context)).toBe('13320 > 5563: PGM, length 0');
  });

  it('names an unknown type and refuses a first option that is not OPT_LENGTH, from print-pgm.c', () => {
    const header = [1, 4, 0, 2, 0x63, 0x01, 0, 0, 1, 2, 3, 4, 5, 6, 0, 0, 0x01, 8, 0, 8, 0, 0, 0, 0];
    expect(pgmText(header, 24, true, context)).toBe('260 > 2: PGM, length 0 0x010203040506 UNKNOWN type 0x63[First option bad, should be PGM_OPT_LENGTH, is 1]');
    expect(pgmText([0, 1, 0, 2, 0x63, 0x01, 0, 0, 1, 2, 3, 4, 5, 6, 0, 0], 16, true, context)).toBe('1 > 2: PGM, length 0 0x010203040506 UNKNOWN type 0x63[Bad OPT_LENGTH option, length 1 != 4]');
  });
});
