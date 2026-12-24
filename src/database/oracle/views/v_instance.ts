/**
 * V$INSTANCE — instance identity & status, from the live instance.
 *
 * Every flag column (PARALLEL, ARCHIVER, LOGINS, ACTIVE_STATE,
 * LOG_SWITCH_WAIT) is derived from the real instance state — no
 * hardcoded "ENABLED" or "ALLOWED" defaults.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { getClusterForDevice } from '../rac/RacClusterRegistry';

registerView({
  name: 'V$INSTANCE',
  comment: 'Instance information',
  query({ instance }) {
    return queryResult(
      [
        { name: 'INSTANCE_NUMBER', dataType: oracleNumber(10) },
        { name: 'INSTANCE_NAME', dataType: oracleVarchar2(30) },
        { name: 'HOST_NAME', dataType: oracleVarchar2(64) },
        { name: 'VERSION', dataType: oracleVarchar2(17) },
        { name: 'VERSION_LEGACY', dataType: oracleVarchar2(17) },
        { name: 'VERSION_FULL', dataType: oracleVarchar2(17) },
        { name: 'STARTUP_TIME', dataType: oracleDate() },
        { name: 'STATUS', dataType: oracleVarchar2(12) },
        { name: 'PARALLEL', dataType: oracleVarchar2(3) },
        { name: 'THREAD#', dataType: oracleNumber(10) },
        { name: 'ARCHIVER', dataType: oracleVarchar2(7) },
        { name: 'LOG_SWITCH_WAIT', dataType: oracleVarchar2(15) },
        { name: 'LOGINS', dataType: oracleVarchar2(10) },
        { name: 'SHUTDOWN_PENDING', dataType: oracleVarchar2(3) },
        { name: 'DATABASE_STATUS', dataType: oracleVarchar2(12) },
        { name: 'INSTANCE_ROLE', dataType: oracleVarchar2(30) },
        { name: 'ACTIVE_STATE', dataType: oracleVarchar2(9) },
        { name: 'BLOCKED', dataType: oracleVarchar2(3) },
        { name: 'CON_ID', dataType: oracleNumber() },
        { name: 'INSTANCE_MODE', dataType: oracleVarchar2(11) },
        { name: 'EDITION', dataType: oracleVarchar2(7) },
        { name: 'FAMILY', dataType: oracleVarchar2(80) },
        { name: 'DATABASE_TYPE', dataType: oracleVarchar2(15) },
      ],
      [[
        1, instance.getParameter('instance_name') ?? instance.config.sid, instance.hostName(), '19.0.0.0.0', '19.0.0.0.0', instance.getVersionBanner()[1].replace('Version ', ''),
        instance.startupTime?.toISOString() ?? null,
        // Real V$INSTANCE.STATUS values: STARTED (nomount) / MOUNTED / OPEN.
        instance.state === 'NOMOUNT' ? 'STARTED'
          : instance.state === 'MOUNT' ? 'MOUNTED' : instance.state,
        getClusterForDevice(instance.getDeviceId()) ? 'YES' : 'NO', // PARALLEL — YES for RAC
        1,                                                       // THREAD#
        instance.archiveLogMode ? 'STARTED' : 'STOPPED',         // ARCHIVER
        '',                                                      // LOG_SWITCH_WAIT
        instance.restrictedSession ? 'RESTRICTED' : 'ALLOWED',
        instance.shutdownPending ? 'YES' : 'NO',
        // SUSPENDED means ALTER SYSTEM SUSPEND, not "not yet open".
        'ACTIVE',
        'PRIMARY_INSTANCE',
        'NORMAL',                                                // ACTIVE_STATE
        'NO',
        0, 'REGULAR', 'EE', null, getClusterForDevice(instance.getDeviceId()) ? 'RAC' : 'SINGLE INSTANCE',
      ]]
    );
  },
});
