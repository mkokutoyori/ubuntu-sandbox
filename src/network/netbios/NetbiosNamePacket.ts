import { concatBytes } from '@/crypto/encoding';
import { IPAddress, MACAddress } from '@/network/core/types';

const NAME_LENGTH = 15;
const ENCODED_LENGTH = 32;
const HEADER_LENGTH = 12;
const TYPE_NB = 0x20;
const TYPE_NBSTAT = 0x21;
const CLASS_IN = 1;
const FLAG_RESPONSE = 0x8000;
const FLAG_AUTHORITATIVE = 0x0400;
const FLAG_RECURSION_DESIRED = 0x0100;
const FLAG_BROADCAST = 0x0010;
const NAME_IS_GROUP = 0x8000;
const NAME_IS_ACTIVE = 0x0400;
const STATUS_ENTRY_LENGTH = 18;
const STATISTICS_LENGTH = 46;
const NAME_TTL_SECONDS = 300000;

export interface NetbiosName {
  readonly name: string;
  readonly suffix: number;
  readonly group: boolean;
}

export type NetbiosPacket =
  | { readonly kind: 'name-query'; readonly id: number; readonly name: string; readonly suffix: number }
  | { readonly kind: 'name-answer'; readonly id: number; readonly name: string; readonly suffix: number; readonly address: IPAddress }
  | { readonly kind: 'status-query'; readonly id: number }
  | { readonly kind: 'status-answer'; readonly id: number; readonly names: readonly NetbiosName[]; readonly mac: MACAddress };

export function netbiosNameOf(text: string): string {
  return text.toUpperCase().slice(0, NAME_LENGTH);
}

const u16 = (value: number): Uint8Array => Uint8Array.of(value >> 8, value & 0xff);

function nameBytes(name: string, suffix: number, filler: string): Uint8Array {
  const text = name === '*' ? '*' : netbiosNameOf(name);
  return Uint8Array.from([...text.padEnd(NAME_LENGTH, filler)].map((char) => char.charCodeAt(0) & 0xff).concat(suffix));
}

function encodedName(name: string, suffix: number): Uint8Array {
  const halves = [...nameBytes(name, suffix, name === '*' ? '\0' : ' ')].flatMap((byte) => [0x41 + (byte >> 4), 0x41 + (byte & 0x0f)]);
  return Uint8Array.from([ENCODED_LENGTH, ...halves, 0]);
}

function plainName(bytes: Uint8Array): { name: string; suffix: number } {
  return { name: String.fromCharCode(...bytes.slice(0, NAME_LENGTH)).replace(/[\0 ]+$/, ''), suffix: bytes[NAME_LENGTH] };
}

function header(id: number, flags: number, questions: number, answers: number): Uint8Array {
  return concatBytes([u16(id), u16(flags), u16(questions), u16(answers), u16(0), u16(0)]);
}

function answer(id: number, name: Uint8Array, type: number, ttl: number, data: Uint8Array): Uint8Array {
  return concatBytes([
    header(id, FLAG_RESPONSE | FLAG_AUTHORITATIVE, 0, 1), name, u16(type), u16(CLASS_IN), u16(ttl >>> 16), u16(ttl & 0xffff), u16(data.length), data,
  ]);
}

export function encodeNetbiosPacket(packet: NetbiosPacket): Uint8Array {
  switch (packet.kind) {
    case 'name-query':
      return concatBytes([
        header(packet.id, FLAG_RECURSION_DESIRED | FLAG_BROADCAST, 1, 0), encodedName(packet.name, packet.suffix), u16(TYPE_NB), u16(CLASS_IN),
      ]);
    case 'status-query':
      return concatBytes([header(packet.id, 0, 1, 0), encodedName('*', 0), u16(TYPE_NBSTAT), u16(CLASS_IN)]);
    case 'name-answer':
      return answer(packet.id, encodedName(packet.name, packet.suffix), TYPE_NB, NAME_TTL_SECONDS,
        concatBytes([u16(0), Uint8Array.from(packet.address.getOctets())]));
    case 'status-answer':
      return answer(packet.id, encodedName('*', 0), TYPE_NBSTAT, 0, concatBytes([
        Uint8Array.of(packet.names.length),
        ...packet.names.map(({ name, suffix, group }) => concatBytes([nameBytes(name, suffix, ' '), u16(NAME_IS_ACTIVE | (group ? NAME_IS_GROUP : 0))])),
        Uint8Array.from(packet.mac.getOctets()), new Uint8Array(STATISTICS_LENGTH - packet.mac.getOctets().length),
      ]));
  }
}

function decodedStatus(id: number, data: Uint8Array): NetbiosPacket | null {
  const count = data[0];
  const names = 1 + count * STATUS_ENTRY_LENGTH;
  if (data.length < names + 6) return null;
  return {
    kind: 'status-answer', id,
    names: Array.from({ length: count }, (_, index) => {
      const entry = data.slice(1 + index * STATUS_ENTRY_LENGTH, 1 + (index + 1) * STATUS_ENTRY_LENGTH);
      return { ...plainName(entry), group: (entry[NAME_LENGTH + 1] & (NAME_IS_GROUP >> 8)) !== 0 };
    }),
    mac: new MACAddress([...data.slice(names, names + 6)].map((byte) => byte.toString(16).padStart(2, '0')).join(':')),
  };
}

export function decodeNetbiosPacket(bytes: Uint8Array): NetbiosPacket | null {
  const typeAt = HEADER_LENGTH + ENCODED_LENGTH + 2;
  if (bytes.length < typeAt + 4 || bytes[HEADER_LENGTH] !== ENCODED_LENGTH || bytes[typeAt - 1] !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const id = view.getUint16(0);
  const type = view.getUint16(typeAt);
  const letters = bytes.slice(HEADER_LENGTH + 1, typeAt - 1);
  const asked = plainName(Uint8Array.from({ length: ENCODED_LENGTH / 2 }, (_, index) =>
    ((letters[2 * index] - 0x41) << 4) | (letters[2 * index + 1] - 0x41)));
  if ((view.getUint16(2) & FLAG_RESPONSE) === 0) {
    if (type === TYPE_NBSTAT) return { kind: 'status-query', id };
    return type === TYPE_NB ? { kind: 'name-query', id, ...asked } : null;
  }
  const dataAt = typeAt + 10;
  if (bytes.length < dataAt) return null;
  const data = bytes.slice(dataAt, dataAt + view.getUint16(typeAt + 8));
  if (type === TYPE_NBSTAT) return data.length === 0 ? null : decodedStatus(id, data);
  return type === TYPE_NB && data.length >= 6
    ? { kind: 'name-answer', id, ...asked, address: new IPAddress([...data.slice(2, 6)].join('.')) } : null;
}
