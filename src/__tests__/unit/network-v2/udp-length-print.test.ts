/**
 * print-udp.c at tcpdump 4.99.4: the length the printers receive is the smaller of the UDP header length (minus 8) and what the IP header leaves (minus 8). A UDP length above what the packet carries
 * prints `UDP, bad length N > M`, under 8 prints `truncated-udplength N`, a smaller one shortens the datagram (`UDP, length 2`), and the DNS printer sees the clipped length (`domain [length 9 < 12] (invalid)`
 * where the UDP header claims 57335). Hand-built Ethernet captures over IPv4 and IPv6 and the texts a real tcpdump 4.99.4 (Ubuntu 4.99.4-3ubuntu4, libpcap 1.10.4) printed for them with no flag and -v;
 * timestamps are stripped as in the other oracle probes. Found by replaying the captures of the tests tree with other flags than their own against the real tool (differential run).
 * Discriminated with git stash on src/network: 20 of the 30 first cases fell; the checksum text of BOOTP and of IPv4 fragments (-vv) was added after. The VSOCK -x/-xx/-X cases (vsock-1: -x, -X and -v -x dump from the byte after the 32-byte monitor header) fell 4 of 6 before the fix (-x, -X, -v -x and -x -s 40); -xx and -XX start at the record's first byte and pass either way (witnesses). The IEEE 802.15.4 cases (ieee802154-*: good, no-FCS and TAP frames; print-802_15_4.c returns 1 for a handled frame, 0 for a refused or truncated one, caplen under 2 bytes, and the TAP length added) are dumped from what the printer returned, so -x skips the frame-control byte of a good frame and dumps all of a truncated one; 15 of the 18 cases fell before the fix, the three -xx ones are witnesses. The Juniper cases (hoobr_juniper*, juniper_*_oobr, juniper_header-heapoverflow, isis_poi*) are dumped from the Juniper header length the printer added (0 for a truncated record or a header refused as a whole, header_len otherwise, plus the Ethernet header and its LLC for JUNIPER_ETHER); 27 of the 36 cases fell, the nine -xx ones are witnesses. The Frame Relay and FRF.16 cases (esis_snpa_asan*, isis_stlv_asan*, isis_sysid_asan, frf15/frf16/q933/calm heap-overflow captures) are dumped from what fr_print and mfr_print returned (the address and NLPID header, addr_len+2 for a Cisco ethertype, the caplen under the 4-byte (2-byte for MFR) minimum, 0 after a truncation; the default-case dump of an unknown NLPID is skipped by -x only, as print-fr.c tests ndo_xflag, and runs for -X, where a length above the capture dumps what is there then truncates); 28 of the 42 cases fell before the fix, the 14 -xx ones are witnesses. The PPP cases (ppp-good-frames and ppp-serial-frames, hand-built, plus ppp-invalid-lengths, icmp-cksum-oobr-4 and heapoverflow-q933_printq of the tests tree) are dumped from the 4 bytes ppp_if_print always counts (the caplen under 4) and from what ppp_hdlc_if_print counts (4 after an address byte 0xff, 2 for an unknown address, the caplen when too short, 0 after a truncation). The ISIS/ES-IS, GeoNet/CALM-FAST and PPPoE-LCP vectors replayed with -v (p_pppoe51, esis_snpa_asan-3/-4, isis_sysid_asan, esis_opt_prot-oobr, calm-fast-mac-lookup-heapoverflow) fell on -v -x/-v -X because a truncation that longjmps in the C (ND_TCHECK, GET_*, a default dump past the capture) makes print.c dump the whole record: the printers whose truncation is that longjmp now throw LongjmpTruncated (TcpdumpTruncated.ts, one shared Truncated class replacing the 80 local copies), and frameBody passes the count of such throws to hexDump. icmp-wrong-checksum (hand-built Ethernet ICMP, a bad sum on echo, time-exceeded, unreachable, redirect, timestamp; a good echo reply, a fragment and a 11-byte echo as witnesses) pins print-icmp.c's `(wrong icmp cksum %x (->%x)!)` under -v, which the simulator did not print at all. icmp-types-and-codes (43 hand-built ICMPv4 messages over Ethernet: every unreachable code that prints differently, redirect, router advertisement with the 163-character buffer of print-icmp.c, time stamps, address mask, information, unknown types, RFC 4884 multi-part extensions with MPLS stack entries) replays print-icmp.c 4.99.4 ported as TcpdumpIcmp.ts, replacing the phrase map that printed `ip-proto-1` for 158 of the 180 type/code pairs tried; the ND_TCHECK_* macros of that file `goto trunc` (a ` [|icmp]` that keeps the link header out of -x) while GET_* longjmp (whole record dumped), which the port keeps apart (Truncated versus LongjmpTruncated). icmp6-types-options-and-records (97 hand-built ICMPv6 messages, each with a good and a bad checksum: unreachable codes with TCP/UDP/hop-by-hop/ICMPv6 quotes, packet too big, time exceeded, parameter problem, echo, every ND message with prefix/MTU/RDNSS/DNSSL/route-info/advertisement-interval/home-agent/unknown/redirected-header/zero-length options, MLD v1 and v2 queries and reports with sources, node information queries and replies, router renumbering commands with match/use records, RPL DIO/DAO/DAO-ACK with options, mobile IPv6 discovery, mtrace) replays print-icmp6.c 4.99.4 ported as TcpdumpIcmp6.ts; before, 172 of the 196 type/code pairs tried printed a bare name or nothing. tcp-options-flags-and-ip-options (123 hand-built TCP segments: every flag combination, 35 option shapes including md5, tfo, experimental tfo, uto, tcp-ao, truncated and malformed lengths, headers longer than the segment, urgent pointers, 17 IPv4 option sets, fragment flags, TOS/TTL) pins print-tcp.c: md5 prints `shared secret not supplied with -M, can't check - <hex>` (Ubuntu's build has libcrypto), tfo `cookie`/`cookiereq`/`(invalid)` after the two blanks of the C, `[bad hdr length N - too long, > M]` and `tcp N` of -q with the unsigned wrap, no checksum for a fragment, a missing option length byte longjmps (whole record dumped under -x) while the options the C reads past the header are read from the payload. arp-igmp-udp-sweep (ARP with every operation, hardware/protocol/address-length combination and cut records, RARP's 0x8035, IGMP v1/v2/v3 messages, UDP over assorted well-known ports) pins print-arp.c: the 28-byte pre-check that printed ` [|arp]` for hl/pl other than 6/4 is gone (arpText decides), RARP prints through the ARP printer, and print-arp.c defines ND_LONGJMP_FROM_TCHECK, as do print-802_15_4, -ether, -ipfc, -ipx, -juniper, -null, -pktap, -pppoe and -sll, so their truncations (LongjmpTruncated) dump the whole record while the other printers' TCHECK is a goto trunc. Writing the TCP header-length check showed that a live segment carrying a SACK block was sent with an IP total length two words short (optionsDataOffset summed the option sizes while the wire encoder, now the one shared encodeTcpOptions of TcpOptionsCodec, adds the alignment NOPs): `[bad hdr length 44 - too long, > 40]` on every such ACK; optionsDataOffset now measures the encoded bytes. ipv6-next-headers-and-extension-chains (IPv6 carrying GRE, ESP, PIM, VRRP, EIGRP, SCTP, OSPF, no-next-header, unknown protocols, hop-by-hop/destination/routing/fragment/AH chains, traffic class and flow label, cut headers) pins the ip6 demultiplexer: GRE, ESP, EIGRP, PIM and VRRP were printed only over IPv4, 'no next header' (59) and ' ip-proto-N len' were missing.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Entry { name: string; flags: string; hex: string; out: string }
const real = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-udp-length-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

const bytesOf = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const stripTime = (line: string): string => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d+ /, '');

async function run(file: Uint8Array, flags: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/tmp/capture.pcap', bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.pcap`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);
}

const differential = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-differential-vectors-4.99.4.json', import.meta.url), 'utf8')) as Entry[];

async function runPcapng(file: Uint8Array, flags: string, ext: string): Promise<string[]> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile(`/tmp/capture.${ext}`, bytesToFileText(file), 0, 0, 0o022);
  const output = String(await pc.executeCommand(`sudo tcpdump -n ${flags} -r /tmp/capture.${ext}`));
  return output.split('\n').filter((line) => line !== '' && !line.startsWith('reading from file')).map(stripTime);
}

describe('captures of the tests tree replayed with -v and -vv, which their own flags never used (UDP checksum text of BOOTP, signed NFS write mode, syslog invalid, the cooked-capture address of halen 0, the ARCNET -e line of a cut AppleTalk packet, the -x dump of a VSOCK record that starts after the 32-byte monitor header)', () => {
  for (const entry of differential) {
    it(`reads ${entry.name} with ${entry.flags} like the real tool`, async () => {
      expect(await runPcapng(bytesOf(entry.hex), entry.flags, entry.hex.startsWith('0a0d0d0a') ? 'pcapng' : 'pcap')).toEqual(entry.out.split('\n').filter((line) => line !== '').map(stripTime));
    });
  }
});

describe('UDP lengths against the datagram, as a real tcpdump 4.99.4 prints them', () => {
  for (const entry of real) {
    it(`reads ${entry.name}${entry.flags === '' ? '' : ` with ${entry.flags}`} like the real tool`, async () => {
      expect(await run(bytesOf(entry.hex), entry.flags)).toEqual(entry.out.split('\n').filter((line) => line !== '').map(stripTime));
    });
  }
});
