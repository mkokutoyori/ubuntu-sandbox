/**
 * DateTimeCmdlets — Get-Date, New-TimeSpan, Start-Sleep.
 * No system providers required.
 */

import { simulationNowMs } from '@/network/core/SystemClock';

import type { ICmdlet } from '../ICmdlet';
import type { CmdletContext } from '../CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { isTimeSpan, makeTimeSpan, parseTimeSpan } from '@/powershell/runtime/dotnetTimeSpan';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import { machineDate, parseDateTime } from '@/powershell/runtime/dotnetDateTime';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { formatLocalTime } from '@/network/devices/linux/system/SystemInfo';
import type { PSScriptBlock } from '@/powershell/parser/PSASTNode';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntime';
import { missingMandatoryMessage } from '@/powershell/runtime/semantics/ParameterBindingMessages';
import { wildcardMatches } from '@/powershell/runtime/PSWildcard';
import { WIN32_MESSAGES } from '@/network/devices/windows/Win32Messages';
import { TimeZone } from '@/network/core/time/TimeZone';
import {
  INTERNATIONAL_KEY, WINDOWS_CULTURES, cultureRecordedIn, cultureRegistryValues, findCulture, regionalFormatsFrom,
  type RegionalFormats, type WindowsCulture,
} from '@/network/devices/windows/WindowsRegionalSettings';
import {
  windowsStandardOffset, windowsZoneById, windowsZoneDisplayName, windowsZoneOf, windowsZonesInOrder, windowsZonesNamed, type WindowsTimeZone,
} from '@/network/core/time/WindowsTimeZones';
import {
  observesDaylightSaving, standardOffsetMinutes,
} from '@/network/core/time/TimeZoneRegistry';

// ─── Get-TimeZone / Set-TimeZone ──────────────────────────────────────────

/**
 * `Get-TimeZone` / `Set-TimeZone` (`docs/PRD-NTP-Tutoriel.md` §5).
 *
 * Les deux applets n'existaient NI en cmd NI en PowerShell : le §6.3 du
 * tutoriel ne pouvait pas se suivre. Elles lisent et ecrivent le meme
 * fuseau que `timedatectl` cote Linux — le decalage vit dans une seule
 * table (`TimezoneDatabase`), sans quoi une machine Windows et une
 * machine Linux ne s'accorderaient pas sur ce qu'est `WAT`.
 *
 * Windows nomme ses fuseaux autrement que tzdata (`W. Central Africa
 * Standard Time` contre `Africa/Douala`) : la correspondance est
 * explicite plutot que devinee, et un nom inconnu est REFUSE comme le
 * vrai applet le refuse.
 */

function objetZone(z: WindowsTimeZone): PSValue {
  const zone = TimeZone.parse(z.iana);
  const maintenant = simulationNowMs();
  return {
    Id: z.id,
    DisplayName: windowsZoneDisplayName(z, maintenant),
    StandardName: z.id,
    BaseUtcOffset: `${windowsStandardOffset(z, maintenant)}:00`,
    SupportsDaylightSavingTime: zone !== null && observesDaylightSaving(zone, maintenant),
  } as unknown as PSValue;
}

const zoneIdNotFound = (id: string): string => `The time zone ID '${id}' was not found on the local computer.`;
const zoneNameNotFound = (name: string): string => `The time zone name '${name}' was not found on the local computer.`;

const zoneNamesIn = (value: PSValue): string[] => (Array.isArray(value) ? value : [value]).map(psValueToString);
const zonesLike = (pattern: string): WindowsTimeZone[] => windowsZonesNamed((name) => wildcardMatches(pattern, name));

export class GetTimeZoneCmdlet implements ICmdlet {
  readonly name = 'get-timezone';
  readonly displayName = 'Get-TimeZone';
  readonly aliases = ['gtz'] as const;
  readonly parameters = ['ListAvailable', 'Id', 'Name'] as const;

