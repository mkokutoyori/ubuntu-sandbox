import { IPv6Address } from '../core/types';
import { OSPFV3_UNSPECIFIED } from './Ospf3Wire';
import { graceTlvsOf } from './GraceLsa';
import type { LSA, LSAHeader, LSAType, OSPFPacket, OSPFPacketType, OSPFv3Prefix } from './types';

const OSPF_HEADER_BYTES = 16;
const LSA_HEADER_BYTES = 20;
const EXTERNAL_TYPE2_BIT = 0x04;
const EXTERNAL_FORWARDING_BIT = 0x02;
const EXTERNAL_TAG_BIT = 0x01;

class ByteReader {
  constructor(private readonly bytes: Uint8Array, private position = 0, private readonly end = bytes.length) {}

  get remaining(): number { return this.end - this.position; }

  number(width: number): number {
    if (this.remaining < width) throw new RangeError('truncated OSPFv3 packet');
    let value = 0;
    for (let index = 0; index < width; index++) value = value * 256 + this.bytes[this.position++];
    return value;
  }

  skip(width: number): void { this.number(width); }

  dotted(): string { return [1, 2, 3, 4].map(() => this.number(1)).join('.'); }

  ipv6(prefixLen = 128): string {
    const words = Math.ceil(prefixLen / 32) * 2;
    const hextets = Array.from({ length: 8 }, (_, index) => (index < words ? this.number(2) : 0));
    return new IPv6Address(hextets.map(hextet => hextet.toString(16)).join(':')).toString();
  }

  span(length: number): ByteReader {
    if (length < 0 || this.remaining < length) throw new RangeError('truncated OSPFv3 packet');
    const inner = new ByteReader(this.bytes, this.position, this.position + length);
    this.position += length;
    return inner;
  }

  whileAny<T>(read: () => T): T[] {
    const items: T[] = [];
    while (this.remaining > 0) items.push(read());
    return items;
  }
}

function prefixEntry(reader: ByteReader, metricFollows: boolean): OSPFv3Prefix {
  const prefixLen = reader.number(1);
  const prefixOptions = reader.number(1);
  const third = reader.number(2);
  return { prefixLen, prefixOptions, metric: metricFollows ? third : 0, prefix: reader.ipv6(prefixLen) };
}

function lsaHeader(reader: ByteReader): LSAHeader {
  return {
    lsAge: reader.number(2),
    lsType: reader.number(2) as LSAType,
    linkStateId: String(reader.number(4)),
    advertisingRouter: reader.dotted(),
    lsSequenceNumber: reader.number(4),
    checksum: reader.number(2),
    length: reader.number(2),
  } as LSAHeader;
}

function lsaBody(lsType: number, body: ByteReader): Record<string, unknown> {
  switch (lsType) {
    case 0x2001:
      return {
        flags: body.number(1), options: body.number(3),
        links: body.whileAny(() => {
          const type = body.number(1);
          body.skip(1);
          return {
            type, metric: body.number(2), interfaceId: body.number(4),
            neighborInterfaceId: body.number(4), neighborRouterId: body.dotted(),
          };
        }),
      };
    case 0x2002:
      body.skip(1);
      return { options: body.number(3), attachedRouters: body.whileAny(() => body.dotted()) };
    case 0x2003: {
      body.skip(1);
      const metric = body.number(3);
      return { ...prefixEntry(body, false), metric, options: 0 };
    }
    case 0x2004: {
      body.skip(1);
      const options = body.number(3);
      body.skip(1);
      return { options, metric: body.number(3), destinationRouterId: body.dotted() };
    }
    case 0x4005: case 0x2007: {
      const flags = body.number(1);
      const metric = body.number(3);
      return {
        ...prefixEntry(body, false), metric, options: 0,
        metricType: (flags & EXTERNAL_TYPE2_BIT) !== 0 ? 2 : 1,
        forwardingAddress: (flags & EXTERNAL_FORWARDING_BIT) !== 0 ? body.ipv6() : OSPFV3_UNSPECIFIED,
        externalRouteTag: (flags & EXTERNAL_TAG_BIT) !== 0 ? body.number(4) : 0,
      };
    }
    case 0x0008: {
      const head = { priority: body.number(1), options: body.number(3), linkLocalAddress: body.ipv6() };
      body.skip(4);
      return { ...head, prefixes: body.whileAny(() => prefixEntry(body, false)) };
    }
    case 0x000b: return { options: 0, ...graceTlvsOf(body) };
    case 0x2009: {
      const numPrefixes = body.number(2);
      return {
        options: 0, numPrefixes, referencedLSType: body.number(2), referencedLSId: String(body.number(4)),
        referencedAdvRouter: body.dotted(), prefixes: body.whileAny(() => prefixEntry(body, true)),
      };
    }
    default: return {};
  }
}

function lsa(reader: ByteReader): LSA {
  const header = lsaHeader(reader);
  return { ...header, ...lsaBody(header.lsType, reader.span(header.length - LSA_HEADER_BYTES)) } as unknown as LSA;
}

function packetBody(packetType: OSPFPacketType, body: ByteReader): Record<string, unknown> {
  switch (packetType) {
    case 1:
      return {
        interfaceId: body.number(4), priority: body.number(1), options: body.number(3),
        helloInterval: body.number(2), deadInterval: body.number(2),
        designatedRouter: body.dotted(), backupDesignatedRouter: body.dotted(), neighbors: body.whileAny(() => body.dotted()),
      };
    case 2: {
      body.skip(1);
      const options = body.number(3);
      const interfaceMTU = body.number(2);
      body.skip(1);
      return {
        options, interfaceMTU, flags: body.number(1), ddSequenceNumber: body.number(4),
        lsaHeaders: body.whileAny(() => lsaHeader(body)),
      };
    }
    case 3:
      return {
        requests: body.whileAny(() => {
          body.skip(2);
          return { lsType: body.number(2), linkStateId: String(body.number(4)), advertisingRouter: body.dotted() };
        }),
      };
    case 4: {
      const numLSAs = body.number(4);
      return { numLSAs, lsas: body.whileAny(() => lsa(body)) };
    }
    case 5: return { lsaHeaders: body.whileAny(() => lsaHeader(body)) };
  }
}

export function ospfv3PacketOf(bytes: Uint8Array): OSPFPacket | null {
  try {
    const reader = new ByteReader(bytes);
    const version = reader.number(1);
    const packetType = reader.number(1) as OSPFPacketType;
    const length = reader.number(2);
    const header = { type: 'ospf', version, packetType, routerId: reader.dotted(), areaId: reader.dotted() };
    reader.skip(2);
    const instanceId = reader.number(1);
    reader.skip(1);
    return { ...header, instanceId, ...packetBody(packetType, reader.span(length - OSPF_HEADER_BYTES)) } as unknown as OSPFPacket;
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
