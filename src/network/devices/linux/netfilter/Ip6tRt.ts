import { IPv6Address } from '@/network/core/types';

const RT_HOPS = 16;
const UINT32_MAX = 0xFFFFFFFF;

function uint32(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value <= UINT32_MAX ? value : null;
}

function segmentsLeft(text: string): readonly [number, number] | null {
  const [low, high = low] = text.split(':');
  const min = uint32(low);
  const max = uint32(high);
  return min === null || max === null ? null : [min, max];
}

function addresses(text: string): readonly IPv6Address[] | string {
  const parts = text.split(',');
  if (parts.length > RT_HOPS) return 'too many addresses specified';
  const parsed: IPv6Address[] = [];
  for (const part of parts) {
    const address = IPv6Address.tryParse(part);
    if (address === null) return `bad address: ${part}`;
    parsed.push(address);
  }
  return parsed;
}

export function rtProblem(options: ReadonlyMap<string, string>, negated: ReadonlySet<string>): string | null {
  for (const option of ['--rt-type', '--rt-len']) {
    const text = options.get(option);
    if (text !== undefined && uint32(text) === null) return `rt: bad value for option "${option}", or out of range (0-${UINT32_MAX}).\n`;
  }
  const segments = options.get('--rt-segsleft');
  if (segments !== undefined && segmentsLeft(segments) === null) {
    return `rt: bad value for option "--rt-segsleft", or out of range (0-${UINT32_MAX}).\n`;
  }
  const typeZero = options.get('--rt-type') !== undefined && uint32(options.get('--rt-type') ?? '') === 0 && !negated.has('--rt-type');
  if (options.has('--rt-0-res') && !typeZero) return "`--rt-type 0' required before `--rt-0-res'";
  const listed = options.get('--rt-0-addrs');
  if (listed !== undefined) {
    if (!typeZero) return "`--rt-type 0' required before `--rt-0-addrs'";
    const parsed = addresses(listed);
    if (typeof parsed === 'string') return parsed;
  }
  if (options.has('--rt-0-not-strict') && listed === undefined) return "`--rt-0-addr ...' required before `--rt-0-not-strict'";
  return null;
}

export function rtListing(options: ReadonlyMap<string, string>, inverts: (option: string) => boolean): string {
  const bang = (option: string): string => (inverts(option) ? '!' : '');
  let text = 'rt';
  const type = options.get('--rt-type');
  if (type !== undefined) text += ` type:${bang('--rt-type')}${Number(type)}`;
  const segments = segmentsLeft(options.get('--rt-segsleft') ?? '0:4294967295') ?? [0, UINT32_MAX];
  if (segments[0] !== 0 || segments[1] !== UINT32_MAX || inverts('--rt-segsleft')) {
    text += segments[0] === segments[1]
      ? ` segsleft:${bang('--rt-segsleft')}${segments[0]}`
      : ` segslefts:${bang("--rt-segsleft")}${segments[0]}:${segments[1]}`;
  }
  const length = options.get('--rt-len');
  if (length !== undefined) text += ` length:${bang('--rt-len')}${Number(length)}`;
  if (options.has('--rt-0-res')) text += ' reserved';
  const listed = options.get('--rt-0-addrs');
  if (listed !== undefined) {
    const parsed = addresses(listed);
    text += ' 0-addrs';
    if (typeof parsed !== 'string') text += ` ${parsed.map((address) => address.toString()).join(',')}`;
  }
  if (options.has('--rt-0-not-strict')) text += ' 0-not-strict';
  return text;
}