  execute(ctx: CmdletContext): PSValue {
    if (ctx.named['listavailable'] !== undefined) {
      return windowsZonesInOrder(simulationNowMs()).map(objetZone) as unknown as PSValue;
    }
    const id = ctx.named['id'];
    const name = ctx.named['name'] ?? ctx.positional[0] ?? ctx.pipeInput;
    if (id === undefined && (name === undefined || name === null)) {
      return objetZone(windowsZoneOf(ctx.providers.identity?.timezone ?? 'Etc/UTC'));
    }
    const found = zoneNamesIn(id ?? name).flatMap((asked) => {
      const zones = id !== undefined ? [windowsZoneById(asked)].filter((zone) => zone !== undefined) : zonesLike(asked);
      if (zones.length === 0) ctx.emitError(`${this.displayName}: ${id !== undefined ? zoneIdNotFound(asked) : zoneNameNotFound(asked)}`);
      return zones;
    });
    return found.length === 1 ? objetZone(found[0]) : found.map(objetZone) as unknown as PSValue;
  }
}

export class SetTimeZoneCmdlet implements ICmdlet {
  readonly name = 'set-timezone';
  readonly displayName = 'Set-TimeZone';
  readonly aliases = ['stz'] as const;
  readonly parameters = ['Id', 'Name', 'InputObject', 'PassThru'] as const;
  readonly switchParameters = ['PassThru'] as const;

  execute(ctx: CmdletContext): PSValue {
    const zone = this.requestedZone(ctx);
    if (ctx.providers.identity?.mayChangeTimezone?.() === false) {
      throw new PSRuntimeError(WIN32_MESSAGES.get(1314)!, 'System.ComponentModel.Win32Exception');
    }
    ctx.providers.identity?.setTimezone(zone.iana);
    return ctx.named['passthru'] ? objetZone(zone) : null;
  }

  private requestedZone(ctx: CmdletContext): WindowsTimeZone {
    const given = ctx.named['inputobject'] ?? ctx.named['name'] ?? ctx.positional[0] ?? ctx.pipeInput;
    const zoneObject = given !== null && typeof given === 'object' && 'Id' in given ? given as Record<string, PSValue> : null;
    const id = ctx.named['id'] ?? zoneObject?.Id;
    if (id !== undefined) {
      const asked = psValueToString(id);
      const zone = windowsZoneById(asked);
      if (zone === undefined) throw new PSRuntimeError(zoneIdNotFound(asked), 'System.TimeZoneNotFoundException');
      return zone;
    }
    if (given === undefined || given === null) throw new PSRuntimeError(missingMandatoryMessage(['Name']));
    const asked = psValueToString(given);
    const zones = zonesLike(asked);
    if (zones.length === 0) throw new PSRuntimeError(zoneNameNotFound(asked), 'System.TimeZoneNotFoundException');
    if (zones.length > 1) {
      throw new PSRuntimeError(`Cannot set the local time zone because the name '${asked}' resolves to multiple entries.`);
    }
    return zones[0];
  }
}

// ─── Get-Date ─────────────────────────────────────────────────────────────

export class GetDateCmdlet implements ICmdlet {
  readonly name = 'get-date';
  readonly aliases = [] as const;
  readonly parameters = ['Date', 'Format', 'UFormat', 'AsUTC', 'Year', 'Month', 'Day', 'Hour', 'Minute', 'Second', 'Millisecond', 'DisplayHint'] as const;
  readonly closedParameterSet = true as const;

  execute(ctx: CmdletContext): PSValue {
    const fmt = ctx.named['format'] ? psValueToString(ctx.named['format']) : null;
    const ufmt = ctx.named['uformat'] ? psValueToString(ctx.named['uformat']) : null;
    const piped = Array.isArray(ctx.pipeInput) ? ctx.pipeInput[0] : ctx.pipeInput;
    const dateArg = ctx.named['date'] ?? ctx.positional[0] ?? piped ?? null;
    const now = machineDate(ctx.providers);
    let d: Date;
    if (dateArg !== null && dateArg !== undefined) {
      if (dateArg instanceof Date) d = dateArg;
      else {
        const parsed = parseDateTime(psValueToString(dateArg), ctx.providers);
        if (parsed === null) {
          ctx.emitError(`Get-Date : Cannot bind parameter 'Date'. Cannot convert value "${psValueToString(dateArg)}" to type "System.DateTime".`);
          return null;
        }
        d = parsed;
      }
    } else if (['year', 'month', 'day', 'hour', 'minute', 'second', 'millisecond'].some(k => ctx.named[k] !== undefined)) {
      const num = (k: string, def: number) => (ctx.named[k] !== undefined ? Number(ctx.named[k]) : def);
      d = now.withInstant(now.getTime());
      d.setFullYear(num('year', now.getFullYear()), num('month', now.getMonth() + 1) - 1, num('day', now.getDate()));
      d.setHours(num('hour', now.getHours()), num('minute', now.getMinutes()), num('second', now.getSeconds()), num('millisecond', now.getMilliseconds()));
    } else {
      d = now;
    }
    if (ctx.named['asutc'] !== undefined) d = new ZonedDate(d.getTime(), null);
    if (ufmt !== null) return formatUFormat(ufmt, d);
    if (fmt !== null) return formatDotNetDate(d, fmt);
    return makePSDate(d);
  }
}

