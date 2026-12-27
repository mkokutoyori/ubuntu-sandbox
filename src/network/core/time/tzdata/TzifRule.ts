import { PosixZoneRule } from '../PosixZoneRule';
import type { ZoneRule } from '../ZoneRule';

const HEADER_LENGTH = 44;
const MAGIC = 'TZif';

interface LocalType {
  readonly offsetSeconds: number;
  readonly isSummer: boolean;
  readonly abbreviation: string;
}

interface Counts {
  readonly universal: number;
  readonly standard: number;
  readonly leaps: number;
  readonly times: number;
  readonly types: number;
  readonly characters: number;
}

function countsAt(view: DataView, at: number): Counts | null {
  if (at + HEADER_LENGTH > view.byteLength) return null;
  const magic = String.fromCharCode(...[0, 1, 2, 3].map((index) => view.getUint8(at + index)));
  if (magic !== MAGIC) return null;
  const [universal, standard, leaps, times, types, characters] = [20, 24, 28, 32, 36, 40].map((offset) => view.getUint32(at + offset));
  return { universal, standard, leaps, times, types, characters };
}

const blockLength = (counts: Counts, timeSize: number): number => (
  counts.times * (timeSize + 1) + counts.types * 6 + counts.characters + counts.leaps * (timeSize + 4) + counts.standard + counts.universal);

function lastAtOrBefore(times: readonly number[], second: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] <= second) low = middle + 1; else high = middle;
  }
  return low - 1;
}

export class TzifRule implements ZoneRule {
  private constructor(
    private readonly times: readonly number[], private readonly typeOfTime: readonly number[], private readonly types: readonly LocalType[],
    private readonly leapTimes: readonly number[], private readonly leapTotals: readonly number[], private readonly after: ZoneRule | null,
  ) {}

  static parse(bytes: Uint8Array): TzifRule | null {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const narrow = countsAt(view, 0);
    if (narrow === null) return null;
    const isWide = view.getUint8(4) >= 0x32;
    const start = isWide ? HEADER_LENGTH + blockLength(narrow, 4) : 0;
    const counts = isWide ? countsAt(view, start) : narrow;
    const timeSize = isWide ? 8 : 4;
    if (counts === null || counts.types === 0 || start + HEADER_LENGTH + blockLength(counts, timeSize) > view.byteLength) return null;
    const timeAt = (at: number): number => (isWide ? Number(view.getBigInt64(at)) : view.getInt32(at));
    const each = <T>(count: number, read: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => read(index));
    const timesAt = start + HEADER_LENGTH;
    const indexesAt = timesAt + counts.times * timeSize;
    const typesAt = indexesAt + counts.times;
    const charactersAt = typesAt + counts.types * 6;
    const leapsAt = charactersAt + counts.characters;
    const designation = (from: number): string => {
      let text = '';
      for (let at = charactersAt + from; at < leapsAt && view.getUint8(at) !== 0; at++) text += String.fromCharCode(view.getUint8(at));
      return text;
    };
    const types = each(counts.types, (index) => {
      const at = typesAt + index * 6;
      return { offsetSeconds: view.getInt32(at), isSummer: view.getUint8(at + 4) !== 0, abbreviation: designation(view.getUint8(at + 5)) };
    });
    const leapSize = timeSize + 4;
    const footerAt = start + HEADER_LENGTH + blockLength(counts, timeSize);
    const footer = isWide ? String.fromCharCode(...bytes.subarray(footerAt)).split('\n')[1] ?? '' : '';
    return new TzifRule(
      each(counts.times, (index) => timeAt(timesAt + index * timeSize)), each(counts.times, (index) => view.getUint8(indexesAt + index)), types,
      each(counts.leaps, (index) => timeAt(leapsAt + index * leapSize)), each(counts.leaps, (index) => view.getInt32(leapsAt + index * leapSize + timeSize)),
      footer === '' ? null : PosixZoneRule.parse(footer),
    );
  }

  offsetSecondsAt(atMs: number): number {
    return (this.ruleAfter(atMs)?.offsetSecondsAt(atMs) ?? this.typeAt(atMs).offsetSeconds) - this.leapSecondsAt(atMs);
  }

  abbreviationAt(atMs: number): string {
    return this.ruleAfter(atMs)?.abbreviationAt(atMs) ?? this.typeAt(atMs).abbreviation;
  }

  isSummerAt(atMs: number): boolean {
    return this.ruleAfter(atMs)?.isSummerAt(atMs) ?? this.typeAt(atMs).isSummer;
  }

  private ruleAfter(atMs: number): ZoneRule | null {
    return this.times.length > 0 && Math.floor(atMs / 1000) < this.times[this.times.length - 1] ? null : this.after;
  }

  private typeAt(atMs: number): LocalType {
    const index = lastAtOrBefore(this.times, Math.floor(atMs / 1000));
    return index < 0 ? this.types.find((type) => !type.isSummer) ?? this.types[0] : this.types[this.typeOfTime[index]];
  }

  private leapSecondsAt(atMs: number): number {
    const index = lastAtOrBefore(this.leapTimes, Math.floor(atMs / 1000));
    return index < 0 ? 0 : this.leapTotals[index];
  }
}
