/**
 * V$ARCHIVE_DEST — archive log destinations from `log_archive_dest_*`
 * init parameters, with the 43 columns of Oracle Database Free 23.26.4.
 *
 * Bound to the live parameter store via `oracle.instance.parameter-changed`.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { readArchiveDestinations } from '../dataguard/ArchiveDestination';

function validType(raw: string): string {
  const first = /VALID_FOR\s*=\s*\(\s*([A-Z_]+)/i.exec(raw)?.[1]?.toUpperCase();
  if (first === 'ONLINE_LOGFILE' || first === 'ONLINE_LOGFILES') return 'ONLINE_LOGFILE';
  if (first === 'STANDBY_LOGFILE' || first === 'STANDBY_LOGFILES') return 'STANDBY_LOGFILE';
  return 'ALL_LOGFILES';
}

registerView({
  name: 'V$ARCHIVE_DEST',
  comment: 'Archive log destination configuration',
  query({ instance, runtime }) {
    const rows: (string | number | Date | null)[][] = [];
    const lastArchived = runtime.archivedLogs[runtime.archivedLogs.length - 1]?.sequence ?? 0;
    for (const dest of readArchiveDestinations(instance.getAllParameters())) {
      const i = dest.destId;
      const unset = dest.kind === 'UNSET';
      const service = dest.kind === 'SERVICE';
      const etat = instance.getTransportState(i);
      const status = unset ? 'INACTIVE'
        : dest.state === 'DEFER' ? 'DEFERRED'
          : etat?.status === 'ERROR' ? 'ERROR'
            : 'VALID';
      const sequence = unset ? 0 : service ? etat?.sequence ?? 0 : etat?.sequence ?? lastArchived;
      rows.push([
        i, `LOG_ARCHIVE_DEST_${i}`, status, dest.binding, 'SYSTEM', service ? 'STANDBY' : 'PRIMARY',
        service ? 'LGWR' : 'ARCH', unset ? 'INACTIVE' : 'ACTIVE', unset ? null : dest.target,
        sequence, unset ? 0 : dest.reopenSeconds, 0, 0, service ? 'LGWR' : 'ARCH', 'NO', etat?.failedAtMs === undefined ? null : new Date(etat.failedAtMs), 0, 0, 0, 0,
        etat?.error ?? null, 'NONE', 'NONE', 'NONE', 0, 0, 0,
        unset ? 'UNASSIGNED' : service && dest.transport === 'ASYNC' ? 'ASYNCHRONOUS' : 'SYNCHRONOUS', 0,
        dest.affirm ? 'YES' : 'NO', 'PUBLIC', unset ? 'UNKNOWN' : 'YES',
        unset ? 'ALL_LOGFILES' : validType(dest.raw),
        dest.validRole === 'ALL_ROLES' ? 'ALL_ROLES' : dest.validRole,
        dest.dbUniqueName ?? 'NONE', 'NO', 'DISABLE', 0, 0, 'DISABLE', 'UNKNOWN', 0, 0,
      ]);
    }
    return queryResult(
      [
        col.num('DEST_ID'),
        col.str('DEST_NAME', 256),
        col.str('STATUS', 9),
        col.str('BINDING', 9),
        col.str('NAME_SPACE', 7),
        col.str('TARGET', 16),
        col.str('ARCHIVER', 10),
        col.str('SCHEDULE', 8),
        col.str('DESTINATION', 256),
        col.num('LOG_SEQUENCE'),
        col.num('REOPEN_SECS'),
        col.num('DELAY_MINS'),
        col.num('NET_TIMEOUT'),
        col.str('PROCESS', 10),
        col.str('REGISTER', 3),
        col.date('FAIL_DATE'),
        col.num('FAIL_SEQUENCE'),
        col.num('FAIL_BLOCK'),
        col.num('FAILURE_COUNT'),
        col.num('MAX_FAILURE'),
        col.str('ERROR', 256),
        col.str('ALTERNATE', 256),
        col.str('DEPENDENCY', 256),
        col.str('REMOTE_TEMPLATE', 256),
        col.num('QUOTA_SIZE'),
        col.num('QUOTA_USED'),
        col.num('MOUNTID'),
        col.str('TRANSMIT_MODE', 12),
        col.num('ASYNC_BLOCKS'),
        col.str('AFFIRM', 3),
        col.str('TYPE', 7),
        col.str('VALID_NOW', 16),
        col.str('VALID_TYPE', 15),
        col.str('VALID_ROLE', 12),
        col.str('DB_UNIQUE_NAME', 12),
        col.str('VERIFY', 3),
        col.str('COMPRESSION', 7),
        col.num('APPLIED_SCN'),
        col.num('CON_ID'),
        col.str('ENCRYPTION', 7),
        col.str('ROLE', 10),
        col.num('REDO_PRIORITIZATION_WHEN_APPLY_LAGS_BY_SEC'),
        col.num('REDO_PRIORITIZATION_WHEN_TRANSPORT_LAGS_BY_SEC'),
      ],
      rows
    );
  },
});
