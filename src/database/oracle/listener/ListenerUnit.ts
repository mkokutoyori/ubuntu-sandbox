import { DEFAULT_LISTENER } from './ListenerConfiguration';
import type { SystemdUnitSpec } from '@/network/devices/linux/service/InstalledUnit';

const RESTART_UNIT = 'oracle-ohasd.service';

export function listenerUnitName(sid: string, listener: string): string {
  return listener === DEFAULT_LISTENER ? `oracle-listener-${sid}` : `oracle-listener-${sid}-${listener.toLowerCase()}`;
}

export function listenerUnit(sid: string, listener: string, port: number): SystemdUnitSpec {
  const named = listener === DEFAULT_LISTENER ? '' : ` ${listener}`;
  return {
    name: listenerUnitName(sid, listener),
    description: `Oracle TNS Listener (SID=${sid})`,
    execStart: '/u01/app/oracle/product/19c/dbhome_1/bin/lsnrctl start' + named,
    execStop:  '/u01/app/oracle/product/19c/dbhome_1/bin/lsnrctl stop' + named,
    user: 'oracle',
    after: [RESTART_UNIT],
    partOf: RESTART_UNIT,
    wantedBy: RESTART_UNIT,
    listener: {
      processName: 'tnslsnr',
      daemonCommand: '/u01/app/oracle/product/19c/dbhome_1/bin/tnslsnr ' + listener + ' -inherit',
      sockets: [{ port, protocol: 'tcp' }],
    },
  };
}
