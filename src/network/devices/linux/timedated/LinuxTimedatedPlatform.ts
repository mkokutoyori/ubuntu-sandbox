import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import type { OperationResult } from '../LinuxServiceManager';
import { decalageA, formatOffset } from '../time/TimezoneDatabase';
import { ADJTIME_PATH } from '../hwclock/Adjtime';
import { Timedated, type NtpUnit } from './Timedated';

const NTP_UNITS = ['chrony.service', 'systemd-timesyncd.service'];

const failureOf = (result: OperationResult): string | null => (result.ok ? null : result.error ?? 'Operation failed');

export function timedatedOf({ machineExecutor: executor }: LinuxCommandExecutor): Timedated {
  const { vfs, identity, serviceMgr } = executor;
  let daemonPid: number | null = null;
  const effect = <A extends unknown[]>(run: (...args: A) => void) => (...args: A): void => {
    if (!executor.rehearsesPolkit) run(...args);
  };
  const operation = (run: (name: string, on: boolean) => OperationResult) => (name: string, on: boolean): string | null =>
    (executor.rehearsesPolkit ? null : failureOf(run(name, on)));
  return new Timedated({
    authorize: (action, interactive) => executor.askPolkit(action, interactive),
    zone: () => identity.timezone,
    setZone: effect((zone: string) => {
      identity.setTimezone(zone);
      serviceMgr.rearmTimers('timezone');
      const target = `/usr/share/zoneinfo/${zone}`;
      if (!vfs.exists(target)) {
        vfs.mkdirp(target.slice(0, target.lastIndexOf('/')), 0o755, 0, 0);
        vfs.writeFile(target, `TZif2 ${zone} ${formatOffset(decalageA(zone, executor.wallClockMs()))}\n`, 0, 0, 0o022);
      }
      if (vfs.existsNoFollow('/etc/localtime')) vfs.deleteFile('/etc/localtime');
      vfs.createSymlink('/etc/localtime', `..${target}`, 0, 0);
      vfs.writeFile('/etc/timezone', `${zone}\n`, 0, 0, 0o022);
    }),
    systemClockMs: () => executor.wallClockMs(),
    setSystemClockMs: effect((epochMs: number) => executor.setSystemTime(epochMs)),
    hardwareClockFieldsMs: () => executor.realTimeClock.readMs(),
    syncHardwareClock: effect(() => executor.syncHardwareClock()),
    clockSynchronized: () => executor.clockSynchronized(),
    readAdjtime: () => vfs.readFile(ADJTIME_PATH),
    writeAdjtime: effect((text: string | null) => {
      if (text === null) vfs.deleteFile(ADJTIME_PATH);
      else vfs.writeFile(ADJTIME_PATH, text, 0, 0, 0o022);
    }),
    ntpUnits: () => NTP_UNITS.flatMap((name): NtpUnit[] => {
      const unit = serviceMgr.status(name);
      if (unit === null || unit.enabled === 'masked') return [];
      return [{ name, loaded: true, active: unit.state !== 'inactive' && unit.state !== 'failed', enabled: unit.enabled === 'enabled' }];
    }),
    enableUnit: operation((name, on) => {
      const result = on ? serviceMgr.enable(name) : serviceMgr.disable(name);
      if (result.ok) serviceMgr.daemonReload();
      return result;
    }),
    startUnit: operation((name, on) => (on ? serviceMgr.start(name) : serviceMgr.stop(name))),
    journal: effect((message: string) => {
      daemonPid ??= executor.logMgr.allocatePid();
      executor.logMgr.logDaemon('systemd-timedated', message, daemonPid, 'systemd-timedated');
    }),
  });
}