function formatUFormat(format: string, d: Date): string {
  const zone = d instanceof ZonedDate ? (d.zoneOrNull()?.name ?? undefined) : undefined;
  const offset = d instanceof ZonedDate ? d.offsetMinutes() : 0;
  const sign = offset < 0 ? '-' : '+';
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0');
  const withOffset = format.replace(/%(.)/g, (whole, ch: string) => (ch === 'Z' ? `${sign}${hours}` : whole));
  return formatLocalTime(withOffset, d.getTime(), zone);
}

// ─── Set-Date ─────────────────────────────────────────────────────────────

export class SetDateCmdlet implements ICmdlet {
  readonly name = 'set-date';
  readonly aliases = [] as const;
  readonly parameters = ['Date', 'Adjust'] as const;

  execute(ctx: CmdletContext): PSValue {
    const tasks = ctx.providers.scheduledTasks;
    const now = machineDate(ctx.providers);
    const adjust = ctx.named['adjust'];
    const dateArg = ctx.named['date'] ?? ctx.positional[0];
    let target: Date;
    if (adjust !== undefined && adjust !== null) {
      const offset = isTimeSpan(adjust) ? Number((adjust as Record<string, PSValue>).TotalMilliseconds) : parseTimeSpan(psValueToString(adjust));
      if (offset === null) {
        ctx.emitError(`Set-Date : Cannot bind parameter 'Adjust'. Cannot convert value "${psValueToString(adjust)}" to type "System.TimeSpan".`);
        return null;
      }
      target = now.withInstant(now.getTime() + offset);
    } else if (dateArg !== undefined && dateArg !== null) {
      const parsed = dateArg instanceof Date ? dateArg : parseDateTime(psValueToString(dateArg), ctx.providers);
      if (parsed === null) {
        ctx.emitError(`Set-Date : Cannot bind parameter 'Date'. Cannot convert value "${psValueToString(dateArg)}" to type "System.DateTime".`);
        return null;
      }
      target = parsed;
    } else {
      ctx.emitError('Set-Date : Cannot process command because of one or more missing mandatory parameters: Date.');
      return null;
    }
    if (tasks?.setNow?.(target.getTime()) !== true) {
      ctx.emitError('Set-Date : Cannot set the system time: A required privilege is not held by the client.');
      return null;
    }
    return makePSDate(target);
  }
}

export function makePSDate(d: Date): PSValue {
  return Object.assign(d, {
    Year:        d.getFullYear(),
    Month:       d.getMonth() + 1,
    Day:         d.getDate(),
    Hour:        d.getHours(),
    Minute:      d.getMinutes(),
    Second:      d.getSeconds(),
    Millisecond: d.getMilliseconds(),
    DayOfWeek:   d.getDay(),
    Ticks:       d.getTime(),
  }) as unknown as PSValue;
}

// ─── New-TimeSpan ─────────────────────────────────────────────────────────

export class NewTimespanCmdlet implements ICmdlet {
  readonly name = 'new-timespan';
  readonly displayName = 'New-TimeSpan';
  readonly aliases = [] as const;
  readonly parameters = ['Days', 'Hours', 'Minutes', 'Seconds', 'Start', 'End'] as const;

  execute(ctx: CmdletContext): PSValue {
    const start = ctx.named['start'] ?? ctx.positional[0];
    if (start instanceof Date) {
      const end = ctx.named['end'] ?? ctx.positional[1] ?? new Date(simulationNowMs());
      return makeTimeSpan((end instanceof Date ? end : new Date(String(end))).getTime() - start.getTime());
    }
    const days  = Number(ctx.named['days']    ?? 0);
    const hours = Number(ctx.named['hours']   ?? 0);
    const mins  = Number(ctx.named['minutes'] ?? 0);
    const secs  = Number(ctx.named['seconds'] ?? 0);
    const ms    = days * 86400000 + hours * 3600000 + mins * 60000 + secs * 1000;
    return makeTimeSpan(ms);
  }
}

