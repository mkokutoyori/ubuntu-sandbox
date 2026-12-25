import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { undoSegmentsOf } from '../storage/UndoSegments';

registerView({
  name: 'V$ROLLNAME',
  comment: 'Names of online rollback segments',
  query({ instance, runtime }) {
    return queryResult([col.num('USN'), col.str('NAME', 30)], [[0, 'SYSTEM'], ...undoSegmentsOf(instance, runtime).map(segment => [segment.usn, segment.name])]);
  },
});
