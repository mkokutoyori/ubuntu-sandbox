/**
 * V$DATABASE — database identity, log/open mode, supplemental-log
 * flags, control-file type, all derived from the live instance.
 */



import { brokerConfigurationOf } from '../dataguard/broker/BrokerConfiguration';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'V$DATABASE',
  comment: 'Database information',
  query({ instance }) {
    const supp = instance.supplementalLog;
    const yesNo = (flag: boolean) => (flag ? 'YES' : 'NO');
    const created = new Date(instance.getRuntimeState().startedAt).toISOString();
    const dbid = instance.getDbId();
    const incarnation = instance.getCurrentIncarnation();
    const brokerManaged = instance.brokerRunning && brokerConfigurationOf(instance).enabled;
    const openMode = instance.state !== 'OPEN' ? 'MOUNTED'
      : instance.databaseRole === 'PHYSICAL STANDBY'
        ? (instance.managedRecoveryActive ? 'READ ONLY WITH APPLY' : 'READ ONLY')
        : instance.openReadOnly ? 'READ ONLY' : 'READ WRITE';
    return queryResult(
      [
        { name: 'DBID', dataType: oracleNumber(10) },
        { name: 'NAME', dataType: oracleVarchar2(9) },
        { name: 'CREATED', dataType: oracleDate() },
        { name: 'RESETLOGS_CHANGE#', dataType: oracleNumber(20) },
        { name: 'RESETLOGS_TIME', dataType: oracleDate() },
        { name: 'PRIOR_RESETLOGS_CHANGE#', dataType: oracleNumber(20) },
        { name: 'PRIOR_RESETLOGS_TIME', dataType: oracleDate() },
        { name: 'LOG_MODE', dataType: oracleVarchar2(12) },
        { name: 'CHECKPOINT_CHANGE#', dataType: oracleNumber(20) },
        { name: 'ARCHIVE_CHANGE#', dataType: oracleNumber(20) },
        { name: 'CONTROLFILE_TYPE', dataType: oracleVarchar2(7) },
        { name: 'CONTROLFILE_CREATED', dataType: oracleDate() },
        { name: 'CONTROLFILE_SEQUENCE#', dataType: oracleNumber(20) },
        { name: 'CONTROLFILE_CHANGE#', dataType: oracleNumber(20) },
        { name: 'CONTROLFILE_TIME', dataType: oracleDate() },
        { name: 'OPEN_RESETLOGS', dataType: oracleVarchar2(11) },
        { name: 'VERSION_TIME', dataType: oracleDate() },
        { name: 'OPEN_MODE', dataType: oracleVarchar2(20) },
        { name: 'PROTECTION_MODE', dataType: oracleVarchar2(20) },
        { name: 'PROTECTION_LEVEL', dataType: oracleVarchar2(20) },
        { name: 'REMOTE_ARCHIVE', dataType: oracleVarchar2(8) },
        { name: 'ACTIVATION#', dataType: oracleNumber(20) },
        { name: 'SWITCHOVER#', dataType: oracleNumber(20) },
        { name: 'DATABASE_ROLE', dataType: oracleVarchar2(16) },
        { name: 'ARCHIVELOG_CHANGE#', dataType: oracleNumber(20) },
        { name: 'ARCHIVELOG_COMPRESSION', dataType: oracleVarchar2(8) },
        { name: 'SWITCHOVER_STATUS', dataType: oracleVarchar2(20) },
        { name: 'DATAGUARD_BROKER', dataType: oracleVarchar2(8) },
        { name: 'GUARD_STATUS', dataType: oracleVarchar2(7) },
        { name: 'SUPPLEMENTAL_LOG_DATA_MIN', dataType: oracleVarchar2(8) },
        { name: 'SUPPLEMENTAL_LOG_DATA_PK', dataType: oracleVarchar2(3) },
        { name: 'SUPPLEMENTAL_LOG_DATA_UI', dataType: oracleVarchar2(3) },
        { name: 'FORCE_LOGGING', dataType: oracleVarchar2(39) },
        { name: 'PLATFORM_ID', dataType: oracleNumber(10) },
        { name: 'PLATFORM_NAME', dataType: oracleVarchar2(101) },
        { name: 'RECOVERY_TARGET_INCARNATION#', dataType: oracleNumber(10) },
        { name: 'LAST_OPEN_INCARNATION#', dataType: oracleNumber(10) },
        { name: 'CURRENT_SCN', dataType: oracleNumber(20) },
        { name: 'FLASHBACK_ON', dataType: oracleVarchar2(18) },
        { name: 'SUPPLEMENTAL_LOG_DATA_FK', dataType: oracleVarchar2(3) },
        { name: 'SUPPLEMENTAL_LOG_DATA_ALL', dataType: oracleVarchar2(3) },
        { name: 'DB_UNIQUE_NAME', dataType: oracleVarchar2(30) },
        { name: 'STANDBY_BECAME_PRIMARY_SCN', dataType: oracleNumber(20) },
        { name: 'FS_FAILOVER_MODE', dataType: oracleVarchar2(19) },
        { name: 'FS_FAILOVER_STATUS', dataType: oracleVarchar2(22) },
        { name: 'FS_FAILOVER_CURRENT_TARGET', dataType: oracleVarchar2(30) },
        { name: 'FS_FAILOVER_THRESHOLD', dataType: oracleNumber(10) },
        { name: 'FS_FAILOVER_OBSERVER_PRESENT', dataType: oracleVarchar2(7) },
        { name: 'FS_FAILOVER_OBSERVER_HOST', dataType: oracleVarchar2(512) },
        { name: 'CONTROLFILE_CONVERTED', dataType: oracleVarchar2(3) },
        { name: 'PRIMARY_DB_UNIQUE_NAME', dataType: oracleVarchar2(30) },
        { name: 'SUPPLEMENTAL_LOG_DATA_PL', dataType: oracleVarchar2(3) },
        { name: 'MIN_REQUIRED_CAPTURE_CHANGE#', dataType: oracleNumber(20) },
        { name: 'CDB', dataType: oracleVarchar2(3) },
        { name: 'CON_ID', dataType: oracleNumber(10) },
        { name: 'PENDING_ROLE_CHANGE_TASKS', dataType: oracleVarchar2(512) },
        { name: 'CON_DBID', dataType: oracleNumber(10) },
        { name: 'FORCE_FULL_DB_CACHING', dataType: oracleVarchar2(3) },
        { name: 'SUPPLEMENTAL_LOG_DATA_SR', dataType: oracleVarchar2(3) },
        { name: 'GOLDENGATE_BLOCKING_MODE', dataType: oracleVarchar2(8) },
      ],
      [[
        dbid, instance.databaseName, created, incarnation.resetScn, incarnation.resetTime, 1, created,
        instance.archiveLogMode ? 'ARCHIVELOG' : 'NOARCHIVELOG',
        instance.getCheckpointScn(), instance.archiveLogMode ? instance.getCheckpointScn() : 0,
        instance.databaseRole === 'PRIMARY' ? instance.controlFile.origin : 'STANDBY', created, instance.controlFileSequence, instance.getCheckpointScn(), instance.getCheckpointTime(),
        instance.openResetlogsState, created, openMode,
        instance.protectionMode, instance.protectionLevel, 'ENABLED',
        instance.getActivationId(), instance.getActivationId(), instance.databaseRole,
        instance.archiveLogMode ? instance.getCheckpointScn() : 0, 'DISABLED',
        instance.switchoverStatus, brokerManaged ? 'ENABLED' : 'DISABLED', 'NONE',
        supp.min, yesNo(supp.pk), yesNo(supp.ui),
        yesNo(instance.forceLogging), 13, 'Linux x86 64-bit', incarnation.key, incarnation.key,
        openMode === 'MOUNTED' && instance.databaseRole === 'PRIMARY' ? 0 : instance.scnForQuery(), instance.flashbackMode,
        yesNo(supp.fk), yesNo(supp.all), instance.getParameter('db_unique_name') ?? instance.databaseName, instance.becamePrimaryScn,
        'DISABLED', 'DISABLED', null, 0, null, null, 'NO', null, 'NO', null,
        'YES', 0, 'NOT APPLICABLE', dbid, 'NO', 'NO', 'DISABLED',
      ]]
    );
  },
});
