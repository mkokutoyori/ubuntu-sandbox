import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$RESULT_CACHE_DEPENDENCY',
  comment: 'SQL result cache dependency objects',
  query({ catalog, instance }) {
    return queryResult(
      [
        col.num('RESULT_ID'),
        col.num('DEPEND_ID'),
        col.num('OBJECT_NO'),
      ],
      instance.resultCache.getDependencies().map(d => [
        d.resultId, d.id, catalog.objectIdOf(d.objectOwner, d.objectName),
      ]),
    );
  },
});
