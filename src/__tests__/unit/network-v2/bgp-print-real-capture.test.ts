/**
 * The BGP printer against what the real tcpdump 4.99.4 printed.
 *
 * The messages and their text come from tests/bgp-4byte-asn.pcap with bgp-4byte-asn.out (-v) in the tcpdump 4.99 source tree: both OPENs (the
 * 4-octet speaker with Route Refresh, Graceful Restart, 32-Bit AS Number and Multiple Paths, the old one with Multiple Paths only), a KEEPALIVE, a
 * withdrawal followed by the End-of-Rib marker, three UPDATEs with 4-octet AS_PATH entries guessed as 4 bytes, and a Cease notification. Those are
 * the authority; print-bgp.c (same tag) is the reference for the shapes the capture does not hold: the VPNv4 and VPLS MP_REACH, communities, MED,
 * LOCAL_PREF, framing of several messages in one segment and the truncated forms.
 *
 * Before the change the printer did not exist: the module is absent and all 14 cases fall. The witnesses that the vectors and the harness are sound are the
 * real KEEPALIVE and the segment without a marker, which print the same text through any reading of print-bgp.c; the end-to-end discrimination of the hook
 * itself is in probe-tcpdump-bgp-octets-reels.test.ts.
 *
 * Limits recorded: AFI/SAFI outside IPv4 unicast, labeled unicast, VPNv4 and VPLS (IPv6, NSAP, MDT, multicast VPN, RT constraint, L2VPN 196) print as
 * "no AFI decoder", attributes PMSI, AIGP, Attribute Set and Tunnel Encapsulation as "no Attribute decoder"; the simulator emits none of them. The
 * -b (asdot) flag is not honoured. A truncation by snapshot length ends only the message being printed, where tcpdump abandons the packet.
 */
import { describe, expect, it } from 'vitest';
import { bgpText } from '@/network/devices/linux/network/tcpdump/TcpdumpBgp';
import { encodeBgpMessage } from '@/network/bgp/BgpWire';
import { keepalive, type BgpMessage } from '@/network/bgp/messages';

const REAL = {
  open: 'ffffffffffffffffffffffffffffffff003701045ba000b4000001011a021801040001000102004002c12c4104a4c46652450400010101',
  openOldPeer: 'ffffffffffffffffffffffffffffffff002b010400c800b4000002010e020c010400010001450400010101',
  keepalive: 'ffffffffffffffffffffffffffffffff001304',
  withdrawal: 'ffffffffffffffffffffffffffffffff0030020019200505050520010101012002020202200303030320040404040000',
  announcementSixHops: 'ffffffffffffffffffffffffffffffff005802000000284001010240021a0206a4c46652000000c8000000010003640e00051615fffffffa4003040100030120010101012002020202200303030320040404042005050505',
  announcementTwoHops: 'ffffffffffffffffffffffffffffffff004802000000184001010240020a0202a4c46652000000014003040100030120040404042005050505200101010120020202022003030303',
  announcementOneHop: 'ffffffffffffffffffffffffffffffff00440200000014400101024002060201000000014003040100000120010101012002020202200303030320040404042005050505',
  notification: 'ffffffffffffffffffffffffffffffff0015030606',
} as const;

