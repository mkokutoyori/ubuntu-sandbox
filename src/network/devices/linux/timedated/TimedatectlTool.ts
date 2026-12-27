import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { resolveVerb, type SystemdVerb } from '../commands/system/SystemdVerbs';
import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import type { BusError } from '../systemd/BusError';
import { parseBoolean } from '../systemd/ConfigFiles';
import { formatTimestamp, parseTimestamp, systemdClock, USEC_PER_MSEC } from '../systemd/SystemdTime';
import { systemdVersionText } from '../systemd/SystemdVersion';
import { decalageA, formatOffset, listerTimezones } from '../time/TimezoneDatabase';
import type { Timedated } from './Timedated';

const HELP = [
  'timedatectl [OPTIONS...] COMMAND ...',
  '',
  'Query or change system time and date settings.',
  '',
  'Commands:',
  '  status                   Show current time settings',
  '  show                     Show properties of systemd-timedated',
  '  set-time TIME            Set system time',
  '  set-timezone ZONE        Set system time zone',
  '  list-timezones           Show known time zones',
  '  set-local-rtc BOOL       Control whether RTC is in local time',
  '  set-ntp BOOL             Enable or disable network time synchronization',
  '',
  'systemd-timesyncd Commands:',
  '  timesync-status          Show status of systemd-timesyncd',
  '  show-timesync            Show properties of systemd-timesyncd',
  '',
  'Options:',
  '  -h --help                Show this help message',
  '     --version             Show package version',
  '     --no-pager            Do not pipe output into a pager',
  '     --no-ask-password     Do not prompt for password',
  '  -H --host=[USER@]HOST    Operate on remote host',
  '  -M --machine=CONTAINER   Operate on local container',
  '     --adjust-system-clock Adjust system clock when changing local RTC mode',
  '     --monitor             Monitor status of systemd-timesyncd',
  '  -p --property=NAME       Show only properties by this name',
  '  -a --all                 Show all properties, including empty ones',
  '     --value               When showing properties, only print the value',
  '',
  'See the timedatectl(1) man page for details.',
  '',
].join('\n');

const LOCAL_RTC_WARNING = [
  '',
  'Warning: The system is configured to read the RTC time in the local time zone.',
  '         This mode cannot be fully supported. It will create various problems',
  '         with time zone changes and daylight saving time adjustments. The RTC',
  '         time is never updated, it relies on external facilities to maintain it.',
  '         If at all possible, use RTC in UTC by calling',
  "         'timedatectl set-local-rtc 0'.",
  '',
].join('\n');

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
  { name: 'no-pager', letter: 'P', takesArgument: false },
  { name: 'host', letter: 'H', takesArgument: true },
  { name: 'machine', letter: 'M', takesArgument: true },
  { name: 'no-ask-password', letter: 'N', takesArgument: false },
  { name: 'adjust-system-clock', letter: 'A', takesArgument: false },
  { name: 'monitor', letter: 'O', takesArgument: false },
  { name: 'property', letter: 'p', takesArgument: true },
  { name: 'all', letter: 'a', takesArgument: false },
  { name: 'value', letter: 'L', takesArgument: false },
];

const TIMESYNC_NAME_IS_UNKNOWN = 'The name org.freedesktop.timesync1 was not provided by any .service files';

interface Verb extends SystemdVerb {
  readonly run: (words: readonly string[]) => number;
}

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');

