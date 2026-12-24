import { strtodWhole } from '@/network/core/CRuntime';
import type { HostClock } from '../audit/tools/AuditHostClock';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { isoTimestamp } from '../login/UtilLinuxTime';
import { ADJTIME_PATH, formatAdjtime, freshAdjtime, parseAdjtime, type Adjtime } from './Adjtime';

const PROGRAM = 'hwclock';
const VERSION = `${PROGRAM} from util-linux 2.37.2`;
const RTC_DEVICES = ['/dev/rtc0', '/dev/rtc', '/dev/misc/rtc'];
const RTC_FD = 4;
const US = 1_000_000;
const SECONDS_PER_DAY = 86_400;
const MAX_DRIFT = 2145;
const CALIBRATION_MIN_SECONDS = 4 * 60 * 60;
const CMOS_DELAY_SECONDS = 0.5;

const HELP = `
Usage:
 hwclock [function] [option...]

Time clocks utility.

Functions:
 -r, --show           display the RTC time
     --get            display drift corrected RTC time
     --set            set the RTC according to --date
 -s, --hctosys        set the system time from the RTC
 -w, --systohc        set the RTC from the system time
     --systz          send timescale configurations to the kernel
 -a, --adjust         adjust the RTC to account for systematic drift
     --predict        predict the drifted RTC time according to --date

Options:
 -u, --utc            the RTC timescale is UTC
 -l, --localtime      the RTC timescale is Local
 -f, --rtc <file>     use an alternate file to /dev/rtc0
     --directisa      use the ISA bus instead of /dev/rtc0 access
     --date <time>    date/time input for --set and --predict
     --delay <sec>    delay used when set new RTC time
     --update-drift   update the RTC drift factor
     --noadjfile      do not use /etc/adjtime
     --adjfile <file> use an alternate file to /etc/adjtime
     --test           dry run; implies --verbose
 -v, --verbose        display more details

 -h, --help           display this help
 -V, --version        display version

For more details see hwclock(8).
`;

const flag = (name: string, letter = name): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter = name): LongOption => ({ name, letter, takesArgument: true });

const OPTSTRING = 'hvVDd:alrsuwf:';
const LONG_OPTIONS: readonly LongOption[] = [
  flag('adjust', 'a'), flag('help', 'h'), flag('localtime', 'l'), flag('show', 'r'), flag('hctosys', 's'), flag('utc', 'u'),
  flag('version', 'V'), flag('systohc', 'w'), flag('debug', 'D'), valued('ul-debug', 'd'), flag('verbose', 'v'), flag('set'),
  flag('noadjfile'), flag('directisa'), flag('test'), valued('date'), valued('delay'), valued('rtc', 'f'), valued('adjfile'),
  flag('systz'), flag('predict'), flag('get'), flag('update-drift'),
];

const EXCLUSIVE_GROUPS: ReadonlyArray<readonly string[]> = [
  ['a', 'r', 's', 'w', 'get', 'predict', 'set', 'systz'],
  ['l', 'u'],
  ['adjfile', 'noadjfile'],
  ['noadjfile', 'update-drift'],
];

type HwclockFunction = 'show' | 'get' | 'set' | 'hctosys' | 'systohc' | 'systz' | 'adjust' | 'predict';

const FUNCTION_OPTIONS: Readonly<Record<string, HwclockFunction>> = {
  a: 'adjust', r: 'show', s: 'hctosys', w: 'systohc', get: 'get', set: 'set', systz: 'systz', predict: 'predict',
};

const CHANGES_THE_TIME: ReadonlySet<HwclockFunction> = new Set(['adjust', 'hctosys', 'systohc', 'set', 'systz']);

export interface HwclockHost {
  systemMicros(): number;
  setSystemMicros(micros: number): string | null;
  setKernelTimezone(): string | null;
  sleepMicros(micros: number): void;
  readonly clock: HostClock;
  parseDate(text: string): number | null;
  openRefusal(path: string): { readonly errno: string; readonly absent: boolean } | null;
  isRtc(path: string): boolean;
  driverOf(path: string): string | null;
  rtcSeconds(): number;
  microsToNextTick(): number;
  setRtcFields(fieldsSeconds: number): void;
  readAdjtime(path: string): string | null;
  writeAdjtime(path: string, text: string): string | null;
  audit(success: boolean): void;
}

class Exit extends Error {
  constructor(readonly status: number) { super(PROGRAM); }
}

