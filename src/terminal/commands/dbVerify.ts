import type { HostCapableDevice } from '@/network';
import type { EnvironmentLookup } from '@/database/oracle/nls/ClientNls';
import { runDbVerify, type DbVerifyFile } from '@/database/oracle/dbverify/DbVerify';
import { DEFAULT_HOST_CLOCK, hostBannerTime } from '@/database/oracle/time/OracleHostClock';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { openClientSession } from './clientLogon';
import type { ClientStreamsRun } from './ClientStreams';
import { ClientStreams } from './ClientStreams';
import { getOracleDatabase, hostClockOf } from './database';

export interface DbVerifyFiles {
  open(path: string): DbVerifyFile;
  write(path: string, content: string): boolean;
}

export function runDbv(
  device: HostCapableDevice, args: readonly string[], files: DbVerifyFiles, environment: EnvironmentLookup, caller: OsSecurityContext | undefined,
): ClientStreamsRun {
  const run = runDbVerify(args, {
    environment, startedOn: hostBannerTime(hostClockOf(device) ?? DEFAULT_HOST_CLOCK),
    open: (path) => files.open(path), write: (path, content) => files.write(path, content),
    storage: () => getOracleDatabase(device.getId()).storage,
    logonRefusal: (credentials) => {
      const logon = openClientSession(device, [credentials], caller);
      if (logon.ok === false) return logon.messages[0] ?? '';
      logon.session.disconnect();
      return null;
    },
  });
  const streams = new ClientStreams();
  streams.stderr(run.stderr);
  return streams.exit(run.exitCode);
}
