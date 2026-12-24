import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines, nullPaddedText } from './TcpdumpHex';

const MINIMUM_HEADER_BYTES = 45;
const STRUCTURE_BYTES = 64;
const NAME_BYTES = 16;
const FAMILY_INET = 2;
const FAMILIES_INET6: readonly number[] = [24, 28, 30];
const NO_SUBRULE = 0xffffffff;

const REASONS: readonly (readonly [number, string])[] = [
  [0, '0(match)'], [1, '1(bad-offset)'], [2, '2(fragment)'], [4, '3(short)'], [4, '4(normalize)'], [5, '5(memory)'], [6, '6(bad-timestamp)'],
  [7, '7(congestion)'], [8, '8(ip-option)'], [9, '9(proto-cksum)'], [10, '10(state-mismatch)'], [11, '11(state-insert)'], [12, '12(state-limit)'],
  [13, '13(src-limit)'], [14, '14(synproxy)'],
];
const ACTIONS: readonly (readonly [number, string])[] = [
  [0, 'pass'], [1, 'block'], [2, 'scrub'], [4, 'nat'], [5, 'nonat'], [6, 'binat'], [7, 'nobinat'], [8, 'rdr'], [9, 'nordr'], [10, 'synproxy-drop'],
];
const DIRECTIONS: readonly (readonly [number, string])[] = [[0, 'in/out'], [1, 'in'], [2, 'out']];

export interface PflogMeta {
  readonly status: 'ok' | 'cut' | 'invalid';
  readonly headerBytes: number;
  readonly family: number;
  readonly text: string;
}

function lookup(table: readonly (readonly [number, string])[], value: number): string {
  return table.find(([key]) => key === value)?.[1] ?? `unkn(${value})`;
}

function word(data: Uint8Array, at: number): number {
  return ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0;
}

function describe(data: Uint8Array): string {
  const rule = word(data, 36);
  const subrule = word(data, 40);
  const ruleset = nullPaddedText(Array.from(data.subarray(20, 20 + NAME_BYTES)));
  const location = subrule === NO_SUBRULE ? `rule ${rule}/` : `rule ${rule}.${ruleset}.${subrule}/`;
  const interfaceName = nullPaddedText(Array.from(data.subarray(4, 4 + NAME_BYTES)));
  return `${location}${lookup(REASONS, data[3])}: ${lookup(ACTIONS, data[2])} ${lookup(DIRECTIONS, data[60])} on ${interfaceName}: `;
}

export function pflogParse(data: Uint8Array): PflogMeta {
  if (data.length < 1) return { status: 'cut', headerBytes: 0, family: 0, text: '' };
  if (data[0] < MINIMUM_HEADER_BYTES) return { status: 'invalid', headerBytes: data[0], family: 0, text: '' };
  const headerBytes = Math.ceil(data[0] / 4) * 4;
  if (data.length < headerBytes || data.length < STRUCTURE_BYTES) return { status: 'cut', headerBytes, family: 0, text: '' };
  return { status: 'ok', headerBytes, family: data[1], text: describe(data) };
}

export function pflogEtherType(meta: PflogMeta): number {
  return meta.family === FAMILY_INET ? 0x0800 : FAMILIES_INET6.includes(meta.family) ? 0x86dd : 0;
}

export function pflogPrefix(meta: PflogMeta, opt: TcpdumpOptions): string {
  return opt.linkLevel && meta.status === 'ok' ? meta.text : '';
}

export function pflogUnknownLine(meta: PflogMeta, opt: TcpdumpOptions, payload: readonly number[]): string {
  if (meta.status === 'invalid') return '[pflog: invalid header length!]';
  if (meta.status === 'cut') return ' [|pflog]';
  const suppressed = opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed ? meta.text : `${meta.text}${hexAndAsciiLines(Array.from(payload), '\n\t')}`;
}
