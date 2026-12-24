/**
 * ESP against tests/02-sunrise-sunset-esp.pcap and tests/esp0.out of the tcpdump 4.99.4 source tree (eight ESP datagrams between 192.1.2.23 and
 * 192.1.2.45, no key given to the tool, so the header only is printed). The captured bytes and the real text are the authority for print-esp.c;
 * the datagrams are extracted by scripts/tcpdump/extract_ipv4_vectors.py. The encoder (ipsec/EspWire.ts) is checked against the same header
 * and against the engine's own sealing: a sealed packet carries its initialisation vector, ciphertext and ICV, which the printer reads as the
 * sequence and SPI the engine chose.
 *
 * Before the change the printer and the encoder did not exist: every case below falls (the modules are absent). The witness is the capture itself:
 * each real datagram is 116 bytes of ESP, which the declared length of the printed line repeats.
 */
import { describe, expect, it } from 'vitest';
import vectors from '../../support/oracle/tcpdump-esp-vectors-4.99.4.json';
import { espPacketBytes } from '@/network/ipsec/EspWire';
import { sealAndSignEsp } from '@/network/ipsec/IPSecEngine';
import type { SACryptoKeys } from '@/network/ipsec/IPSecTypes';
import { IPAddress, createIPv4Packet, IP_PROTO_ICMP, type ESPPacket } from '@/network/core/types';
import { espText } from '@/network/devices/linux/network/tcpdump/TcpdumpEsp';

interface Vector { hex: string; length: number; text: string }

function bytesOf(hex: string): number[] {
  return (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
}

const real = vectors as Vector[];
const stripped = (text: string): string => text.replace(/^IP \S+ > \S+: /, '');

function keys(): SACryptoKeys {
  return {
    espEncAlgorithm: 'aes-cbc-256', espEncKey: 'ab'.repeat(32), espEncKeyLength: 256,
    espAuthAlgorithm: 'hmac-sha-256', espAuthKey: 'cd'.repeat(32), espAuthKeyLength: 256,
    ahAuthAlgorithm: 'none', ahAuthKey: '', ahAuthKeyLength: 0,
  };
}

describe('ESP against a real capture', () => {
  it('witness: the capture holds eight datagrams of 116 bytes', () => {
    expect(real).toHaveLength(8);
    expect(real.every((vector) => vector.length === 116 && vector.hex.length === 232)).toBe(true);
  });

  it('prints the eight datagrams like tcpdump without a key', () => {
    real.forEach((vector, index) => expect(espText(bytesOf(vector.hex), vector.length), `datagram ${index + 1}`).toBe(stripped(vector.text)));
  });

  it('marks a datagram cut inside its header', () => {
    expect(espText(bytesOf(real[0].hex).slice(0, 8), 116)).toBe(' [|esp]');
  });

  it('writes the header, the ciphertext and the ICV of a sealed packet', () => {
    const esp: ESPPacket = {
      type: 'esp', spi: 0x12345678, sequenceNumber: 1,
      innerPacket: createIPv4Packet(new IPAddress('10.1.1.1'), new IPAddress('10.2.2.2'), IP_PROTO_ICMP, 64, { type: 'icmp', icmpType: 8, data: 'x' }, 84),
    };
    sealAndSignEsp(keys(), esp);
    const bytes = espPacketBytes(esp, () => []);
    expect(bytes.slice(0, 8)).toEqual(bytesOf('1234567800000001'));
    expect(bytes).toHaveLength(8 + esp.ciphertext!.length / 2 + esp.icv!.length / 2);
    expect(espText(bytes, bytes.length)).toBe(`ESP(spi=0x12345678,seq=0x1), length ${bytes.length}`);
  });

  it('writes a clear inner packet with its padding trailer when no cipher is negotiated', () => {
    const esp: ESPPacket = {
      type: 'esp', spi: 7, sequenceNumber: 2,
      innerPacket: createIPv4Packet(new IPAddress('10.1.1.1'), new IPAddress('10.2.2.2'), IP_PROTO_ICMP, 64, { type: 'icmp', icmpType: 8, data: 'x' }, 84),
    };
    const bytes = espPacketBytes(esp, () => [1, 2, 3, 4, 5]);
    expect(bytes.slice(8)).toEqual([1, 2, 3, 4, 5, 1, 1, 4]);
  });
});
