export const PPP_PROTOCOL = { ipv4: 0x0021, ipv6: 0x0057, ipcp: 0x8021, lcp: 0xc021 } as const;

export const PPP_CODE = {
  configureRequest: 1, configureAck: 2, configureNak: 3, configureReject: 4,
  terminateRequest: 5, terminateAck: 6, codeReject: 7, protocolReject: 8, echoRequest: 9, echoReply: 10, discardRequest: 11,
} as const;

export const LCP_OPTION = { mru: 1, asyncMap: 2, authentication: 3, magicNumber: 5 } as const;
export const IPCP_OPTION = { compression: 2, address: 3, primaryDns: 129, secondaryDns: 131 } as const;

const CONTROL_HEADER_BYTES = 4;
const OPTION_HEADER_BYTES = 2;

export interface PppOption {
  readonly type: number;
  readonly value: Uint8Array;
}

export interface PppControlPacket {
  readonly code: number;
  readonly id: number;
  readonly data: Uint8Array;
}

export interface PppFrame {
  readonly protocol: number;
  readonly information: Uint8Array;
}

export function uint16Bytes(value: number): Uint8Array {
  return Uint8Array.of((value >>> 8) & 0xff, value & 0xff);
}

export function uint32Bytes(value: number): Uint8Array {
  return Uint8Array.of((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
}

export function joinBytes(...parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) { joined.set(part, at); at += part.length; }
  return joined;
}

export function encodePppFrame(frame: PppFrame): Uint8Array {
  return joinBytes(uint16Bytes(frame.protocol), frame.information);
}

export function decodePppFrame(bytes: Uint8Array): PppFrame | null {
  if (bytes.length < 2) return null;
  return { protocol: (bytes[0] << 8) | bytes[1], information: bytes.subarray(2) };
}

export function encodeControlPacket(packet: PppControlPacket): Uint8Array {
  return joinBytes(Uint8Array.of(packet.code, packet.id), uint16Bytes(CONTROL_HEADER_BYTES + packet.data.length), packet.data);
}

export function decodeControlPacket(bytes: Uint8Array): PppControlPacket | null {
  if (bytes.length < CONTROL_HEADER_BYTES) return null;
  const length = (bytes[2] << 8) | bytes[3];
  if (length < CONTROL_HEADER_BYTES || length > bytes.length) return null;
  return { code: bytes[0], id: bytes[1], data: bytes.subarray(CONTROL_HEADER_BYTES, length) };
}

export function encodeOptions(options: readonly PppOption[]): Uint8Array {
  return joinBytes(...options.flatMap(({ type, value }) => [Uint8Array.of(type, OPTION_HEADER_BYTES + value.length), value]));
}

export function decodeOptions(data: Uint8Array): readonly PppOption[] | null {
  const options: PppOption[] = [];
  for (let at = 0; at < data.length;) {
    const length = data[at + 1];
    if (length === undefined || length < OPTION_HEADER_BYTES || at + length > data.length) return null;
    options.push({ type: data[at], value: data.subarray(at + OPTION_HEADER_BYTES, at + length) });
    at += length;
  }
  return options;
}
