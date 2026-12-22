import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { datafileHeaders } from './_datafileHeader';

registerView({
  name: 'V$RECOVERY_LOG',
  comment: 'Logs required for recovery',
  query({ storage, instance, runtime }) {
    const starts = datafileHeaders(storage, instance).filter((header) => header.needsRecovery && !header.missing).map((header) => header.checkpoint.scn);
    const online = new Set(instance.getOnlineRedo().map((log) => log.firstScn));
    const from = Math.min(...starts);
    const needed = starts.length === 0 ? [] : runtime.archivedLogs.filter((log) => log.nextScn > from && !online.has(log.firstScn));
    return queryResult(
      [
        col.num('THREAD#'),
        col.num('SEQUENCE#'),
        col.date('TIME'),
        col.str('ARCHIVE_NAME', 513),
      ],
      needed.map((log) => [log.thread, log.sequence, new Date(log.firstTime), log.name]),
    );
  },
});
