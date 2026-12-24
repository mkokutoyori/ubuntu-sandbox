import { hostWallDate, type OracleHostClock } from './OracleHostClock';

export function oracleStampOfWall(year: number, monthIndex: number, day: number, hours: number, minutes: number, seconds: number): number {
  const days = ((year - 1988) * 12 + monthIndex) * 31 + day - 1;
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
}

export function redoTimestamp(wall: Date): number {
  return oracleStampOfWall(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate(), wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds());
}

export function oracleStampAt(clock: OracleHostClock, epochMs: number): number {
  return redoTimestamp(hostWallDate(clock, epochMs));
}
