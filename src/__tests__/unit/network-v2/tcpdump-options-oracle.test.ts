/**
 * tcpdump -nn, -tttt, -vvv, -XX and -A/-AA (alone and combined, with -X, -x, -e, -q, -S and -ttt/-tt), against the real tcpdump 4.99.4 /
 * libpcap 1.10.4 (Ubuntu 24.04).
 *
 * scripts/oracle/record_tcpdump_options.py feeds the real binary the savefiles `tcpdump -w` wrote inside the simulator (the fixture stores each one,
 * base64, beside what the tool printed for every option set; the labs below are all savefiles, replayed through the same reader a user's file goes through). Lab "base": a LAN with
 * ICMP echo and errors, fragmented echoes, IPv4 and IPv6 TCP and UDP, ARP, NDP, traceroute, HTTP, FTP, SMTP and SSH payloads.
 * Lab "dns": a BIND server answering A, MX, AAAA, SOA, NS, ANY, NXDOMAIN, a truncated answer and DNS over TCP. The replay writes the
 * same capture file into a simulated host and runs `tcpdump <options> -r`; the whole text is compared, only the clock's date and
 * hour being normalised (the recorder ran in UTC).
 * Measured before the change (git stash push -- src/network): all 22 option cases fall, on bytes (the TCP options and their order,
 * every checksum, the ICMP error quotes, ARP padding, NDP bodies, fragment tails, the 16-octet ICMPv6/IPv6 sizes) or on printers (ICMPv6,
 * DNS, SSH/HTTP/FTP/SMTP, the -XX column and its ASCII rule, "-v" ARP, signed -ttt deltas, protocol names of fragments). The 2
 * WITNESS cases (one timestamped line per packet, in both labs) pass either way: they prove the labs replay the same packets.
 * -A and -AA (print.c lines 476-495, print-ascii.c ascii_print: the bytes after the link header, or all of them for -AA, with CR dropped at line end and every non-graphic byte but tab, space and LF printed as a dot)
 * were added with the real binary rerun on the stored captures (5 option sets per lab, the 11 earlier ones reproduced byte for byte): all 10 fall before, none is a witness.
 * Third lab, "rip": a PC cabled to a Cisco router that runs RIPv2 with a neighbour (CDP switched off: its frames are still zero bytes, see TODO.md). Measured before the change: the RIP datagrams carried
 * zero-filled bytes, which the real tool printed as `RIPv0` with a hex dump; the simulator now puts the RFC 2453 wire format in the capture (command, version, entries, text authentication) and prints it like
 * print-rip.c (request with the AFI 0 entry, responses with `AFI IPv4, %15s/%-2d, tag, metric, next-hop`, `-v` hex dump of the datagram). 21 of the 29 cases of this lab fall before; the other 8 print no RIP line.
 * Fourth lab, "ospf": a PC, two Cisco routers (one redistributing a connected network) and a hub, so the capture holds the whole OSPFv2 exchange (Hello with and without neighbours, Database Description,
 * LS-Request, LS-Update with Router, Network and External LSAs, LS-Ack). Measured before the change: every OSPF packet carried zero bytes and an IP length of 84, the real tool printed `OSPFv0, unknown LS-type 0`.
 * The simulator now writes the RFC 2328 wire format (src/network/ospf/OspfWire.ts: header with Internet checksum, Hello, DD, LSR, LSU, LSAck, LSA headers with the RFC 905 Fletcher checksum, MD5 trailer) and the
 * IP length of the datagram is that of the packet; TcpdumpOspf.ts ports print-ospf.c (including the [|ospf2] that the real LS-Ack loop ends with, after which -A/-x/-X dump the frame from the link header).
 * 28 of the 116 cases fall without the change (the lab's cases that print an OSPF line); the others print none.
 * Fifth lab, "cdp": a PC cabled to a Cisco router with CDP on. Measured before the change: the CDP frame was a 60-byte block of zeros under a made-up ethertype 0x2000, the real tool printed it as an unknown ethertype.
 * The capture now holds an 802.3 frame (length field, LLC/SNAP `AA AA 03 00 00 0C 20 00`) and the CDPv2 TLVs (src/network/cdp/CdpWire.ts: Device-ID, Addresses, Port-ID, Capabilities, Version, Platform, VTP domain, Native VLAN, Duplex,
 * Internet checksum); TcpdumpCdp.ts ports print-cdp.c, quirks included (without -v every TLV but the Device-ID is hex-dumped), and the -e line carries the 802.3 / LLC SNAP text of print-llc.c for this one frame type.
 * 28 of the 145 cases fall without the change (the lab's cases that print a CDP line).
 * Sixth lab, "lldp": a PC cabled to a Cisco switch with `lldp run` (STP, CDP and DTP switched off: their frames are still zero bytes, see TODO.md). Measured before the change: the LLDP frame carried no bytes after the
 * Ethernet header. The capture now holds the 802.1AB TLVs (src/network/lldp/LldpWire.ts: chassis, port, TTL, port description, system name and description, capabilities, management addresses, the 802.1 PVID and VLAN name,
 * the 802.3 MAC/PHY and maximum frame size) and TcpdumpLldp.ts ports print-lldp.c for them. The MAC/PHY PMD capability and MAU type are written as 0 (the simulator does not model them).
 * 28 of the 174 cases fall without the change.
 * Seventh to thirteenth labs (STP): "stp" (PC cabled to a Cisco switch, 802.1D), "rstp" (rapid-pvst), "pvst" (trunk with VLAN 10: PVST+ SNAP 0x010b frames behind an 802.1Q tag), "mstp" (region name, revision, digest),
 * "stppair"/"rstppair" (two switches and a hub: root BPDUs, a topology change, the TCN and its acknowledgement) and "stpcraft" (frames written by the recorder, not by the simulator: SPB v4, MSTIs, invalid lengths,
 * unknown versions and types, half-even %.2f timers, and capture records cut short so that `[|stp]` appears). Measured before the change: every BPDU carried zero bytes under ethertype 0x4242 and the real tool printed an unknown
 * ethertype. src/network/stp/StpWire.ts writes the 802.3 + LLC frame; TcpdumpStp.ts ports print-stp.c; TcpdumpLlc.ts carries the LLC/SNAP text shared with CDP; unknown ethertypes now print the header and the default dump of
 * print-ether.c. 208 new cases, 201 fall without the change; the 7 that pass either way are the labs' WITNESS cases. The DTP frames that the switches still send are zero bytes and print as `ethertype Unknown (0x2004)` in both tools.
 * Fourteenth lab, "eigrp": a PC, two Cisco routers and a hub, EIGRP AS 100 with a connected network redistributed. Measured before the change: every EIGRP packet carried zero bytes and an IP length of 84, the real tool printed
 * `EIGRP version 0 packet not supported`. The engine now models the reliable transport it needs to write the header (a sequence number per Update, the Init flag on the first Update to a neighbour, the acknowledgement
 * Hello with ack = the sequence and no TLV) and src/network/eigrp/EigrpPacketBytes.ts writes RFC 7868 bytes (header with Internet checksum, Parameters, Software Version 12.4 / 1.2, IP Internal and External route TLVs
 * with delay = tens of microseconds x 256, bandwidth = 10^7/kbps x 256, MTU 1500, reliability 255, load 1); TcpdumpEigrp.ts ports print-eigrp.c for the TLVs it decodes. 28 of the 29 cases fall without the change, the
 * 29th is the lab's WITNESS. Not covered: the MD5 Authentication TLV (the engine's digest is not an MD5), the Stub TLV flag bits, and the AppleTalk / IPX TLVs the simulator never writes.
 * Fifteenth lab, "dtp": a PC cabled to a Cisco switch whose port is `dynamic desirable` with VTP domain LAB. Measured before the change: the DTP frame was a block of zeros under the made-up ethertype 0x2004 (it also sat in
 * the STP labs, which fall with it). DtpWire.ts now writes the 802.3 + LLC/SNAP Cisco frame (pid 0x2004) and the TLVs as Wireshark's packet-dtp.c documents them: version 1, Domain (NUL-terminated), Trunk Status (operating bit 0x80,
 * administrative 1 on / 2 off / 3 desirable / 4 auto), Trunk Type (operating type in the top three bits: 1 native, 2 ISL, 5 802.1Q; administrative type 0 negotiated / 2 ISL / 5 802.1Q) and Sender ID; TcpdumpDtp.ts ports print-dtp.c.
 * The Domain TLV now carries the switch's VTP domain (DtpAgent kept a second, never-written domain; it reads the VTP one through the host). 56 of the 440 cases fall without the change (the dtp lab and the STP labs that hold a DTP frame).
 * Correction to the fifteenth lab: a real capture (tcpdump's tests/DTP.pcap, dtp-wire-real-capture.test.ts) shows the Trunk Type byte of a dynamic port that is not trunking as 0x40 (operating type ISL), where the first encoder wrote
 * NATIVE; the "dtp" lab was re-recorded.
 * Sixteenth and seventeenth labs, "vtp" and "vtpclient": a PC cabled to a Cisco switch trunk, domain LAB, one as a v1 server with a password, pruning and VLANs 10 and 20, the other as a v2 client. Measured before the change: the four VTP
 * messages were zero bytes under the made-up ethertype 0x2003. VtpWire.ts now writes the 802.3 + LLC/SNAP Cisco frame (pid 0x2003) and the v1/v2 messages as Wireshark's packet-vtp.c, tcpdump's print-vtp.c and Yersinia's vtp.h lay them out
 * (three readers that agree): header, 32-byte zero-padded domain, summary (revision, updater, 12 ASCII timestamp digits YYMMDDHHMMSS, 16-byte digest), subset (revision, VLAN info records with names padded to four bytes), request (a two-byte start
 * value) and join (first VLAN 0, last VLAN 1007, a 126-byte bitmap, most significant bit first, as Yersinia crafts it). The SAID is 100000 + the VLAN id, the number `show vlan` already printed (now one function for both). The frames the
 * simulator cannot lay out honestly stay unencoded: v3 (no reachable dissector), the primary-server claim and the MST database. tcpdump 4.99.4 itself reads a four-byte start value in a request and prints `[|vtp]` after the domain on the
 * two-byte one all three readers describe; the replay reproduces that, and the full-frame dump that follows a longjmp truncation. All 56 cases of the two labs fall without the change; the other 442 pass either way (the fifteen older labs, which
 * are the witness that the replay itself is sound).
 * Eighteenth lab, "udld": two Cisco switches and a PC on a hub, `udld enable` on both (aggressive on one), message time 7. Measured before the change: the probes and echoes were zero bytes under the made-up ethertype 0x0111. UdldWire.ts
 * now writes the LLC/SNAP Cisco frame (pid 0x0111) and the PDU as a real capture shows it (tcpdump's tests/UDLD.pcap, checked byte for byte in udld-wire-real-capture.test.ts): version and opcode, flags (Recommended Timeout on a probe),
 * the internet checksum, the Device-ID, Port-ID, Echo (a count, then a length-prefixed device and port per neighbour), Message Interval, Timeout Interval, Device Name and Sequence Number TLVs; UdldAgent keeps the per-port sequence the wire
 * needs. 28 of the 29 cases of the lab fall without the change; the one that passes either way is the per-lab check that the recorded capture loaded at all (witness).
 * Nineteenth lab, "vrrp": two Cisco routers and a PC on a hub, virtual router 1 (priority 120, simple password abcdefgh on one, the other a backup) and virtual router 2 (priority 90, advertisement interval 3). Measured before the change: the
 * advertisements were IPv4 packets of protocol 112 with a payload of zero bytes and a length of 12 (eight header bytes and one address: the eight authentication data bytes RFC 2338 section 5.3.10 puts in every VRRPv2 message were
 * missing). VrrpWire.ts writes the real message and its checksum, checked byte for byte against tcpdump's tests/vrrp.pcap in vrrp-wire-real-capture.test.ts, and the IP length now comes from it (vrrpWireLength). 28 of the 29 cases of
 * the lab fall without the change; the one that passes either way is the per-lab check that the recorded capture loaded (witness).
 * Twentieth to twenty-second labs, "igmp", "igmpv1" and "ipopts". "igmp"/"igmpv1": a router querier (v2, then v1), a member that joins two groups and leaves one, an observer on a hub. Measured before the change: the IGMP messages were
 * zero bytes of a made-up length under protocol 2 and the real tool printed no message. IgmpWire.ts writes the 8-byte message and its checksum, checked byte for byte against tcpdump's tests/IGMP_V1.pcap and IGMP_V2.pcap in
 * igmp-wire-real-capture.test.ts; TcpdumpIgmp.ts ports print-igmp.c (v3 queries and reports included, without dvmrp, pimv1 and mtrace). A v1 querier now writes a zero Max Response Time, as RFC 2236 says a v1 query is recognised by (the
 * agent wrote the v2 value on every interface). "ipopts": frames written by the recorder (like "stpcraft") that carry every IPv4 option shape print-ip.c reads: Router Alert with and without a value, Record Route (partly filled, full, bad
 * length, bad pointer), loose and strict source routes, Timestamp (TSONLY, TS+ADDR, PRESPEC, overflow, bad type, bad length), security, traceroute, NOP and EOL padding, an unknown code, a length below two and above the area, and two
 * option areas cut short by the capture so that `[truncated-option]` and `[remaining caplen(N) < header length(M)] [|ip]` appear; TcpdumpIpOptions.ts ports ip_optprint. The `options (...)` text was missing from every verbose IP
 * header before; the dump that follows `[remaining caplen ...] [|ip]` covers the whole frame, the one that follows `[truncated-option]` starts at the IP header. 28 of the 29 cases of each of the three labs fall without the change
 * (the 29th is the per-lab loaded check, a witness).
 * Twenty-third lab, "hsrp": two Cisco routers and a PC on a hub, group 1 (priority 120 with preempt on one) and group 2 (priority 90), then the active router shut down. Measured before the change: the UDP datagram to 224.0.0.2:1985 had a zero
 * payload, no checksum and a TOS of 0 where a real router writes 0xc0. HsrpWire.ts writes the 20-byte version 1 message (wire version 0, opcode, state 0/1/2/4/8/16, hello and hold times, priority, group, eight bytes of authentication text,
 * the virtual address), checked byte for byte against tcpdump's tests/HSRP_coup.pcap, HSRP_election.pcap and HSRP_failover.pcap in hsrp-wire-real-capture.test.ts; HSRP is Cisco's, RFC 2281 only informs, so those captures are the authority.
 * The agent now stamps the UDP checksum (the shared stampUdpChecksum, as the RIP datagrams do) and sets TOS 0xc0. HSRPv2 (224.0.0.102, TLVs) has no reachable layout and stays unencoded. 21 of the 29 cases fall without the change; the 8
 * that pass either way are the seven quiet option sets (-q and -qq print `UDP, length 20` whatever the payload, in both tools: -q -nn, -qq -nn, -q -nn -v, -qq -nn -v, -nn -e -q, -nn -e -q -v, -A -nn -q) and the per-lab loaded check (witness).
 * Twenty-fourth lab, "pim": two Cisco routers and a PC on a hub, R1 the Bootstrap Router, R2 the Candidate RP, then a (*,G) joined on R1's receiver interface and left. Measured before the change: every PIM message was an IPv4 packet of
 * protocol 103 with a payload of zero bytes and the real tool printed `PIMv2, length N`. PimWire.ts writes the version-2 messages (Hello options, Join / Prune with encoded group and source addresses, Bootstrap, Candidate-RP-Advertisement) and
 * the internet checksum, checked byte for byte against tcpdump's tests/PIMv2_hellos.pcap, PIM-SM_join_prune.pcap and PIMv2_bootstrap.pcap in pim-wire-real-capture.test.ts; TcpdumpPim.ts ports print-pim.c (Register and its encapsulated packet
 * excepted). Two defects found by the first recording of the lab and fixed: the BSR re-originated its Bootstrap on every Candidate-RP-Advertisement and the candidate re-advertised on every Bootstrap (65 messages in five simulated
 * seconds, cut only by the sender's re-entrancy guard), and the rendezvous point chose its neighbour as upstream towards itself, so the two routers answered each other's (*,G) Join (probe-pim-pas-de-tempete.test.ts). A (*,G) Join now
 * carries the RP as its S, W, R source (PimJoinPruneGroup.rpAddress). 28 of the 29 cases fall without the change (the 29th is the per-lab loaded check, a witness).
 * Second lot, same method (print-ether.c ether_type_print: with -q an Ethernet type is its bare name, `ARP, ` and not `ethertype ARP (0x0806), `; print-ip.c line 494: -qq prints nothing
 * after the protocol for a non-initial fragment, and under -v only the header and four spaces): 6 of the 12 new cases fall before (-qq -nn and -qq -nn -v in the base lab, -nn -e -q and -nn -e -q -v in both).
 * The other 6 pass either way and are measurements, not witnesses of a fix: -nn -c 5 -s 60, -nn -N, -nn -O, -nn -vv, -nn -t, -nn -tttt -S and -q -nn -v in both labs agree with the real tool already.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { base64ToBytes, bytesToFileText } from '@/crypto/encoding';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

interface Lab { pcap: string; outputs: Record<string, string> }
const fixture = JSON.parse(readFileSync(new URL('../../support/oracle/tcpdump-options-4.99.4.json', import.meta.url), 'utf8')) as { labs: Record<string, Lab> };

const HOSTS_OF_THE_RECORDER = '127.0.0.1 localhost\n';

function normalised(text: string): string {
  return text.split('\n').filter(line => !line.startsWith('reading from file '))
    .map(line => line.replace(/^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d(?=\.\d)/, 'T')).join('\n').replace(/\n+$/, '');
}

async function replay(lab: Lab, options: string): Promise<string> {
  const pc = new LinuxPC('PC1', 0, 0);
  const vfs = (pc as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
  vfs.writeFile('/etc/hosts', HOSTS_OF_THE_RECORDER, 0, 0, 0o022);
  vfs.writeFile('/tmp/replay.cap', bytesToFileText(base64ToBytes(lab.pcap)), 0, 0, 0o022);
  return pc.executeCommand(`sudo tcpdump ${options} -r /tmp/replay.cap`);
}

for (const [name, lab] of Object.entries(fixture.labs)) {
  describe(`tcpdump options against the real tool: lab ${name}`, () => {
    it('WITNESS: one timestamped line per packet, as the real tool prints', async () => {
      const packets = (text: string): number => text.split('\n').filter(line => /^(\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d\.\d/.test(line)).length;
      expect(packets(await replay(lab, '-nn'))).toBe(packets(lab.outputs['-nn']));
    });

    for (const options of Object.keys(lab.outputs)) {
      it(options, async () => {
        expect(normalised(await replay(lab, options))).toBe(normalised(lab.outputs[options]));
      });
    }
  });
}
