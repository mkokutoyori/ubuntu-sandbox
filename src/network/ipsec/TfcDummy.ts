import { createIPv4Packet, IPAddress, type IPv4Packet } from '../core/types';

const NO_NEXT_HEADER = 59;
const IPV4_HEADER_BYTES = 20;
const UNSPECIFIED = '0.0.0.0';

export function dummyPacket(size: number): IPv4Packet {
  const nowhere = new IPAddress(UNSPECIFIED);
  return createIPv4Packet(nowhere, nowhere, NO_NEXT_HEADER, 0, { type: 'tfc-dummy' }, Math.max(0, size - IPV4_HEADER_BYTES));
}

export const isDummyPacket = (packet: IPv4Packet): boolean => packet.protocol === NO_NEXT_HEADER && packet.sourceIP.toString() === UNSPECIFIED;