interface Control {
  action: HwclockFunction;
  verbose: boolean;
  testing: boolean;
  update: boolean;
  utc: boolean;
  localtime: boolean;
  noAdjfile: boolean;
  adjfile: string;
  rtc: string | null;
  date: string | null;
  delay: number | null;
  universal: boolean;
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
const wholeSeconds = (micros: number): number => Math.floor(micros / US);
const seconds = (micros: number): string => (micros / US).toFixed(6);
const timeval = (micros: number): string => `${wholeSeconds(micros)}.${pad(Math.floor(micros - wholeSeconds(micros) * US), 6)}`;

class Hwclock {
  readonly out: ToolOutput = outputOf();
  private device: string | null = null;
  private adjtime: Adjtime = freshAdjtime();
  private startup = 0;
  private audited = false;

  private readonly control: Control = {
    action: 'show', verbose: false, testing: false, update: false, utc: false, localtime: false, noAdjfile: false,
    adjfile: ADJTIME_PATH, rtc: null, date: null, delay: null, universal: true,
  };

  constructor(private readonly host: HwclockHost) {}

  run(args: readonly string[]): ToolOutput {
    try {
      this.startup = this.host.systemMicros();
      this.parse(args);
      this.finish(this.work());
    } catch (exit) {
      if (!(exit instanceof Exit)) throw exit;
      this.out.exitCode = exit.status;
    }
    return this.out;
  }

  private print(line: string): void { emit(this.out, 'stdout', `${line}\n`); }
  private detail(line: string): void { if (this.control.verbose) this.print(line); }
  private warn(message: string): void { emit(this.out, 'stderr', `${PROGRAM}: ${message}\n`); }

  private fail(message: string): never {
    this.warn(message);
    throw new Exit(1);
  }

  private tryHelp(): never {
    emit(this.out, 'stderr', `Try '${PROGRAM} --help' for more information.\n`);
    throw new Exit(1);
  }

  private finish(status: number): never {
    if (this.audited && !this.control.testing) this.host.audit(status === 0);
    throw new Exit(status);
  }

  private refuseExclusive(letter: string, chosen: Array<string | null>): void {
    EXCLUSIVE_GROUPS.forEach((group, at) => {
      if (!group.includes(letter)) return;
      chosen[at] ??= letter;
      if (chosen[at] === letter) return;
      const names = group.map((member) => ` --${LONG_OPTIONS.find((option) => option.letter === member)?.name ?? member}`);
      this.fail(`mutually exclusive arguments:${names.join('')}`);
    });
  }

  private parse(args: readonly string[]): void {
    const { control } = this;
    const chosen: Array<string | null> = EXCLUSIVE_GROUPS.map(() => null);
    let operands = 0;
    for (const item of shortOptions(args, OPTSTRING, LONG_OPTIONS)) {
      if (item.kind === 'operand') { operands++; continue; }
      if (item.kind !== 'option') {
        emit(this.out, 'stderr', `${getoptDiagnostic(PROGRAM, item)}\n`);
        this.tryHelp();
      }
      this.refuseExclusive(item.letter, chosen);
      this.apply(item.letter, item.argument ?? '');
    }
    if (operands > 0) {
      this.warn(`${operands} too many arguments given`);
      this.tryHelp();
    }
    const dated = control.action === 'set' || control.action === 'predict';
    if (control.update && control.action !== 'set' && control.action !== 'systohc') this.fail('--update-drift requires --set or --systohc');
    if (control.noAdjfile && !control.utc && !control.localtime) this.fail('With --noadjfile, you must specify either --utc or --localtime');
    if (dated && control.date === null) this.fail('--date is required for --set or --predict');
  }

  private apply(letter: string, argument: string): void {
    const { control } = this;
    const action = FUNCTION_OPTIONS[letter];
    if (action !== undefined) {
      control.action = action;
      this.audited = CHANGES_THE_TIME.has(action);
      return;
    }
    switch (letter) {
      case 'h': emit(this.out, 'stdout', HELP); throw new Exit(0);
      case 'V': this.print(VERSION); throw new Exit(0);
      case 'D': this.warn('use --verbose, --debug has been deprecated.'); break;
      case 'v': control.verbose = true; break;
      case 'l': control.localtime = true; break;
      case 'u': control.utc = true; break;
      case 'f': control.rtc = argument; break;
      case 'noadjfile': control.noAdjfile = true; break;
      case 'adjfile': control.adjfile = argument; break;
      case 'update-drift': control.update = true; break;
      case 'date': control.date = argument; break;
      case 'test': control.testing = true; control.verbose = true; break;
      case 'delay': {
        const delay = strtodWhole(argument);
        if (delay === null) this.fail(`invalid --delay argument: '${argument}'`);
        control.delay = delay;
      }
    }
  }

