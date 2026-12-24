/**
 * `date +FORMAT`: conversions, flags, widths and modifiers.
 *
 * Authority: gnulib lib/strftime.c (the nstrftime of coreutils), and the answers
 * of a real GNU date recorded in coreutils-date-formats-corpus.json. Left out:
 * `%-N` without a width, whose meaning changed between coreutils 8.32 and 9.
 *
 * 48 of 52 cases fail on the parent. The four that pass either way: %i, %J and %E, which are no
 * conversions and were already printed as typed, and `TZ="Asia/Tokyo" 2024-01-01` (witness).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { formatLocalTime } from '@/network/devices/linux/system/SystemInfo';

type Row = readonly [zone: string, at: string, format: string, answer: string];
const rows = JSON.parse(readFileSync(new URL('./coreutils-date-formats-corpus.json', import.meta.url), 'utf8')) as readonly Row[];
const conversionOf = (format: string): string => (/^%[-_+0^#]*\d*[EO]?:*[A-Za-z%]$/.test(format) ? format[format.length - 1] : 'several');
const groups = [...new Set(rows.map(([, , format]) => conversionOf(format)))];

describe('date +FORMAT answers as GNU date', () => {
  it.each(groups)('%s', (conversion) => {
    const differing = rows.filter(([, , format]) => conversionOf(format) === conversion)
      .map(([zone, at, format, answer]) => {
        return { zone, at, format, answer, said: formatLocalTime(format, Math.round(Number(at.slice(1)) * 1000), zone) };
      }).filter(({ answer, said }) => answer !== said);
    expect(differing).toEqual([]);
  });

  it.each([['0001-03-04', '-62130240000'], ['0099-12-31', '-59011545600'], ['2024-02-29 23:59:59 +1 day', '1709333999'], ['TZ="Asia/Tokyo" 2024-01-01', '1704034800']])('date -d %s', async (typed, seconds) => {
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    expect(await pc.executeCommand(`echo $(date -u -d '${typed}' +%s)`)).toBe(seconds);
  });

  it('a script measures milliseconds', async () => {
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    expect(await pc.executeCommand('echo $(date +%s%3N)')).toMatch(/^\d{13}$/);
  });
});
