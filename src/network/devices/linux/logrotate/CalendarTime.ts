import { gnuStrftime } from '../time/GnuStrftime';
import { abreviationA, decalageA } from '../time/TimezoneDatabase';

export interface BrokenDownTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
  isDst: number;
}

export class LocalCalendar {
  constructor(private readonly zone: string | undefined) {}

  private offsetSeconds(epochSeconds: number): number {
    return this.zone === undefined ? 0 : decalageA(this.zone, epochSeconds * 1000) * 60;
  }

  localtime(epochSeconds: number): BrokenDownTime {
    const shifted = new Date((epochSeconds + this.offsetSeconds(epochSeconds)) * 1000);
    const standard = this.zone === undefined ? 0 : Math.min(
      decalageA(this.zone, Date.UTC(shifted.getUTCFullYear(), 0, 1)),
      decalageA(this.zone, Date.UTC(shifted.getUTCFullYear(), 6, 1)),
    );
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth(),
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
      second: shifted.getUTCSeconds(),
      weekday: shifted.getUTCDay(),
      isDst: this.zone !== undefined && decalageA(this.zone, epochSeconds * 1000) > standard ? 1 : 0,
    };
  }

  mktime(fields: Pick<BrokenDownTime, 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second'>): number {
    const wall = Date.UTC(fields.year, fields.month, fields.day, fields.hour, fields.minute, fields.second) / 1000;
    let guess = wall - this.offsetSeconds(wall);
    guess = wall - this.offsetSeconds(guess);
    return guess;
  }

  normalise(fields: Pick<BrokenDownTime, 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second'>): BrokenDownTime {
    return this.localtime(this.mktime(fields));
  }

  abbreviation(epochSeconds: number): string {
    return this.zone === undefined ? 'UTC' : abreviationA(this.zone, epochSeconds * 1000);
  }

  strftime(format: string, time: BrokenDownTime): string {
    const epoch = this.mktime(time);
    return gnuStrftime(format, {
      epochMs: epoch * 1000, offsetSeconds: this.offsetSeconds(epoch), abbreviation: this.abbreviation(epoch), nanoseconds: null,
    });
  }
}

export function strptimeFields(text: string, format: string): Partial<BrokenDownTime> | null {
  const fields: Partial<BrokenDownTime> = {};
  let position = 0;
  const number = (digits: number): number | null => {
    const slice = text.slice(position, position + digits);
    if (!/^\d+$/.test(slice)) return null;
    position += slice.length;
    return Number(slice);
  };
  for (let i = 0; i < format.length; i++) {
    const char = format[i];
    if (char !== '%') {
      if (text[position] !== char) return null;
      position++;
      continue;
    }
    i++;
    const spec = format[i];
    const parsed = spec === 'Y' ? number(4) : spec === '%' ? 0 : number(2);
    if (parsed === null) return null;
    switch (spec) {
      case 'Y': fields.year = parsed; break;
      case 'y': fields.year = parsed < 69 ? 2000 + parsed : 1900 + parsed; break;
      case 'm': fields.month = parsed - 1; break;
      case 'd': fields.day = parsed; break;
      case 'H': fields.hour = parsed; break;
      case 'M': fields.minute = parsed; break;
      case 'S': fields.second = parsed; break;
      default: break;
    }
  }
  return fields;
}