  private dateArgument(): number {
    const { action, date } = this.control;
    if (action !== 'set' && action !== 'predict') return 0;
    const parsed = this.host.parseDate(date ?? '');
    if (parsed === null) this.fail(`invalid date '${date}'`);
    return parsed;
  }

  private work(): number {
    const { control } = this;
    const setTime = this.dateArgument();
    if (control.verbose) {
      this.print(VERSION);
      this.print(`System Time: ${timeval(this.startup)}`);
    }
    if (control.action !== 'systz' && control.action !== 'predict') this.chooseDevice();
    if (!control.noAdjfile && !(control.action === 'systz' && (control.utc || control.localtime))) this.readAdjtime();
    control.universal = control.utc || (!control.localtime && this.adjtime.scale !== 'LOCAL');
    this.detail(`Assuming hardware clock is kept in ${control.universal ? 'UTC' : 'local'} time.`);
    const status = this.manipulate(setTime);
    if (control.testing) this.print('Test mode: nothing was changed.');
    return status;
  }

  private chooseDevice(): void {
    this.device = this.openDevice();
    if (this.device !== null) {
      this.detail('Using the rtc interface to the clock.');
      return;
    }
    this.detail('No usable clock interface found.');
    this.warn('Cannot access the Hardware Clock via any known method.');
    if (!this.control.verbose) this.warn('Use the --verbose option to see the details of our search for an access method.');
    this.finish(1);
  }

  private openDevice(): string | null {
    const { rtc } = this.control;
    if (rtc !== null) return this.host.openRefusal(rtc) === null ? rtc : null;
    for (const path of RTC_DEVICES) {
      this.detail(`Trying to open: ${path}`);
      const refusal = this.host.openRefusal(path);
      if (refusal === null) return path;
      if (refusal.absent) continue;
      if (this.control.verbose) this.warn(`cannot open ${path}: ${refusal.errno}`);
      return null;
    }
    return null;
  }

  private readAdjtime(): void {
    const text = this.host.readAdjtime(this.control.adjfile);
    if (text === null) return;
    const { adjtime, unrecognizedThirdLine } = parseAdjtime(text);
    this.adjtime = adjtime;
    if (unrecognizedThirdLine) this.warn("Warning: unrecognized third line in adjtime file\n(Expected: `UTC' or `LOCAL' or nothing.)");
    this.detail(`Last drift adjustment done at ${adjtime.lastAdjustment} seconds after 1969`);
    this.detail(`Last calibration done at ${adjtime.lastCalibration} seconds after 1969`);
    this.detail(`Hardware clock is on ${{ UTC: 'UTC', LOCAL: 'local', UNKNOWN: 'unknown' }[adjtime.scale]} time`);
  }

  private manipulate(setTime: number): number {
    const { control, adjtime } = this;
    const { action } = control;
    if ((action === 'set' || action === 'systohc' || action === 'adjust') && (adjtime.scale === 'UTC') !== control.universal) {
      adjtime.scale = control.universal ? 'UTC' : 'LOCAL';
      adjtime.dirty = true;
    }
    if (action === 'predict') return this.predict(setTime);
    if (action === 'systz') return this.setSystemClock(this.startup);

    let hardware = 0;
    let readAt = 0;
    let drift = 0;
    let atStartup = 0;
    if ((action !== 'set' && action !== 'systohc') || control.update) {
      if (!this.waitForTick()) return 1;
      const read = this.readHardwareClock();
      readAt = this.host.systemMicros();
      drift = this.driftSince(read);
      hardware = action === 'show' ? read * US : read * US + drift;
      atStartup = hardware + this.startup - readAt;
    }
    if (action === 'show' || action === 'get') return this.display(atStartup);
    if (action === 'hctosys') return this.setSystemClock(hardware);
    if (action === 'set') {
      this.setExactly(setTime, this.startup);
      if (!control.noAdjfile) this.calibrate(setTime * US, atStartup);
    } else if (action === 'systohc') {
      const now = this.host.systemMicros();
      this.setExactly(wholeSeconds(now), wholeSeconds(now) * US);
      if (!control.noAdjfile) this.calibrate(now, hardware);
    } else if (wholeSeconds(drift) > 0 || wholeSeconds(drift) < -1) this.adjust(hardware, readAt);
    else this.print('Needed adjustment is less than one second, so not setting clock.');
    return !control.noAdjfile && adjtime.dirty ? this.saveAdjtime() : 0;
  }

