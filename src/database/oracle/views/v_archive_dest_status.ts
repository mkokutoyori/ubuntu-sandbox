/**
 * V$ARCHIVE_DEST_STATUS — runtime archive destination status.
 *
 * The 21 columns of Oracle Database Free 23.26.4.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { readArchiveDestinations } from '../dataguard/ArchiveDestination';

registerView({
  name: 'V$ARCHIVE_DEST_STATUS',
  comment: 'Archive destination runtime status',
  query({ instance, runtime }) {
    const rows: (string | number | null)[][] = [];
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
      const archivedSequence = unset ? 0 : service ? etat?.sequence ?? 0 : lastArchived;
      rows.push([
        i, `LOG_ARCHIVE_DEST_${i}`, status, service ? 'PHYSICAL' : 'LOCAL',
        unset || (service && status !== 'VALID') ? 'UNKNOWN' : service ? 'MOUNTED-STANDBY' : instance.isOpen ? 'OPEN' : 'MOUNTED',
        'IDLE', instance.protectionMode, unset ? null : dest.target, 0, 0,
        unset ? 0 : 1, archivedSequence, 0, 0, etat?.error ?? null, 'NO',
        dest.dbUniqueName ?? 'NONE', 'CHECK CONFIGURATION', 'NO', null, 0,
      ]);
    }
    return queryResult(
      [
        col.num('DEST_ID'),
        col.str('DEST_NAME', 256),
        col.str('STATUS', 9),
        col.str('TYPE', 15),
        col.str('DATABASE_MODE', 15),
        col.str('RECOVERY_MODE', 34),
        col.str('PROTECTION_MODE', 20),
        col.str('DESTINATION', 256),
        col.num('STANDBY_LOGFILE_COUNT'),
        col.num('STANDBY_LOGFILE_ACTIVE'),
        col.num('ARCHIVED_THREAD#'),
        col.num('ARCHIVED_SEQ#'),
        col.num('APPLIED_THREAD#'),
        col.num('APPLIED_SEQ#'),
        col.str('ERROR', 256),
        col.str('SRL', 3),
        col.str('DB_UNIQUE_NAME', 12),
        col.str('SYNCHRONIZATION_STATUS', 23),
        col.str('SYNCHRONIZED', 3),
        col.str('GAP_STATUS', 24),
        col.num('CON_ID'),
      ],
      rows
    );
  },
});
