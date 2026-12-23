import type { TimedAs } from '@/bash/parser/ASTNode';

const BASH_TIMEFORMAT = '\nreal\t%3lR\nuser\t%3lU\nsys\t%3lS';
const POSIX_TIMEFORMAT = 'real %2R\nuser %2U\nsys %2S';
const DEFAULT_PRECISION = 3;

export interface ElapsedTimes {
  readonly realMs: number;
  readonly userMs: number;
  readonly sysMs: number;
}

export type TimeReport = { readonly text: string } | { readonly invalid: string } | null;

export function timeFormat(timedAs: TimedAs, declared: string | undefined): string {
  return timedAs === 'posix' ? POSIX_TIMEFORMAT : declared ?? BASH_TIMEFORMAT;
}

function duration(ms: number, precision: number, long: boolean): string {
  const whole = Math.floor(ms / 1000);
  const fraction = String(Math.floor(ms % 1000)).padStart(3, '0').slice(0, precision);
  const seconds = `${long ? whole % 60 : whole}${precision === 0 ? '' : `.${fraction}`}`;
  return long ? `${Math.floor(whole / 60)}m${seconds}s` : seconds;
}

function processorShare(times: ElapsedTimes): string {
  const share = times.realMs === 0 ? 0 : ((times.userMs + times.sysMs) * 100) / times.realMs;
  return (Math.floor(share * 100) / 100).toFixed(2);
}

export function timeReport(format: string, times: ElapsedTimes): TimeReport {
  if (format === '') return null;
  let invalid: string | undefined;
  const text = format.replace(/%(?:(%)|(P)|(\d)?(l)?([\s\S]))/g, (directive, percent, share, digit, long, letter) => {
    if (percent !== undefined) return '%';
    if (share !== undefined) return processorShare(times);
    const ms = { R: times.realMs, E: times.realMs, U: times.userMs, S: times.sysMs }[letter as string];
    if (ms === undefined) {
      invalid ??= letter;
      return directive;
    }
    return duration(ms, Math.min(Number(digit ?? DEFAULT_PRECISION), DEFAULT_PRECISION), long !== undefined);
  });
  return invalid === undefined ? { text } : { invalid };
}