  private predict(setTime: number): number {
    const predicted = setTime * US - this.driftSince(setTime);
    this.detail(`Target date:   ${setTime}`);
    this.detail(`Predicted RTC: ${wholeSeconds(predicted)}`);
    return this.display(predicted);
  }

  private display(micros: number): number {
    this.print(isoTimestamp(wholeSeconds(micros), this.host.clock, { separator: ' ', micros: Math.floor(micros - wholeSeconds(micros) * US) }));
    return 0;
  }

  private waitForTick(): boolean {
    const device = this.device ?? RTC_DEVICES[0];
    this.detail('Waiting for clock tick...');
    if (this.host.isRtc(device)) {
      this.host.sleepMicros(this.host.microsToNextTick());
      this.detail('...got clock tick');
      return true;
    }
    this.detail(`ioctl(${RTC_FD}, RTC_UIE_ON, 0): Inappropriate ioctl for device`);
    this.detail(`Waiting in loop for time from ${device} to change`);
    this.warn(`ioctl(RTC_RD_TIME) to ${device} to read the time failed: Inappropriate ioctl for device`);
    this.detail('...synchronization failed');
    return false;
  }

  private readHardwareClock(): number {
    const fields = new Date(this.host.rtcSeconds() * 1000);
    const [year, month, day] = [fields.getUTCFullYear(), fields.getUTCMonth(), fields.getUTCDate()];
    const [hour, minute, second] = [fields.getUTCHours(), fields.getUTCMinutes(), fields.getUTCSeconds()];
    const shown = `${String(year).padStart(4)}/${pad(month + 1)}/${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
    this.detail(`Time read from Hardware Clock: ${shown}`);
    const read = this.control.universal
      ? this.host.rtcSeconds()
      : this.host.clock.mktime({ year, mon: month, mday: day, hour, min: minute, sec: second });
    this.detail(`Hw clock time : ${shown} = ${read} seconds since 1969`);
    return read;
  }

  private driftSince(systime: number): number {
    const elapsed = systime - this.adjtime.lastAdjustment;
    const drift = Math.floor(((elapsed * this.adjtime.driftFactor) / SECONDS_PER_DAY + this.adjtime.notAdjusted) * US);
    this.detail(`Time since last adjustment is ${elapsed} second${elapsed === 1 ? '' : 's'}`);
    this.detail(`Calculated Hardware Clock drift is ${timeval(drift)} seconds`);
    return drift;
  }

  private setExactly(wanted: number, reference: number): void {
    const delay = Math.trunc(this.settingDelay() * US);
    this.detail(`Using delay: ${seconds(delay)} seconds`);
    let target = reference + delay;
    let tolerance = 1000;
    let increment = 1000;
    let now = this.host.systemMicros();
    while (now < target || now - target > tolerance) {
      if (now < target) this.host.sleepMicros(target - now);
      else {
        this.detail(`missed it - ${timeval(now)} is too far past ${timeval(target)} (${seconds(now - target)} > ${seconds(tolerance)})`);
        tolerance += increment;
        increment *= 2;
        const offset = target - wholeSeconds(target) * US;
        const within = now - wholeSeconds(now) * US;
        target = (wholeSeconds(now) + (within < offset ? 0 : 1)) * US + offset;
      }
      now = this.host.systemMicros();
    }
    const fresh = wanted + Math.ceil((now - reference - delay) / US);
    this.detail(`${timeval(now)} is close enough to ${timeval(target)} (${seconds(now - target)} < ${seconds(tolerance)})`);
    this.detail(`Set RTC to ${fresh} (${wanted} + ${fresh - wanted}; refsystime = ${timeval(reference)})`);
    this.setHardwareClock(fresh);
  }

  private settingDelay(): number {
    if (this.control.delay !== null && this.control.delay !== -1) return this.control.delay;
    const driver = this.device === null ? null : this.host.driverOf(this.device);
    if (driver === null) return CMOS_DELAY_SECONDS;
    this.detail(`RTC type: '${driver}'`);
    return driver === 'rtc_cmos' ? CMOS_DELAY_SECONDS : 0;
  }

  private setHardwareClock(time: number): void {
    const local = this.host.clock.localTime(time);
    const fields = this.control.universal ? time : Date.UTC(local.year, local.mon, local.mday, local.hour, local.min, local.sec) / 1000;
    const shown = new Date(fields * 1000).toISOString().slice(11, 19);
    this.detail(`Setting Hardware Clock to ${shown} = ${time} seconds since 1969`);
    if (this.control.testing) return;
    const device = this.device ?? RTC_DEVICES[0];
    if (!this.host.isRtc(device)) {
      this.warn(`ioctl(RTC_SET_TIME) to ${device} to set the time failed: Inappropriate ioctl for device`);
      this.finish(1);
    }
    this.host.setRtcFields(fields);
    this.detail('ioctl(RTC_SET_TIME) was successful.');
  }

  private setSystemClock(micros: number): number {
    const { universal, action, testing } = this.control;
    const hctosys = action === 'hctosys';
    const local = this.host.clock.localTime(wholeSeconds(micros));
    const offset = Date.UTC(local.year, local.mon, local.mday, local.hour, local.min, local.sec) / 1000 - wholeSeconds(micros);
    const minutesWest = offset === 0 ? 0 : Math.trunc(-offset / 60);
    if (universal) {
      this.detail('Calling settimeofday(NULL, 0) to lock the warp_clock function.');
      if (minutesWest !== 0) this.detail(`Calling settimeofday(NULL, ${minutesWest}) to set the kernel timezone.`);
    } else this.detail(`Calling settimeofday(NULL, ${minutesWest}) to warp System time, set PCIL and the kernel tz.`);
    if (hctosys) this.detail(`Calling settimeofday(${timeval(micros)}, NULL) to set the System time.`);
    if (testing) return 0;
    const refused = this.host.setKernelTimezone() ?? (hctosys ? this.host.setSystemMicros(micros) : null);
    if (refused === null) return 0;
    this.warn(`settimeofday() failed: ${refused}`);
    return 1;
  }

  private calibrate(now: number, hardware: number): void {
    const { adjtime } = this;
    if (!this.control.update) this.detail('Not adjusting drift factor because the --update-drift option was not used.');
    else if (adjtime.lastCalibration === 0) {
      this.detail('Not adjusting drift factor because last calibration time is zero,\nso history is bad and calibration startover is necessary.');
    } else if (wholeSeconds(hardware) - adjtime.lastCalibration < CALIBRATION_MIN_SECONDS) {
      this.detail('Not adjusting drift factor because it has been less than four hours since the last calibration.');
    } else this.updateDrift(now, hardware);
    adjtime.lastCalibration = wholeSeconds(now);
    adjtime.lastAdjustment = wholeSeconds(now);
    adjtime.notAdjusted = 0;
    adjtime.dirty = true;
  }

  private updateDrift(now: number, hardware: number): void {
    const { adjtime } = this;
    const drifted = (now - hardware) / US;
    const past = now / US - adjtime.lastCalibration;
    const change = drifted / (past / SECONDS_PER_DAY);
    const factor = adjtime.driftFactor + change;
    if (Math.abs(factor) > MAX_DRIFT) {
      this.detail(`Clock drift factor was calculated as ${factor.toFixed(6)} seconds/day.\nIt is far too much. Resetting to zero.`);
      adjtime.driftFactor = 0;
      return;
    }
    this.detail(`Clock drifted ${drifted.toFixed(6)} seconds in the past ${past.toFixed(6)} seconds\n`
      + `in spite of a drift factor of ${adjtime.driftFactor.toFixed(6)} seconds/day.\n`
      + `Adjusting drift factor by ${change.toFixed(6)} seconds/day`);
    adjtime.driftFactor = factor;
  }

  private adjust(hardware: number, readAt: number): void {
    const { adjtime } = this;
    if (adjtime.lastAdjustment === 0) {
      this.detail('Not setting clock because last adjustment time is zero, so history is bad.');
    } else if (Math.abs(adjtime.driftFactor) > MAX_DRIFT) {
      this.detail(`Not setting clock because drift factor ${adjtime.driftFactor.toFixed(6)} is far too high.`);
    } else {
      const whole = wholeSeconds(hardware);
      this.setExactly(whole, readAt - (hardware - whole * US));
      adjtime.lastAdjustment = whole;
      adjtime.notAdjusted = 0;
      adjtime.dirty = true;
    }
  }

  private saveAdjtime(): number {
    const { adjfile, testing } = this.control;
    const content = formatAdjtime(this.adjtime);
    this.detail(`New ${adjfile} data:\n${content.replace(/\n$/, '')}`);
    const refused = testing ? null : this.host.writeAdjtime(adjfile, content);
    if (refused === null) return 0;
    this.warn(`cannot open ${adjfile}: ${refused}`);
    return 1;
  }
}

export const runHwclock = (args: readonly string[], host: HwclockHost): ToolOutput => new Hwclock(host).run(args);
