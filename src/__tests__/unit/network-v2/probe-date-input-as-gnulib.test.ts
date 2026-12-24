/**
 * `date -d TEXT`: the grammar GNU date reads.
 *
 * Authority: gnulib lib/parse-datetime.y, and the answers of a real GNU date
 * recorded in coreutils-date-input-corpus.json with the second each one was
 * asked at, half of them combinations of a date, a time, a zone and an offset. All 4 cases fail on the parent.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { parseDateSpec } from '@/network/devices/linux/system/SystemInfo';

type Row = readonly [zone: string, now: number, typed: string, answer: string | null];
const rows = JSON.parse(readFileSync(new URL('./coreutils-date-input-corpus.json', import.meta.url), 'utf8')) as readonly Row[];
const zones = [...new Set(rows.map(([zone]) => zone))];

describe('date -d reads a date as GNU date', () => {
  it.each(zones)('%s', (wanted) => {
    const differing = rows.filter(([zone]) => zone === wanted).map(([zone, now, typed, answer]) => {
      const instant = parseDateSpec(typed, now * 1000, zone);
      return { typed, answer, said: instant === null ? null : String(Math.floor(instant.getTime() / 1000)) };
    }).filter(({ answer, said }) => answer !== said);
    expect(differing).toEqual([]);
  });
});
