/**
 * BFD control packets against captures taken from real routers.
 *
 * The packets and their printed text come from tests/bfd-multihop.pcap, bfd-lag.pcap, bfd-raw-auth-simple.pcap, bfd-raw-auth-md5.pcap and
 * bfd-raw-auth-sha1.pcap with the matching -v outputs in the tcpdump 4.99 source tree. They are the authority (captured transcripts beat RFC 5880):
 * the simulator's encoder is checked byte for byte against a control packet in the Up state and one in the Down state with the Poll bit, the
 * printer against all six messages, authentication sections included (the simulator never authenticates: its packets carry no section).
 *
 * Before the change neither the encoder nor the printer existed: all 8 cases fall (the modules are absent). The two encoder cases double as
 * witnesses of the layout (version, diagnostic, state and flag bits, intervals in microseconds) that every other case relies on.
 */
import { describe, expect, it } from 'vitest';
import { bfdControlBytes } from '@/network/bfd/BfdWire';
import type { BfdPacket } from '@/network/bfd/types';
import { bfdText } from '@/network/devices/linux/network/tcpdump/TcpdumpBfd';

const REAL = {
  multihopUp: { hex: '20c003187429abf9d43a40c1000493e0000493e0000493e0', port: 3784, text: `BFDv1, length: 24
	Control, State Up, Flags: [none], Diagnostic: No Diagnostic (0x00)
	Detection Timer Multiplier: 3 (900 ms Detection time), BFD Length: 24
	My Discriminator: 0x7429abf9, Your Discriminator: 0xd43a40c1
	  Desired min Tx Interval:     300 ms
	  Required min Rx Interval:    300 ms
	  Required min Echo Interval:  300 ms` },
  multihopUp2: { hex: '20c0031889860b19457f745100061a8000061a8000061a80', port: 4784, text: `BFDv1, length: 24
	Multihop, State Up, Flags: [none], Diagnostic: No Diagnostic (0x00)
	Detection Timer Multiplier: 3 (1200 ms Detection time), BFD Length: 24
	My Discriminator: 0x89860b19, Your Discriminator: 0x457f7451
	  Desired min Tx Interval:     400 ms
	  Required min Rx Interval:    400 ms
	  Required min Echo Interval:  400 ms` },
  lagDownPoll: { hex: '206003180de6083700000000000f4240000493e0000493e0', port: 6784, text: `BFDv1, length: 24
	Lag, State Down, Flags: [Poll], Diagnostic: No Diagnostic (0x00)
	Detection Timer Multiplier: 3 (3000 ms Detection time), BFD Length: 24
	My Discriminator: 0x0de60837, Your Discriminator: 0x00000000
	  Desired min Tx Interval:    1000 ms
	  Required min Rx Interval:    300 ms
	  Required min Echo Interval:  300 ms` },
  simplePassword: { hex: '204405210000000100000000000f4240000f424000000000010902736563726574', port: 3784, text: `BFDv1, length: 33
	Control, State Down, Flags: [Authentication Present], Diagnostic: No Diagnostic (0x00)
	Detection Timer Multiplier: 5 (5000 ms Detection time), BFD Length: 33
	My Discriminator: 0x00000001, Your Discriminator: 0x00000000
	  Desired min Tx Interval:    1000 ms
	  Required min Rx Interval:   1000 ms
	  Required min Echo Interval:    0 ms
	Authentication: Simple Password (1), length: 9
	  Auth Key ID: 2, Password: secret` },
  keyedMd5: { hex: '204405300000000100000000000f4240000f424000000000021802000000000501020304050607080910111213141516', port: 3784, text: `BFDv1, length: 48
	Control, State Down, Flags: [Authentication Present], Diagnostic: No Diagnostic (0x00)
	Detection Timer Multiplier: 5 (5000 ms Detection time), BFD Length: 48
	My Discriminator: 0x00000001, Your Discriminator: 0x00000000
	  Desired min Tx Interval:    1000 ms
	  Required min Rx Interval:   1000 ms
	  Required min Echo Interval:    0 ms
	Authentication: Keyed MD5 (2), length: 24
	  Auth Key ID: 2, Sequence Number: 0x00000005
	  Digest: 01020304050607080910111213141516` },
  keyedSha1: { hex: '204405340000000100000000000f4240000f424000000000051c020000000005010203040506070809101112131415161718191a', port: 3784, text: `BFDv1, length: 52
	Control, State Down, Flags: [Authentication Present], Diagnostic: No Diagnostic (0x00)
	Detection Timer Multiplier: 5 (5000 ms Detection time), BFD Length: 52
	My Discriminator: 0x00000001, Your Discriminator: 0x00000000
	  Desired min Tx Interval:    1000 ms
	  Required min Rx Interval:   1000 ms
	  Required min Echo Interval:    0 ms
	Authentication: Meticulous Keyed SHA1 (5), length: 28
	  Auth Key ID: 2, Sequence Number: 0x00000005
	  Hash: 010203040506070809101112131415161718191a` },
} as const;

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

function hexOf(bytes: readonly number[]): string {
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function packet(over: Partial<BfdPacket>): BfdPacket {
  return {
    type: 'bfd', version: 1, diagnostic: 'none', state: 'up', poll: false, final: false, controlPlaneIndependent: false, authPresent: false,
    demand: false, multipoint: false, detectMultiplier: 3, myDiscriminator: 0, yourDiscriminator: 0, desiredMinTxIntervalUs: 0,
    requiredMinRxIntervalUs: 0, requiredMinEchoRxIntervalUs: 0, ...over,
  };
}

describe('BFD against a real capture', () => {
  it('writes an Up control packet byte for byte', () => {
    const written = bfdControlBytes(packet({
      state: 'up', myDiscriminator: 0x7429abf9, yourDiscriminator: 0xd43a40c1, desiredMinTxIntervalUs: 300000, requiredMinRxIntervalUs: 300000, requiredMinEchoRxIntervalUs: 300000,
    }));
    expect(hexOf(written)).toBe(REAL.multihopUp.hex);
  });

  it('writes a Down control packet with the Poll bit byte for byte', () => {
    const written = bfdControlBytes(packet({
      state: 'down', poll: true, myDiscriminator: 0x0de60837, yourDiscriminator: 0, desiredMinTxIntervalUs: 1000000, requiredMinRxIntervalUs: 300000, requiredMinEchoRxIntervalUs: 300000,
    }));
    expect(hexOf(written)).toBe(REAL.lagDownPoll.hex);
  });

  for (const name of Object.keys(REAL) as Array<keyof typeof REAL>) {
    it(`prints the ${name} as the real tool did`, () => {
      const bytes = bytesOf(REAL[name].hex);
      expect(bfdText(bytes, bytes.length, REAL[name].port, 1)).toBe(REAL[name].text);
    });
  }
});