const PRINTED = {
  open: `: BGP
\tOpen Message (1), length: 55
\t  Version 4, my AS 23456, Holdtime 180s, ID 0.0.1.1
\t  Optional parameters, length: 26
\t    Option Capabilities Advertisement (2), length: 24
\t      Multiprotocol Extensions (1), length: 4
\t\tAFI IPv4 (1), SAFI Unicast (1)
\t      Route Refresh (2), length: 0
\t      Graceful Restart (64), length: 2
\t\tRestart Flags: [R], Restart Time 300s
\t      32-Bit AS Number (65), length: 4
\t\t 4 Byte AS 2764334674
\t      Multiple Paths (69), length: 4
\t\tAFI IPv4 (1), SAFI Unicast (1), Send/Receive: Receive`,
  openOldPeer: `: BGP
\tOpen Message (1), length: 43
\t  Version 4, my AS 200, Holdtime 180s, ID 0.0.2.1
\t  Optional parameters, length: 14
\t    Option Capabilities Advertisement (2), length: 12
\t      Multiprotocol Extensions (1), length: 4
\t\tAFI IPv4 (1), SAFI Unicast (1)
\t      Multiple Paths (69), length: 4
\t\tAFI IPv4 (1), SAFI Unicast (1), Send/Receive: Receive`,
  keepalive: `: BGP
\tKeepalive Message (4), length: 19`,
  withdrawal: `: BGP
\tUpdate Message (2), length: 48
\t  Withdrawn routes:
\t    5.5.5.5/32
\t    1.1.1.1/32
\t    2.2.2.2/32
\t    3.3.3.3/32
\t    4.4.4.4/32
\t  End-of-Rib Marker (empty NLRI)`,
  announcementSixHops: `: BGP
\tUpdate Message (2), length: 88
\t  Origin (1), length: 1, Flags [T]: Incomplete
\t  AS Path (2), length: 26, Flags [T]: 2764334674 200 1 222222 333333 4294967290 
\t  Next Hop (3), length: 4, Flags [T]: 1.0.3.1
\t  Updated routes:
\t    1.1.1.1/32
\t    2.2.2.2/32
\t    3.3.3.3/32
\t    4.4.4.4/32
\t    5.5.5.5/32`,
  announcementTwoHops: `: BGP
\tUpdate Message (2), length: 72
\t  Origin (1), length: 1, Flags [T]: Incomplete
\t  AS Path (2), length: 10, Flags [T]: 2764334674 1 
\t  Next Hop (3), length: 4, Flags [T]: 1.0.3.1
\t  Updated routes:
\t    4.4.4.4/32
\t    5.5.5.5/32
\t    1.1.1.1/32
\t    2.2.2.2/32
\t    3.3.3.3/32`,
  announcementOneHop: `: BGP
\tUpdate Message (2), length: 68
\t  Origin (1), length: 1, Flags [T]: Incomplete
\t  AS Path (2), length: 6, Flags [T]: 1 
\t  Next Hop (3), length: 4, Flags [T]: 1.0.0.1
\t  Updated routes:
\t    1.1.1.1/32
\t    2.2.2.2/32
\t    3.3.3.3/32
\t    4.4.4.4/32
\t    5.5.5.5/32`,
  notification: `: BGP
\tNotification Message (3), length: 21, Cease (6), subcode Other Configuration Change (6)`,
} as const;

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function printed(bytes: readonly number[], verbose = 1): string {
  return bgpText(bytes, verbose, (address) => address);
}

function printedMessage(message: BgpMessage): string {
  return printed(Array.from(encodeBgpMessage(message)));
}

describe('BGP printer against a real capture', () => {
  for (const name of Object.keys(REAL) as Array<keyof typeof REAL>) {
    it(`prints the ${name} as the real tool did`, () => {
      expect(printed(bytesOf(REAL[name]))).toBe(PRINTED[name]);
    });
  }

  it('witness: a segment without a marker prints only the tag, and verbose 0 prints only the tag too', () => {
    expect(printed([1, 2, 3, 4, 5])).toBe(': BGP');
    expect(printed(bytesOf(REAL.keepalive), 0)).toBe(': BGP');
  });

  it('prints two messages that share a segment, one after the other', () => {
    expect(printed([...bytesOf(REAL.keepalive), ...bytesOf(REAL.notification)])).toBe(`${PRINTED.keepalive}\n\tNotification Message (3), length: 21, Cease (6), subcode Other Configuration Change (6)`);
  });

  it('flags a message cut short by its segment instead of reading past it', () => {
    expect(printed(bytesOf(REAL.announcementOneHop).slice(0, 40))).toBe(': BGP\n[|BGP Update]');
  });

  it('prints communities, MED and LOCAL_PREF of an UPDATE the simulator writes', () => {
    const text = printedMessage({
      type: 'bgp', message: 'update', withdrawn: [], announced: [{ network: '10.1.0.0', prefixLength: 16 }],
      attributes: { origin: 'igp', asPath: [65001, 65002], nextHop: '10.0.0.1', med: 50, localPref: 200, communities: ['65001:100', 'no-export'] },
    } as unknown as BgpMessage);
    expect(text).toContain('Multi Exit Discriminator (4), length: 4, Flags [O]: 50');
    expect(text).toContain('Local Preference (5), length: 4, Flags [T]: 200');
    expect(text).toContain('Community (8), length: 8, Flags [OT]: 65001:100,  NO_EXPORT');
    expect(text).toContain('10.1.0.0/16');
  });

  it('prints the End-of-Rib marker of an empty UPDATE', () => {
    expect(printedMessage({ type: 'bgp', message: 'update', withdrawn: [], announced: [] } as unknown as BgpMessage)).toBe(': BGP\n\tUpdate Message (2), length: 23\n\t  End-of-Rib Marker (empty NLRI)');
  });

  it('prints a KEEPALIVE the simulator writes like the real one', () => {
    expect(printedMessage(keepalive())).toBe(PRINTED.keepalive);
  });
});