// ─── Measure-Command ──────────────────────────────────────────────────────

export class MeasureCommandCmdlet implements ICmdlet {
  readonly name = 'measure-command';
  readonly displayName = 'Measure-Command';
  readonly aliases = [] as const;
  readonly parameters = ['Expression'] as const;

  execute(ctx: CmdletContext): PSValue {
    const raw = ctx.named['expression'] ?? ctx.positional[0] ?? null;
    if (!raw || typeof raw !== 'object' || (raw as Record<string, unknown>).type !== 'ScriptBlock') {
      ctx.emitError('Measure-Command requires a script block, e.g. Measure-Command { ... }');
      return makeTimeSpan(0);
    }
    const start = simulationNowMs();
    ctx.invokeBlock(raw as PSScriptBlock);
    return makeTimeSpan(simulationNowMs() - start);
  }
}

// ─── Start-Sleep ──────────────────────────────────────────────────────────

export class StartSleepCmdlet implements ICmdlet {
  readonly name = 'start-sleep';
  readonly aliases = ['sleep'] as const;
  readonly parameters = ['Milliseconds', 'Seconds'] as const;
  execute(ctx: CmdletContext): PSValue {
    const seconds = ctx.named['seconds'] ?? ctx.positional[0];
    const millis = ctx.named['milliseconds'];
    let ms = 0;
    if (millis != null) ms += Number(millis);
    if (seconds != null) ms += Number(seconds) * 1000;
    if (ms > 0) ctx.providers.jobs?.recordSleep(ms);
    return null;
  }
}

// ─── Get-Culture / Set-Culture ────────────────────────────────────────────

function cultureObject(culture: WindowsCulture, formats: RegionalFormats): PSValue {
  return {
    Name: culture.name,
    LCID: culture.lcid,
    DisplayName: culture.displayName,
    DateTimeFormat: { ShortDatePattern: formats.shortDate, LongTimePattern: formats.timeFormat },
  } as unknown as PSValue;
}

function currentCulture(ctx: CmdletContext): { culture: WindowsCulture; formats: RegionalFormats } {
  const values = ctx.providers.registry?.getItemPropertyValues?.(INTERNATIONAL_KEY) ?? null;
  return { culture: cultureRecordedIn(values), formats: regionalFormatsFrom(values) };
}

export class GetCultureCmdlet implements ICmdlet {
  readonly name = 'get-culture';
  readonly aliases = [] as const;
  readonly parameters = ['ListAvailable'] as const;

  execute(ctx: CmdletContext): PSValue {
    if (ctx.named['listavailable'] !== undefined) {
      return WINDOWS_CULTURES.map((culture) => cultureObject(culture, regionalFormatsFrom(
        { sShortDate: culture.shortDate, sTimeFormat: culture.timeFormat }))) as unknown as PSValue;
    }
    const { culture, formats } = currentCulture(ctx);
    return cultureObject(culture, formats);
  }
}

export class SetCultureCmdlet implements ICmdlet {
  readonly name = 'set-culture';
  readonly aliases = [] as const;
  readonly parameters = ['CultureInfo'] as const;

  execute(ctx: CmdletContext): PSValue {
    const requested = ctx.named['cultureinfo'] ?? ctx.positional[0];
    if (requested === undefined || requested === null) {
      throw new PSRuntimeError("Set-Culture: Cannot bind argument to parameter 'CultureInfo' because it is null.");
    }
    const asked = typeof requested === 'object' && 'Name' in (requested as object)
      ? psValueToString((requested as Record<string, PSValue>).Name)
      : psValueToString(requested);
    const culture = findCulture(asked);
    if (culture === undefined) {
      throw new PSRuntimeError(`Set-Culture: Culture is not supported.\nParameter name: name\n${asked} is an invalid culture identifier.`);
    }
    const registry = ctx.providers.registry;
    for (const [name, value] of Object.entries(cultureRegistryValues(culture))) {
      registry?.setItemProperty(INTERNATIONAL_KEY, name, value);
    }
    return null;
  }
}