export function runTimedatectl(argv0: string, args: readonly string[], daemon: Timedated): ToolOutput {
  const out = outputOf();
  const say = (text: string): void => emit(out, 'stdout', text);
  const fail = (text: string): number => { emit(out, 'stderr', `${text}\n`); return 1; };
  const finish = (status: number): ToolOutput => { out.exitCode = status; return out; };

  let askPassword = true;
  let adjustSystemClock = false;
  let onlyValue = false;
  let remote = false;
  const wantedProperties: string[] = [];
  const operands: string[] = [];
  for (const item of shortOptions(args, 'hH:M:p:a', LONG_OPTIONS)) {
    if (item.kind === 'operand') {
      operands.push(item.value);
      continue;
    }
    if (item.kind !== 'option') return finish(fail(getoptDiagnostic(argv0, item)));
    switch (item.letter) {
      case 'h': say(HELP); return finish(0);
      case 'V': say(`${systemdVersionText()}\n`); return finish(0);
      case 'H':
      case 'M': remote = true; break;
      case 'N': askPassword = false; break;
      case 'A': adjustSystemClock = true; break;
      case 'p': wantedProperties.push(item.argument ?? ''); break;
      case 'L': onlyValue = true; break;
    }
  }
  if (remote) return finish(fail('Failed to connect to bus: Host is down'));

  const answered = (what: string, error: BusError | null): number => (error === null ? 0 : fail(`Failed to ${what}: ${error.message}`));

  const showStatus = (): number => {
    const status = daemon.status();
    const clock = systemdClock(status.clockZone);
    const stamp = (epochMs: number, style: 'pretty' | 'utc'): string => formatTimestamp(epochMs * USEC_PER_MSEC, style, clock) ?? 'n/a';
    const local = stamp(status.timeMs, 'pretty');
    const abbreviation = local.split(' ')[3] ?? '';
    const rows: ReadonlyArray<readonly [string, string]> = [
      ['Local time:', local],
      ['Universal time:', stamp(status.timeMs, 'utc')],
      ['RTC time:', stamp(status.rtcTimeMs, 'utc').replace(/ UTC$/, '')],
      ['Time zone:', `${status.timezone || 'n/a'} (${abbreviation}, ${formatOffset(decalageA(status.clockZone, status.timeMs))})`],
      ['System clock synchronized:', yesNo(status.ntpSynchronized)],
      ['NTP service:', status.canNtp ? (status.ntp ? 'active' : 'inactive') : 'n/a'],
      ['RTC in local TZ:', yesNo(status.localRtc)],
    ];
    const width = Math.max(...rows.map(([label]) => label.length));
    say(rows.map(([label, value]) => `${label.padStart(width)} ${value}\n`).join(''));
    if (status.localRtc) say(LOCAL_RTC_WARNING);
    return 0;
  };

  const showProperties = (): number => {
    const status = daemon.status();
    const clock = systemdClock(status.clockZone);
    const stamp = (epochMs: number): string => formatTimestamp(epochMs * USEC_PER_MSEC, 'pretty', clock) ?? 'n/a';
    const properties: ReadonlyArray<readonly [string, string]> = [
      ['Timezone', status.timezone], ['LocalRTC', yesNo(status.localRtc)], ['CanNTP', yesNo(status.canNtp)], ['NTP', yesNo(status.ntp)],
      ['NTPSynchronized', yesNo(status.ntpSynchronized)], ['TimeUSec', stamp(status.timeMs)], ['RTCTimeUSec', stamp(status.rtcTimeMs)],
    ];
    for (const [name, value] of properties) {
      if (wantedProperties.length > 0 && !wantedProperties.includes(name)) continue;
      say(onlyValue ? `${value}\n` : `${name}=${value}\n`);
    }
    return 0;
  };

  const setTime = ([, text]: readonly string[]): number => {
    const status = daemon.status();
    const requested = parseTimestamp(text, status.timeMs * USEC_PER_MSEC, systemdClock(status.clockZone));
    if (requested === null) return fail(`Failed to parse time specification '${text}': Invalid argument`);
    return answered('set time', daemon.setTime(Math.floor(requested / USEC_PER_MSEC), askPassword));
  };

  const setLocalRtc = ([, text]: readonly string[]): number => {
    const local = parseBoolean(text);
    if (local === null) return fail(`Failed to parse local RTC setting '${text}': Invalid argument`);
    return answered('set local RTC', daemon.setLocalRtc(local, adjustSystemClock, askPassword));
  };

  const setNtp = ([, text]: readonly string[]): number => {
    const enabled = parseBoolean(text);
    if (enabled === null) return fail(`Failed to parse NTP setting '${text}': Invalid argument`);
    return answered('set ntp', daemon.setNtp(enabled, askPassword));
  };

  const verbs: readonly Verb[] = [
    { name: 'status', maxArguments: 1, isDefault: true, run: showStatus },
    { name: 'show', maxArguments: 1, run: showProperties },
    { name: 'set-time', minArguments: 2, maxArguments: 2, run: setTime },
    { name: 'set-timezone', minArguments: 2, maxArguments: 2, run: ([, zone]) => answered('set time zone', daemon.setTimezone(zone, askPassword)) },
    { name: 'list-timezones', maxArguments: 1, run: () => { say(`${listerTimezones().join('\n')}\n`); return 0; } },
    { name: 'set-local-rtc', minArguments: 2, maxArguments: 2, run: setLocalRtc },
    { name: 'set-ntp', minArguments: 2, maxArguments: 2, run: setNtp },
    { name: 'timesync-status', maxArguments: 1, run: () => fail(`Failed to query server: ${TIMESYNC_NAME_IS_UNKNOWN}`) },
    { name: 'show-timesync', maxArguments: 1, run: () => fail('Failed to parse bus message: No route to host') },
    { name: 'help', maxArguments: null, run: () => { say(HELP); return 0; } },
  ];
  const resolution = resolveVerb(operands, verbs);
  if ('error' in resolution) return finish(fail(resolution.error));
  return finish(resolution.verb.run(operands));
}
