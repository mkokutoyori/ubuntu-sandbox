import { civilUtcMs } from '@/network/core/time/CivilUtc';

export interface CalendarMoment {
  readonly epochMs: number;
  readonly offsetSeconds: number;
  readonly abbreviation: string;
  readonly nanoseconds: number | null;
}

type Padding = 'default' | 'none' | 'space' | 'zero' | 'signed';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PADDING_FLAGS: Readonly<Record<string, Padding>> = { _: 'space', '-': 'none', '+': 'signed', 0: 'zero' };
const COMPOUND: Readonly<Record<string, string>> = {
  c: '%a %b %e %H:%M:%S %Y', D: '%m/%d/%y', x: '%m/%d/%y', X: '%H:%M:%S', T: '%H:%M:%S', R: '%H:%M', r: '%I:%M:%S %p',
};
const REFUSED_WITH_E: ReadonlySet<string> = new Set([...'aAbhBDdeFHIklajMmNSUVgGWw']);
const REFUSED_WITH_O: ReadonlySet<string> = new Set([...'aAcxDFXqY']);
const DAY_MS = 86_400_000;

function isoWeekOf(local: Date): { readonly year: number; readonly week: number } {
  const thursday = new Date(local.getTime());
  thursday.setUTCDate(local.getUTCDate() + 4 - (local.getUTCDay() || 7));
  const year = thursday.getUTCFullYear();
  return { year, week: Math.floor(Math.floor((thursday.getTime() - civilUtcMs(year, 0, 1)) / DAY_MS) / 7) + 1 };
}

class Formatter {
  private readonly local: Date;
  private readonly year: number;
  private readonly yearDay: number;

  constructor(private readonly moment: CalendarMoment) {
    this.local = new Date(moment.epochMs + moment.offsetSeconds * 1000);
    this.year = this.local.getUTCFullYear();
    this.yearDay = Math.floor((this.local.getTime() - civilUtcMs(this.year, 0, 1)) / DAY_MS);
  }

