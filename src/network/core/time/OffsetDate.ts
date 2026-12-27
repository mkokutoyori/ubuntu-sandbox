import { formatOffsetCompact } from './TimeZoneRegistry';
import { TimeZone } from './TimeZone';
import { ZonedDate } from './ZonedDate';

function fixedOffsetZone(minutes: number): TimeZone {
  const absolute = Math.abs(minutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
  const rest = String(absolute % 60).padStart(2, '0');
  return TimeZone.ofRule(`<${minutes < 0 ? '-' : '+'}${hours}${rest}>${minutes < 0 ? '+' : '-'}${hours}:${rest}`);
}

export class OffsetDate extends ZonedDate {
  constructor(epochMs: number, private readonly fixedOffsetMinutes: number) {
    super(epochMs, fixedOffsetZone(fixedOffsetMinutes));
  }

  offsetText(): string {
    return formatOffsetCompact(this.fixedOffsetMinutes).replace(/^([+-]\d\d)(\d\d)$/, '$1:$2');
  }

  override withInstant(epochMs: number): OffsetDate {
    return new OffsetDate(epochMs, this.fixedOffsetMinutes);
  }
}
