export function civilUtcMs(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, milli = 0): number {
  const moment = new Date(Date.UTC(2000, 0, 1, hour, minute, second, milli));
  const carriedDays = Math.floor((moment.getTime() - Date.UTC(2000, 0, 1)) / 86_400_000);
  moment.setUTCFullYear(year, month, day + carriedDays);
  return moment.getTime();
}
