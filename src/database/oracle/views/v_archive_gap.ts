import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$ARCHIVE_GAP',
  comment: 'Archive log gaps',
  query({ instance }) {
    const gap = instance.archiveGap();
    return queryResult(
      [col.num('THREAD#'), col.num('LOW_SEQUENCE#'), col.num('HIGH_SEQUENCE#')],
      gap === null ? [] : [[1, gap.low, gap.high]],
    );
  },
});
