/**
 * PPP and PPPoE against ppp-invalid-lengths.pcap (-v, link type PPP), mlppp-oobr.pcap (link type PPP), heapoverflow-ppp_hdlc_if_print.pcap (link type PPP-HDLC),
 * ppp_ccp_config_deflate_option_asan.pcap (-v, Ethernet type 0x880b), pppoe.pcap (a PADI with three tags) and pppoes.pcap (two PPP session frames carrying an LCP
 * Echo-Request) with their .out files of the tcpdump 4.99.4 source tree. The captured frames and the text of the real tool are the authority for print-ppp.c
 * and print-pppoe.c. The three captures whose link type is PPP are fed to the printer entry points (ppp_if_print, ppp_hdlc_if_print) the way print-ppp.c names
 * them, because the capture reader does not take those link types yet; the Ethernet ones go through the whole formatter. The cases built by hand from the C
 * structures (CHAP, PAP, LCP options, IPCP, multilink, the escape of RFC 1662) say so in their names.
 *
 * Measured with git stash on TcpdumpFormat.ts, WireDecoder.ts, CaptureFrame.ts and TcpdumpTokens.ts (the printers stay): 3 of 11 cases fall before the wiring, pppoe, pppoes and
 * ppp_ccp. The eight that pass either way are the three link-type captures, which call the printers directly, and the five hand cases.
 */
import { describe, expect, it } from 'vitest';
import pppVectors from '../../support/oracle/tcpdump-ppp-vectors-4.99.4.json';
import etherVectors from '../../support/oracle/tcpdump-pppoe-vectors-4.99.4.json';
import { decodeCapturedBytes } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import { TcpdumpRenderState, formatFrame } from '@/network/devices/linux/network/tcpdump/TcpdumpFormat';
import { parseInvocation } from '@/network/devices/linux/network/tcpdump/TcpdumpCli';
import { pppHdlcIfText, pppIfText, pppText, type PppContext } from '@/network/devices/linux/network/tcpdump/TcpdumpPpp';

interface LinkVector { capture: string; link: number; hex: string; wireLength: number; text: string }
interface EtherVector { capture: string; hex: string; wireLength?: number; texts: Record<string, string> }

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

const context = (verbose: number, linkLevel = false): PppContext => ({
  verbose, linkLevel, numeric: true, host: (address) => address, ether: (mac) => mac, inner: () => '',
});

function renderEthernet(capture: string, text: string, flags: string[]): { actual: string; expected: string }[] {
  const invocation = parseInvocation(['-n', ...flags]);
  if (invocation.kind !== 'capture') throw new Error('options refused');
  const state = new TcpdumpRenderState();
  return (etherVectors as EtherVector[]).filter((vector) => vector.capture === capture).map((vector) => {
    const bytes = bytesOf(vector.hex);
    const frame = decodeCapturedBytes(bytes, vector.wireLength ?? bytes.length, 'eth0', 'in', new Date(0))!;
    return { actual: formatFrame(frame, invocation.options, state).replace(/^(\d\d:\d\d:\d\d\.\d+|\[Error converting time\]) /, ''), expected: vector.texts[text] };
  });
}

describe('PPP and PPPoE against real captures', () => {
  it('prints the PADI of pppoe.pcap with its three tags', () => {
    const [{ actual, expected }] = renderEthernet('pppoe', 'plain', []);
    expect(actual).toBe(expected);
    expect(actual).toContain('[Service-Name] [PPP-Max-Payload 0x05DC] [Host-Uniq 0x16372C16]');
  });

  it('prints both session frames of pppoes.pcap as PPPoE then the LCP Echo-Request', () => {
    const rendered = renderEthernet('pppoes', 'plain', []);
    expect(rendered.length).toBe(2);
    for (const { actual, expected } of rendered) expect(actual).toBe(expected);
  });

  it('prints the fuzzed CCP frame of ppp_ccp_config_deflate_option_asan.pcap behind the ": " of the Ethernet type', () => {
    const [{ actual, expected }] = renderEthernet('ppp_ccp', 'verbose', ['-v']);
    expect(actual).toBe(expected);
  });

  for (const vector of pppVectors as LinkVector[]) {
    it(`prints ${vector.capture} (link type ${vector.link}) like tcpdump`, () => {
      const bytes = Array.from(bytesOf(vector.hex));
      const verbose = vector.capture === 'ppp-invalid-lengths' ? 1 : 0;
      const actual = vector.link === 50 ? pppHdlcIfText(bytes, vector.wireLength, context(verbose)) : pppIfText(bytes, vector.wireLength, context(verbose));
      expect(actual).toBe(vector.text);
    });
  }

  it('hand-built from print-ppp.c: a CHAP challenge prints its value and its name', () => {
    const bytes = [0xc2, 0x23, 1, 7, 0, 11, 4, 0xde, 0xad, 0xbe, 0xef, 0x61, 0x62];
    expect(pppText(bytes, bytes.length, context(0))).toBe('CHAP, Challenge (0x01), id 7, Value deadbeef, Name ab');
  });

  it('hand-built from print-ppp.c: a PAP request prints the peer and the password field', () => {
    const bytes = [0xc0, 0x23, 1, 3, 0, 10, 2, 0x68, 0x69, 2, 0x70, 0x77];
    expect(pppText(bytes, bytes.length, context(0))).toBe('PAP, Auth-Req (0x01), id 3, Peer hi, Name pw');
  });

  it('hand-built from print-ppp.c: multilink prints the sequence and the begin and end flags', () => {
    expect(pppText([0x00, 0x3d, 0xc0, 0x05, 0, 0], 6, context(0))).toBe('MLPPP, seq 0x005, Flags [begin, end], length 4');
  });

  it('hand-built from print-ppp.c: an LCP Configure-Request lists the MRU and the magic number at -v', () => {
    const bytes = [0xc0, 0x21, 1, 9, 0, 14, 1, 4, 5, 0xdc, 5, 6, 0, 0, 0, 1];
    expect(pppText(bytes, bytes.length, context(1))).toBe(
      'LCP, Conf-Request (0x01), id 9, length 16\n\tencoded length 14 (=Option(s) length 10)\n\t  MRU Option (0x01), length 4: 1500\n\t  Magic-Num Option (0x05), length 6: 0x00000001',
    );
  });

  it('hand-built from print-ppp.c: a frame with the RFC 1662 escape is unescaped before the protocol is read', () => {
    const bytes = [0x7e, 0x7d, 0xdf, 0x7d, 0x23, 0xc0, 0x21, 5, 1, 0, 4];
    expect(pppText(bytes, bytes.length, context(0))).toContain('LCP, Term-Request (0x05), id 1, length 6');
  });
});
