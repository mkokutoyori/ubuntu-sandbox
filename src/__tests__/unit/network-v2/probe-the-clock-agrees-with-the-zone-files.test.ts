/*
 * Two sources tell the hour of a zone: the ICU data behind TimeZone, which every device reads, and the TZif files a Linux machine holds,
 * compiled from tzdata.zi 2026f. This guard compares them over the 447 zones, in winter and in summer. Its first run found Etc/GMT
 * printed as UTC and MET as CET. Factory is no zone for ICU.
 */
import { expect, it } from 'vitest';
import { TimeZone } from '@/network/core/time/TimeZone';
import { offsetSecondsAt } from '@/network/core/time/TimeZoneRegistry';
import { TzifRule } from '@/network/core/time/tzdata/TzifRule';
import { compileZone } from '@/network/core/time/tzdata/ZoneCompiler';
import { parseZoneSource } from '@/network/core/time/tzdata/ZoneSource';
import { TZDATA_ZI } from '@/network/core/time/tzdata/TzdataSource';
import { abreviationA, listerTimezones } from '@/network/devices/linux/time/TimezoneDatabase';

it('the zones of the clock have the hours and the abbreviations of their file', () => {
  const { zones, links } = parseZoneSource(TZDATA_ZI);
  const names = new Set([...zones.keys(), ...links.keys()]);
  expect(listerTimezones().filter((name) => !names.has(name))).toEqual([]);
  const instants = [Date.UTC(2026, 0, 15), Date.UTC(2026, 6, 15)];
  const wrong = [...zones].flatMap(([name, eras]) => {
    const zone = TimeZone.parse(name);
    const rule = TzifRule.parse(compileZone(eras));
    if (zone === null || rule === null) return [name];
    return instants.filter((at) => offsetSecondsAt(zone, at) !== rule.offsetSecondsAt(at) || abreviationA(name, at) !== rule.abbreviationAt(at))
      .map((at) => `${name} ${new Date(at).toISOString()} ${abreviationA(name, at)} ${rule.abbreviationAt(at)}`);
  });
  expect(wrong).toEqual(['Factory']);
});
