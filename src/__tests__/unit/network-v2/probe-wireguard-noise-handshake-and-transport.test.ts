/**
 * WireGuard protocol (wireguard-linux-compat, files noise.c, cookie.c, messages.h, send.c, receive.c): Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s
 * handshake, mac1, keypair derivation, ChaCha20-Poly1305 transport with a 64-bit counter nonce, replay window, cryptokey routing.
 *
 * Two WireGuardDevice engines are joined by an in-memory datagram pipe, so what is asserted is what the other side can decrypt.
 * Measured on the base: the engine did not exist, all cases fall; the witness (two devices with the same pre-shared key
 * exchange a packet) is what proves the pipe and the keys, and it is the only case that cannot tell a broken engine from a
 * missing one - the refusals below it (wrong key, tampered bytes, replay, source outside allowed-ips) are bounded by it.
 * The plaintext of a data message is the simulator's packet codec (src/network/ipsec/packetCodec.ts), not RFC 791 bytes.
 */
import { describe, it, expect } from 'vitest';
import { IPAddress, createIPv4Packet, type IPv4Packet } from '@/network/core/types';
import { WireGuardDevice, parseAllowedIp, type WireGuardEndpoint } from '@/network/wireguard/WireGuardDevice';
import { generatePrivateKey, publicKeyOf } from '@/network/wireguard/WireGuardNoise';

interface Side { device: WireGuardDevice; received: IPv4Packet[]; wire: Uint8Array[]; }

function pair(options: { pskB?: Uint8Array; pskA?: Uint8Array; allowedOnB?: string } = {}) {
  const clock = { now: 1_700_000_000_000, cut: false };
  const keyA = generatePrivateKey();
  const keyB = generatePrivateKey();
  const sides: Record<'a' | 'b', Side> = { a: null as never, b: null as never };
  const make = (name: 'a' | 'b', other: 'a' | 'b', ip: string): Side => {
    const side: Side = { device: null as never, received: [], wire: [] };
    side.device = new WireGuardDevice(name, {
      nowMs: () => clock.now,
      sendDatagram: (_destination: WireGuardEndpoint, _sourcePort: number, bytes: Uint8Array) => {
        side.wire.push(bytes);
        if (clock.cut) return true;
        return sides[other].device.receive({ ip, port: 51820 }, bytes);
      },
      deliver: (packet) => { side.received.push(packet); },
    });
    return side;
  };
  sides.a = make('a', 'b', '203.0.113.1');
  sides.b = make('b', 'a', '203.0.113.2');
  sides.a.device.listenPort = 51820;
  sides.b.device.listenPort = 51820;
  sides.a.device.setPrivateKey(keyA);
  sides.b.device.setPrivateKey(keyB);
  const peerOnA = sides.a.device.setPeer({
    publicKey: publicKeyOf(keyB), endpoint: { ip: '203.0.113.2', port: 51820 }, allowedIps: [parseAllowedIp('10.99.0.2/32')!], presharedKey: options.pskA,
  });
  sides.a.device.claimAllowedIps(peerOnA);
  const peerOnB = sides.b.device.setPeer({
    publicKey: publicKeyOf(keyA), allowedIps: [parseAllowedIp(options.allowedOnB ?? '10.99.0.1/32')!], presharedKey: options.pskB,
  });
  sides.b.device.claimAllowedIps(peerOnB);
  return { a: sides.a, b: sides.b, clock, keyA, keyB };
}

const packet = (from: string, to: string): IPv4Packet => createIPv4Packet(new IPAddress(from), new IPAddress(to), 1, 64, { type: 'icmp', icmpType: 'echo-request' }, 84);

describe('WireGuard engine', () => {
  it('witness: the first packet triggers the handshake and arrives decrypted', () => {
    const { a, b } = pair();
    expect(a.device.transmit(packet('10.99.0.1', '10.99.0.2'))).toBe(true);
    expect(b.received).toHaveLength(1);
    expect(b.received[0].sourceIP.toString()).toBe('10.99.0.1');
    expect(a.device.peers.values().next().value!.latestHandshakeMs).toBeGreaterThan(0);
  });

  it('puts a 148-byte initiation, a 92-byte response, a keepalive and then data messages on the wire', () => {
    const { a, b } = pair();
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    expect(a.wire.map((bytes) => `${bytes[0]}:${bytes.length}`).slice(0, 2)).toEqual(['1:148', '4:32']);
    expect(a.wire[2][0]).toBe(4);
    expect(b.wire.map((bytes) => `${bytes[0]}:${bytes.length}`)).toEqual(['2:92']);
  });

  it('data messages carry no readable inner packet', () => {
    const { a } = pair();
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    const data = a.wire[a.wire.length - 1];
    expect(new TextDecoder().decode(data)).not.toContain('10.99.0.2');
  });

  it('refuses a handshake when the pre-shared keys differ', () => {
    const { a, b } = pair({ pskA: new Uint8Array(32).fill(1), pskB: new Uint8Array(32).fill(2) });
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    expect(b.received).toHaveLength(0);
  });

  it('accepts the handshake when both sides hold the same pre-shared key', () => {
    const psk = new Uint8Array(32).fill(7);
    const { a, b } = pair({ pskA: psk, pskB: psk });
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    expect(b.received).toHaveLength(1);
  });

  it('drops a datagram whose bytes were tampered with', () => {
    const { a, b } = pair();
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    const data = Uint8Array.from(a.wire[a.wire.length - 1]);
    data[data.length - 1] ^= 1;
    expect(b.device.receive({ ip: '203.0.113.1', port: 51820 }, data)).toBe(false);
    expect(b.received).toHaveLength(1);
  });

  it('drops a replayed data message', () => {
    const { a, b } = pair();
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    const data = a.wire[a.wire.length - 1];
    expect(b.device.receive({ ip: '203.0.113.1', port: 51820 }, data)).toBe(false);
    expect(b.device.drops.get('replay')).toBe(1);
  });

  it('drops a packet whose source is outside the peer allowed-ips (cryptokey routing)', () => {
    const { a, b } = pair({ allowedOnB: '10.99.0.50/32' });
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    expect(b.received).toHaveLength(0);
    expect(b.device.drops.get('source-not-allowed')).toBe(1);
  });

  it('does not transmit towards an address no peer owns', () => {
    const { a } = pair();
    expect(a.device.transmit(packet('10.99.0.1', '10.99.0.77'))).toBe(false);
    expect(a.device.drops.get('no-peer-for-destination')).toBe(1);
  });

  it('refuses an initiation whose mac1 does not belong to the receiver', () => {
    const { a, b } = pair();
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    const initiation = Uint8Array.from(a.wire[0]);
    initiation[100] ^= 1;
    expect(b.device.receive({ ip: '203.0.113.1', port: 51820 }, initiation)).toBe(false);
  });

  it('follows the peer when it roams: the endpoint is the last authenticated source', () => {
    const { a, b, clock } = pair();
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    clock.cut = true;
    a.device.transmit(packet('10.99.0.1', '10.99.0.2'));
    clock.cut = false;
    b.device.receive({ ip: '198.51.100.9', port: 40000 }, a.wire[a.wire.length - 1]);
    expect(b.device.peers.values().next().value!.endpoint).toEqual({ ip: '198.51.100.9', port: 40000 });
  });
});
