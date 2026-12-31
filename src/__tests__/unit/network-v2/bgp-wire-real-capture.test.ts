/**
 * BGP wire codec against a capture taken from real routers.
 *
 * The messages come from tests/bgp-4byte-asn.pcap in the tcpdump 4.99 source tree (two speakers with 4-octet AS numbers, my AS 23456 in the OPEN and the
 * real number in capability 65, AS_PATH with 4-octet entries up to 4294967290). They are the authority for the layout: every KEEPALIVE, NOTIFICATION and
 * UPDATE listed below must come back from the encoder byte for byte after a decode, the OPENs are only decoded (a real OPEN carries Graceful Restart and
 * Add-Path capabilities that the simulator's OPEN has no field for, so its re-encoding is shorter). The rest is the round trip of every shape messages.ts
 * can hold (path attributes, communities, MED and LOCAL_PREF, VPNv4 with route distinguishers and labels, VPLS with its Layer 2 info), and the framing of a
 * TCP byte stream: two messages in one chunk, one message in two chunks, a bad marker, a bad length.
 *
 * Before the change the codec did not exist: every case falls (the module is absent). The two KEEPALIVE / NOTIFICATION byte checks double as witnesses of
 * the header layout, shared by every message.
 */
import { describe, expect, it } from 'vitest';
import { BgpStreamDecoder, BgpWireError, encodeBgpMessage } from '@/network/bgp/BgpWire';
import { BGP_ERROR, BGP_HEADER_ERROR, keepalive, type BgpMessage } from '@/network/bgp/messages';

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

