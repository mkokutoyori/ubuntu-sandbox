import { TimeZone } from '@/network/core/time/TimeZone';
import { abbreviationInTzdata } from '../time/TimezoneDatabase';
import { parseGnuDate } from '@/network/core/time/GnuDateInput';
import { strerror } from '@/network/core/Errno';
import { hostClock } from '../audit/tools/AuditHostClock';
import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import type { HwclockHost } from './HwclockTool';

const RTC_DEVICE_TYPE = 'rtc';
const CHANGE_SYSTEM_TIME = 'change-system-time';

export function hwclockHostOf(executor: LinuxCommandExecutor): HwclockHost {
  const { vfs, realTimeClock: rtc } = executor;
  const { uid } = executor.currentPathActor();
  const zone = executor.localZone();
  const path = (file: string) => executor.pathAsCurrentUser(file);
  const refusedToUsers = uid === 0 ? null : strerror('EPERM');
  return {
    clock: hostClock(zone),
    systemMicros: () => Math.round(executor.commandClockMs() * 1000),
    setSystemMicros: (micros) => {
      if (refusedToUsers === null) executor.setSystemTime(micros / 1000);
      return refusedToUsers;
    },
    setKernelTimezone: () => refusedToUsers,
    sleepMicros: (micros) => executor.waitInCommand(micros / 1e6),
    parseDate: (text) => {
      const parsed = parseGnuDate(text, { nowMs: executor.commandClockMs(), zone: TimeZone.parse(zone), abbreviationAt: abbreviationInTzdata });
      return parsed === null ? null : Math.floor(parsed / 1000);
    },
    openRefusal: (file) => {
      const target = path(file);
      const errno = target.openRefusal();
      return errno === null ? null : { errno, absent: errno === strerror('ENOENT') };
    },
    isRtc: (file) => vfs.resolveInode(path(file).value)?.deviceType === RTC_DEVICE_TYPE,
    driverOf: (file) => {
      const name = vfs.readFile(`/sys/class/rtc/${file.slice(file.lastIndexOf('/') + 1)}/name`);
      return name === null ? null : name.split(/[ \n]/)[0];
    },
    rtcSeconds: () => rtc.readSeconds(),
    microsToNextTick: () => rtc.untilNextUpdateMs() * 1000,
    setRtcFields: (fields) => rtc.setMs(fields * 1000 + 500),
    readAdjtime: (file) => (path(file).openRefusal() === null ? vfs.readFile(path(file).value) : null),
    writeAdjtime: (file, text) => executor.replaceFileAsCurrentUser(path(file).value, text),
    audit: (success) => { if (uid === 0) executor.recordAuditOperation('USYS_CONFIG', CHANGE_SYSTEM_TIME, '/usr/sbin/hwclock', success); },
  };
}
