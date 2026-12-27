import { SET_LOCAL_RTC, SET_NTP, SET_TIME, SET_TIMEZONE } from '../polkit/PolkitPolicies';
import { busError, invalidArgument, polkitRefusal, type Authorizer, type BusError } from '../systemd/BusError';
import { formatTimestamp, systemdClock, USEC_PER_MSEC } from '../systemd/SystemdTime';
import { rtcRunsOnLocalTime } from '../hwclock/Adjtime';
import { abreviationA, decalageA, isInstalledZone, trouverTimezone } from '../time/TimezoneDatabase';

export interface NtpUnit {
  readonly name: string;
  readonly loaded: boolean;
  readonly active: boolean;
  readonly enabled: boolean;
}

export interface TimedatedPlatform {
  readonly authorize: Authorizer;
  zone(): string;
  clockZone(): string;
  setZone(zone: string): void;
  systemClockMs(): number;
  setSystemClockMs(epochMs: number): void;
  hardwareClockFieldsMs(): number;
  syncHardwareClock(): void;
  clockSynchronized(): boolean;
  readAdjtime(): string | null;
  writeAdjtime(text: string | null): void;
  ntpUnits(): readonly NtpUnit[];
  enableUnit(name: string, enabled: boolean): string | null;
  startUnit(name: string, started: boolean): string | null;
  journal(message: string): void;
}

export interface TimeStatus {
  readonly timezone: string;
  readonly clockZone: string;
  readonly localRtc: boolean;
  readonly canNtp: boolean;
  readonly ntp: boolean;
  readonly ntpSynchronized: boolean;
  readonly timeMs: number;
  readonly rtcTimeMs: number;
}

const AUTOMATIC_TIME_SYNC_ENABLED = 'org.freedesktop.timedate1.AutomaticTimeSyncEnabled';
const NO_NTP_SUPPORT = 'org.freedesktop.timedate1.NoNTPSupport';
const NULL_ADJTIME_UTC = '0.0 0 0\n0\nUTC\n';
const NULL_ADJTIME_LOCAL = '0.0 0 0\n0\nLOCAL\n';
const MS_PER_MINUTE = 60_000;

export function adjtimeWith(current: string | null, local: boolean): string | null {
  if (current === null) return local ? NULL_ADJTIME_LOCAL : null;
  const [drift = '', adjusted = '0', , ...rest] = current.split('\n');
  const suffix = rest.length === 0 ? '\n' : `\n${rest.join('\n')}`;
  const text = `${drift}\n${adjusted === '' ? '0' : adjusted}\n${local ? 'LOCAL' : 'UTC'}${suffix}`;
  return text === NULL_ADJTIME_UTC ? null : text;
}

export class Timedated {
  constructor(private readonly platform: TimedatedPlatform) {}

  status(): TimeStatus {
    const units = this.platform.ntpUnits();
    const timezone = this.platform.zone();
    const localRtc = this.localRtc();
    return {
      timezone,
      clockZone: this.platform.clockZone(),
      localRtc,
      canNtp: units.some((unit) => unit.loaded),
      ntp: units.some((unit) => unit.active),
      ntpSynchronized: this.platform.clockSynchronized(),
      timeMs: this.platform.systemClockMs(),
      rtcTimeMs: this.platform.hardwareClockFieldsMs(),
    };
  }

  private localRtc(): boolean {
    return rtcRunsOnLocalTime(this.platform.readAdjtime());
  }

  setTimezone(zone: string, interactive: boolean): BusError | null {
    if (!isInstalledZone(zone)) return invalidArgument(`Invalid or not installed time zone '${zone}'`);
    if (zone === this.platform.zone()) return null;
    const refused = polkitRefusal(this.platform.authorize(SET_TIMEZONE, interactive));
    if (refused !== null) return refused;
    this.platform.setZone(zone);
    if (this.localRtc()) this.platform.syncHardwareClock();
    const abbreviations = trouverTimezone(zone);
    this.platform.journal(`Changed time zone to '${zone}' (${abbreviations?.abbrDst ?? abreviationA(zone, this.platform.systemClockMs())}).`);
    return null;
  }

  setLocalRtc(local: boolean, adjustSystemClock: boolean, interactive: boolean): BusError | null {
    const before = this.status();
    if (local === before.localRtc && !adjustSystemClock) return null;
    const refused = polkitRefusal(this.platform.authorize(SET_LOCAL_RTC, interactive));
    if (refused !== null) return refused;
    if (local !== before.localRtc) this.platform.writeAdjtime(adjtimeWith(this.platform.readAdjtime(), local));
    if (adjustSystemClock) {
      const offsetMs = local ? decalageA(before.clockZone, before.rtcTimeMs) * MS_PER_MINUTE : 0;
      this.platform.setSystemClockMs(before.rtcTimeMs - offsetMs);
    }
    this.platform.syncHardwareClock();
    this.platform.journal(`RTC configured to ${local ? 'local' : 'UTC'} time.`);
    return null;
  }

  setTime(epochMs: number, interactive: boolean): BusError | null {
    if (this.platform.ntpUnits().some((unit) => unit.active)) {
      return busError(AUTOMATIC_TIME_SYNC_ENABLED, 'Automatic time synchronization is enabled');
    }
    if (epochMs <= 0) return invalidArgument('Invalid absolute time');
    const refused = polkitRefusal(this.platform.authorize(SET_TIME, interactive));
    if (refused !== null) return refused;
    this.platform.setSystemClockMs(epochMs);
    this.platform.syncHardwareClock();
    this.platform.journal(`Changed local time to ${formatTimestamp(epochMs * USEC_PER_MSEC, 'pretty', systemdClock(this.platform.clockZone())) ?? ''}`);
    return null;
  }

  setNtp(enable: boolean, interactive: boolean): BusError | null {
    const units = this.platform.ntpUnits().filter((unit) => unit.loaded);
    if (units.length === 0) return busError(NO_NTP_SUPPORT, 'NTP not supported');
    const refused = polkitRefusal(this.platform.authorize(SET_NTP, interactive));
    if (refused !== null) return refused;
    let selected: string | null = null;
    let failure: string | null = null;
    for (const unit of units) {
      let wanted = enable && selected === null;
      if (unit.enabled !== wanted) {
        this.platform.journal(`${unit.name}: ${wanted ? 'Enabling' : 'Disabling'} unit.`);
        failure = this.platform.enableUnit(unit.name, wanted) ?? failure;
        if (failure !== null && enable) wanted = false;
      }
      failure = this.platform.startUnit(unit.name, wanted) ?? failure;
      if (wanted) selected = unit.name;
    }
    if (failure !== null) return busError(NO_NTP_SUPPORT, failure);
    this.platform.journal(selected === null ? 'Set NTP to disabled.' : `Set NTP to enabled (${selected}).`);
    return null;
  }
}
