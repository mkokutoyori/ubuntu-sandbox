import { IPAddress, IPv6Address, MACAddress, SubnetMask, type IPv4Packet, type IPv6Packet } from '../core/types';
import { utf8ToBytes, bytesToUtf8, bytesToHex, hexToBytes } from '@/crypto';

export type IpPacket = IPv4Packet | IPv6Packet;

interface TaggedClass {
  readonly __c: 'IP' | 'IP6' | 'MAC' | 'MASK' | 'U8';
  readonly v: string;
}

/** Serialize a packet to UTF-8 JSON bytes. */
export function encodePacket(pkt: IpPacket): Uint8Array {
  return utf8ToBytes(JSON.stringify(pkt, replacer));
}

/** Reconstruct a packet from bytes produced by {@link encodePacket}. */
export function decodePacket(bytes: Uint8Array): IPv4Packet {
  return JSON.parse(bytesToUtf8(bytes), reviver) as IPv4Packet;
}

export const decodeIpPacket = (bytes: Uint8Array): IpPacket => JSON.parse(bytesToUtf8(bytes), reviver) as IpPacket;

function replacer(this: Record<string, unknown>, key: string, value: unknown): unknown {
  const orig = this[key];
  if (orig instanceof IPAddress) return { __c: 'IP', v: orig.toString() } satisfies TaggedClass;
  if (orig instanceof IPv6Address) return { __c: 'IP6', v: orig.toString() } satisfies TaggedClass;
  if (orig instanceof MACAddress) return { __c: 'MAC', v: orig.toString() } satisfies TaggedClass;
  if (orig instanceof SubnetMask) return { __c: 'MASK', v: orig.toString() } satisfies TaggedClass;
  if (orig instanceof Uint8Array) return { __c: 'U8', v: bytesToHex(orig) } satisfies TaggedClass;
  return value;
}

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === 'object' && '__c' in value) {
    const t = value as TaggedClass;
    if (t.__c === 'IP') return new IPAddress(t.v);
    if (t.__c === 'IP6') return new IPv6Address(t.v);
    if (t.__c === 'MAC') return new MACAddress(t.v);
    if (t.__c === 'MASK') return new SubnetMask(t.v);
    if (t.__c === 'U8') return hexToBytes(t.v);
  }
  return value;
}
