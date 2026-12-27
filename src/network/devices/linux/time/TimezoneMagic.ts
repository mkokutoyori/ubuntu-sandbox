import { fileTextToBytes } from '@/crypto/encoding';

const COUNTS: ReadonlyArray<readonly [offset: number, singular: string]> = [
  [20, 'gmt time flag'], [24, 'std time flag'], [28, 'leap second'], [32, 'transition time'], [36, 'local time type'], [40, 'abbreviation char'],
];
const SLIM_SECOND_HEADER = 51;

export function describeTimezoneData(content: string): string | null {
  if (!content.startsWith('TZif')) return null;
  const bytes = fileTextToBytes(content);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const isSlim = String.fromCharCode(...bytes.subarray(SLIM_SECOND_HEADER, SLIM_SECOND_HEADER + 4)) === 'TZif';
  const start = isSlim ? SLIM_SECOND_HEADER : 0;
  if (view.byteLength < start + 44) return `timezone data (${isSlim ? 'slim' : 'fat'})`;
  const version = view.getUint8(start + 4);
  const counts = COUNTS.map(([offset, singular]) => {
    const count = view.getInt32(start + offset);
    return `${count === 0 ? 'no' : count} ${singular}${count === 1 ? '' : 's'}`;
  });
  return `timezone data (${isSlim ? 'slim' : 'fat'}), ${version === 0 ? 'old version' : `version ${String.fromCharCode(version)}`}, ${counts.join(', ')}`;
}
