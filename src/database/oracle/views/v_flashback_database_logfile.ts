import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { FLASHBACK_LOG_BYTES } from '../storage/FlashbackLogs';

registerView({
  name: 'V$FLASHBACK_DATABASE_LOGFILE',
  comment: 'Flashback log files',
  query({ instance }) {
    return queryResult(
      [
        col.str('NAME', 513), col.num('LOG#'), col.num('THREAD#'), col.num('SEQUENCE#'), col.num('BYTES'),
        col.num('FIRST_CHANGE#'), col.date('FIRST_TIME'), col.str('TYPE', 9), col.num('CON_ID'),
      ],
      instance.getFlashbackLogFiles().map(file => [
        file.path, file.log, 1, file.log, FLASHBACK_LOG_BYTES, file.firstScn, new Date(file.firstTimeMs).toISOString(), 'NORMAL', 0,
      ]),
    );
  },
});
