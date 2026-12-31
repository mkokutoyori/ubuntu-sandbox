import { ipv4ToBytes, u16, u32 } from '@/network/core/WireBytes';

export type NselField =
  | 'connection' | 'sourceAddress' | 'destinationAddress' | 'protocol' | 'sourcePort' | 'destinationPort' | 'icmpType' | 'icmpCode' | 'ingressInterface' | 'egressInterface'
  | 'mappedSource' | 'mappedDestination' | 'mappedSourcePort' | 'mappedDestinationPort' | 'event' | 'extendedEvent' | 'eventTime' | 'creationTime'
  | 'forwardBytes' | 'reverseBytes' | 'ingressAcl' | 'egressAcl' | 'username';

export type NselRecord = Readonly<Record<NselField, number | string | readonly number[]>>;

const FIELDS: Readonly<Record<NselField, { readonly type: number; readonly length: number }>> = Object.freeze({
  connection: { type: 148, length: 4 }, sourceAddress: { type: 8, length: 4 }, destinationAddress: { type: 12, length: 4 }, protocol: { type: 4, length: 1 },
  sourcePort: { type: 7, length: 2 }, destinationPort: { type: 11, length: 2 }, icmpType: { type: 176, length: 1 }, icmpCode: { type: 177, length: 1 },
  ingressInterface: { type: 10, length: 2 }, egressInterface: { type: 14, length: 2 },
  mappedSource: { type: 225, length: 4 }, mappedDestination: { type: 226, length: 4 }, mappedSourcePort: { type: 227, length: 2 }, mappedDestinationPort: { type: 228, length: 2 },
  event: { type: 233, length: 1 }, extendedEvent: { type: 33002, length: 2 }, eventTime: { type: 323, length: 8 }, creationTime: { type: 152, length: 8 },
  forwardBytes: { type: 231, length: 4 }, reverseBytes: { type: 232, length: 4 }, ingressAcl: { type: 33000, length: 12 }, egressAcl: { type: 33001, length: 12 }, username: { type: 40000, length: 20 },
});

const ENDS: readonly NselField[] = ['sourceAddress', 'sourcePort', 'ingressInterface', 'destinationAddress', 'destinationPort', 'egressInterface', 'protocol', 'icmpType', 'icmpCode'];
const MAPPED: readonly NselField[] = ['mappedSource', 'mappedDestination', 'mappedSourcePort', 'mappedDestinationPort'];
const EVENT: readonly NselField[] = ['event', 'extendedEvent', 'eventTime'];
const ADMISSION: readonly NselField[] = ['ingressAcl', 'egressAcl', 'username'];
const TEARDOWN: readonly NselField[] = ['connection', ...ENDS, ...MAPPED, ...EVENT, 'forwardBytes', 'reverseBytes', 'creationTime'];

export interface NselTemplate { readonly id: number; readonly fields: readonly NselField[] }

export const NSEL_TEMPLATES = Object.freeze({
  created: { id: 256, fields: ['connection', ...ENDS, ...MAPPED, ...EVENT, 'creationTime', ...ADMISSION] },
  denied: { id: 257, fields: [...ENDS, ...MAPPED, ...EVENT, 'ingressAcl', 'egressAcl'] },
  torn: { id: 258, fields: TEARDOWN },
  tornBeforeCreation: { id: 259, fields: [...TEARDOWN, ...ADMISSION] },
} as const satisfies Readonly<Record<string, NselTemplate>>);

export const templateDefinition = ({ id, fields }: NselTemplate) => ({ templateId: id, fields: fields.map((name) => ({ type: FIELDS[name].type, length: FIELDS[name].length })) });

function encoded(value: number | string | readonly number[], length: number, name: NselField): number[] {
  if (typeof value === 'string') {
    if (name !== 'username') return ipv4ToBytes(value);
    const text = [...value].slice(0, length).map((character) => character.charCodeAt(0) & 0xff);
    return [...text, ...new Array<number>(length - text.length).fill(0)];
  }
  if (typeof value !== 'number') return value.flatMap((part) => u32(part >>> 0));
  if (length === 8) return [...u32(Math.floor(value / 2 ** 32)), ...u32(value % 2 ** 32 >>> 0)];
  return length === 4 ? u32(value >>> 0) : length === 2 ? u16(value & 0xffff) : [value & 0xff];
}

export const encodeRecord = ({ fields }: NselTemplate, record: NselRecord): number[] => fields.flatMap((name) => encoded(record[name], FIELDS[name].length, name));