  format(template: string, uppercase = false, yearPadding: Padding = 'default', yearWidth = -1): string {
    return template.replace(/%(?!%)([_\-+0^#]*)(\d*)([EO]?)(:+z|(?=%)|[^:]|:|$)|%%/gsu, (typed, flags: string | undefined, digits: string, modifier: string, conversion: string) =>
      flags === undefined ? '%' : new Conversion(this, typed, flags, digits === '' ? -1 : Number(digits), modifier, conversion, uppercase, yearPadding, yearWidth).render());
  }

  fields() {
    const { local, year, yearDay, moment } = this;
    const hour = local.getUTCHours();
    return {
      year, yearDay, hour, hour12: hour % 12 === 0 ? 12 : hour % 12, month: local.getUTCMonth(), day: local.getUTCDate(),
      minute: local.getUTCMinutes(), second: local.getUTCSeconds(), weekday: local.getUTCDay(), iso: isoWeekOf(local), moment,
    };
  }
}

class Conversion {
  private padding: Padding = 'default';
  private changesCase = false;
  private letters: 'as-is' | 'upper' | 'lower';

  constructor(
    private readonly formatter: Formatter, private readonly typed: string, flags: string, private readonly width: number,
    private readonly modifier: string, private readonly conversion: string, private readonly uppercase: boolean,
    private readonly yearPadding: Padding, private readonly yearWidth: number,
  ) {
    for (const flag of flags) {
      if (flag === '#') this.changesCase = true;
      else if (flag !== '^') this.padding = PADDING_FLAGS[flag];
    }
    this.letters = uppercase || flags.includes('^') ? 'upper' : 'as-is';
  }

  render(): string {
    const { conversion, typed } = this;
    if ((this.modifier === 'E' && REFUSED_WITH_E.has(conversion)) || (this.modifier === 'O' && REFUSED_WITH_O.has(conversion))) return this.text(typed);
    const compound = COMPOUND[conversion];
    if (compound !== undefined) {
      return this.padded(this.formatter.format(compound, this.letters === 'upper', conversion === 'D' && this.padding !== 'default' ? this.padding : this.yearPadding));
    }
    const at = this.formatter.fields();
    switch (conversion) {
      case 'a': return this.name(WEEKDAYS[at.weekday].slice(0, 3));
      case 'A': return this.name(WEEKDAYS[at.weekday]);
      case 'b': case 'h': return this.name(MONTHS[at.month].slice(0, 3));
      case 'B': return this.name(MONTHS[at.month]);
      case 'C': return this.yearish(2, Math.trunc(at.year / 100), at.year < 0);
      case 'd': return this.number(2, at.day);
      case 'e': return this.spacePadded(at.day);
      case 'F': return this.isoDate();
      case 'g': return this.yearish(2, Math.abs(at.iso.year % 100));
      case 'G': return this.yearish(4, at.iso.year);
      case 'H': return this.number(2, at.hour);
      case 'I': return this.number(2, at.hour12);
      case 'j': return this.number(3, at.yearDay + 1);
      case 'k': return this.spacePadded(at.hour);
      case 'l': return this.spacePadded(at.hour12);
      case 'm': return this.number(2, at.month + 1);
      case 'M': return this.number(2, at.minute);
      case 'n': return this.text('\n');
      case 'N': return at.moment.nanoseconds === null ? this.text(typed) : this.nanoseconds(at.moment.nanoseconds);
      case 'p': case 'P': return this.halfOfDay(at.hour >= 12 ? 'PM' : 'AM');
      case 'q': return this.number(1, Math.floor(at.month / 3) + 1);
      case 's': return this.number(1, Math.floor(at.moment.epochMs / 1000));
      case 'S': return this.number(2, at.second);
      case 't': return this.text('\t');
      case 'u': return this.number(1, at.weekday === 0 ? 7 : at.weekday);
      case 'U': return this.number(2, Math.floor((at.yearDay - at.weekday + 7) / 7));
      case 'V': return this.number(2, at.iso.week);
      case 'w': return this.number(1, at.weekday);
      case 'W': return this.number(2, Math.floor((at.yearDay - (at.weekday + 6) % 7 + 7) / 7));
      case 'y': return this.yearish(2, Math.abs(at.year % 100));
      case 'Y': return this.yearish(4, at.year);
      case 'Z':
        if (this.changesCase) this.letters = 'lower';
        return this.text(at.moment.abbreviation);
      default: return /^:{0,3}z$/.test(conversion) ? this.zoneOffset(at.moment) : this.text(typed);
    }
  }

  private padded(content: string): string {
    if (this.padding === 'none' || this.width < 0) return content;
    return content.padStart(this.width, this.padding === 'zero' || this.padding === 'signed' ? '0' : ' ');
  }

  private text(content: string): string {
    return this.padded(this.letters === 'upper' ? content.toUpperCase() : this.letters === 'lower' ? content.toLowerCase() : content);
  }

  private name(content: string): string {
    if (this.changesCase) this.letters = 'upper';
    return this.text(content);
  }

  private halfOfDay(content: string): string {
    if (this.conversion === 'P' || this.changesCase) this.letters = 'lower';
    return this.text(content);
  }

  private number(digits: number, value: number, alwaysSigned = false, written = String(Math.abs(value))): string {
    const padding = this.padding === 'default' ? 'zero' : this.padding;
    const width = this.width < 0 ? digits : this.width;
    const sign = value < 0 || Object.is(value, -0) ? '-' : alwaysSigned ? '+' : '';
    const missing = padding === 'none' ? 0 : Math.max(0, width - sign.length - written.length);
    return padding === 'space' ? `${' '.repeat(missing)}${sign}${written}` : `${sign}${'0'.repeat(missing)}${written}`;
  }

  private spacePadded(value: number): string {
    if (this.padding === 'default') this.padding = 'space';
    return this.number(2, value);
  }

  private yearish(digits: number, value: number, negative = false): string {
    if (this.padding === 'default') this.padding = this.yearPadding;
    const width = this.width < 0 && digits === 4 ? this.yearWidth : this.width;
    const signed = this.padding === 'signed' && ((digits === 2 ? 99 : 9999) < value || digits < width);
    return this.number(width < 0 ? digits : width, negative && value === 0 ? -0 : value, signed);
  }

  private isoDate(): string {
    const implicit = this.padding === 'default' && this.width < 0;
    return this.padded(this.formatter.format('%Y-%m-%d', this.uppercase, implicit ? 'signed' : this.padding, implicit ? 4 : Math.max(0, this.width - 6)));
  }

  private nanoseconds(value: number): string {
    const width = this.width <= 0 ? 9 : this.width;
    let written = String(value).padStart(9, '0').slice(0, width);
    if (this.padding === 'none' || this.padding === 'space') written = written.replace(/(?<=.)0+$/, '');
    if (this.padding === 'none') return written;
    return written.padEnd(width, this.padding === 'space' ? ' ' : '0');
  }

  private zoneOffset(moment: CalendarMoment): string {
    const seconds = Math.abs(moment.offsetSeconds);
    const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
    const colons = this.conversion.length - 1;
    const parts = colons === 2 || (colons === 3 && rest !== 0) ? 3 : colons === 3 && minutes === 0 ? 1 : 2;
    const separator = colons === 0 ? '' : ':';
    const tail = [minutes, rest].slice(0, parts - 1).map((part) => separator + String(part).padStart(2, '0')).join('');
    const negative = moment.offsetSeconds < 0 || (seconds === 0 && moment.abbreviation.startsWith('-'));
    const digits = 1 + parts * 2 + (parts - 1) * separator.length;
    if (separator !== '') return this.number(digits, negative ? -1 : 1, true, `${hours}${tail}`);
    return this.number(digits, negative ? -1 : 1, true, String(Number(`${hours}${tail}`)));
  }
}

export function gnuStrftime(template: string, moment: CalendarMoment): string {
  return new Formatter(moment).format(template);
}
