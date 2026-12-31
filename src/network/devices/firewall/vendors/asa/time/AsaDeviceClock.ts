import { DEFAULT_SUMMER_OFFSET_MIN, DeviceClockStore, datedBoundMs, summerBoundsAt } from '../../../../../core/time/DeviceClock';
import type { SummerTimeRule } from '../../../../shells/cisco/clockSummerTime';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DEFAULT_START = '2 Sun Mar 2:00';
const DEFAULT_END = 'first Sun Nov 2:00';

const wordsOf = (localMs: number) => {
  const at = new Date(localMs);
  return {
    time: at.toISOString().slice(11, 19), fraction: at.toISOString().slice(20, 23),
    weekday: DAYS[at.getUTCDay()], month: MONTHS[at.getUTCMonth()], day: at.getUTCDate(), year: at.getUTCFullYear(),
  };
};

export class AsaDeviceClock {
  private readonly store = new DeviceClockStore();
  private writtenRule = '';

  localMs(atMs: number): number { return this.store.readingAt(atMs).localMs; }

  utcMs(localMs: number): number {
    const guess = localMs - this.store.readingAt(localMs).offsetMin * 60_000;
    return localMs - this.store.readingAt(guess).offsetMin * 60_000;
  }

  offsetMin(atMs: number): number { return this.store.readingAt(atMs).offsetMin; }

  zoneName(atMs: number): string { return this.store.readingAt(atMs).zoneName; }

  setZone(name: string, offsetMin: number): void { this.store.setStandard(name, offsetMin); }

  clearZone(): void { this.store.clearStandard(); }

  setSummer(zoneName: string, rule: SummerTimeRule): void {
    this.writtenRule = [rule.kind, rule.start, rule.end, rule.offsetMin === undefined ? '' : String(rule.offsetMin)].filter(Boolean).join(' ');
    this.store.setSummer({
      zoneName, kind: rule.kind, start: rule.start || DEFAULT_START, end: rule.end || DEFAULT_END, offsetMin: rule.offsetMin ?? DEFAULT_SUMMER_OFFSET_MIN,
    });
  }

  clearSummer(): void { this.store.clearSummer(); }

  reset(): void { this.clearZone(); this.clearSummer(); }

  now(atMs: number): string {
    const { time, fraction, weekday, month, day, year } = wordsOf(this.localMs(atMs));
    return `${time}.${fraction} ${this.zoneName(atMs)} ${weekday} ${month} ${day} ${year}`;
  }

  stamp(atMs: number): string {
    const { time, month, day, year } = wordsOf(this.localMs(atMs));
    return `${time} ${this.zoneName(atMs)} ${month} ${day} ${year}`;
  }

  weekdayStamp(atMs: number): string {
    const { time, weekday, month, day, year } = wordsOf(this.localMs(atMs));
    return `${time} ${this.zoneName(atMs)} ${weekday} ${month} ${day} ${year}`;
  }

  summerTime(atMs: number): readonly string[] {
    const config = this.store.get();
    const bounds = summerBoundsAt(config, wordsOf(this.localMs(atMs)).year);
    if (bounds === null) return [];
    const written = (localMs: number, zone: string): string => {
      const { time, weekday, month, day, year } = wordsOf(localMs);
      return `${time} ${zone} ${weekday} ${month} ${day} ${year}`;
    };
    return [`Summer time starts ${written(bounds.startMs, config.timezone)}`, `Summer time ends ${written(bounds.endMs, config.summerTimezone)}`];
  }

  lines(): string[] {
    const { timezone, offsetMin, summerTimezone } = this.store.get();
    const total = Math.abs(offsetMin);
    return [
      ...(timezone === 'UTC' && offsetMin === 0 ? [] : [`clock timezone ${timezone} ${offsetMin < 0 ? '-' : ''}${Math.floor(total / 60)}${total % 60 === 0 ? '' : ` ${total % 60}`}`]),
      ...(summerTimezone === '' ? [] : [`clock summer-time ${summerTimezone} ${this.writtenRule}`]),
    ];
  }
}

export function clockSetting(time: string, date: readonly string[]): number | undefined {
  const typed = /^([01]?\d|2[0-3]):([0-5]?\d):([0-5]?\d)$/.exec(time);
  const midnight = date.length === 3 ? datedBoundMs([...date, '0:00']) : null;
  const year = Number(date[2]);
  const day = date.map(Number).find((each) => each >= 1 && each <= 31);
  if (typed === null || midnight === null || !(year >= 1993 && year <= 2035) || new Date(midnight).getUTCDate() !== day) return undefined;
  return midnight + (Number(typed[1]) * 3600 + Number(typed[2]) * 60 + Number(typed[3])) * 1000;
}

export function nextClock(clock: string, dated: readonly string[] | undefined, nowMs: number): number | undefined {
  const { year, month, day } = wordsOf(nowMs);
  const full = clock.split(':').length === 2 ? `${clock}:00` : clock;
  const at = clockSetting(full, [...(dated ?? [month, String(day)]), String(year)]);
  if (at === undefined || at >= nowMs) return at;
  return dated === undefined ? at + 86_400_000 : clockSetting(full, [...dated, String(Number(year) + 1)]);
}
