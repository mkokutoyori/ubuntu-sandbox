import { simulationNowMs } from '@/network/core/SystemClock';

import { TZDATA_NAMES_BY_ABBREVIATIONS } from './TzdataNames';
import { TimeZone } from '../../../core/time/TimeZone';
import {
  formatOffsetCompact, isDaylightSavingAt, offsetMinutesAt,
} from '../../../core/time/TimeZoneRegistry';

export interface Timezone {
  readonly nom: string;
  readonly abbr: string;
  readonly abbrDst?: string;
}

const TABULATED: ReadonlyMap<string, Timezone> = new Map(
  Object.entries(TZDATA_NAMES_BY_ABBREVIATIONS).filter(([abbreviations]) => abbreviations !== '')
    .flatMap(([abbreviations, names]) => {
      const [abbr, abbrDst] = abbreviations.split(' ');
      return names.trim().split(/\s+/).map((nom): [string, Timezone] => [nom.toLowerCase(), { nom, abbr, abbrDst }]);
    }),
);

function numericAbbreviation(zone: TimeZone, atMs: number): string {
  const offset = formatOffsetCompact(offsetMinutesAt(zone, atMs));
  return offset.endsWith('00') ? offset.slice(0, 3) : offset;
}

/** La zone portant ce nom, si tzdata la connait. La casse est la sienne. */
export function trouverTimezone(nom: string): Timezone | undefined {
  const zone = TimeZone.parse(nom);
  if (!zone) return undefined;

  const tabulee = TABULATED.get(nom.trim().toLowerCase())
    ?? TABULATED.get(zone.name.toLowerCase());
  if (tabulee) return tabulee;

  return { nom: zone.name, abbr: numericAbbreviation(zone, simulationNowMs()) };
}

const ZONE_NAMES: ReadonlySet<string> = new Set(
  Object.values(TZDATA_NAMES_BY_ABBREVIATIONS).flatMap((names) => names.trim().split(/\s+/)),
);

export const isInstalledZone = (name: string): boolean => ZONE_NAMES.has(name);

export function listerTimezones(): string[] {
  return [...ZONE_NAMES].sort();
}

const ZONE_DIRECTORY = '/usr/share/zoneinfo/';

export function zoneNamedByEnvironment(value: string): string {
  const text = value.replace(/^:/, '');
  if (text === '') return 'UTC';
  const file = text.startsWith(ZONE_DIRECTORY) ? text.slice(ZONE_DIRECTORY.length) : text;
  return ZONE_NAMES.has(file) ? file : TimeZone.ofRule(text).name;
}

/** Le decalage de cette zone A CET INSTANT, heure d'ete comprise. */
export function decalageA(nom: string, atMs: number): number {
  const zone = TimeZone.parse(nom);
  return zone ? offsetMinutesAt(zone, atMs) : 0;
}

/** L'abreviation A CET INSTANT : `CET` en janvier, `CEST` en juillet. */
export function abreviationA(nom: string, atMs: number): string {
  const zone = TimeZone.parse(nom);
  if (!zone) return 'UTC';
  if (zone.rule !== null) return zone.rule.abbreviationAt(atMs);

  const tabulee = TABULATED.get(zone.name.toLowerCase()) ?? TABULATED.get(nom.trim().toLowerCase());
  if (!tabulee) return numericAbbreviation(zone, atMs);
  if (tabulee.abbrDst && isDaylightSavingAt(zone, atMs)) return tabulee.abbrDst;
  return tabulee.abbr;
}

export function abbreviationInTzdata(zone: TimeZone, atMs: number): string {
  return abreviationA(zone.name, atMs);
}

export { formatOffsetCompact as formatOffset };