function bytesOf(hex: string): Uint8Array {
  return Uint8Array.from((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

function hexOf(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function decodeOne(hex: string): BgpMessage {
  const messages = new BgpStreamDecoder().push(bytesOf(hex));
  expect(messages).toHaveLength(1);
  return messages[0];
}

function roundTrip(message: BgpMessage): BgpMessage {
  return decodeOne(hexOf(encodeBgpMessage(message)));
}

describe('BGP codec against a real capture', () => {
  for (const name of ['keepalive', 'notification', 'withdrawal', 'announcementSixHops', 'announcementTwoHops', 'announcementOneHop'] as const) {
    it('writes the ' + name + ' of the capture byte for byte after reading it', () => {
      expect(hexOf(encodeBgpMessage(decodeOne(REAL[name])))).toBe(REAL[name]);
    });
  }

  it('reads the OPEN of a speaker with a 4-octet AS: the number comes from capability 65, not from AS_TRANS', () => {
    expect(decodeOne(REAL.open)).toEqual({
      type: 'bgp', message: 'open', version: 4, asn: 2764334674, holdTimeSec: 180, bgpIdentifier: '0.0.1.1',
      capabilities: { multiprotocol: [{ afi: 1, safi: 1 }], gracefulRestartSec: 300, routeRefresh: true },
    });
  });

  it('reads the OPEN of a 2-octet speaker', () => {
    expect(decodeOne(REAL.openOldPeer)).toMatchObject({ asn: 200, holdTimeSec: 180, bgpIdentifier: '0.0.2.1' });
  });

  it('reads the AS_PATH entries of the capture as 4-octet numbers', () => {
    expect(decodeOne(REAL.announcementSixHops)).toMatchObject({
      announced: [1, 2, 3, 4, 5].map((n) => ({ network: n + '.' + n + '.' + n + '.' + n, prefixLength: 32 })),
      attributes: { origin: 'incomplete', asPath: [2764334674, 200, 1, 222222, 333333, 4294967290], nextHop: '1.0.3.1' },
    });
  });
});

describe('BGP codec round trips', () => {
  it('writes an OPEN with 4-octet AS as AS_TRANS plus capability 65', () => {
    const open: BgpMessage = { type: 'bgp', message: 'open', version: 4, asn: 4200000001, holdTimeSec: 90, bgpIdentifier: '10.0.0.1' };
    const bytes = encodeBgpMessage(open);
    expect((bytes[20] << 8) | bytes[21]).toBe(23456);
    expect(roundTrip(open)).toEqual(open);
  });

  it('keeps the multiprotocol capabilities of an OPEN', () => {
    const open: BgpMessage = {
      type: 'bgp', message: 'open', version: 4, asn: 65001, holdTimeSec: 180, bgpIdentifier: '1.1.1.1',
      capabilities: { multiprotocol: [{ afi: 1, safi: 1 }, { afi: 1, safi: 128 }, { afi: 25, safi: 65 }] },
    };
    expect(roundTrip(open)).toEqual(open);
  });

  it('keeps every path attribute of an IPv4 UPDATE', () => {
    const update: BgpMessage = {
      type: 'bgp', message: 'update', withdrawn: [{ network: '10.9.0.0', prefixLength: 24 }],
      announced: [{ network: '172.16.0.0', prefixLength: 12 }, { network: '0.0.0.0', prefixLength: 0 }, { network: '192.168.1.128', prefixLength: 25 }],
      attributes: { origin: 'egp', asPath: [65001, 4200000002], nextHop: '10.0.0.1', med: 50, localPref: 200, communities: ['65001:100', 'no-export', 'no-advertise'] },
    };
    expect(roundTrip(update)).toEqual(update);
  });

  it('splits an AS_PATH longer than 255 entries into segments and joins it back', () => {
    const asPath = Array.from({ length: 300 }, (_, index) => 64512 + index);
    const update: BgpMessage = { type: 'bgp', message: 'update', withdrawn: [], announced: [{ network: '10.0.0.0', prefixLength: 8 }], attributes: { origin: 'igp', asPath, nextHop: '10.0.0.2' } };
    expect(roundTrip(update)).toEqual(update);
  });

  it('keeps a VPNv4 UPDATE: route distinguishers of the three types, labels and route targets', () => {
    const update: BgpMessage = {
      type: 'bgp', message: 'update', withdrawn: [], announced: [],
      mpReach: {
        afi: 1, safi: 128, nextHop: '10.255.0.1',
        nlri: [
          { rd: '65001:100', network: '10.1.0.0', prefixLength: 24, label: 16 },
          { rd: '10.255.0.1:5', network: '10.2.0.0', prefixLength: 16, label: 17 },
          { rd: '4200000001:7', network: '10.3.3.3', prefixLength: 32, label: 1048575 },
        ],
        attributes: { origin: 'incomplete', asPath: [65001], localPref: 100, med: 0, extendedCommunities: ['RT:65001:100', 'RT:10.255.0.1:5', 'RT:4200000001:7'] },
      },
    };
    expect(roundTrip(update)).toEqual(update);
  });

  it('keeps a VPNv4 withdrawal', () => {
    const update: BgpMessage = {
      type: 'bgp', message: 'update', withdrawn: [], announced: [],
      mpUnreach: { afi: 1, safi: 128, nlri: [{ rd: '65001:100', network: '10.1.0.0', prefixLength: 24 }] },
    };
    expect(roundTrip(update)).toEqual(update);
  });

  it('keeps a VPLS UPDATE and its withdrawal', () => {
    const reach: BgpMessage = {
      type: 'bgp', message: 'update', withdrawn: [], announced: [],
      vplsReach: {
        nextHop: '10.255.0.2',
        nlri: [{ rd: '65001:10', veId: 2, veBlockOffset: 1, veBlockSize: 8, labelBase: 800 }],
        attributes: { origin: 'igp', asPath: [], localPref: 100, routeTargets: ['65001:10'], layer2Info: { encapsulationType: 19, controlWord: true, sequenced: false, mtu: 1500 } },
      },
    };
    expect(roundTrip(reach)).toEqual(reach);
    const unreach: BgpMessage = { type: 'bgp', message: 'update', withdrawn: [], announced: [], vplsUnreach: { nlri: [{ rd: '65001:10', veId: 2, veBlockOffset: 1, veBlockSize: 8, labelBase: 800 }] } };
    expect(roundTrip(unreach)).toEqual(unreach);
  });

  it('keeps the data of a NOTIFICATION', () => {
    const notification: BgpMessage = { type: 'bgp', message: 'notification', errorCode: 2, errorSubcode: 2, data: 'AS' };
    expect(roundTrip(notification)).toEqual(notification);
  });
});

describe('BGP stream framing', () => {
  it('returns two messages that arrive in one chunk', () => {
    const joined = new Uint8Array([...encodeBgpMessage(keepalive()), ...bytesOf(REAL.notification)]);
    expect(new BgpStreamDecoder().push(joined).map((message) => message.message)).toEqual(['keepalive', 'notification']);
  });

  it('waits for the rest of a message that arrives in two chunks, even split inside the header', () => {
    const decoder = new BgpStreamDecoder();
    const whole = bytesOf(REAL.announcementTwoHops);
    expect(decoder.push(whole.slice(0, 10))).toEqual([]);
    expect(decoder.push(whole.slice(10, 40))).toEqual([]);
    expect(decoder.push(whole.slice(40)).map((message) => message.message)).toEqual(['update']);
  });

  it('accepts text chunks, the form the TCP stream carries', () => {
    const text = String.fromCharCode(...bytesOf(REAL.keepalive));
    expect(new BgpStreamDecoder().push(text)).toEqual([keepalive()]);
  });

  it('refuses a marker that is not all ones with a Message Header Error', () => {
    const bad = bytesOf(REAL.keepalive);
    bad[3] = 0;
    expect(() => new BgpStreamDecoder().push(bad)).toThrowError(BgpWireError);
    try {
      new BgpStreamDecoder().push(bad);
    } catch (error) {
      expect(error).toMatchObject({ code: BGP_ERROR.MESSAGE_HEADER, subcode: BGP_HEADER_ERROR.CONNECTION_NOT_SYNCHRONIZED });
    }
  });

  it('refuses a length below the header and a type that does not exist', () => {
    const short = bytesOf(REAL.keepalive);
    short[17] = 10;
    expect(() => new BgpStreamDecoder().push(short)).toThrowError(/length/);
    const unknown = bytesOf(REAL.keepalive);
    unknown[18] = 9;
    expect(() => new BgpStreamDecoder().push(unknown)).toThrowError(/type/);
  });
});
