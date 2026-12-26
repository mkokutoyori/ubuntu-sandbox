import type { LinuxCommandExecutor } from '../../../LinuxCommandExecutor';
import { listerTimezones } from '../../../time/TimezoneDatabase';
import { timedatedOf } from '../../../timedated/LinuxTimedatedPlatform';
import { USEC_PER_MSEC } from '../../SystemdTime';
import type { BusService } from '../BusObject';
import type { BusValue } from '../BusValue';
import { singleObject } from '../SingleObject';
import { TIMEDATE1 } from '../SystemdVtables';

export function timedateBusService(executor: LinuxCommandExecutor): BusService {
  const daemon = timedatedOf(executor);
  const read = (name: string): BusValue | undefined => {
    const status = daemon.status();
    switch (name) {
      case 'Timezone': return status.timezone;
      case 'LocalRTC': return status.localRtc;
      case 'CanNTP': return status.canNtp;
      case 'NTP': return status.ntp;
      case 'NTPSynchronized': return status.ntpSynchronized;
      case 'TimeUSec': return Math.floor(status.timeMs * USEC_PER_MSEC);
      case 'RTCTimeUSec': return Math.floor(status.rtcTimeMs * USEC_PER_MSEC);
      default: return undefined;
    }
  };
  return singleObject('org.freedesktop.timedate1', TIMEDATE1, read, {
    SetTime: ([usec, relative, interactive], caller) => {
      const base = relative === true ? daemon.status().timeMs : 0;
      return daemon.setTime(base + Number(usec) / USEC_PER_MSEC, interactive === true || caller.interactive) ?? [];
    },
    SetTimezone: ([zone, interactive], caller) => daemon.setTimezone(zone as string, interactive === true || caller.interactive) ?? [],
    SetLocalRTC: ([local, fix, interactive], caller) => daemon.setLocalRtc(local === true, fix === true, interactive === true || caller.interactive) ?? [],
    SetNTP: ([enable, interactive], caller) => daemon.setNtp(enable === true, interactive === true || caller.interactive) ?? [],
    ListTimezones: () => [listerTimezones()],
  });
}
