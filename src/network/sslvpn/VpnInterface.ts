import type { IPAddress, IPv4Packet, IPv6Address, IPv6Packet } from '@/network/core/types';

export interface PppInterface {
  readonly name: string;
  configure(local: IPAddress, peer: IPAddress, mtu: number): void;
  onTransmit(handler: (packet: IPv4Packet) => boolean): void;
  receive(packet: IPv4Packet): void;
  remove(): void;
}

export interface TunInterface extends PppInterface {
  raise(mtu: number): void;
  configure6(address: IPv6Address, prefixLength: number): void;
  onTransmit6(handler: (packet: IPv6Packet) => void): void;
  receive6(packet: IPv6Packet): void;
}
