import { concatBytes } from '@/crypto/encoding';
import { NATIVE_ALGORITHMS, type NativeService, type NativeServicesOffer, type ServiceLevel, type ServiceOffer } from './NativeServiceOffer';

const MAGIC = 0xdeadbeef;
const HEADER_BYTES = 13;
const SERVICE_HEADER_BYTES = 8;
const FIELD_HEADER_BYTES = 4;
const PRODUCT_VERSION = 0x13000000;
const NO_ALGORITHM = 0;

enum FieldType { Bytes = 1, Byte = 2 }

export const SERVICE_NUMBER: Readonly<Record<NativeService, number>> = { encryption: 2, integrity: 3 };

export interface NativeServiceBlock {
  readonly service: number;
  readonly error: number;
  readonly fields: readonly Uint8Array[];
}

function fieldType(field: Uint8Array): FieldType {
  return field.length === 1 ? FieldType.Byte : FieldType.Bytes;
}

function encodeField(field: Uint8Array): Uint8Array {
  const header = new Uint8Array(FIELD_HEADER_BYTES);
  const view = new DataView(header.buffer);
  view.setUint16(0, field.length, false);
  view.setUint16(2, fieldType(field), false);
  return concatBytes([header, field]);
}

function encodeBlock(block: NativeServiceBlock): Uint8Array {
  const header = new Uint8Array(SERVICE_HEADER_BYTES);
  const view = new DataView(header.buffer);
  view.setUint16(0, block.service, false);
  view.setUint16(2, block.fields.length, false);
  view.setUint32(4, block.error, false);
  return concatBytes([header, ...block.fields.map(encodeField)]);
}

export function encodeNativeServices(blocks: readonly NativeServiceBlock[]): Uint8Array {
  const body = concatBytes(blocks.map(encodeBlock));
  const header = new Uint8Array(HEADER_BYTES);
  const view = new DataView(header.buffer);
  view.setUint32(0, MAGIC, false);
  view.setUint16(4, HEADER_BYTES + body.length, false);
  view.setUint32(6, PRODUCT_VERSION, false);
  view.setUint16(10, blocks.length, false);
  return concatBytes([header, body]);
}

export const isNativeServicesPacket = (payload: Uint8Array): boolean => decodeNativeServices(payload) !== null;

export function decodeNativeServices(payload: Uint8Array): NativeServiceBlock[] | null {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  if (payload.length < HEADER_BYTES || view.getUint32(0, false) !== MAGIC || view.getUint16(4, false) !== payload.length) return null;
  const blocks: NativeServiceBlock[] = [];
  let at = HEADER_BYTES;
  for (let left = view.getUint16(10, false); left > 0; left--) {
    if (at + SERVICE_HEADER_BYTES > payload.length) return null;
    const service = view.getUint16(at, false);
    const count = view.getUint16(at + 2, false);
    const error = view.getUint32(at + 4, false);
    at += SERVICE_HEADER_BYTES;
    const fields: Uint8Array[] = [];
    for (let field = 0; field < count; field++) {
      if (at + FIELD_HEADER_BYTES > payload.length) return null;
      const length = view.getUint16(at, false);
      at += FIELD_HEADER_BYTES;
      if (at + length > payload.length) return null;
      fields.push(payload.slice(at, at + length));
      at += length;
    }
    blocks.push({ service, error, fields });
  }
  return blocks;
}

function offeredIdentifiers({ level, algorithms }: ServiceOffer): Uint8Array {
  const ids = algorithms.map(({ id }) => id);
  const ordered: Readonly<Record<ServiceLevel, readonly number[]>> = {
    REJECTED: [NO_ALGORITHM], ACCEPTED: [NO_ALGORITHM, ...ids], REQUESTED: [...ids, NO_ALGORITHM], REQUIRED: ids,
  };
  return Uint8Array.from(ordered[level]);
}

function levelOf(ids: readonly number[]): ServiceLevel {
  if (ids.length === 1 && ids[0] === NO_ALGORITHM) return 'REJECTED';
  if (ids[0] === NO_ALGORITHM) return 'ACCEPTED';
  return ids.includes(NO_ALGORITHM) ? 'REQUESTED' : 'REQUIRED';
}

export function encodeOffer(offer: NativeServicesOffer): Uint8Array {
  return encodeNativeServices((['encryption', 'integrity'] as const).map((service) => ({
    service: SERVICE_NUMBER[service], error: 0, fields: [Uint8Array.of(PRODUCT_VERSION >>> 24, 0, 0, 0), offeredIdentifiers(offer[service])],
  })));
}

export function decodeOffer(blocks: readonly NativeServiceBlock[], service: NativeService): ServiceOffer | null {
  const ids = [...blocks.find((block) => block.service === SERVICE_NUMBER[service])?.fields[1] ?? []];
  if (ids.length === 0) return null;
  const algorithms = ids.flatMap((id) => NATIVE_ALGORITHMS[service].filter((algorithm) => algorithm.id === id));
  return { level: levelOf(ids), algorithms };
}

export const chosenAlgorithm = (name: number | undefined, service: NativeService): string | null =>
  NATIVE_ALGORITHMS[service].find(({ id }) => id === name)?.name ?? null;
